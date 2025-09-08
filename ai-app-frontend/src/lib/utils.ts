import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import type {Conversation} from "@/types/conversation-types.ts";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const CONVERSATION_KEY = "chat_conversations";

export function generateUid() {
  return crypto.randomUUID();
}

export function saveConversations(convos: Conversation[]) {
  try {
    localStorage.setItem(CONVERSATION_KEY, JSON.stringify(convos));
  } catch (e) {
    console.error("Could not save conversations", e);
  }
}

export function loadConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(CONVERSATION_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as Conversation[];
  } catch (e) {
    console.error("Could not load conversations", e);
    return [];
  }
}