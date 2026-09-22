/**
 * Cashu layer (`@cashu/cashu-ts@4`).
 *
 * v4 notes that shape this file:
 * - `Wallet` must `await loadMint()` before any mint operation runs.
 * - `Proof.amount` is an `Amount` value object; proofs persisted in
 *   `localStorage` are `ProofLike` (raw JSON) and get normalized on read.
 * - `wallet.checkProofsStates({ secret })` is the browser-side spend check.
 */
import {
    Amount,
    CheckStateEnum,
    Wallet,
    getDecodedToken,
    getEncodedToken,
    type Proof,
    type ProofLike,
    type Token,
} from '@cashu/cashu-ts';
import type {
    CashuBalance,
    CashuProof,
    CashuProofCheck,
    CashuValidation,
} from '@/types';

const PROOFS_STORAGE_KEY = 'axi:cashu:proofs';

/* ── config ──────────────────────────────────────────────────────────────── */

/** Mint used for the faucet and for listing escrow. */
export function mintUrl(): string {
    return process.env.NEXT_PUBLIC_CASHU_MINT ?? 'https://testnut.cashu.space';
}

export function mintUnit(): string {
    return process.env.NEXT_PUBLIC_CASHU_UNIT ?? 'sat';
}

/** Sats handed out per faucet click. */
export function faucetAmountSat(): number {
    const raw = Number(process.env.NEXT_PUBLIC_FAUCET_SAT ?? '1');
    return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ── wallet cache ────────────────────────────────────────────────────────── */

const wallets = new Map<string, Promise<Wallet>>();

/** Returns a mint-initialized wallet, creating (and caching) one per `url:unit`. */
export function getWalletFor(url: string = mintUrl(), unit: string = mintUnit()): Promise<Wallet> {
    const key = `${url}:${unit}`;
    let pending = wallets.get(key);
    if (!pending) {
        pending = (async () => {
            const wallet = new Wallet(url, { unit });
            await wallet.loadMint();
            return wallet;
        })().catch((error: unknown) => {
            wallets.delete(key);
            throw error;
        });
        wallets.set(key, pending);
    }
    return pending;
}

export function getWallet(): Promise<Wallet> {
    return getWalletFor();
}

/* ── local proof store ───────────────────────────────────────────────────── */

function storage(): Storage | null {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage;
    } catch {
        return null;
    }
}

/** Reads the proofs held locally (raw JSON — normalize with `Amount.from` when spending). */
export function loadProofs(): CashuProof[] {
    const store = storage();
    if (!store) return [];
    try {
        const parsed = JSON.parse(store.getItem(PROOFS_STORAGE_KEY) ?? '[]') as CashuProof[];
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((proof) => typeof proof?.secret === 'string');
    } catch {
        return [];
    }
}

export function saveProofs(proofs: CashuProof[]): void {
    storage()?.setItem(PROOFS_STORAGE_KEY, JSON.stringify(proofs));
}

export function appendProofs(proofs: CashuProof[]): CashuProof[] {
    const next = [...loadProofs(), ...proofs];
    saveProofs(next);
    return next;
}

export function clearProofs(): void {
    storage()?.removeItem(PROOFS_STORAGE_KEY);
}

/** Sums proof amounts, tolerating both `Amount` objects and raw JSON numbers. */
export function sumProofs(proofs: ProofLike[]): number {
    return proofs.reduce((total, proof) => total + Amount.from(proof.amount).toNumber(), 0);
}

export function balanceOf(proofs: CashuProof[] = loadProofs()): CashuBalance {
    return { amountSat: sumProofs(proofs), mint: mintUrl(), proofCount: proofs.length };
}

/* ── faucet (NUT-04 mint quote — one click for judges) ───────────────────── */

export interface FaucetQuote {
    quote: string;
    /** BOLT11 invoice to pay. */
    invoice: string;
    amountSat: number;
    /** `lightning:` URI for wallet deep links / QR. */
    paymentUri: string;
    expiresAt: number | null;
}

/** Step 1 — ask the mint for an invoice. */
export async function createFaucetQuote(amountSat: number = faucetAmountSat()): Promise<FaucetQuote> {
    const wallet = await getWallet();
    const response = await wallet.createMintQuoteBolt11(Amount.from(amountSat), 'AXI testnut faucet');
    return {
        quote: response.quote,
        invoice: response.request,
        amountSat,
        paymentUri: `lightning:${response.request}`,
        expiresAt: response.expiry ?? null,
    };
}

/** Polls the mint until the invoice is paid (or `timeoutMs` elapses). */
export async function waitForInvoicePaid(
    quoteId: string,
    options: { timeoutMs?: number; intervalMs?: number; onTick?: (state: string) => void } = {},
): Promise<string> {
    const wallet = await getWallet();
    const timeoutMs = options.timeoutMs ?? 180_000;
    const intervalMs = options.intervalMs ?? 3000;
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        const status = await wallet.checkMintQuoteBolt11(quoteId);
        const state = String(status.state);
        options.onTick?.(state);
        if (state === 'PAID' || state === 'ISSUED') return state;
        await sleep(intervalMs);
    }
    throw new Error('Invoice was not paid before the timeout.');
}

