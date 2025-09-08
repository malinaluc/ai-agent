// src/ask.ts
import "dotenv/config";
import OpenAI from "openai";
import { FaissStore } from "@langchain/community/vectorstores/faiss";
import { pipeline } from "@xenova/transformers";

const FAISS_DIR = "thunder_db";
const OPENROUTER_BASE = "https://openrouter.ai/api/v1";
const CHAT_MODEL = "google/gemini-flash-1.5";

const EMBEDDINGS_MODEL = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";

const CANDIDATE_K = 12;
const TOP_K = 6;
const SCORE_MODE: "distance" | "similarity" = "distance";
const MAX_DISTANCE = 1.6;
const MIN_SIMILARITY = 0.30;
const KEYWORD_ALPHA = 0.08;

// ================== OpenRouter client ==================
const client = new OpenAI({
    baseURL: OPENROUTER_BASE,
    apiKey: process.env.OPENROUTER_API_KEY,
    defaultHeaders: {
        "HTTP-Referer": "http://localhost",
        "X-Title": "Thunder FAISS Hybrid Ask",
    },
});

// ================== Embeddings adapter (Xenova) ==================
interface EmbeddingsLike {
    embedDocuments(texts: string[]): Promise<number[][]>;
    embedQuery(text: string): Promise<number[]>;
}

class XenovaEmbeddings implements EmbeddingsLike {
    extractor: any;
    ready: Promise<void>;
    modelName: string = EMBEDDINGS_MODEL;

    constructor(modelName?: string) {
        this.modelName = modelName ?? EMBEDDINGS_MODEL;
        this.ready = (async () => {
            this.extractor = await pipeline("feature-extraction", this.modelName);
        })();
    }

    private async embed(texts: string[]): Promise<number[][]> {
        await this.ready;
        const out: number[][] = [];
        for (const t of texts) {
            const r = await this.extractor(t, { pooling: "mean", normalize: true });
            out.push(Array.from(r.data as Float32Array));
        }
        return out;
    }

    async embedDocuments(texts: string[]): Promise<number[][]> {
        if (!texts.length) return [];
        return this.embed(texts);
    }

    async embedQuery(text: string): Promise<number[]> {
        const arr = await this.embed([text]);
        if (!arr[0]) throw new Error("Embedding failed");
        return arr[0];
    }
}

// ================== Helpers ==================
function keywordBoost(query: string, text: string): number {
    const q = query.toLowerCase();
    const t = (text || "").toLowerCase();
    const tokens = Array.from(new Set(q.split(/\W+/).filter((w) => w.length > 3)));
    let score = 0;
    for (const w of tokens) {
        const m = t.match(new RegExp(`\\b${w}\\b`, "g"));
        if (m) score += m.length;
    }
    if (t.includes("proiectul phoenix")) score += 5;
    if (t.includes("descriere:")) score += 2;
    if (t.includes("status:")) score += 2;
    if (t.includes("echipă alocată") || t.includes("echipa alocată")) score += 2;
    return score;
}

function rankKey(score: number, kw: number): number {
    if (SCORE_MODE === "distance") {
        return score - KEYWORD_ALPHA * kw;
    } else {
        return -score - KEYWORD_ALPHA * kw;
    }
}

function formatScoreLabel(s: number): string {
    return SCORE_MODE === "distance" ? `dist ${s.toFixed(3)}` : `sim ${s.toFixed(3)}`;
}

// ============== Question rewriting ==============
async function rewriteQuestion(history: string | undefined, question: string): Promise<string> {
    if (!history || !history.trim()) return question;
    const system = `You are a concise assistant that rewrites follow-up user questions into standalone questions using the conversation history. If the question is already standalone, return it unchanged. Output only the rewritten question.`;
    const user = `History:\n${history}\n\nFollow-up question: ${question}\n\nStandalone question:`;

    try {
        const resp = await client.chat.completions.create({
            model: CHAT_MODEL,
            temperature: 0.0,
            messages: [
                { role: "system", content: system },
                { role: "user", content: user },
            ],
            max_tokens: 128,
        });
        const rewritten = resp.choices?.[0]?.message?.content ?? question;
        return rewritten.trim().replace(/^"(.*)"$/, "$1");
    } catch (e) {
        console.warn("rewriteQuestion failed, falling back to original question:", String(e));
        return question;
    }
}

async function forcedRewriteQuestion(history: string, question: string): Promise<string> {
    const system = `You are a very aggressive rewriting assistant. Use the conversation history to resolve any referring expressions and output a single standalone question. Do not include any extra text.`;
    const user = `History:\n${history}\n\nFollow-up question: ${question}\n\nExample:\nHistory: User: care e capitala angliei? Assistant: Londra.\nFollow-up question: a spaniei?\nStandalone question: Care este capitala Spaniei?\n\nNow rewrite:`;

    try {
        const resp = await client.chat.completions.create({
            model: CHAT_MODEL,
            temperature: 0.0,
            messages: [
                { role: "system", content: system },
                { role: "user", content: user },
            ],
            max_tokens: 64,
        });
        const rewritten = resp.choices?.[0]?.message?.content ?? question;
        return rewritten.trim().replace(/^"(.*)"$/, "$1");
    } catch (e) {
        console.warn("forcedRewriteQuestion failed, fallback to original:", String(e));
        return question;
    }
}

function sanitizeForSearch(s: string): string {
    return s.replace(/\b(User|Assistant|System):\s*/gi, "").replace(/\s+/g, " ").trim();
}

