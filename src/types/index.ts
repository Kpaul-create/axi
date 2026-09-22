/**
 * Shared AXI domain types.
 *
 * Cashu types are re-exported straight from `@cashu/cashu-ts` (v4) so the rest of
 * the app never has to reach into the library itself.
 */
import type { Proof, ProofLike, ProofState, Token } from '@cashu/cashu-ts';

export type { Proof, ProofLike, ProofState, Token };

/** Hex-encoded secp256k1 key or Nostr pubkey. */
export type Hex = string;

/* ── Nostr kinds ──────────────────────────────────────────────────────────── */

/** Addressable event kind that carries a barter listing. */
export const BARTER_KIND = 31112;
/** NIP-59 gift wrap used for the encrypted barter inbox. */
export const GIFT_WRAP_KIND = 1059;
/** NIP-17 private direct message "rumor" kind, sealed inside the gift wrap. */
export const DM_RUMOR_KIND = 14;
/** App marker tag so AXI listings can be filtered from other 31112 traffic. */
export const AXI_TAG = 'axi';

/* ── Listing kinds ────────────────────────────────────────────────────────── */

/** What is being traded: a physical/digital good, or somebody's time. */
export type ListingKind = 'product' | 'service';

/** Service categories offered by freelancers. */
export const SERVICE_CATEGORIES = [
    'design',
    'development',
    'writing',
    'translation',
    'video',
    'audio',
    'consulting',
    'marketing',
    'other',
] as const;

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

/** Freelancer-facing detail block, present when `kind === 'service'`. */
export interface ServiceDetails {
    category: ServiceCategory;
    /** What the freelancer hands over when the job is done. */
    deliverable: string;
    /** Unix seconds — when the work is due. */
    deadline?: number;
    /** Free-form effort estimate, e.g. `3 days` or `40h`. */
    duration?: string;
    /** Skill tags used for filtering. */
    skills?: string[];
}

/* ── Escrow ──────────────────────────────────────────────────────────────── */

/**
 * Lifecycle of the Cashu escrow attached to a listing.
 *
 * `committed` is what makes the flow safe: the relay carries only a sha256 of
 * the token, never the redeemable token itself. The token moves out of band
 * (NIP-44 seal) at `released`, so nobody watching the relay can race us to the
 * mint.
 */
export type EscrowState = 'none' | 'committed' | 'released' | 'redeemed';

export interface EscrowInfo {
    state: EscrowState;
    amountSat: number;
    mint: string;
    /** `sha256(token)` — proves a specific token was locked before the deal. */
    commitment?: Hex;
    /** NIP-44 ciphertext, opened only by `sealedTo`. */
    sealed?: string;
    /** Hex pubkey the token was sealed to. */
    sealedTo?: Hex;
}

/* ── Barter listings ─────────────────────────────────────────────────────── */

/** Listing status published inside the `status` tag. */
export type BarterStatus = 'open' | 'pending' | 'settled';

/* -- listings: products AND services ------------------------------------ */

/** For services: whether the publisher does the work or pays for it. */
export type ServiceRole = 'offering' | 'hiring';

/** Lifecycle of one locked milestone inside a contract. */
export type MilestoneState = 'locked' | 'released' | 'refunded';

/** A slice of a service contract, each backed by its own Cashu bearer token. */
export interface EscrowMilestone {
    label: string;
    amountSat: number;
    status: MilestoneState;
    /** Token locked for this milestone. Present once the contract is funded. */
    token?: string;
}

/**
 * Contract lifecycle:
 * `draft` (nothing locked) -> `funded` (all locked) -> `active` (some
 * released) -> `settled` (all released). `refunded` / `disputed` are the
 * unhappy paths.
 */
export type EscrowPhase = 'draft' | 'funded' | 'active' | 'settled' | 'refunded' | 'disputed';

/** A funded (or draft) freelancer contract, stored locally under `axi:escrow:*`. */
export interface EscrowContract {
    /** Stable local id — also used as the `d` tag if the contract is published. */
    id: string;
    title: string;
    /** npub / hex of the counterparty the money is owed to. */
    counterparty: string;
    role: ServiceRole;
    phase: EscrowPhase;
    milestones: EscrowMilestone[];
    createdAt: number;
    updatedAt: number;
    notes?: string;
}

