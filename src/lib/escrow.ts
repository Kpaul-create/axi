/**
 * Milestone escrow for services.
 *
 * Cashu tokens are bearer instruments: whoever holds the token holds the sats.
 * That is exactly the property escrow needs, so a "contract" here is nothing
 * more than a set of tokens the client locks up front, one per milestone:
 *
 *   fund     client splits their balance into N tokens (one per milestone)
 *   release  client hands milestone i's token to the freelancer
 *   redeem   freelancer calls `redeemToken()` and the sats are theirs
 *   refund   client keeps milestone i's token - nothing ever left their wallet
 *
 * There is no server and no custodian: an unfunded milestone simply never
 * leaves the client's browser, which is the strongest refund guarantee there is.
 * Contracts live in `localStorage` under `axi:escrow:contracts`.
 *
 * A *listing* that advertises escrow publishes only `commitEscrow()`'s
 * sha256 commitment - never the token - so relays cannot be used to race the
 * mint. The token itself moves out of band (chat, or the sealed `escrow.sealed`
 * field) once both sides agree.
 */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import * as nip44 from 'nostr-tools/nip44';
import { conversationKey } from '@/lib/chat';
import { createEscrowToken, redeemToken, validateToken } from '@/lib/cashu';
import type {
    CashuValidation,
    EscrowContract,
    EscrowInfo,
    EscrowMilestone,
    EscrowPhase,
    Hex,
    ServiceRole,
} from '@/types';

const STORAGE_KEY = 'axi:escrow:contracts';

/* ── store ──────────────────────────────────────────────────────────────── */

function storage(): Storage | null {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

export function loadContracts(): EscrowContract[] {
    const store = storage();
    if (!store) return [];
    try {
        const parsed = JSON.parse(store.getItem(STORAGE_KEY) ?? '[]') as EscrowContract[];
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((contract) => typeof contract?.id === 'string' && Array.isArray(contract.milestones));
    } catch {
        return [];
    }
}

export function saveContracts(contracts: EscrowContract[]): void {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(contracts));
}

export function upsertContract(contract: EscrowContract): EscrowContract[] {
    const next = [...loadContracts().filter((entry) => entry.id !== contract.id), contract];
    next.sort((a, b) => b.updatedAt - a.updatedAt);
    saveContracts(next);
    return next;
}

export function removeContract(id: string): EscrowContract[] {
    const next = loadContracts().filter((contract) => contract.id !== id);
    saveContracts(next);
    return next;
}