// =============== Exported function ===============
/**
 * Raspunde la intrebarea data folosind FAISS + re-rank + OpenRouter.
 * question: textul curat al intrebarii curente (fara prefixe User:/Assistant:)
 * history: optional, textul construit din conversatie (roluri acceptate) folosit pentru rescriere / prompt
 */
export async function askWithFaiss(question: string, history?: string): Promise<string> {
    if (!question || !question.trim()) throw new Error("question is required");
    const q = question.trim();

    const embeddings = new XenovaEmbeddings(EMBEDDINGS_MODEL);
    await embeddings.ready;

    let rewritten = q;
    if (history && history.trim()) {
        try {
            rewritten = await rewriteQuestion(history, q);
        } catch (e) {
            console.warn("rewrite step failed, using original question:", String(e));
            rewritten = q;
        }
        if (history && rewritten.trim().toLowerCase() === q.trim().toLowerCase()) {
            try {
                const forced = await forcedRewriteQuestion(history, q);
                if (forced && forced.trim().length && forced.trim().toLowerCase() !== q.trim().toLowerCase()) {
                    rewritten = forced;
                    console.log("RAG debug - forced rewrite applied:", rewritten);
                } else {
                    console.log("RAG debug - forced rewrite did not change the question");
                }
            } catch (e) {
                console.warn("forced rewrite failed, continuing with primary rewrite/original:", String(e));
            }
        }
    }

    const qForSearch = sanitizeForSearch(rewritten);

    console.log("RAG debug - original:", q, "rewritten:", rewritten, history ? "(history present)" : "(no history)");

    let context = "";
    try {
        const store = await FaissStore.load(FAISS_DIR, embeddings as any);
        const raw = await store.similaritySearchWithScore(qForSearch, CANDIDATE_K);

        const bestRaw = raw.length
            ? (SCORE_MODE === "distance" ? Math.min(...raw.map(([, s]) => s)) : Math.max(...raw.map(([, s]) => s)))
            : (SCORE_MODE === "distance" ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY);

        const passesGlobalGate = SCORE_MODE === "distance" ? bestRaw <= MAX_DISTANCE : bestRaw >= MIN_SIMILARITY;

        const candidates = raw.map(([d, s]) => {
            const text = String((d as any).pageContent ?? "");
            return { doc: d as any, score: s, kw: keywordBoost(qForSearch, text), text };
        });

        candidates.sort((a, b) => rankKey(a.score, a.kw) - rankKey(b.score, b.kw));

        const hasPhoenixHit = candidates.some((c) => c.text.toLowerCase().includes("proiectul phoenix"));
        const allowByHint = qForSearch.toLowerCase().includes("phoenix") && hasPhoenixHit;

        const picked = candidates.slice(0, TOP_K);

        if ((picked.length && passesGlobalGate) || allowByHint) {
            const bullets = picked
                .map((c, i) => `[#${i + 1}] (${formatScoreLabel(c.score)}, kw ${c.kw}) ${c.text}`)
                .join("\n\n");
            context = `Context din PDF (top ${TOP_K}):\n${bullets}\n\n`;
            console.log("📎 Context folosit:", formatScoreLabel(bestRaw));
        } else {
            console.log("ℹ️ Contextul nu e suficient de relevant — răspund general.");
        }
    } catch (e) {
        console.warn("Nu am putut incarca FAISS sau a esuat similaritySearch, continui fara context. Detalii:", String(e));
    }

    const system =
        "Ești un asistent virtual direct și la obiect. Folosește mai întâi contextul furnizat de sistemul de căutare pentru afirmații factuale. Folosește istoricul conversației doar pentru a rezolva referințe sau follow-up. Dacă informația lipsește în context, poți folosi cunoștințele generale. Răspunde concis, fără introduceri.";

    let userPrompt: string;
    if (context) {
        if (history && history.trim()) {
            userPrompt = `${context}\n\nConversation history:\n${history}\n\nStandalone question: ${rewritten}\nAnswer:`;
        } else {
            userPrompt = `${context}\n\nÎntrebare: ${rewritten}\nRăspuns:`;
        }
    } else {
        if (history && history.trim()) {
            userPrompt = `${history}\n\nStandalone question: ${rewritten}\nAnswer:`;
        } else {
            userPrompt = rewritten;
        }
    }

    if (!process.env.OPENROUTER_API_KEY) {
        throw new Error("OPENROUTER_API_KEY nu este setat în mediul de rulare");
    }

    const completion = await client.chat.completions.create({
        model: CHAT_MODEL,
        temperature: 0.2,
        messages: [
            { role: "system", content: system },
            { role: "user", content: userPrompt }
        ],
    });

    const msg = completion.choices?.[0]?.message?.content ?? "(fără răspuns)";
    return String(msg);
}

// Păstrăm suport CLI pentru compatibilitate
if (require.main === module) {
    (async () => {
        try {
            const argv = process.argv.slice(2);
            let question = "Spune-mi despre proiectul Phoenix";
            let history: string | undefined = undefined;

            if (argv.length) {
                const hIdx = argv.indexOf("--history");
                if (hIdx >= 0 && argv.length > hIdx + 1) {
                    history = argv.slice(hIdx + 1).join(" ");
                    question = argv.slice(0, hIdx).join(" ") || question;
                } else {
                    question = argv.join(" ");
                }
            }

            const out = await askWithFaiss(question, history);
            console.log(out);
            process.exit(0);
        } catch (e) {
            console.error("Eroare:", e);
            process.exit(1);
        }
    })();
}
