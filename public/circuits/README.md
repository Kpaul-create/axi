# ZK circuit artifacts

`ZkBadge` verifies a **Groth16** proof inside the browser with `snarkjs`. That only
needs one file — the verification key — but the same folder also holds the
proving artifacts so proofs can be generated locally with `generateProof()`.

Expected layout (names come from `NEXT_PUBLIC_ZK_CIRCUIT_NAME`, default `circuit`):

| file                     | needed for                    | served at                                |
| ------------------------ | ----------------------------- | ---------------------------------------- |
| `circuit.wasm`           | witness generation            | `/circuits/circuit.wasm`                 |
| `circuit_final.zkey`     | proof generation              | `/circuits/circuit_final.zkey`           |
| `verification_key.json`  | **verification** (the badge)  | `/circuits/verification_key.json`        |

## Producing them

These are compiled from a circom circuit (the AXI plan uses
`circom-next-starter`). The build emits, roughly:

```bash
# 1. compile the circuit → wasm + r1cs
circom circuit.circom --r1cs --wasm --sym

# 2. powers-of-tau + groth16 setup → zkey + verification key
snarkjs groth16 setup circuit.r1cs pot_final.ptau circuit_0000.zkey
snarkjs zkey contribute circuit_0000.zkey circuit_final.zkey
snarkjs zkey export verificationkey circuit_final.zkey verification_key.json

# 3. copy the three files in here, renaming the wasm to circuit.wasm
cp circuit_js/circuit.wasm            public/circuits/circuit.wasm
cp circuit_final.zkey                 public/circuits/circuit_final.zkey
cp verification_key.json              public/circuits/verification_key.json
```

If a starter repo wraps those commands in scripts (`build`, `setup`, `prove`, …),
follow its README — the **outputs above are what this app reads**, not the script
names.

## Behaviour while this folder is empty

`verifyProofPayload()` returns `{ ok: false, source: 'artifacts-missing' }` and the
badge renders an amber "artifacts missing" chip with the exact missing path. No
component throws, so the rest of the terminal stays usable.
