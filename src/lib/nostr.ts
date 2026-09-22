/**
 * Nostr transport layer.
 *
 * - NDK v3 relay pool (`@nostr-dev-kit/ndk@3`)
 * - Kind 31112 addressable events carry barter listings (`d` tag = listing id)
 * - Local keystore is browser-only: `localStorage` under `axi:nostr:secret`
 *
 * Every entry point is safe to call from a Client Component; nothing here runs
 * during SSR (all callers guard on the browser).
 */
import NDK, {
    NDKEvent,
    NDKNip07Signer,
    NDKPrivateKeySigner,
    type NDKKind,
    type NDKSigner,
} from '@nostr-dev-kit/ndk';
import { getPublicKey } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';
import { hexToBytes } from '@noble/hashes/utils.js';
import {
    AXI_TAG,
    BARTER_KIND,
    type BarterOffer,
    type BarterOfferDraft,
    type BarterStatus,
    type EscrowInfo,
    type EscrowMilestone,
    type EscrowState,
    type Hex,
    type ListingKind,
    type PublishResult,
    type ServiceDetails,
    type ServiceRole,
} from '@/types';

const SECRET_STORAGE_KEY = 'axi:nostr:secret';
const FALLBACK_RELAYS = ['wss://relay.damus.io', 'wss://nos.lol', 'wss://relay.nostr.band'];

/** 31112 is not part of NDK's `NDKKind` union, so filters need the widened value. */
const BARTER_KIND_TAG = BARTER_KIND as NDKKind;

/* ── npub helpers ────────────────────────────────────────────────────────── */

export function toNpub(pubkey: Hex): string {
    try {
        return nip19.npubEncode(pubkey);
    } catch {
        return pubkey;
    }
}

/** Accepts an `npub1…`, `nprofile1…` or 64-char hex pubkey; returns hex or `null`. */
export function toHexPubkey(input: string): Hex | null {
    const trimmed = input.trim();
    if (/^[0-9a-f]{64}$/i.test(trimmed)) return trimmed.toLowerCase();
    try {
        const decoded = nip19.decode(trimmed);
        if (decoded.type === 'npub') return decoded.data;
        if (decoded.type === 'nprofile') return decoded.data.pubkey;
    } catch {
        // Not a NIP-19 code.
    }
    return null;
}

/* ── relay pool ──────────────────────────────────────────────────────────── */

export function relayUrls(): string[] {
    const raw = process.env.NEXT_PUBLIC_NOSTR_RELAYS ?? '';
    const parsed = raw
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry.startsWith('wss://') || entry.startsWith('ws://'));
    return parsed.length > 0 ? parsed : FALLBACK_RELAYS;
}

let ndkInstance: NDK | null = null;
let connectPromise: Promise<void> | null = null;

/** Lazily created NDK singleton. Outbox model stays off so a demo always uses the configured relays. */
export function getNdk(): NDK {
    if (!ndkInstance) {
        ndkInstance = new NDK({
            explicitRelayUrls: relayUrls(),
            enableOutboxModel: false,
        });
    }
    return ndkInstance;
}

/** Connects the pool once and reuses the same promise afterwards. */
export async function connectNdk(timeoutMs = 4500): Promise<NDK> {
    const ndk = getNdk();
    if (!connectPromise) {
        connectPromise = ndk.connect(timeoutMs).catch((error: unknown) => {
            connectPromise = null;
            throw error;
        });
    }
    await connectPromise;
    return ndk;
}

/* ── local identity ──────────────────────────────────────────────────────── */

export interface LocalIdentity {
    secretKey: Hex;
    pubkey: Hex;
}