/** Step 2 — mint the proofs once the invoice is settled, then persist them. */
export async function mintFaucetQuote(quote: FaucetQuote): Promise<Proof[]> {
    const wallet = await getWallet();
    const proofs = await wallet.mintProofsBolt11(Amount.from(quote.amountSat), quote.quote);
    appendProofs(proofs);
    return proofs;
}

/** Full faucet flow: request invoice → wait for payment → mint proofs. */
export async function claimFaucet(
    amountSat: number = faucetAmountSat(),
    onQuote?: (quote: FaucetQuote) => void,
    onState?: (state: string) => void,
): Promise<Proof[]> {
    const quote = await createFaucetQuote(amountSat);
    onQuote?.(quote);
    await waitForInvoicePaid(quote.quote, { onTick: onState });
    return mintFaucetQuote(quote);
}

/* ── token codec ─────────────────────────────────────────────────────────── */

/** Decodes a `cashuA…` (v3) or `cashuB…` (v4) token without touching the network. */
export async function decodeToken(tokenString: string): Promise<Token> {
    const trimmed = tokenString.trim();
    try {
        return getDecodedToken(trimmed, []);
    } catch (primary) {
        try {
            const wallet = await getWallet();
            return wallet.decodeToken(trimmed);
        } catch {
            throw primary;
        }
    }
}

/** Encodes proofs back into a `cashuB…` bearer token. */
export function encodeToken(proofs: Proof[], memo?: string, url: string = mintUrl()): string {
    return getEncodedToken({ mint: url, proofs, unit: mintUnit(), memo });
}

/* ── spend-check gate (used by PostOfferModal) ───────────────────────────── */

const EMPTY_VALIDATION: CashuValidation = {
    valid: false,
    unit: mintUnit(),
    amountSat: 0,
    unspent: 0,
    spent: 0,
    states: [],
};

/**
 * Confirms a token decodes and that its mint still reports every proof as
 * unspent. A token whose proofs were already redeemed is worthless, so the
 * publish form refuses to create a listing around it.
 */
export async function validateToken(tokenString: string): Promise<CashuValidation> {
    let token: Token;
    try {
        token = await decodeToken(tokenString);
    } catch (error) {
        return {
            ...EMPTY_VALIDATION,
            reason: `Token could not be decoded: ${(error as Error).message}`,
        };
    }

    const proofs = token.proofs ?? [];
    const unit = token.unit ?? mintUnit();
    if (proofs.length === 0) {
        return { ...EMPTY_VALIDATION, mint: token.mint, unit, reason: 'Token carries no proofs.' };
    }

    const amountSat = sumProofs(proofs);
    try {
        const wallet = await getWalletFor(token.mint, unit);
        const states = await wallet.checkProofsStates(proofs.map((proof) => ({ secret: proof.secret })));
        const normalized: CashuProofCheck[] = states.map((state) => ({ Y: state.Y, state: state.state }));
        const unspent = normalized.filter((state) => state.state === CheckStateEnum.UNSPENT).length;
        const spent = normalized.filter((state) => state.state === CheckStateEnum.SPENT).length;
        const pending = normalized.length - unspent - spent;

        return {
            valid: unspent === proofs.length && proofs.length > 0,
            mint: token.mint,
            unit,
            amountSat,
            unspent,
            spent,
            states: normalized,
            reason:
                unspent === proofs.length
                    ? undefined
                    : `Mint reports ${spent} spent and ${pending} pending proof(s) out of ${proofs.length}.`,
        };
    } catch (error) {
        return {
            ...EMPTY_VALIDATION,
            mint: token.mint,
            unit,
            amountSat,
            reason: `Mint check failed: ${(error as Error).message}`,
        };
    }
}

/* ── escrow / redeem ─────────────────────────────────────────────────────── */

export interface EscrowResult {
    /** Bearer token handed to the counterparty. */
    token: string;
    /** Proofs locked in the token. */
    send: Proof[];
    /** Change kept locally. */
    keep: Proof[];
}

/** Locks `amountSat` of the local balance into a bearer token for a listing. */
export async function createEscrowToken(
    amountSat: number,
    memo?: string,
): Promise<EscrowResult> {
    const wallet = await getWallet();
    const held = loadProofs();
    const available = sumProofs(held);
    if (available < amountSat) {
        throw new Error(`Balance too low: ${available} sat available, ${amountSat} sat required.`);
    }
    const { keep, send } = await wallet.send(Amount.from(amountSat), held);
    saveProofs(keep);
    return {
        token: encodeToken(send, memo ?? `AXI escrow · ${amountSat} sat`),
        send,
        keep,
    };
}

/** Redeems an incoming token into the local balance. */
export async function redeemToken(tokenString: string): Promise<Proof[]> {
    const token = await decodeToken(tokenString);
    const wallet = await getWalletFor(token.mint, token.unit ?? mintUnit());
    const proofs = await wallet.receive(tokenString);
    appendProofs(proofs);
    return proofs;
}