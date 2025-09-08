import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import type { Request, Response } from "express";

type AskFn = (question: string, history?: string) => Promise<string>;

async function loadAskModule(): Promise<{ ask: AskFn }> {
    try {
        const mod = await import("./ask");
        if (mod && typeof mod.askWithFaiss === "function") {
            return { ask: mod.askWithFaiss };
        }
    } catch (err) {
        console.error("Eroare la încărcarea modulului din ./ask.js:", err);
    }
    throw new Error(
        "Nu am putut încărca funcția 'askWithFaiss' din modulul ./ask.js. Asigură-te că fișierul a fost compilat din ask.ts."
    );
}

function sanitizeQuestion(raw: string): string {
    return raw.replace(/\b(User|Assistant|System):\s*/gi, "").replace(/\s+/g, " ").trim();
}

(async () => {
    const mod = await loadAskModule();
    const ask: AskFn = mod.ask;

    const app = express();

    const corsOptions = {
        origin: "http://localhost:5177",
        methods: ["GET", "POST", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization"],
        optionsSuccessStatus: 204,
    };
    app.use(cors(corsOptions));
    app.use(express.json({ limit: "2mb" }));

    app.post("/ask", async (req: Request, res: Response) => {
        const rawQuestion = typeof req.body?.question === "string" ? req.body.question : "";
        const history = typeof req.body?.history === "string" ? req.body.history : undefined;

        if (!rawQuestion || !rawQuestion.toString().trim()) {
            return res.status(400).json({ error: "question is required in request body" });
        }

        const questionFromFrontend = sanitizeQuestion(String(rawQuestion));

        console.log("am ajuns in server.ts in post /ask cu intrebarea ", questionFromFrontend, history ? ("history" + history) : "");

        try {
            const start = Date.now();
            const answer = await ask(questionFromFrontend, history);
            const durationMs = Date.now() - start;
            return res.json({ answer, durationMs });
        } catch (err) {
            console.error("ask error", err);
            return res.status(500).json({ error: String(err) });
        }
    });
    app.get("/health", (_req: Request, res: Response) => {
        res.json({ ok: true });
    });

    const port = process.env.PORT ? Number(process.env.PORT) : 3000;
    app.listen(port, () => {
        console.log(`Server pornit la http://localhost:${port}`);
    });
})();
