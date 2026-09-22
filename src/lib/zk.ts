/**
 * Client-side Groth16 verification with snarkjs.
 *
 * `snarkjs` is imported dynamically so its ~540 kB browser ESM build only enters
 * the bundle when a user actually clicks "verify". Artifacts are static files
 * served from `public/circuits/` (produced by `circom-next-starter`).
 */
import type { Groth16Proof, ZkProofPayload, ZkVerification } from '@/types';

const ZK_BASE = process.env.NEXT_PUBLIC_ZK_BASE ?? '/circuits';
const ZK_CIRCUIT = process.env.NEXT_PUBLIC_ZK_CIRCUIT_NAME ?? 'circuit';

export interface CircuitArtifacts {
    name: string;
    /** Compiled witness generator. */
    wasmUrl: string;
    /** Proving key. */
    zkeyUrl: string;
    /** Groth16 verification key — the only artifact verification needs. */
    vkeyUrl: string;
}

export function circuitArtifacts(name: string = ZK_CIRCUIT): CircuitArtifacts {
    return {
        name,
        wasmUrl: `${ZK_BASE}/${name}.wasm`,
        zkeyUrl: `${ZK_BASE}/${name}_final.zkey`,
        vkeyUrl: `${ZK_BASE}/verification_key.json`,
    };
}

/** Thrown when `public/circuits/*` has not been populated yet. */
export class ZkArtifactsMissingError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ZkArtifactsMissingError';
    }
}

/** Structural check for an untrusted `zk` field coming off a relay. */
export function isZkPayload(value: unknown): value is ZkProofPayload {
    if (!value || typeof value !== 'object') return false;
    const candidate = value as Partial<ZkProofPayload>;
    const proof = candidate.proof as Partial<Groth16Proof> | undefined;
    return (
        candidate.protocol === 'groth16' &&
        Array.isArray(candidate.publicSignals) &&
        candidate.publicSignals.every((signal) => typeof signal === 'string') &&
        !!proof &&
        Array.isArray(proof.pi_a) &&
        Array.isArray(proof.pi_b) &&
        Array.isArray(proof.pi_c)
    );
}

export async function loadVerificationKey(name: string = ZK_CIRCUIT): Promise<unknown> {
    const { vkeyUrl } = circuitArtifacts(name);
    const response = await fetch(vkeyUrl, { cache: 'force-cache' });
    if (response.status === 404) {
        throw new ZkArtifactsMissingError(
            `Missing ${vkeyUrl}. Copy circuit.wasm, circuit_final.zkey and verification_key.json from ` +
                'circom-next-starter into public/circuits/ (see public/circuits/README.md).',
        );
    }
    if (!response.ok) {
        throw new Error(`Could not load the verification key: HTTP ${response.status}`);
    }
    return response.json();
}

/** True when the circuit artifacts are present and parseable. */
export async function artifactsAvailable(name: string = ZK_CIRCUIT): Promise<boolean> {
    try {
        await loadVerificationKey(name);
        return true;
    } catch {
        return false;
    }
}

/**
 * Verifies a Groth16 proof entirely in the browser — no prover, no relayer, no
 * trusted third party. Returns a structured result instead of throwing so the
 * badge can render every failure mode.
 */
export async function verifyProofPayload(
    payload: unknown,
    name: string = ZK_CIRCUIT,
): Promise<ZkVerification> {
    const checkedAt = Date.now();
    if (!isZkPayload(payload)) {
        return { ok: false, source: 'invalid-proof', detail: 'Malformed Groth16 payload.', checkedAt };
    }

    let verificationKey: unknown;
    try {
        verificationKey = await loadVerificationKey(name);
    } catch (error) {
        return {
            ok: false,
            source: error instanceof ZkArtifactsMissingError ? 'artifacts-missing' : 'error',
            detail: (error as Error).message,
            checkedAt,
        };
    }

    try {
        const snarkjs = await import('snarkjs');
        const ok = await snarkjs.groth16.verify(
            verificationKey,
            payload.publicSignals,
            payload.proof,
        );
        return {
            ok,
            source: ok ? 'verified' : 'invalid-proof',
            publicSignals: payload.publicSignals,
            detail: ok ? undefined : 'Pairing check failed — the proof does not match the listing.',
            checkedAt,
        };
    } catch (error) {
        return { ok: false, source: 'error', detail: (error as Error).message, checkedAt };
    }
}

/**
 * Generates a proof in the browser. snarkjs's browser build fetches the wasm and
 * zkey itself, so the arguments are URLs under `/public` rather than file paths.
 */
export async function generateProof(
    input: Record<string, unknown>,
    name: string = ZK_CIRCUIT,
): Promise<ZkProofPayload> {
    const { wasmUrl, zkeyUrl } = circuitArtifacts(name);
    const snarkjs = await import('snarkjs');
    const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, wasmUrl, zkeyUrl);
    return {
        protocol: 'groth16',
        curve: 'bn128',
        proof,
        publicSignals,
        circuit: name,
    };
}
