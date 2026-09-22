/**
 * BIP-352 silent payments — secp256k1 tweak math + `sp1…` (bech32m) payment codes.
 *
 * Self-contained on purpose: bech32m is implemented here instead of pulling in a
 * transitive dependency, and every hash goes through `@noble/hashes` v2 subpath
 * entry points (the package root exports nothing in v2).
 */
import { Point } from '@noble/secp256k1';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Hex, SilentIdentity, SilentPaymentAddress } from '@/types';

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GENERATORS = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const BECH32M_CONST = 0x2bc830a3;
/** Human-readable part reserved for silent payment addresses. */
const SILENT_HRP = 'sp';
/** Current silent payment address version. */
const SILENT_VERSION = 0;

export class SilentPaymentError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SilentPaymentError';
    }
}

/* ── bech32m (BIP-350) ───────────────────────────────────────────────────── */

function polymod(values: number[]): number {
    let chk = 1;
    for (const value of values) {
        const top = chk >> 25;
        chk = ((chk & 0x1ffffff) << 5) ^ value;
        for (let i = 0; i < 5; i += 1) {
            if ((top >> i) & 1) chk ^= BECH32_GENERATORS[i];
        }
    }
    return chk >>> 0;
}

function hrpExpand(hrp: string): number[] {
    const out: number[] = [];
    for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) >> 5);
    out.push(0);
    for (let i = 0; i < hrp.length; i += 1) out.push(hrp.charCodeAt(i) & 31);
    return out;
}

/** Regroups bits from `from`-sized groups into `to`-sized groups. */
function convertBits(data: number[] | Uint8Array, from: number, to: number, pad: boolean): number[] {
    let acc = 0;
    let bits = 0;
    const out: number[] = [];
    const maxv = (1 << to) - 1;
    for (const value of data) {
        if (value < 0 || value >> from !== 0) throw new SilentPaymentError('convertBits: value out of range');
        acc = (acc << from) | value;
        bits += from;
        while (bits >= to) {
            bits -= to;
            out.push((acc >> bits) & maxv);
        }
    }
    if (pad) {
        if (bits > 0) out.push((acc << (to - bits)) & maxv);
    } else if (bits >= from || ((acc << (to - bits)) & maxv) !== 0) {
        throw new SilentPaymentError('convertBits: invalid padding');
    }
    return out;
}

export function bech32mEncode(hrp: string, data: number[]): string {
    const values = hrpExpand(hrp).concat(data, [0, 0, 0, 0, 0, 0]);
    const checksum = polymod(values) ^ BECH32M_CONST;
    let out = `${hrp}1`;
    for (const value of data) out += BECH32_CHARSET[value];
    for (let i = 0; i < 6; i += 1) out += BECH32_CHARSET[(checksum >> (5 * (5 - i))) & 31];
    return out;
}

export function bech32mDecode(value: string): { hrp: string; data: number[] } {
    if (value.length < 8 || value.length > 1023) throw new SilentPaymentError('bech32m: invalid length');
    if (value !== value.toLowerCase() && value !== value.toUpperCase()) {
        throw new SilentPaymentError('bech32m: mixed case');
    }
    const address = value.toLowerCase();
    const separator = address.lastIndexOf('1');
    if (separator < 1 || separator + 7 > address.length) throw new SilentPaymentError('bech32m: bad separator');
    const hrp = address.slice(0, separator);
    const data: number[] = [];
    for (const char of address.slice(separator + 1)) {
        const index = BECH32_CHARSET.indexOf(char);
        if (index === -1) throw new SilentPaymentError(`bech32m: invalid character "${char}"`);
        data.push(index);
    }
    if (polymod(hrpExpand(hrp).concat(data)) !== BECH32M_CONST) {
        throw new SilentPaymentError('bech32m: bad checksum');
    }
    return { hrp, data: data.slice(0, -6) };
}

/* ── tagged hashes + address codec ───────────────────────────────────────── */

