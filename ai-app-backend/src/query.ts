import dotenv from "dotenv";
dotenv.config();

import fs from "fs";
import path from "path";
import { spawn } from "child_process";

type AskResult = string;

/**
 * Daca ai un modul specific cu implementarea ask, il poti crea
 * ca fisier src/query.impl.ts si exporta functie askImpl(question: string)
 * Aceasta rutina va incerca sa il foloseasca automat.
 *
 * Daca nu gaseste un astfel de modul, dar exista src/query.orig.ts
 * atunci va apela scriptul vechi prin npx ts-node si va returna outputul.
 *
 * Daca nici una din optiuni nu exista, arunca eroare si spune sa implementezi logica.
 */

async function runOriginalCli(question: string): Promise<AskResult> {
    return new Promise((resolve, reject) => {
        const origPath = path.join(__dirname, "query.orig.ts");
        if (!fs.existsSync(origPath)) {
            return reject(new Error("Nu a fost gasit fisierul query.orig.ts. Creeaza query.impl.ts sau pastreaza query.orig.ts"));
        }

        // porneste procesul npx ts-node src/query.orig.ts cu variabila de mediu QUESTION
        const child = spawn("npx", ["ts-node", origPath], {
            env: { ...process.env, QUESTION: question },
            stdio: ["ignore", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";

        child.stdout.on("data", (chunk) => {
            stdout += chunk.toString();
        });

        child.stderr.on("data", (chunk) => {
            stderr += chunk.toString();
        });

        child.on("close", (code) => {
            if (code !== 0) {
                return reject(new Error(`Procesul original a returnat cod ${code}. stderr: ${stderr}`));
            }
            // trim output si returneaza
            resolve(stdout.trim());
        });

        child.on("error", (err) => {
            reject(err);
        });
    });
}

async function tryImplModule(question: string): Promise<AskResult | null> {
    const implPathTs = path.join(__dirname, "query.impl.ts");
    const implPathJs = path.join(__dirname, "query.impl.js");

    try {
        if (fs.existsSync(implPathJs)) {
            // require versiune transpilata
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const mod = require(implPathJs);
            if (typeof mod.askImpl === "function") {
                return await mod.askImpl(question);
            }
        }
        if (fs.existsSync(implPathTs)) {
            // incercam require direct din ts daca mediul permite
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            const mod = require(implPathTs);
            if (typeof mod.askImpl === "function") {
                return await mod.askImpl(question);
            }
        }
        return null;
    } catch (err) {
        // nu opri, vom incerca fallbackul la CLI
        return null;
    }
}

/**
 * Functia principala exportata
 * Implementarea reala poate fi pusa in src/query.impl.ts ca:
 * export async function askImpl(question: string): Promise<string> { ... }
 */
export async function ask(question: string): Promise<string> {
    if (!question) throw new Error("question is required");

    // 1. incearca implementarea explicita daca exista
    const implResult = await tryImplModule(question);
    if (implResult !== null) {
        return implResult;
    }

    // 2. fallback la scriptul original query.orig.ts daca exista
    try {
        const res = await runOriginalCli(question);
        return res;
    } catch (err) {
        throw new Error(`Nu am gasit implementare pentru ask si apelul catre scriptul original a esuat. Detalii: ${String(err)}`);
    }
}

// suport CLI pentru compatibilitate
if (require.main === module) {
    (async () => {
        try {
            const q =
                process.env.QUESTION ||
                process.argv.slice(2).join(" ") ||
                "Test question";
            const ans = await ask(q);
            // afiseaza raspunsul in consola exact ca in versiunea veche
            console.log(ans);
            process.exit(0);
        } catch (err) {
            console.error(String(err));
            process.exit(1);
        }
    })();
}