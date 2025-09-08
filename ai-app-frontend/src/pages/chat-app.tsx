import {useEffect, useMemo, useRef, useState} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {Dialog, DialogContent, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Send, Plus, Trash2, Edit3} from "lucide-react";
import type {Conversation, Message} from "@/types/conversation-types.ts";
import {loadConversations, saveConversations, generateUid} from "@/lib/utils.ts";

function buildConvoPrompt(convo: Conversation, userMessage: string, maxMessages = 12, maxChars = 1800): string {
    const combined: Message[] = [...convo.messages, { id: generateUid(), role: "user", content: userMessage, createdAt: Date.now() }];
    const tail = combined.slice(-maxMessages);
    let text = "";
    for (const m of tail) {
        const roleLabel = m.role === "user" ? "User" : m.role === "assistant" ? "Assistant" : "System";
        text += `${roleLabel}: ${m.content}\n`;
    }

    if (text.length > maxChars) {
        return text.slice(text.length - maxChars);
    }
    return text;
}

export default function ChatApp() {
    const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations());
    const [activeId, setActiveId] = useState<string | null>(() => {
        const list = loadConversations();
        return list.length ? list[0].id : null;
    });
    const [input, setInput] = useState("");
    const [isSending, setIsSending] = useState(false);
    const [isRenameOpen, setIsRenameOpen] = useState(false);
    const [renameTitle, setRenameTitle] = useState("");
    const [renameTargetId, setRenameTargetId] = useState<string | null>(null);

    const scrollRef = useRef<HTMLDivElement | null>(null);
    const activeConvo = useMemo(() => conversations.find(c => c.id === activeId) ?? null, [conversations, activeId]);

    useEffect(() => { saveConversations(conversations); }, [conversations]);

    useEffect(() => {
        if (!activeId && conversations.length) setActiveId(conversations[0].id);
    }, [conversations, activeId]);

    useEffect(() => {
        const el = scrollRef.current;
        if (el) {
            setTimeout(() => { el.scrollTop = el.scrollHeight; }, 50);
        }
    }, [activeConvo?.messages?.length]);

    function handleCreateConversation() {
        const c: Conversation = {
            id: generateUid(),
            title: "New chat",
            messages: [],
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };
        const appended = [c, ...conversations];
        setConversations(appended);
        setActiveId(c.id);
    }

    function handleDeleteConversation(id: string) {
        const filter = conversations.filter(c => c.id !== id);
        setConversations(filter);
        if (activeId === id) setActiveId(filter.length ? filter[0].id : null);
    }

    function handleRenameConversation(id: string) {
        const c = conversations.find(x => x.id === id); if (!c) return;
        setRenameTargetId(id); setRenameTitle(c.title); setIsRenameOpen(true);
    }

    function applyRename() {
        if (!renameTargetId) return;
        setConversations(prev => prev.map(c => c.id === renameTargetId ? { ...c, title: renameTitle, updatedAt: Date.now() } : c));
        setIsRenameOpen(false); setRenameTargetId(null); setRenameTitle("");
    }

    async function sendMessage() {
        if (!activeConvo) { alert("Please create a conversation first"); return; }
        if (!input.trim()) return;
        const userMsg: Message = { id: generateUid(), role: "user", content: input.trim(), createdAt: Date.now() };

        const assistantPlaceholder: Message = { id: generateUid(), role: "assistant", content: "...", createdAt: Date.now() };
        setConversations(prev => prev.map(c => c.id === activeConvo.id ? { ...c, messages: [...c.messages, userMsg, assistantPlaceholder], updatedAt: Date.now() } : c));
        setInput("");
        setIsSending(true);

        const built = buildConvoPrompt(activeConvo, userMsg.content, 12, 1800);

        const payload = {
            question: userMsg.content,
            history: built
        };

        try {
            const res = await fetch("/api/ask", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });
            if (!res.ok) throw new Error((await res.text()) || res.statusText);
            const json = await res.json();
            const answer = (json.answer ?? json).toString();
            console.log("In send message answer is: ", answer);

            setConversations(prev => prev.map(c => {
                if (c.id !== activeConvo.id) return c;
                return { ...c, messages: c.messages.map(m => m.id === assistantPlaceholder.id ? { ...m, content: answer } : m), updatedAt: Date.now() };
            }));
        } catch (err ) {
            console.error(err);
            setConversations(prev => prev.map(c => {
                if (c.id !== activeConvo.id) return c;
                return { ...c, messages: c.messages.map(m => m.id === assistantPlaceholder.id ? { ...m, content: "errText" } : m), updatedAt: Date.now() };
            }));
        } finally {
            setIsSending(false);
        }
    }

    function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    }

    return (
        <div className="h-screen w-screen flex bg-white text-slate-800 font-sans">
            <aside className="w-80 border-r border-slate-100 p-4 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <h3 className="font-semibold text-lg">Conversations</h3>
                    </div>
                    <Button variant="ghost" size="icon" onClick={handleCreateConversation} className="rounded-full hover:bg-slate-100">
                        <Plus/>
                    </Button>
                </div>

                <div className="flex-1 overflow-auto -mr-2 pr-2">
                    {conversations.length === 0 && (
                        <div className="text-sm text-slate-400 text-center mt-8">Create a new conversation</div>
                    )}

                    <ul className="mt-2 flex flex-col gap-2">
                        {conversations.map(c => (
                            <li
                                key={c.id}
                                className={`group p-3 rounded-lg cursor-pointer transition-all duration-200 ${
                                    c.id === activeId ? 'bg-blue-500 text-white shadow-md' : 'hover:bg-slate-100'
                                }`}
                                onClick={() => setActiveId(c.id)}
                            >
                                <div className="flex justify-between items-center">
                                    <div className="text-sm font-semibold truncate pr-2">{c.title || 'No title'}</div>
                                    <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <Button variant="ghost" size="icon" className="rounded-full h-7 w-7" onClick={(e) => { e.stopPropagation(); handleRenameConversation(c.id); }}>
                                            <Edit3 size={14} />
                                        </Button>
                                        <Button variant="ghost" size="icon" className="rounded-full h-7 w-7 hover:bg-red-100 hover:text-red-500" onClick={(e) => { e.stopPropagation(); handleDeleteConversation(c.id); }}>
                                            <Trash2 size={14} />
                                        </Button>
                                    </div>
                                </div>
                                <div className={`text-xs mt-1 ${c.id === activeId ? 'text-blue-100' : 'text-slate-400'}`}>
                                    {new Date(c.updatedAt).toLocaleString()}
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>

                <div className="text-xs text-slate-300 text-center">Your conversations are saved locally!</div>
            </aside>

            <main className="flex-1 flex flex-col bg-slate-50">
                <div className="p-4 border-b border-slate-200 bg-white">
                    {activeConvo ? (
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <Avatar className="shadow-sm">
                                    <AvatarFallback className="bg-gradient-to-br from-blue-400 to-indigo-500 text-white">AI</AvatarFallback>
                                </Avatar>
                                <div>
                                    <div className="font-semibold">{activeConvo.title}</div>
                                    <div className="text-xs text-slate-500">{`${activeConvo.messages.length} messages in this chat`}</div>
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="font-semibold text-slate-600">Please select a conversation</div>
                    )}
                </div>

                <div className="flex-1 p-4 overflow-hidden">
                    <div ref={scrollRef} className="h-full overflow-y-auto pr-2 space-y-5">
                        {activeConvo && activeConvo.messages.length > 0 ? (
                            activeConvo.messages.map(m => (
                                <div key={m.id} className={`flex items-end gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                                    {m.role === 'assistant' && <Avatar><AvatarFallback className="bg-slate-200 text-slate-600 text-xs">AI</AvatarFallback></Avatar>}
                                    <div className={`max-w-[75%] px-4 py-3 rounded-xl shadow-sm ${
                                        m.role === 'user'
                                            ? 'bg-blue-600 text-white rounded-br-none'
                                            : 'bg-white text-slate-800 rounded-bl-none'
                                    }`}>
                                        <div className="whitespace-pre-wrap text-sm">{m.content}</div>
                                        <div className={`text-[10px] mt-2 text-right ${m.role === 'user' ? 'text-blue-100' : 'text-slate-400'}`}>
                                            {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </div>
                                    </div>
                                </div>
                            ))
                        ) : (
                            <div className="h-full flex items-center justify-center text-slate-400">Please select a conversation or create a new one</div>
                        )}
                    </div>
                </div>

                <div className="border-t border-slate-200 p-4 bg-white">
                    {activeConvo && (
                        <div className="relative">
                            <Textarea
                                placeholder="Write a message... (Press Shift+Enter for new line)"
                                value={input}
                                onChange={(e) => setInput(e.target.value)}
                                onKeyDown={handleKeyDown}
                                className="flex-1 w-full rounded-full py-3 px-5 pr-16 resize-none border-slate-300 focus-visible:ring-2 focus-visible:ring-blue-400"
                                rows={1}
                            />
                            <Button
                                onClick={sendMessage}
                                disabled={!input.trim() || isSending}
                                size="icon"
                                className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-blue-500 hover:bg-blue-600 transition-transform hover:scale-110 active:scale-95"
                            >
                                <Send size={18} />
                            </Button>
                        </div>
                    )}
                </div>
            </main>

            <Dialog open={isRenameOpen} onOpenChange={setIsRenameOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Rename the conversation</DialogTitle>
                    </DialogHeader>
                    <div className="p-2">
                        <Input value={renameTitle} onChange={(e) => setRenameTitle(e.target.value)} />
                        <div className="mt-4 flex justify-end gap-2">
                            <Button variant="ghost" onClick={() => setIsRenameOpen(false)}>Cancel</Button>
                            <Button onClick={applyRename}>Save</Button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