/** Draft created by the publish form before it hits a relay. */
export interface BarterOfferDraft {
    title: string;
    /** What the publisher hands over. */
    give: string;
    /** What the publisher wants back. */
    want: string;
    amountSat: number;
    /** Services only: is the publisher the freelancer or the client? */
    role?: ServiceRole;
    /**
     * Services only: the escrow schedule this listing asks for — labels and
     * amounts only. Tokens never leave the funder's browser, let alone a relay.
     */
    milestones?: EscrowMilestone[];
    /** Mint URL backing the escrowed token. */
    mint: string;
    /** Product or service — drives the card layout and the filters. */
    kind: ListingKind;
    /** Required when `kind === 'service'`. */
    service?: ServiceDetails;
    /** Cashu escrow. Committed by default, sealed on release. */
    escrow?: EscrowInfo;
    /**
     * @deprecated Legacy plaintext bearer token. Only parsed for older events;
     * new listings never publish this — see `escrow.commitment`.
     */
    cashuToken?: string;
    /** BIP-352 payment code for out-of-band settlement. */
    silentAddress?: string;
    /** Optional client-side verifiable badge. */
    zk?: ZkProofPayload;
    notes?: string;
    status?: BarterStatus;
}

/** A listing as read back from a relay. */
export interface BarterOffer extends BarterOfferDraft {
    /** `d` tag — stable listing id, used for replacement. */
    id: string;
    eventId: Hex;
    pubkey: Hex;
    createdAt: number;
    relays?: string[];
}

export interface PublishResult {
    eventId: string;
    relayCount: number;
}

/* ── Cashu ───────────────────────────────────────────────────────────────── */

/** A proof as persisted in `localStorage`: `amount` is not normalized to `Amount`. */
export type CashuProof = ProofLike;

export interface CashuProofCheck {
    Y: string;
    state: ProofState['state'];
}

/** Result of the "is this token real and unspent?" gate. */
export interface CashuValidation {
    valid: boolean;
    mint?: string;
    unit: string;
    amountSat: number;
    /** Proofs the mint reports as unspent. */
    unspent: number;
    /** Proofs the mint reports as already spent. */
    spent: number;
    states: CashuProofCheck[];
    reason?: string;
}

export interface CashuBalance {
    amountSat: number;
    mint: string;
    proofCount: number;
}

/* ── ZK (Groth16 / snarkjs) ──────────────────────────────────────────────── */

/** Shape of a snarkjs Groth16 proof (`proof.json`). */
export interface Groth16Proof {
    pi_a: string[];
    pi_b: string[][];
    pi_c: string[];
    protocol?: string;
    curve?: string;
}

/** Payload embedded in a listing so any client can re-verify it locally. */
export interface ZkProofPayload {
    protocol: 'groth16';
    curve: 'bn128';
    proof: Groth16Proof;
    publicSignals: string[];
    circuit?: string;
}

export type ZkVerificationSource =
    | 'verified'
    | 'invalid-proof'
    | 'artifacts-missing'
    | 'error';

export interface ZkVerification {
    ok: boolean;
    source: ZkVerificationSource;
    detail?: string;
    publicSignals?: string[];
    checkedAt: number;
}

/* ── Encrypted chat (NIP-44 / NIP-59) ────────────────────────────────────── */

export interface ChatMessage {
    /** Rumor id (inner event id). */
    id: Hex;
    from: Hex;
    to: Hex;
    createdAt: number;
    text: string;
    /** True when the local identity is the author. */
    mine: boolean;
}

/* ── BIP-352 silent payments ─────────────────────────────────────────────── */

/** `sp1…` bech32m payment code. */
export interface SilentPaymentAddress {
    hrp: 'sp';
    version: 0;
    scanPubkey: Hex;
    spendPubkey: Hex;
    encoded: string;
}

/** Local-only material. Never publish `scanPrivateKey` / `spendPrivateKey`. */
export interface SilentIdentity {
    address: SilentPaymentAddress;
    scanPrivateKey: Hex;
    spendPrivateKey: Hex;
    /** Nostr identity this silent id is derived for. */
    nostrPubkey: Hex;
}
