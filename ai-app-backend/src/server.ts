import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import type { Request, Response } from "express";

type AskFn = (question: string) => Promise<string>;

async function loadAskModule(): Promise<{ ask: AskFn }> {
    try {
        const mod = await import("./query.js");
        if (mod && typeof mod.ask === "function") return mod;
    } catch (err) {}
    try {
        const mod = await import("./query");
        if (mod && typeof mod.ask === "function") return mod;
    } catch (err) {}
    try {
        const mod = require("./query");
        if (mod && typeof mod.ask === "function") return mod;
    } catch (err) {}
    throw new Error(
        "Nu am putut încărca modulul query. Am încercat import('./query.js'), import('./query') și require('./query')."
    );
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
        const questionFromFrontend = typeof req.body?.question === "string" ? req.body.question.trim() : "";
        if (!questionFromFrontend) {
            return res.status(400).json({ error: "question is required in request body" });
        }
        console.log("am ajuns in server.ts in post /ask cu intrebarea ", questionFromFrontend);
        try {
            const start = Date.now();
            const answer = await ask(questionFromFrontend);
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