export function newContractId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `esc-${crypto.randomUUID()}`;
    }
    return `esc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ── maths ──────────────────────────────────────────────────────────────── */

export interface ContractTotals {
    /** Sats locked across every milestone. */
    lockedSat: number;
    releasedSat: number;
    refundedSat: number;
    /** Still held by the client, waiting on work. */
    heldSat: number;
    releasedCount: number;
    total: number;
}

export function contractTotals(contract: EscrowContract): ContractTotals {
    const totals = { lockedSat: 0, releasedSat: 0, refundedSat: 0, heldSat: 0, releasedCount: 0, total: contract.milestones.length };
    for (const milestone of contract.milestones) {
        totals.lockedSat += milestone.amountSat;
        if (milestone.status === 'released') {
            totals.releasedSat += milestone.amountSat;
            totals.releasedCount += 1;
        } else if (milestone.status === 'refunded') {
            totals.refundedSat += milestone.amountSat;
        } else {
            totals.heldSat += milestone.amountSat;
        }
    }
    return totals;
}

/** Derives the phase from the milestones themselves - the source of truth. */
export function phaseOf(contract: Pick<EscrowContract, 'milestones' | 'phase'>): EscrowPhase {
    if (contract.phase === 'disputed') return 'disputed';
    if (contract.milestones.length === 0) return 'draft';
    const released = contract.milestones.filter((milestone) => milestone.status === 'released').length;
    const refunded = contract.milestones.filter((milestone) => milestone.status === 'refunded').length;
    if (released === contract.milestones.length) return 'settled';
    if (refunded === contract.milestones.length) return 'refunded';
    if (released > 0) return 'active';
    return contract.phase === 'draft' ? 'draft' : 'funded';
}

export const PHASE_LABEL: Record<EscrowPhase, string> = {
    draft: 'draft',
    funded: 'locked',
    active: 'in progress',
    settled: 'settled',
    refunded: 'refunded',
    disputed: 'disputed',
};

/* ── lifecycle ──────────────────────────────────────────────────────────── */

export interface FundContractInput {
    title: string;
    /** npub or hex pubkey of the freelancer / client on the other side. */
    counterparty: string;
    role?: ServiceRole;
    milestones: Array<{ label: string; amountSat: number }>;
    notes?: string;
}

/** Persists a contract whose bearer tokens were already split from the balance. */
export function contractFromTokens(
    input: Omit<FundContractInput, 'milestones'> & {
        milestones: Array<{ label: string; amountSat: number; token: string }>;
    },
): EscrowContract {
    const now = Math.floor(Date.now() / 1000);
    const contract: EscrowContract = {
        id: newContractId(),
        title: input.title.trim() || 'untitled contract',
        counterparty: input.counterparty.trim(),
        role: input.role ?? 'hiring',
        phase: input.milestones.length > 0 ? 'funded' : 'draft',
        milestones: input.milestones.map((milestone, index) => ({
            label: milestone.label || `milestone ${index + 1}`,
            amountSat: Math.floor(milestone.amountSat),
            status: 'locked' as const,
            token: milestone.token,
        })),
        createdAt: now,
        updatedAt: now,
        notes: input.notes?.trim() || undefined,
    };
    upsertContract(contract);
    return contract;
}

/**
 * Splits the local balance into one bearer token per milestone and stores the
 * contract. Throws when the balance is short - `createEscrowToken` checks that
 * on every milestone, so a contract is all-funded or it does not exist.
 */
export async function fundContract(input: FundContractInput): Promise<EscrowContract> {
    const funded: Array<{ label: string; amountSat: number; token: string }> = [];

    for (const [index, milestone] of input.milestones.entries()) {
        const amountSat = Math.floor(milestone.amountSat);
        if (!Number.isFinite(amountSat) || amountSat <= 0) {
            throw new Error(`Milestone ${index + 1} needs a positive amount in sats.`);
        }
        const { token } = await createEscrowToken(amountSat, `AXI escrow · ${input.title} · ${milestone.label}`);
        funded.push({ label: milestone.label, amountSat, token });
    }

    return contractFromTokens({ ...input, milestones: funded });
}

/**
 * Hands milestone `index` to the counterparty by returning its token.
 *
 * The caller is expected to paste it into the encrypted chat (or anywhere else
 * they already trust). The token is kept in the contract so the client can see
 * what went out; the freelancer redeems it with `redeemToken`.
 */
export function releaseMilestone(contract: EscrowContract, index: number): { contract: EscrowContract; token: string } {
    const milestone = contract.milestones[index];
    if (!milestone) throw new Error('No such milestone.');
    if (milestone.status === 'released') throw new Error('That milestone is already released.');
    if (!milestone.token) throw new Error('That milestone was never funded.');

    const next: EscrowContract = {
        ...contract,
        phase: 'active',
        updatedAt: Math.floor(Date.now() / 1000),
        milestones: contract.milestones.map((entry, position) =>
            position === index ? { ...entry, status: 'released' as const } : entry,
        ),
    };
    next.phase = phaseOf(next);
    upsertContract(next);
    return { contract: next, token: milestone.token };
}

/** Puts a milestone back in the client's column - the token never left. */
export function refundMilestone(contract: EscrowContract, index: number): EscrowContract {
    const milestone = contract.milestones[index];
    if (!milestone) throw new Error('No such milestone.');
    if (milestone.status === 'released') throw new Error('Released milestones cannot be refunded - the freelancer holds them.');

    const next: EscrowContract = {
        ...contract,
        updatedAt: Math.floor(Date.now() / 1000),
        milestones: contract.milestones.map((entry, position) =>
            position === index ? { ...entry, status: 'refunded' as const } : entry,
        ),
    };
    next.phase = phaseOf(next);
    upsertContract(next);
    return next;
}

/** Flags a contract as disputed so it stops looking releasable in the UI. */
export function disputeContract(contract: EscrowContract): EscrowContract {
    const next: EscrowContract = { ...contract, phase: 'disputed', updatedAt: Math.floor(Date.now() / 1000) };
    upsertContract(next);
    return next;
}

/* ── listing helpers (marketplace side) ─────────────────────────────────── */

/** Every escrow token a listing carries, milestones first. */
export function listingTokens(offer: { cashuToken?: string; milestones?: EscrowMilestone[] }): string[] {
    const fromMilestones = (offer.milestones ?? [])
        .map((milestone) => milestone.token)
        .filter((token): token is string => Boolean(token));
    if (fromMilestones.length > 0) return fromMilestones;
    return offer.cashuToken ? [offer.cashuToken] : [];
}

/** True when the listing actually locks value rather than just promising it. */
export function isEscrowed(offer: { cashuToken?: string; milestones?: EscrowMilestone[] }): boolean {
    return listingTokens(offer).length > 0;
}

/** Sats behind a listing's escrow (sum of milestones, or the single token). */
export function listingEscrowSat(offer: { amountSat: number; milestones?: EscrowMilestone[] }): number {
    const milestones = offer.milestones ?? [];
    if (milestones.length === 0) return offer.amountSat;
    return milestones.reduce((total, milestone) => total + milestone.amountSat, 0);
}

/* ── verification gate ──────────────────────────────────────────────────── */

/** Asks the mint whether every token in a set is still unspent. */
export async function validateTokens(tokens: string[]): Promise<CashuValidation[]> {
    const results: CashuValidation[] = [];
    for (const token of tokens) results.push(await validateToken(token));
    return results;
}

/** Convenience for the composer: all tokens valid, or the first failure's reason. */
export async function allTokensValid(tokens: string[]): Promise<{ ok: boolean; results: CashuValidation[] }> {
    const results = await validateTokens(tokens);
    const failure = results.find((result) => !result.valid);
    return { ok: !failure && results.length > 0, results };
}

/* ── commit-reveal: what actually gets published ────────────────────────── */

/**
 * `sha256(tokens.join("\n"))` as hex. For the single-token case this is plain
 * `sha256(token)`, which is what `EscrowInfo.commitment` documents.
 */
export function commitmentOf(tokens: string[]): string {
    return bytesToHex(sha256(utf8ToBytes(tokens.join('\n'))));
}

/** Recomputes a commitment over tokens you hold and compares the hex. */
export function verifyCommitment(tokens: string | string[], commitment: string | undefined): boolean {
    if (!commitment) return false;
    // A single string is the already-joined payload (`tokens.join("\n")`), so
    // both the one-token and the multi-milestone case hash the same bytes.
    const payload = Array.isArray(tokens) ? commitmentOf(tokens) : bytesToHex(sha256(utf8ToBytes(tokens)));
    if (payload.length !== commitment.length) return false;
    let diff = 0;
    for (let i = 0; i < payload.length; i += 1) diff |= payload.charCodeAt(i) ^ commitment.charCodeAt(i);
    return diff === 0;
}

/**
 * The publishable half of an escrow: amount, mint and a hash that pins a
 * specific set of tokens. No bearer value leaves the browser.
 */
export function commitEscrow(tokens: string[], amountSat: number, mint: string): EscrowInfo {
    if (tokens.length === 0) throw new Error('Nothing to commit - lock a token first.');
    return { state: 'committed', amountSat, mint, commitment: commitmentOf(tokens) };
}

/**
 * NIP-44 seals a token (or a newline-joined payload of them) to one
 * counterparty; relays only ever see ciphertext.
 */
export function sealToken(token: string, secretKeyHex: Hex, recipient: Hex): string {
    return nip44.v2.encrypt(token, conversationKey(secretKeyHex, recipient));
}

/** Counterparty side: opens the seal with the shared conversation key. */
export function openSealedToken(sealed: string, secretKeyHex: Hex, senderPubkey: Hex): string {
    return nip44.v2.decrypt(sealed, conversationKey(secretKeyHex, senderPubkey));
}

/* ── local token vault ──────────────────────────────────────────────────── */

const TOKEN_STORAGE_KEY = 'axi:escrow:tokens';

/**
 * Maps `escrow.commitment` -> the plaintext payload locked behind it, so the
 * listing that publishes a sha256 can still find its own token later when it
 * is time to release. Kept in localStorage: publishing it would defeat the
 * whole commit-reveal scheme.
 */
export function saveEscrowToken(commitment: string, payload: string): void {
    const store = storage();
    if (!store || !commitment) return;
    try {
        const vault = JSON.parse(store.getItem(TOKEN_STORAGE_KEY) ?? '{}') as Record<string, string>;
        vault[commitment] = payload;
        store.setItem(TOKEN_STORAGE_KEY, JSON.stringify(vault));
    } catch {
        store.setItem(TOKEN_STORAGE_KEY, JSON.stringify({ [commitment]: payload }));
    }
}

export function loadEscrowToken(commitment: string | undefined): string | null {
    if (!commitment) return null;
    const store = storage();
    if (!store) return null;
    try {
        const vault = JSON.parse(store.getItem(TOKEN_STORAGE_KEY) ?? '{}') as Record<string, string>;
        return vault[commitment] ?? null;
    } catch {
        return null;
    }
}

export function hasEscrowToken(commitment: string | undefined): boolean {
    return Boolean(loadEscrowToken(commitment));
}

export function clearEscrowToken(commitment: string | undefined): void {
    if (!commitment) return;
    const store = storage();
    if (!store) return;
    try {
        const vault = JSON.parse(store.getItem(TOKEN_STORAGE_KEY) ?? '{}') as Record<string, string>;
        delete vault[commitment];
        store.setItem(TOKEN_STORAGE_KEY, JSON.stringify(vault));
    } catch {
        store.removeItem(TOKEN_STORAGE_KEY);
    }
}

/**
 * Freelancer side of a released escrow: prove the tokens hash to the
 * commitment that was published *before* redeeming, then take custody.
 */
export async function redeemCommitted(tokens: string[], commitment?: string): Promise<number> {
    if (commitment && !verifyCommitment(tokens, commitment)) {
        throw new Error('Those tokens do not match the commitment published with this listing.');
    }
    let total = 0;
    for (const token of tokens) {
        const proofs = await redeemToken(token);
        total += proofs.length;
    }
    return total;
}
