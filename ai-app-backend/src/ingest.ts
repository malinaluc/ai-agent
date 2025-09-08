import "dotenv/config";
import OpenAI from "openai";
import { PDFLoader } from "@langchain/community/document_loaders/fs/pdf";
import { RecursiveCharacterTextSplitter } from "langchain/text_splitter";
import { FaissStore } from "@langchain/community/vectorstores/faiss";
import type { EmbeddingsInterface, EmbeddingsParams } from "@langchain/core/embeddings";

// ===== Config =====
const DATA_FILE_PATH = "thunder.pdf";
const VECTOR_STORE_SAVE_PATH = "thunder_db";
const BASE_URL = "https://openrouter.ai/api/v1"; // doar pentru chat sanity, NU pt embeddings

// ===== OpenRouter client (doar pt sanity, nu pt embeddings) =====
if (!process.env.OPENROUTER_API_KEY) {
    console.warn("OPENROUTER_API_KEY nu e setat. E ok pentru ingest (embeddings locale).");
}
const openrouter = new OpenAI({
    baseURL: BASE_URL,
    apiKey: process.env.OPENROUTER_API_KEY,
    defaultHeaders: {
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "Thunder AI Ingest",
        "Accept": "application/json",
    },
});

// ===== Embeddings locale cu @xenova/transformers =====
import { pipeline, env as xenovaEnv } from "@xenova/transformers";


class XenovaEmbeddings implements EmbeddingsInterface {
    extractor: any;            // fără "private"/"public"
    ready: Promise<void>;
    modelName: string = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";


    constructor(modelName?: string) {
        if (modelName) this.modelName = modelName;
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

    async embedDocuments(texts: string[], _opts?: EmbeddingsParams): Promise<number[][]> {
        if (!texts.length) return [];
        const vecs = await this.embed(texts);
        if (!vecs.length) throw new Error("Embedding failed: no vectors.");
        return vecs;
    }

    async embedQuery(text: string, _opts?: EmbeddingsParams): Promise<number[]> {
        const arr = await this.embed([text]);
        if (!arr || !arr[0]) throw new Error("Embedding failed: empty vector.");
        return arr[0];
    }
}
async function run() {
    console.log("Încep ingest-ul…");

    const docs = await new PDFLoader(DATA_FILE_PATH).load();
    console.log(`PDF încărcat: ${DATA_FILE_PATH}`);

    const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 1000, chunkOverlap: 200 });
    const splitDocs = await splitter.splitDocuments(docs);
    console.log(`Bucăți create: ${splitDocs.length}`);

    const embeddings = new XenovaEmbeddings();

    // sanity
    const vec = await embeddings.embedQuery("ping");
    console.log("Dimensiune embedding (Xenova):", vec.length);

    console.log("Construiesc FAISS…");
    const store = await FaissStore.fromDocuments(splitDocs, embeddings);
    await store.save(VECTOR_STORE_SAVE_PATH);
    console.log(`✅ FAISS salvat în "${VECTOR_STORE_SAVE_PATH}".`);
}

run().catch((e) => {
    console.error("Eroare ingest:", e);
    process.exit(1);
});
