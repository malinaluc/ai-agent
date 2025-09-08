import { askWithFaiss } from "./ask";

export async function askImpl(question: string): Promise<string> {
    return askWithFaiss(question);
}