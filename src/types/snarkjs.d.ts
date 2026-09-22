/**
 * Ambient types for `snarkjs`.
 *
 * snarkjs 0.7.6 ships no `.d.ts` and no `types` condition in its `exports` map,
 * so TypeScript cannot resolve a declaration for it. Only the surface AXI uses
 * is declared here; the browser entry point (`build/browser.esm.js`) is selected
 * automatically by the bundler through the package's `browser` export condition.
 */
declare module 'snarkjs' {
    export interface Groth16Proof {
        pi_a: string[];
        pi_b: string[][];
        pi_c: string[];
        protocol?: string;
        curve?: string;
    }

    export interface Groth16FullProof {
        proof: Groth16Proof;
        publicSignals: string[];
    }

    export interface CurveLike {
        name?: string;
        [key: string]: unknown;
    }

    export const groth16: {
        /**
         * Verify a Groth16 proof against a verification key.
         * @param vKey verification key (`verification_key.json`)
         * @param publicSignals public inputs / outputs of the circuit
         * @param proof the proof itself
         */
        verify(
            vKey: unknown,
            publicSignals: string[],
            proof: Groth16Proof,
            logger?: unknown,
        ): Promise<boolean>;
        /**
         * Prove end-to-end: witness calculation + proof generation.
         * In the browser `wasmFile` / `zkeyFileName` may be URLs under `/public`.
         */
        fullProve(
            input: Record<string, unknown>,
            wasmFile: string,
            zkeyFileName: string,
            logger?: unknown,
        ): Promise<Groth16FullProof>;
        prove(
            zkeyFileName: string,
            witnessFileName: string,
            logger?: unknown,
        ): Promise<Groth16FullProof>;
        exportSolidityCallData(proof: Groth16Proof, publicSignals: string[]): Promise<string>;
    };

    export const wtns: {
        /** Witness calculation. Argument order is `(input, wasm, wtns)`. */
        calculate(
            input: Record<string, unknown>,
            wasmFileName: string,
            wtnsFileName: string,
        ): Promise<void>;
        debug(
            input: Record<string, unknown>,
            wasmFileName: string,
            wtnsFileName: string,
        ): Promise<void>;
        exportJson(wtnsFilename: string, jsonFilename: string): Promise<void>;
        check(wtnsFilename: string): Promise<void>;
    };

    export const zKey: {
        exportVerificationKey(zKeyName: string): Promise<unknown>;
    };

    export const plonk: {
        verify(
            vKey: unknown,
            publicSignals: string[],
            proof: unknown,
        ): Promise<boolean>;
    };

    const snarkjs: {
        groth16: typeof groth16;
        wtns: typeof wtns;
        zKey: typeof zKey;
        plonk: typeof plonk;
        getCurveFromName(name: string): Promise<CurveLike>;
    };

    export default snarkjs;
}