/** BIP-340 style tagged hash: `sha256(sha256(tag) || sha256(tag) || msg)`. */
export function taggedHash(tag: string, message: Uint8Array): Uint8Array {
    const tagHash = sha256(utf8ToBytes(tag));
    return sha256(concatBytes(tagHash, tagHash, message));
}

function parsePoint(pubkey: Hex, label: string): Point {
    try {
        return Point.fromHex(pubkey);
    } catch {
        throw new SilentPaymentError(`${label} is not a valid secp256k1 point`);
    }
}

/**
 * BIP-352 uses the transaction inputs as 32-byte x-only keys, implicitly lifting
 * them to the even-Y point (the same convention as BIP-340 / taproot). Full SEC1
 * encodings are accepted too, so callers can pass either form.
 */
function parseInputPoint(pubkey: Hex): Point {
    const hex = stripHexPrefix(pubkey).toLowerCase();
    if (hex.length === 64) return parsePoint(`02${hex}`, 'input pubkey');
    return parsePoint(hex, 'input pubkey');
}

function curveOrder(): bigint {
    return Point.CURVE().n;
}

/** Reduces raw hash bytes into a usable curve scalar. */
function bytesToScalar(bytes: Uint8Array): bigint {
    const scalar = BigInt(`0x${bytesToHex(bytes)}`) % curveOrder();
    if (scalar === 0n) throw new SilentPaymentError('tweak reduced to zero, retry with another input');
    return scalar;
}

function serialized32(value: number): Uint8Array {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, value, false);
    return out;
}

/** Encodes scan/spend pubkeys into an `sp1…` bech32m payment code. */
export function encodeSilentAddress(scanPubkey: Hex, spendPubkey: Hex): string {
    const scan = parsePoint(scanPubkey, 'scan pubkey').toBytes(true);
    const spend = parsePoint(spendPubkey, 'spend pubkey').toBytes(true);
    // Both keys are concatenated *before* the 8→5 bit conversion: converting them
    // separately would insert a padding bit between them and shift the payload.
    const payload = [SILENT_VERSION, ...convertBits(concatBytes(scan, spend), 8, 5, true)];
    return bech32mEncode(SILENT_HRP, payload);
}

/** Decodes an `sp1…` payment code back into its two public keys. */
export function decodeSilentAddress(address: string): SilentPaymentAddress {
    const { hrp, data } = bech32mDecode(address);
    if (hrp !== SILENT_HRP) throw new SilentPaymentError(`expected an "sp" address, got "${hrp}"`);
    if (data.length === 0) throw new SilentPaymentError('silent address has no payload');
    const version = data[0];
    if (version !== SILENT_VERSION) {
        throw new SilentPaymentError(`unsupported silent address version ${version}`);
    }
    const payload = convertBits(data.slice(1), 5, 8, false);
    if (payload.length !== 66) throw new SilentPaymentError('silent address must carry two 33-byte pubkeys');
    const scanPubkey = bytesToHex(Uint8Array.from(payload.slice(0, 33)));
    const spendPubkey = bytesToHex(Uint8Array.from(payload.slice(33)));
    parsePoint(scanPubkey, 'scan pubkey');
    parsePoint(spendPubkey, 'spend pubkey');
    return { hrp: 'sp', version: 0, scanPubkey, spendPubkey, encoded: address.toLowerCase() };
}

export function isSilentAddress(value: string): boolean {
    try {
        decodeSilentAddress(value);
        return true;
    } catch {
        return false;
    }
}

/* ── identity + tweak math ───────────────────────────────────────────────── */

export function stripHexPrefix(value: Hex): string {
    return value.startsWith('0x') ? value.slice(2) : value;
}

function toHex32(scalar: bigint): Hex {
    return scalar.toString(16).padStart(64, '0');
}

function pubkeyFromSecret(scalar: bigint): Hex {
    return Point.BASE.multiply(scalar).toHex(true);
}

/**
 * Derives the BIP-352 identity for a Nostr keypair.
 *
 * The scan/spend secrets are tagged-hashed from the Nostr secret, so the payment
 * code is stable per identity while carrying no link back to the Nostr pubkey.
 * Never publish `scanPrivateKey` / `spendPrivateKey`.
 */
