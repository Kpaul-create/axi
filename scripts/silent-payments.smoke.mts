/**
 * Runtime validation for the BIP-352 / bech32m module.
 *
 * Run with:  node scripts/silent-payments.smoke.mts
 *
 * Node 22.18+/24 strips TypeScript types natively, so no build step is needed.
 * This file lives outside `src/` and is excluded from the app tsconfig.
 */
import assert from 'node:assert/strict';
import { getPublicKey } from 'nostr-tools/pure';
import { hexToBytes } from '@noble/hashes/utils.js';
import {
    bech32mDecode,
    bech32mEncode,
    decodeSilentAddress,
    deriveSilentIdentity,
    isSilentAddress,
    receiverScanOutputs,
    senderOutputPubkey,
} from '../src/lib/silent-payments.ts';

let checks = 0;
function check(label: string, fn: () => void) {
    fn();
    checks += 1;
    console.log(`  ok  ${label}`);
}

console.log('\nbech32m (BIP-350 vectors)');

check('empty payload for hrp "a" encodes to a1lqfn3a', () => {
    assert.equal(bech32mEncode('a', []), 'a1lqfn3a');
});

check('known valid bech32m string round-trips', () => {
    const reference = 'abcdef1l7aum6echk45nj3s0wdvt2fg8x9yrzpqzd3ryx';
    const { hrp, data } = bech32mDecode(reference);
    assert.equal(hrp, 'abcdef');
    assert.equal(bech32mEncode(hrp, data), reference);
});

check('bech32 (non-m) checksums are rejected', () => {
    // Valid bech32, but the checksum constant must not match bech32m.
    assert.throws(() => bech32mDecode('a12uel5l'));
    assert.throws(() => bech32mDecode('split1checkupstagehandshakeupstreamerranterredcaperred2y9e3w'));
});

console.log('\nBIP-352 identity + tweak math');

const nostrSecret = '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';
const nostrPubkey = getPublicKey(hexToBytes(nostrSecret));
const identity = deriveSilentIdentity(nostrPubkey, nostrSecret);

check('identity is derived deterministically', () => {
    const again = deriveSilentIdentity(nostrPubkey, nostrSecret);
    assert.equal(again.address.encoded, identity.address.encoded);
    assert.equal(again.scanPrivateKey, identity.scanPrivateKey);
});

check('payment code is bech32m "sp1…" and decodes back', () => {
    assert.ok(identity.address.encoded.startsWith('sp1'), identity.address.encoded);
    assert.ok(isSilentAddress(identity.address.encoded));
    const decoded = decodeSilentAddress(identity.address.encoded);
    assert.equal(decoded.scanPubkey, identity.address.scanPubkey);
    assert.equal(decoded.spendPubkey, identity.address.spendPubkey);
});

check('a single flipped character fails validation', () => {
    const tampered = `${identity.address.encoded.slice(0, -1)}${
        identity.address.encoded.endsWith('q') ? 'p' : 'q'
    }`;
    assert.equal(isSilentAddress(tampered), false);
});

check('sender and receiver derive the same output key', () => {
    const senderSecret = 'a'.repeat(64);
    // Nostr pubkeys are x-only (32 bytes) — exactly what a taproot input gives us.
    const senderXOnly = getPublicKey(hexToBytes(senderSecret));
    // BIP-352 lifts x-only keys to the even-Y point, i.e. the `02` SEC1 prefix.
    const senderCompressed = `02${senderXOnly}`;

    const fromSender = senderOutputPubkey({
        address: identity.address,
        inputSecretKey: senderSecret,
        index: 0,
    });

    const fromXOnly = receiverScanOutputs({
        address: identity.address,
        scanPrivateKey: identity.scanPrivateKey,
        inputPubkeys: [senderXOnly],
        indexCount: 1,
    });
    const fromCompressed = receiverScanOutputs({
        address: identity.address,
        scanPrivateKey: identity.scanPrivateKey,
        inputPubkeys: [senderCompressed],
        indexCount: 1,
    });

    assert.equal(fromSender, fromXOnly[0]);
    assert.match(fromSender, /^(02|03)[0-9a-f]{64}$/);
    // x-only inputs and their even-Y SEC1 encoding must agree (BIP-352 lift_x).
    assert.equal(fromCompressed[0], fromXOnly[0]);
});

check('different output indexes produce different keys', () => {
    const senderSecret = 'b'.repeat(64);
    const first = senderOutputPubkey({ address: identity.address, inputSecretKey: senderSecret, index: 0 });
    const second = senderOutputPubkey({ address: identity.address, inputSecretKey: senderSecret, index: 1 });
    assert.notEqual(first, second);
});

console.log(`\n${checks} checks passed — silent payments module verified\n`);
