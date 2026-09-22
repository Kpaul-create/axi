/**
 * Escrow state machine — the three transitions a listing can make.
 *
 *   committed → released  (payer seals the token to one counterparty's pubkey)
 *   released  → redeemed  (counterparty opens the seal and spends at the mint)
 *   committed → committed (payer revokes a seal before it is opened)
 *
 * All three republish the *same* addressable Kind 31112 event (same `d` tag),
 * so the newest state simply overwrites the old one on every relay.
 */
import { redeemToken } from './cashu';
import {
    clearEscrowToken,
    hasEscrowToken,
    loadEscrowToken,
    openSealedToken,
    sealToken,
    verifyCommitment,
} from './escrow';
import { getStoredSecretKey, pubkeyOf, publishOffer } from './nostr';
import type { BarterOffer, EscrowInfo, Hex, PublishResult } from '@/types';

function requireSecretKey(): Hex {
    const key = getStoredSecretKey();
    if (!key) throw new Error('No local identity. Sign in first.');
    return key;
}

/** True when this browser still holds the plaintext behind `escrow.commitment`. */
export function holdsCommitment(escrow: EscrowInfo | undefined): boolean {
    return Boolean(escrow?.commitment) && hasEscrowToken(escrow?.commitment);
}

/**
 * Owner seals the token to `recipientPubkey` and publishes the ciphertext.
 * Only that key can now open it, so relay observers can no longer race us.
 */
export async function releaseEscrow(
    offer: BarterOffer,
    recipientPubkey: Hex,
): Promise<PublishResult> {
    const escrow = offer.escrow;
    if (!escrow?.commitment) throw new Error('This listing has no committed escrow.');
    if (escrow.state !== 'committed') throw new Error(`Escrow is already ${escrow.state}.`);

    const token = loadEscrowToken(escrow.commitment);
    if (!token) throw new Error('This device does not hold the escrow token for that commitment.');
    if (!verifyCommitment(token, escrow.commitment)) {
        throw new Error('Local token does not match the published commitment.');
    }

    const secret = requireSecretKey();
    const sealed = sealToken(token, secret, recipientPubkey);

    return publishOffer(
        {
            ...offer,
            escrow: { ...escrow, state: 'released', sealed, sealedTo: recipientPubkey },
        },
        offer.id,
    );
}

/** Counterparty opens the seal, verifies the commitment, and spends the token. */
export async function redeemEscrow(offer: BarterOffer): Promise<PublishResult> {
    const escrow = offer.escrow;
    if (!escrow?.sealed) throw new Error('No sealed token on this listing.');
    if (escrow.state !== 'released') throw new Error(`Escrow is ${escrow.state}, not released.`);
    if (!escrow.sealedTo) throw new Error('Seal has no addressee.');

    const secret = requireSecretKey();
    if (pubkeyOf(secret) !== escrow.sealedTo) {
        throw new Error('This seal is addressed to someone else.');
    }

    const token = openSealedToken(escrow.sealed, secret, offer.pubkey);
    if (escrow.commitment && !verifyCommitment(token, escrow.commitment)) {
        throw new Error('Sealed token does not match the published commitment.');
    }

    // A release may carry several newline-joined tokens (multi-milestone lock).
    for (const piece of token.split('\n').filter(Boolean)) {
        await redeemToken(piece);
    }

    // Drop the ciphertext once spent: the seal is worthless now and keeping it
    // on the relay would advertise that this listing has been paid.
    const result = await publishOffer(
        { ...offer, escrow: { ...escrow, state: 'redeemed', sealed: undefined, sealedTo: undefined } },
        offer.id,
    );
    clearEscrowToken(escrow.commitment);
    return result;
}

/**
 * Owner pulls a seal back before the counterparty opens it. Republishing
 * without `sealed` drops the ciphertext from relay feeds — but anyone who
 * already fetched the old event keeps their copy, so revoke early.
 */
export async function revokeEscrow(offer: BarterOffer): Promise<PublishResult> {
    const escrow = offer.escrow;
    if (!escrow) throw new Error('This listing has no escrow.');
    if (escrow.state !== 'released') throw new Error('Only a released seal can be revoked.');

    return publishOffer(
        {
            ...offer,
            escrow: { ...escrow, state: 'committed', sealed: undefined, sealedTo: undefined },
        },
        offer.id,
    );
}
