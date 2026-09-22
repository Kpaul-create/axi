'use client';

import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Send, X } from 'lucide-react';
import { cn, clockTime, shortHex } from '@/lib/format';
import type { ChatMessage, Hex } from '@/types';

export interface ChatDrawerProps {
    open: boolean;
    /** Counterparty hex pubkey. */
    peer: Hex | null;
    messages: ChatMessage[];
    onSend: (text: string) => Promise<void> | void;
    onClose: () => void;
    /** True when this device cannot decrypt (e.g. NIP-07-only identity). */
    disabled?: boolean;
    className?: string;
}

/** Slide-over NIP-44 conversation window. */
export function ChatDrawer({
    open,
    peer,
    messages,
    onSend,
    onClose,
    disabled = false,
    className,
}: ChatDrawerProps) {
    const [draft, setDraft] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!open) return;
        const node = scrollRef.current;
        if (node) node.scrollTop = node.scrollHeight;
    }, [open, messages.length]);

    if (!open || !peer) return null;

    const submit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const text = draft.trim();
        if (!text || disabled) return;
        setBusy(true);
        setError(null);
        try {
            await onSend(text);
            setDraft('');
        } catch (caught) {
            setError((caught as Error).message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className={cn('fixed inset-0 z-50 flex justify-end', className)}>
            <button
                type="button"
                aria-label="close chat"
                onClick={onClose}
                className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
            />
            <aside className="relative flex h-full w-full max-w-md flex-col border-l border-axi-line bg-axi-panel shadow-2xl">
                <header className="flex items-center justify-between gap-3 border-b border-axi-line px-4 py-3">
                    <div>
                        <p className="text-[10px] uppercase tracking-widest text-axi-muted">nip-44 encrypted thread</p>
                        <p className="font-mono text-xs text-axi-text">{shortHex(peer, 12, 8)}</p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded border border-axi-line px-2 py-1 text-axi-muted transition-colors hover:border-axi-rose/40 hover:text-axi-rose"
                    >
                        <X className="size-3.5" aria-hidden />
                    </button>
                </header>

                <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                    {messages.length === 0 ? (
                        <p className="prompt-line text-xs text-axi-muted">
                            no messages yet — the thread is end-to-end encrypted
                        </p>
                    ) : (
                        messages.map((message) => (
                            <div
                                key={message.id}
                                className={cn('flex flex-col gap-1', message.mine ? 'items-end' : 'items-start')}
                            >
                                <div
                                    className={cn(
                                        'max-w-[85%] rounded border px-3 py-2 text-xs leading-relaxed',
                                        message.mine
                                            ? 'border-axi-emerald-dim bg-axi-emerald/10 text-axi-text'
                                            : 'border-axi-line bg-axi-panel-2 text-axi-text',
                                    )}
                                >
                                    {message.text}
                                </div>
                                <span className="text-[10px] text-axi-muted">
                                    {clockTime(message.createdAt)} · {shortHex(message.from, 6, 4)}
                                </span>
                            </div>
                        ))
                    )}
                </div>

                {disabled ? (
                    <p className="border-t border-axi-line px-4 py-3 text-[11px] text-axi-amber">
                        NIP-44 needs the private key on this device. Import an nsec, or use the local terminal identity.
                    </p>
                ) : (
                    <form onSubmit={submit} className="border-t border-axi-line px-4 py-3">
                        {error ? <p className="mb-2 text-[11px] text-axi-rose">{error}</p> : null}
                        <div className="flex items-center gap-2">
                            <input
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                placeholder="type a message…"
                                className="flex-1 rounded border border-axi-line bg-axi-void px-3 py-2 text-xs text-axi-text outline-none placeholder:text-axi-muted focus:border-axi-emerald-dim"
                            />
                            <button
                                type="submit"
                                disabled={busy || draft.trim().length === 0}
                                className="inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-3 py-2 text-xs text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-50"
                            >
                                {busy ? (
                                    <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                                ) : (
                                    <Send className="size-3.5" aria-hidden />
                                )}
                                send
                            </button>
                        </div>
                    </form>
                )}
            </aside>
        </div>
    );
}

export default ChatDrawer;
