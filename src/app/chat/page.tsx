'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { LoaderCircle, MessageSquare, Plus, RefreshCw } from 'lucide-react';
import { ChatDrawer } from '@/components/ChatDrawer';
import {
    dedupeMessages,
    fetchChatMessages,
    groupByPeer,
    pubkeyOf,
    sendChatMessage,
    subscribeChatMessages,
} from '@/lib/chat';
import { clockTime, cn, shortHex } from '@/lib/format';
import { createLocalIdentity, getStoredSecretKey, toHexPubkey, toNpub } from '@/lib/nostr';
import { afterMount } from '@/lib/react';
import type { ChatMessage, Hex } from '@/types';

/**
 * Dedicated NIP-44 / NIP-59 inbox.
 *
 * Gift wraps are addressed to `#p = my pubkey`, so relays only ever see kind 1059
 * events with a throwaway author and a fuzzed timestamp. Decryption happens here.
 */
export default function ChatInboxPage() {
    const [secretKey, setSecretKey] = useState<string | null>(null);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [loading, setLoading] = useState(true);
    const [peerInput, setPeerInput] = useState('');
    const [peer, setPeer] = useState<Hex | null>(null);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        return afterMount(() => {
            let key = getStoredSecretKey();
            if (!key) key = createLocalIdentity().secretKey;
            setSecretKey(key);
        });
    }, []);

    const selfPubkey = useMemo(() => (secretKey ? pubkeyOf(secretKey) : null), [secretKey]);

    const reload = useCallback(async (key: string) => {
        setLoading(true);
        setError(null);
        try {
            setMessages(await fetchChatMessages({ secretKeyHex: key }));
        } catch (caught) {
            setError((caught as Error).message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!secretKey) return;
        let cancelled = false;

        const loadTimer = afterMount(() => void reload(secretKey));
        const subscription = subscribeChatMessages({
            secretKeyHex: secretKey,
            onMessage: (message) => {
                if (!cancelled) setMessages((current) => dedupeMessages([...current, message]));
            },
        });

        return () => {
            cancelled = true;
            loadTimer();
            subscription.close();
        };
    }, [reload, secretKey]);

    const openThread = useCallback((input: string) => {
        const hex = toHexPubkey(input);
        if (!hex) {
            setError('Enter an npub1… code or a 64-character hex pubkey.');
            return;
        }
        setError(null);
        setPeer(hex);
        setDrawerOpen(true);
    }, []);

    const send = useCallback(
        async (text: string) => {
            if (!secretKey || !peer) return;
            await sendChatMessage({ text, secretKeyHex: secretKey, peerPubkey: peer });
            // Re-read rather than trusting local state: the self-addressed wrap is
            // the only proof the relays actually accepted the message.
            await reload(secretKey);
        },
        [peer, reload, secretKey],
    );

    const threads = useMemo(() => groupByPeer(messages), [messages]);
    const threadMessages = useMemo(() => (peer ? (threads.get(peer) ?? []) : []), [peer, threads]);

    return (
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
            <section className="panel p-4">
                <div className="flex items-center justify-between gap-3">
                    <h1 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                        <MessageSquare className="size-4 text-axi-cyan" aria-hidden />
                        encrypted barter inbox
                    </h1>
                    <button
                        type="button"
                        onClick={() => secretKey && void reload(secretKey)}
                        disabled={loading}
                        className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-cyan hover:text-axi-cyan disabled:opacity-50"
                    >
                        <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden />
                        refresh
                    </button>
                </div>

                <p className="mt-2 text-[11px] text-axi-muted">
                    your inbox key{' '}
                    <span className="font-mono text-axi-text">
                        {selfPubkey ? shortHex(toNpub(selfPubkey), 20, 8) : '—'}
                    </span>
                </p>

                <form
                    className="mt-3 flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        openThread(peerInput);
                    }}
                >
                    <input
                        value={peerInput}
                        onChange={(event) => setPeerInput(event.target.value)}
                        placeholder="npub1… or hex pubkey of the counterparty"
                        className="min-w-[16rem] flex-1 rounded border border-axi-line bg-axi-void px-3 py-2 text-xs text-axi-text outline-none placeholder:text-axi-muted focus:border-axi-cyan"
                    />
                    <button
                        type="submit"
                        className="inline-flex items-center gap-1.5 rounded border border-axi-cyan/40 bg-axi-cyan/10 px-3 py-2 text-xs text-axi-cyan transition-colors hover:bg-axi-cyan/20"
                    >
                        <Plus className="size-3.5" aria-hidden />
                        new thread
                    </button>
                </form>

                {error ? <p className="mt-2 text-[11px] text-axi-rose">{error}</p> : null}
            </section>

            <section className="mt-4 space-y-2">
                {loading && messages.length === 0 ? (
                    <p className="inline-flex items-center gap-2 text-xs text-axi-muted">
                        <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                        unwrapping gift wraps…
                    </p>
                ) : threads.size === 0 ? (
                    <div className="panel p-6 text-center">
                        <p className="prompt-line text-xs text-axi-muted">
                            inbox empty — relays only ever see kind 1059 wrappers
                        </p>
                    </div>
                ) : (
                    [...threads.entries()].map(([threadPeer, thread]) => {
                        const last = thread[thread.length - 1];
                        return (
                            <button
                                key={threadPeer}
                                type="button"
                                onClick={() => {
                                    setPeer(threadPeer);
                                    setDrawerOpen(true);
                                }}
                                className="panel flex w-full items-center justify-between gap-3 p-3 text-left transition-colors hover:border-axi-cyan/40"
                            >
                                <span className="min-w-0">
                                    <span className="block font-mono text-xs text-axi-text">
                                        {shortHex(toNpub(threadPeer), 14, 6)}
                                    </span>
                                    <span className="mt-1 block truncate text-[11px] text-axi-muted">
                                        {last.mine ? 'you: ' : ''}
                                        {last.text}
                                    </span>
                                </span>
                                <span className="shrink-0 text-[10px] text-axi-muted">
                                    {clockTime(last.createdAt)} · {thread.length}
                                </span>
                            </button>
                        );
                    })
                )}
            </section>

            <ChatDrawer
                open={drawerOpen}
                peer={peer}
                messages={threadMessages}
                onSend={send}
                onClose={() => setDrawerOpen(false)}
                disabled={!secretKey}
            />
        </main>
    );
}
