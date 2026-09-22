/**
 * Private barter inbox — NIP-44 v2 encryption inside NIP-59 gift wraps.
 *
 * Flow per message:
 *   rumor (kind 14, unsigned)
 *     → seal (kind 13, signed with the real key, NIP-44 to the recipient)
 *       → gift wrap (kind 1059, signed with a throwaway key, timestamp fuzzed)
 *
 * The sender also wraps a copy to itself so the conversation history survives a
 * reload. Relay traffic goes through `nostr-tools`' `SimplePool` rather than NDK,
 * because gift wraps must keep the throwaway signature that NIP-59 produced.
 */
import { SimplePool } from 'nostr-tools';
import type { Event } from 'nostr-tools/core';
import * as nip44 from 'nostr-tools/nip44';
import * as nip59 from 'nostr-tools/nip59';
import { getPublicKey } from 'nostr-tools/pure';
import { hexToBytes } from '@noble/hashes/utils.js';
import { DM_RUMOR_KIND, GIFT_WRAP_KIND, type ChatMessage, type Hex } from '@/types';
import { relayUrls } from './nostr';

/* ── NIP-44 primitives ───────────────────────────────────────────────────── */

/** `getConversationKey(privkeyA, pubkeyB)` — symmetric shared secret for a DM pair. */
export function conversationKey(secretKeyHex: Hex, peerPubkey: Hex): Uint8Array {
    return nip44.v2.utils.getConversationKey(hexToBytes(secretKeyHex), peerPubkey);
}

export function encryptMessage(text: string, secretKeyHex: Hex, peerPubkey: Hex): string {
    return nip44.v2.encrypt(text, conversationKey(secretKeyHex, peerPubkey));
}

export function decryptMessage(payload: string, secretKeyHex: Hex, peerPubkey: Hex): string {
    return nip44.v2.decrypt(payload, conversationKey(secretKeyHex, peerPubkey));
}

export function pubkeyOf(secretKeyHex: Hex): Hex {
    return getPublicKey(hexToBytes(secretKeyHex));
}

/* ── sending ─────────────────────────────────────────────────────────────── */

export interface SendResult {
    /** Gift wrap ids accepted by at least one relay. */
    eventIds: string[];
    relays: string[];
}

/** Wraps and publishes a DM (plus a self-addressed copy). */
export async function sendChatMessage(params: {
    text: string;
    secretKeyHex: Hex;
    peerPubkey: Hex;
    relays?: string[];
}): Promise<SendResult> {
    const { text, secretKeyHex, peerPubkey } = params;
    const relays = params.relays ?? relayUrls();
    const secretKey = hexToBytes(secretKeyHex);
    const selfPubkey = getPublicKey(secretKey);

    const rumor = {
        kind: DM_RUMOR_KIND,
        created_at: Math.floor(Date.now() / 1000),
        tags: [['p', peerPubkey]],
        content: text,
    };

    const wrapped = [
        nip59.wrapEvent(rumor, secretKey, peerPubkey),
        ...(selfPubkey === peerPubkey ? [] : [nip59.wrapEvent(rumor, secretKey, selfPubkey)]),
    ];

    const pool = new SimplePool();
    try {
        const attempts = wrapped.flatMap((event) => pool.publish(relays, event));
        const settled = await Promise.allSettled(attempts);
        const eventIds = [
            ...new Set(
                settled
                    .filter((result): result is PromiseFulfilledResult<string> => result.status === 'fulfilled')
                    .map((result) => result.value),
            ),
        ];
        if (eventIds.length === 0 && settled.length > 0) {
            throw new Error('No relay accepted the gift wrap.');
        }
        return { eventIds, relays };
    } finally {
        pool.destroy();
    }
}

/* ── receiving ───────────────────────────────────────────────────────────── */

/** Unwraps a kind 1059 gift wrap into a readable message. */
export function unwrapGiftWrap(wrap: Event, secretKeyHex: Hex, selfPubkey: Hex): ChatMessage | null {
    const rumor = nip59.unwrapEvent(wrap, hexToBytes(secretKeyHex));
    const peerTag = rumor.tags.find((tag) => tag[0] === 'p')?.[1];
    const mine = rumor.pubkey === selfPubkey;
    return {
        id: rumor.id,
        from: rumor.pubkey,
        to: mine ? (peerTag ?? selfPubkey) : selfPubkey,
        createdAt: rumor.created_at,
        text: rumor.content,
        mine,
    };
}

export interface ChatSubscription {
    close(): void;
}

/**
 * Live inbox: subscribes to gift wraps addressed to us and emits each readable
 * message exactly once. Wraps for other keys are skipped silently.
 */
export function subscribeChatMessages(params: {
    secretKeyHex: Hex;
    relays?: string[];
    onMessage: (message: ChatMessage) => void;
    onEose?: () => void;
    since?: number;
}): ChatSubscription {
    const relays = params.relays ?? relayUrls();
    const selfPubkey = pubkeyOf(params.secretKeyHex);
    const pool = new SimplePool();
    const seen = new Set<string>();

    const closer = pool.subscribeMany(
        relays,
        {
            kinds: [GIFT_WRAP_KIND],
            '#p': [selfPubkey],
            ...(params.since ? { since: params.since } : {}),
        },
        {
            onevent: (event: Event) => {
                try {
                    const message = unwrapGiftWrap(event, params.secretKeyHex, selfPubkey);
                    if (!message || seen.has(message.id)) return;
                    seen.add(message.id);
                    params.onMessage(message);
                } catch {
                    // Wrap we cannot decrypt (foreign key or corrupted payload).
                }
            },
            oneose: () => params.onEose?.(),
        },
    );

    return {
        close: () => {
            closer.close();
            pool.destroy();
        },
    };
}

/** One-shot inbox read. */
export async function fetchChatMessages(params: {
    secretKeyHex: Hex;
    relays?: string[];
    limit?: number;
}): Promise<ChatMessage[]> {
    const relays = params.relays ?? relayUrls();
    const selfPubkey = pubkeyOf(params.secretKeyHex);
    const pool = new SimplePool();
    try {
        const events = await pool.querySync(
            relays,
            { kinds: [GIFT_WRAP_KIND], '#p': [selfPubkey], limit: params.limit ?? 100 },
            { maxWait: 6000 },
        );
        const messages: ChatMessage[] = [];
        for (const event of events) {
            try {
                const message = unwrapGiftWrap(event, params.secretKeyHex, selfPubkey);
                if (message) messages.push(message);
            } catch {
                // Not addressed to this key.
            }
        }
        return dedupeMessages(messages);
    } finally {
        pool.destroy();
    }
}

/** Collapses duplicates and orders oldest → newest. */
export function dedupeMessages(messages: ChatMessage[]): ChatMessage[] {
    const byId = new Map<string, ChatMessage>();
    for (const message of messages) byId.set(message.id, message);
    return [...byId.values()].sort((a, b) => a.createdAt - b.createdAt);
}

/** Groups messages by counterparty for the inbox UI. */
export function groupByPeer(messages: ChatMessage[]): Map<Hex, ChatMessage[]> {
    const threads = new Map<Hex, ChatMessage[]>();
    for (const message of messages) {
        const peer = message.mine ? message.to : message.from;
        const thread = threads.get(peer);
        if (thread) thread.push(message);
        else threads.set(peer, [message]);
    }
    return threads;
}