export function deriveSilentIdentity(nostrPubkey: Hex, nostrSecretKey: Hex): SilentIdentity {
    const secret = hexToBytes(stripHexPrefix(nostrSecretKey));
    if (secret.length !== 32) throw new SilentPaymentError('Nostr secret key must be 32 bytes');
    const scanPrivateKey = bytesToScalar(taggedHash('AXI/BIP352/scan', secret));
    const spendPrivateKey = bytesToScalar(taggedHash('AXI/BIP352/spend', secret));
    const scanPubkey = pubkeyFromSecret(scanPrivateKey);
    const spendPubkey = pubkeyFromSecret(spendPrivateKey);
    return {
        address: {
            hrp: 'sp',
            version: 0,
            scanPubkey,
            spendPubkey,
            encoded: encodeSilentAddress(scanPubkey, spendPubkey),
        },
        scanPrivateKey: toHex32(scanPrivateKey),
        spendPrivateKey: toHex32(spendPrivateKey),
        nostrPubkey: stripHexPrefix(nostrPubkey).toLowerCase(),
    };
}

/* ── sender / receiver tweak math (BIP-352 §"Sending"/"Receiving") ───────── */

function sharedSecret(
    pointOrSecret: 'scan' | 'secret',
    inputSecretKey: Hex | undefined,
    scanPubkey: Hex | undefined,
    inputPubkey: Hex | undefined,
    scanSecretKey: Hex | undefined,
): Uint8Array {
    if (pointOrSecret === 'scan') {
        // Sender: S = a·B_scan
        const secret = bytesToScalar(hexToBytes(stripHexPrefix(inputSecretKey ?? '')));
        return parsePoint(scanPubkey ?? '', 'scan pubkey').multiply(secret).toBytes(true);
    }
    // Receiver: S = b_scan·A
    const scanSecret = bytesToScalar(hexToBytes(stripHexPrefix(scanSecretKey ?? '')));
    return parseInputPoint(inputPubkey ?? '').multiply(scanSecret).toBytes(true);
}

/** `t_k = H("BIP0352/SharedSecret", ser_33(S) || ser_32(k))`. */
function tweakFor(shared: Uint8Array, index: number): bigint {
    return bytesToScalar(taggedHash('BIP0352/SharedSecret', concatBytes(shared, serialized32(index))));
}

/**
 * Sender side: derives the output pubkey `P_k = B_spend + t_k·G` that the
 * recipient will recognise.
 */
export function senderOutputPubkey(params: {
    address: SilentPaymentAddress;
    /** Sender input private key (32-byte hex). */
    inputSecretKey: Hex;
    /** Output index — bump it for each extra output claimed by the same input. */
    index?: number;
}): Hex {
    const index = params.index ?? 0;
    const shared = sharedSecret(
        'scan',
        params.inputSecretKey,
        params.address.scanPubkey,
        undefined,
        undefined,
    );
    const spend = parsePoint(params.address.spendPubkey, 'spend pubkey');
    return spend.add(Point.BASE.multiply(tweakFor(shared, index))).toHex(true);
}

/**
 * Receiver side: recomputes the candidate output pubkeys for a transaction's
 * input pubkeys. Compare the result against the taproot outputs of the tx to
 * detect a payment without ever reusing an address.
 */
export function receiverScanOutputs(params: {
    address: SilentPaymentAddress;
    /** Recipient scan private key (32-byte hex). */
    scanPrivateKey: Hex;
    inputPubkeys: Hex[];
    /** How many outputs per input to derive (default 1). */
    indexCount?: number;
}): Hex[] {
    const spend = parsePoint(params.address.spendPubkey, 'spend pubkey');
    const outputs: Hex[] = [];
    for (const input of params.inputPubkeys) {
        const shared = sharedSecret('secret', undefined, undefined, input, params.scanPrivateKey);
        for (let index = 0; index < (params.indexCount ?? 1); index += 1) {
            outputs.push(spend.add(Point.BASE.multiply(tweakFor(shared, index))).toHex(true));
        }
    }
    return outputs;
}