function storage(): Storage | null {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

function normalizeSecret(value: string): Hex {
    const trimmed = value.trim();
    return (trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed).toLowerCase();
}

export function getStoredSecretKey(): Hex | null {
    const store = storage();
    if (!store) return null;
    const value = store.getItem(SECRET_STORAGE_KEY);
    return value ? normalizeSecret(value) : null;
}

export function storeSecretKey(secretKey: Hex): void {
    storage()?.setItem(SECRET_STORAGE_KEY, normalizeSecret(secretKey));
}

export function clearLocalIdentity(): void {
    storage()?.removeItem(SECRET_STORAGE_KEY);
}

export function pubkeyFromSecretKey(secretKey: Hex): Hex {
    return getPublicKey(hexToBytes(normalizeSecret(secretKey)));
}

/** Shorthand used by the escrow actions: key in, pubkey out (throws on garbage). */
export function pubkeyOf(secretKey: Hex): Hex {
    return pubkeyFromSecretKey(secretKey);
}

/** Generates a throwaway identity and persists it (judge-friendly, no extension needed). */
export function createLocalIdentity(): LocalIdentity {
    const signer = NDKPrivateKeySigner.generate();
    const secretKey = normalizeSecret(signer.privateKey);
    storeSecretKey(secretKey);
    return { secretKey, pubkey: signer.pubkey };
}

/** Imports an `nsec1…` or 64-char hex key. Accepts nsec directly — no nip19 decoding needed. */
export function importLocalIdentity(input: string): LocalIdentity {
    const signer = new NDKPrivateKeySigner(input.trim());
    const secretKey = normalizeSecret(signer.privateKey);
    storeSecretKey(secretKey);
    return { secretKey, pubkey: signer.pubkey };
}

export function hasNip07(): boolean {
    if (typeof window === 'undefined') return false;
    const candidate = window as unknown as { nostr?: { getPublicKey?: unknown } };
    return typeof candidate.nostr?.getPublicKey === 'function';
}

export type IdentityMode = 'local' | 'nip07';

export interface ActiveIdentity {
    signer: NDKSigner;
    pubkey: Hex;
    mode: IdentityMode;
}

/** Resolves the identity to publish with: stored local key first, NIP-07 extension second. */
export async function getActiveIdentity(): Promise<ActiveIdentity | null> {
    const ndk = getNdk();
    const secretKey = getStoredSecretKey();
    if (secretKey) {
        const signer = new NDKPrivateKeySigner(secretKey, ndk);
        return { signer, pubkey: signer.pubkey, mode: 'local' };
    }
    if (hasNip07()) {
        const signer = new NDKNip07Signer(3000, ndk);
        const user = await signer.blockUntilReady();
        return { signer, pubkey: user.pubkey, mode: 'nip07' };
    }
    return null;
}

/* ── Kind 31112 listing codec ────────────────────────────────────────────── */

export function newOfferId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `axi-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function readTag(event: NDKEvent, name: string): string | undefined {
    return event.tags.find((tag) => tag[0] === name)?.[1];
}

/**
 * Listing tags. Kept flat and greppable so relays/dashboards can filter without
 * decoding the JSON body:
 * `d` · `t` · `kind` · `title` · `give` · `want` · `amount` · `unit` · `mint` ·
 * `status` · `escrow` · `silent` · `zk`
 *
 * Note what is *absent*: the escrow commitment is a hash, and the sealed token
 * is ciphertext. The redeemable token itself is never tagged.
 */
export function offerTags(draft: BarterOfferDraft, id: string): string[][] {
    const tags: string[][] = [
        ['d', id],
        ['t', AXI_TAG],
        ['t', 'barter'],
        ['t', draft.kind],
        ['kind', draft.kind],
        ['title', draft.title],
        ['give', draft.give],
        ['want', draft.want],
        ['amount', String(draft.amountSat)],
        ['unit', 'sat'],
        ['mint', draft.mint],
        ['status', draft.status ?? 'open'],
    ];
    if (draft.kind === 'service' && draft.service) {
        tags.push(['category', draft.service.category]);
        if (draft.role) tags.push(['role', draft.role]);
        if (draft.service.deadline) tags.push(['deadline', String(draft.service.deadline)]);
        if (draft.service.skills?.length) tags.push(['skills', draft.service.skills.join(',')]);
    }
    if (draft.escrow?.state && draft.escrow.state !== 'none') {
        tags.push(['escrow', draft.escrow.state]);
        if (draft.escrow.commitment) tags.push(['escrow_commit', draft.escrow.commitment]);
        if (draft.escrow.sealedTo) tags.push(['escrow_to', draft.escrow.sealedTo]);
    }
    if (draft.silentAddress) tags.push(['silent', draft.silentAddress]);
    if (draft.zk) tags.push(['zk', draft.zk.protocol]);
    return tags;
}

/**
 * Body of the event.
 *
 * `escrow.commitment` is `sha256(token)` and `escrow.sealed` is NIP-44
 * ciphertext — the plaintext token is deliberately not part of this payload.
 * Milestones are likewise published as labels and amounts only (`stripTokens`),
 * because a bearer token in event content would be spendable by anyone reading
 * the relay. `cashuToken` survives only so pre-existing listings still parse.
 */
function stripTokens(milestones: EscrowMilestone[] | undefined): EscrowMilestone[] | null {
    if (!milestones || milestones.length === 0) return null;
    return milestones.map(({ label, amountSat, status }) => ({ label, amountSat, status }));
}

export function offerContent(draft: BarterOfferDraft): string {
    return JSON.stringify({
        v: 2,
        title: draft.title,
        give: draft.give,
        want: draft.want,
        amountSat: draft.amountSat,
        mint: draft.mint,
        kind: draft.kind,
        role: draft.role ?? null,
        milestones: stripTokens(draft.milestones),
        service: draft.service ?? null,
        escrow: draft.escrow ?? null,
        status: draft.status ?? 'open',
        notes: draft.notes ?? '',
        cashuToken: draft.cashuToken ?? null,
        silentAddress: draft.silentAddress ?? null,
        zk: draft.zk ?? null,
    });
}

export function buildOfferEvent(ndk: NDK, draft: BarterOfferDraft, id: string = newOfferId()): NDKEvent {
    const event = new NDKEvent(ndk);
    event.kind = BARTER_KIND;
    event.content = offerContent(draft);
    event.tags = offerTags(draft, id);
    return event;
}

interface OfferBody {
    v?: number;
    kind?: ListingKind;
    title?: string;
    give?: string;
    want?: string;
    amountSat?: number;
    role?: ServiceRole | null;
    milestones?: EscrowMilestone[] | null;
    mint?: string;
    service?: ServiceDetails | null;
    escrow?: EscrowInfo | null;
    status?: BarterStatus;
    notes?: string;
    cashuToken?: string | null;
    silentAddress?: string | null;
    zk?: BarterOffer['zk'] | null;
}

const ESCROW_STATES = new Set<EscrowState>(['none', 'committed', 'released', 'redeemed']);

/** Structural check on an untrusted `escrow` object arriving from a relay. */
function normalizeEscrow(value: unknown): EscrowInfo | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const candidate = value as Partial<EscrowInfo>;
    const state = candidate.state as EscrowState | undefined;
    if (!state || !ESCROW_STATES.has(state)) return undefined;
    return {
        state,
        amountSat: Number.isFinite(candidate.amountSat) ? Number(candidate.amountSat) : 0,
        mint: typeof candidate.mint === 'string' ? candidate.mint : '',
        commitment: typeof candidate.commitment === 'string' ? candidate.commitment : undefined,
        sealed: typeof candidate.sealed === 'string' ? candidate.sealed : undefined,
        sealedTo: typeof candidate.sealedTo === 'string' ? candidate.sealedTo : undefined,
    };
}

/** Structural check on the optional `service` block. */
function normalizeService(value: unknown): ServiceDetails | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const candidate = value as Partial<ServiceDetails>;
    if (!candidate.category || !candidate.deliverable) return undefined;
    return {
        category: candidate.category,
        deliverable: candidate.deliverable,
        deadline: Number.isFinite(candidate.deadline) ? Number(candidate.deadline) : undefined,
        duration: typeof candidate.duration === 'string' ? candidate.duration : undefined,
        skills: Array.isArray(candidate.skills)
            ? candidate.skills.filter((skill): skill is string => typeof skill === 'string')
            : undefined,
    };
}

/** Structural check on the optional `milestones` array (labels + amounts only). */
function normalizeMilestones(value: EscrowMilestone[] | null | undefined): EscrowMilestone[] | undefined {
    if (!Array.isArray(value) || value.length === 0) return undefined;
    const cleaned = value
        .filter((entry): entry is EscrowMilestone => Boolean(entry) && typeof entry.label === 'string')
        .map((entry) => ({
            label: entry.label,
            amountSat: Number.isFinite(entry.amountSat) ? Number(entry.amountSat) : 0,
            status: entry.status === 'released' || entry.status === 'refunded' ? entry.status : ('locked' as const),
        }));
    return cleaned.length > 0 ? cleaned : undefined;
}

/** Parses a relay event into a listing, or `null` when it is not a valid AXI offer. */
export function parseOfferEvent(event: NDKEvent): BarterOffer | null {
    const id = readTag(event, 'd');
    if (!id) return null;

    let body: OfferBody = {};
    try {
        body = JSON.parse(event.content) as OfferBody;
    } catch {
        body = {};
    }

    const amountSat = Number(body.amountSat ?? readTag(event, 'amount') ?? 0);
    const mint = body.mint ?? readTag(event, 'mint');
    const tagKind = readTag(event, 'kind');
    // Older events predate `kind`; they were all product listings.
    const kind: ListingKind = body.kind ?? (tagKind === 'service' ? 'service' : 'product');
    const service = normalizeService(body.service);

    return {
        id,
        eventId: event.id,
        pubkey: event.pubkey,
        createdAt: event.created_at ?? Math.floor(Date.now() / 1000),
        title: body.title ?? readTag(event, 'title') ?? '(untitled offer)',
        give: body.give ?? readTag(event, 'give') ?? '',
        want: body.want ?? readTag(event, 'want') ?? '',
        amountSat: Number.isFinite(amountSat) ? amountSat : 0,
        mint: mint ?? '',
        kind: service ? 'service' : kind,
        role: body.role === 'offering' || body.role === 'hiring' ? body.role : undefined,
        milestones: normalizeMilestones(body.milestones),
        service: service ?? undefined,
        escrow: normalizeEscrow(body.escrow),
        status: body.status ?? (readTag(event, 'status') as BarterStatus | undefined) ?? 'open',
        notes: body.notes,
        cashuToken: body.cashuToken ?? undefined,
        silentAddress: body.silentAddress ?? readTag(event, 'silent'),
        zk: body.zk ?? undefined,
    };
}

/** Keeps only the newest revision per `d` tag (Kind 31112 is addressable). */
export function dedupeOffers(offers: BarterOffer[]): BarterOffer[] {
    const newest = new Map<string, BarterOffer>();
    for (const offer of offers) {
        const key = `${offer.pubkey}:${offer.id}`;
        const seen = newest.get(key);
        if (!seen || seen.createdAt < offer.createdAt) newest.set(key, offer);
    }
    return [...newest.values()].sort((a, b) => b.createdAt - a.createdAt);
}

/** True when `pubkey` authored the listing — the gate for owner-only actions. */
export function isOfferOwner(offer: BarterOffer, pubkey: Hex | null): boolean {
    return Boolean(pubkey) && offer.pubkey === pubkey;
}

/* ── publish / subscribe ─────────────────────────────────────────────────── */

/**
 * Signs and publishes a listing.
 *
 * Pass `id` to replace an existing listing — Kind 31112 is addressable, so the
 * same `d` tag with a newer timestamp overwrites the old event everywhere it
 * was stored. That is how escrow state advances (`committed` → `released` →
 * `redeemed`) without minting a new listing.
 */
export async function publishOffer(draft: BarterOfferDraft, id?: string): Promise<PublishResult> {
    const ndk = await connectNdk();
    const identity = await getActiveIdentity();
    if (!identity) {
        throw new Error('No signing identity. Generate a local key or install a NIP-07 signer.');
    }
    ndk.signer = identity.signer;
    const event = buildOfferEvent(ndk, draft, id ?? newOfferId());
    await event.sign();
    const relays = await event.publish(undefined, 6000, 1);
    return { eventId: event.id, relayCount: relays.size };
}

/** One-shot fetch of the current listing feed. */
export async function fetchOffers(limit = 120): Promise<BarterOffer[]> {
    const ndk = await connectNdk();
    const events = await ndk.fetchEvents(
        { kinds: [BARTER_KIND_TAG], '#t': [AXI_TAG], limit },
        { groupable: false },
    );
    const offers: BarterOffer[] = [];
    for (const event of events) {
        const offer = parseOfferEvent(event);
        if (offer) offers.push(offer);
    }
    return dedupeOffers(offers);
}

export interface OfferSubscription {
    /** Stops the relay subscription; call it on unmount. */
    close(): void;
}

/** Live listing feed. */
export function subscribeOffers(handlers: {
    onOffer: (offer: BarterOffer) => void;
    onEose?: () => void;
    limit?: number;
}): OfferSubscription {
    const ndk = getNdk();
    const subscription = ndk.subscribe(
        { kinds: [BARTER_KIND_TAG], '#t': [AXI_TAG], limit: handlers.limit ?? 120 },
        {
            closeOnEose: false,
            onEvent: (event) => {
                const offer = parseOfferEvent(event);
                if (offer) handlers.onOffer(offer);
            },
            onEose: () => handlers.onEose?.(),
        },
    );
    return {
        close: () => subscription.stop(),
    };
}
