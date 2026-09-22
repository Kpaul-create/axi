'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyRound, RefreshCw, TriangleAlert, Wallet } from 'lucide-react';
import { CashuFaucetButton } from '@/components/CashuFaucetButton';
import { SilentIdBadge } from '@/components/SilentIdBadge';
import { ZkBadge } from '@/components/ZkBadge';
import { clearProofs, loadProofs, mintUrl, sumProofs } from '@/lib/cashu';
import { cn, formatSats, shortHex } from '@/lib/format';
import {
    clearLocalIdentity,
    createLocalIdentity,
    getStoredSecretKey,
    hasNip07,
    importLocalIdentity,
    pubkeyFromSecretKey,
    toNpub,
} from '@/lib/nostr';
import { deriveSilentIdentity } from '@/lib/silent-payments';
import { afterMount } from '@/lib/react';
import { artifactsAvailable, circuitArtifacts } from '@/lib/zk';
import type { SilentIdentity } from '@/types';

const inputClass =
    'w-full rounded border border-axi-line bg-axi-void px-3 py-2 text-xs text-axi-text outline-none placeholder:text-axi-muted focus:border-axi-emerald-dim';

/** BIP-352 silent id + client-verified ZK badge + local ecash vault. */
export default function ProfilePage() {
    const [secretKey, setSecretKey] = useState<string | null>(null);
    const [importValue, setImportValue] = useState('');
    const [balance, setBalance] = useState(0);
    const [proofCount, setProofCount] = useState(0);
    const [artifacts, setArtifacts] = useState<boolean | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const sync = useCallback(() => {
        const proofs = loadProofs();
        setBalance(sumProofs(proofs));
        setProofCount(proofs.length);
        setSecretKey(getStoredSecretKey());
    }, []);

    useEffect(() => {
        const cancel = afterMount(sync);
        void artifactsAvailable().then(setArtifacts);
        return cancel;
    }, [sync]);

    const publicKey = useMemo(() => {
        if (!secretKey) return null;
        try {
            return pubkeyFromSecretKey(secretKey);
        } catch {
            return null;
        }
    }, [secretKey]);

    const silentIdentity: SilentIdentity | null = useMemo(() => {
        if (!secretKey || !publicKey) return null;
        try {
            return deriveSilentIdentity(publicKey, secretKey);
        } catch {
            return null;
        }
    }, [publicKey, secretKey]);

    const artifactsInfo = circuitArtifacts();

    return (
        <main className="mx-auto w-full max-w-4xl flex-1 space-y-4 px-4 py-6">
            <section className="panel p-4">
                <h1 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                    <KeyRound className="size-4 text-axi-emerald" aria-hidden />
                    nostr identity
                </h1>

                <dl className="mt-3 space-y-1 text-[11px]">
                    <div className="flex flex-wrap gap-2">
                        <dt className="text-axi-muted">npub</dt>
                        <dd className="font-mono break-all text-axi-text">
                            {publicKey ? toNpub(publicKey) : 'no key'}
                        </dd>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <dt className="text-axi-muted">hex</dt>
                        <dd className="font-mono break-all text-axi-muted">
                            {publicKey ? shortHex(publicKey, 20, 12) : '—'}
                        </dd>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <dt className="text-axi-muted">source</dt>
                        <dd className="font-mono text-axi-text">
                            {secretKey
                                ? 'local keystore (localStorage)'
                                : hasNip07()
                                  ? 'nip-07 extension'
                                  : 'none'}
                        </dd>
                    </div>
                </dl>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            const identity = createLocalIdentity();
                            sync();
                            setNotice(
                                `generated ${shortHex(identity.pubkey, 10, 6)} — back it up, it lives in this browser only`,
                            );
                        }}
                        className="inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-3 py-1.5 text-xs text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20"
                    >
                        <RefreshCw className="size-3.5" aria-hidden />
                        generate new key
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            clearLocalIdentity();
                            sync();
                            setNotice('local key removed — NIP-07 will be used if a signer is present');
                        }}
                        className="inline-flex items-center gap-1.5 rounded border border-axi-line px-3 py-1.5 text-xs text-axi-muted transition-colors hover:border-axi-rose/40 hover:text-axi-rose"
                    >
                        sign out
                    </button>
                </div>

                <form
                    className="mt-3 flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        try {
                            const identity = importLocalIdentity(importValue);
                            setImportValue('');
                            sync();
                            setNotice(`imported ${shortHex(identity.pubkey, 10, 6)}`);
                        } catch (caught) {
                            setNotice((caught as Error).message);
                        }
                    }}
                >
                    <input
                        value={importValue}
                        onChange={(event) => setImportValue(event.target.value)}
                        placeholder="nsec1… (paste it straight in — no decoding needed)"
                        className={cn(inputClass, 'min-w-[16rem] flex-1')}
                    />
                    <button
                        type="submit"
                        className="rounded border border-axi-line-bright px-3 py-2 text-xs text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow"
                    >
                        import
                    </button>
                </form>

                {notice ? <p className="mt-3 text-[11px] text-axi-muted">{notice}</p> : null}
            </section>

            <section>
                <SilentIdBadge identity={silentIdentity} />
            </section>

            <section className="panel p-4">
                <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                    <Wallet className="size-4 text-axi-emerald" aria-hidden />
                    ecash vault
                </h2>
                <p className="mt-2 text-[11px] text-axi-muted">
                    mint <span className="font-mono text-axi-text">{mintUrl()}</span> · {proofCount} proof(s) ·{' '}
                    <span className="font-mono text-axi-emerald-glow">{formatSats(balance)}</span>
                </p>
                <CashuFaucetButton className="mt-3 border-0 bg-transparent p-0 shadow-none" onMinted={sync} />
                <button
                    type="button"
                    onClick={() => {
                        clearProofs();
                        sync();
                        setNotice('local proofs cleared');
                    }}
                    className="mt-3 rounded border border-axi-line px-3 py-1.5 text-xs text-axi-muted transition-colors hover:border-axi-rose/40 hover:text-axi-rose"
                >
                    clear local proofs
                </button>
            </section>

            <section className="panel p-4">
                <h2 className="text-sm font-semibold text-axi-text">groth16 circuit</h2>
                <p
                    className={cn(
                        'mt-2 inline-flex items-center gap-1.5 text-[11px]',
                        artifacts === null ? 'text-axi-muted' : artifacts ? 'text-axi-emerald-glow' : 'text-axi-amber',
                    )}
                >
                    {artifacts === null ? null : artifacts ? null : (
                        <TriangleAlert className="size-3" aria-hidden />
                    )}
                    {artifacts === null
                        ? 'probing /public/circuits …'
                        : artifacts
                          ? 'verification key found — badges can be checked in this tab'
                          : 'artifacts missing — drop them into public/circuits/ (see its README)'}
                </p>
                <ul className="mt-3 space-y-1 font-mono text-[10px] text-axi-muted">
                    <li>wasm {artifactsInfo.wasmUrl}</li>
                    <li>zkey {artifactsInfo.zkeyUrl}</li>
                    <li>vkey {artifactsInfo.vkeyUrl}</li>
                </ul>
                <div className="mt-3">
                    <ZkBadge payload={undefined} />
                    <p className="mt-2 text-[10px] text-axi-muted">
                        Listings carry their own payload — the badge verifies it locally with snarkjs.
                    </p>
                </div>
            </section>
        </main>
    );
}
