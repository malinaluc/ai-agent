// src/test.ts

import OpenAI from 'openai';
import 'dotenv/config';

if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("Cheia API OpenRouter nu este setată în fișierul .env");
}

const openrouter = new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY,
    defaultHeaders: {
        'HTTP-Referer': 'http://localhost:3000',
        'X-Title': 'Thunder AI Test Project',
    },
});

async function main() {
    console.log("Se trimite o cerere de test către OpenRouter...");

    try {
        const completion = await openrouter.chat.completions.create({
            // --- AM SCHIMBAT DOAR ACEASTĂ LINIE ---
            model: 'google/gemini-flash-1.5',
            messages: [
                { role: 'user', content: 'Salut! Poți să te prezinți în limba română?' },
            ],
        });

        const responseMessage = completion.choices[0]?.message?.content;

        console.log("\n--- Răspuns de la AI ---");
        console.log(responseMessage);
        console.log("--------------------------");

    } catch (error) {
        console.error("\nA apărut o eroare la conectarea cu API-ul OpenRouter:");
        console.error(error);
    }
}

main();