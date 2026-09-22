'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Copy, KeyRound, LogOut, RefreshCw, ShieldCheck, Sparkles, TriangleAlert } from 'lucide-react';
import { cn, shortHex } from '@/lib/format';
import { afterMount } from '@/lib/react';
import {
    clearLocalIdentity,
    createLocalIdentity,
    getActiveIdentity,
    getStoredSecretKey,
    hasNip07,
    importLocalIdentity,
    pubkeyFromSecretKey,
    toNpub,
} from '@/lib/nostr';

const inputClass =
    'w-full rounded border border-axi-line bg-axi-void px-3 py-2 text-xs text-axi-text outline-none placeholder:text-axi-muted focus:border-axi-emerald-dim';

/**
 * Sign-in.
 *
 * AXI has no server-side session: "logging in" means choosing which key this
 * browser signs with. Everything (chat, listings, escrow vault) keys off that.
 */
export default function LoginPage() {
    const router = useRouter();
    const [pubkey, setPubkey] = useState<string | null>(null);
    const [checked, setChecked] = useState(false);
    const [importValue, setImportValue] = useState('');
    const [copied, setCopied] = useState(false);
    const [busy, setBusy] = useState<'generate' | 'import' | 'extension' | null>(null);
    const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

    const sync = useCallback(() => {
        const secretKey = getStoredSecretKey();
        if (!secretKey) {
            setPubkey(null);
            return;
        }
        try {
            setPubkey(pubkeyFromSecretKey(secretKey));
        } catch {
            setPubkey(null);
        }
    }, []);

    useEffect(() => {
        return afterMount(() => {
            sync();
            setChecked(true);
        });
    }, [sync]);

    const npub = useMemo(() => (pubkey ? toNpub(pubkey) : null), [pubkey]);
    // Evaluated inline rather than memoized: `window` may not exist on the
    // server, and the value only matters once the effect has run (`checked`).
    const extensionAvailable = checked && hasNip07();

    const generate = useCallback(() => {
        setBusy('generate');
        try {
            const identity = createLocalIdentity();
            sync();
            setNotice({
                tone: 'ok',
                text: `key minted · ${shortHex(identity.pubkey, 10, 6)} — back it up, it only lives in this browser`,
            });
        } catch (caught) {
            setNotice({ tone: 'error', text: (caught as Error).message });
        } finally {
            setBusy(null);
        }
    }, [sync]);

    const importKey = useCallback(
        (event: React.FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            setBusy('import');
            try {
                const identity = importLocalIdentity(importValue);
                setImportValue('');
                sync();
                setNotice({ tone: 'ok', text: `imported ${shortHex(identity.pubkey, 10, 6)}` });
            } catch (caught) {
                setNotice({ tone: 'error', text: (caught as Error).message });
            } finally {
                setBusy(null);
            }
        },
        [importValue, sync],
    );

    /** Extension sign-in: drop any local key so NIP-07 becomes the signer. */
    const signInWithExtension = useCallback(async () => {
        setBusy('extension');
        setNotice(null);
        try {
            clearLocalIdentity();
            const identity = await getActiveIdentity();
            if (!identity || identity.mode !== 'nip07') {
                sync();
                throw new Error('No NIP-07 signer answered — unlock your extension and try again.');
            }
            sync();
            setNotice({ tone: 'ok', text: `signed in with extension · ${shortHex(identity.pubkey, 10, 6)}` });
        } catch (caught) {
            setNotice({ tone: 'error', text: (caught as Error).message });
        } finally {
            setBusy(null);
        }
    }, [sync]);

    const signOut = useCallback(() => {
        clearLocalIdentity();
        sync();
        setNotice({ tone: 'ok', text: 'signed out of this browser' });
    }, [sync]);

    const copyNpub = useCallback(async () => {
        if (!npub) return;
        try {
            await navigator.clipboard.writeText(npub);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {
            setCopied(false);
        }
    }, [npub]);

    return (
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
            <section className="panel scanlines p-5">
                <h1 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                    <KeyRound className="size-4 text-axi-emerald" aria-hidden />
                    sign in to axi
                </h1>
                <p className="mt-2 max-w-2xl text-xs leading-relaxed text-axi-muted">
                    There is no password here. A key is a Nostr identity: it signs your listings, decrypts your
                    inbox and owns your escrow vault. Pick one of the three ways below.
                </p>

                {/* ── active session ─────────────────────────────────────── */}
                {npub ? (
                    <div className="mt-4 rounded border border-axi-emerald-dim bg-axi-emerald/5 p-3">
                        <p className="inline-flex items-center gap-1.5 text-[11px] text-axi-emerald-glow">
                            <ShieldCheck className="size-3.5" aria-hidden />
                            signed in
                        </p>
                        <p className="mt-1.5 break-all font-mono text-xs text-axi-text">{npub}</p>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={copyNpub}
                                className="inline-flex items-center gap-1.5 rounded border border-axi-line px-2.5 py-1.5 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow"
                            >
                                {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
                                {copied ? 'copied' : 'copy npub'}
                            </button>
                            <Link
                                href="/market"
                                className="inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2.5 py-1.5 text-[11px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20"
                            >
                                go to marketplace
                            </Link>
                            <button
                                type="button"
                                onClick={signOut}
                                className="inline-flex items-center gap-1.5 rounded border border-axi-line px-2.5 py-1.5 text-[11px] text-axi-muted transition-colors hover:border-axi-rose/40 hover:text-axi-rose"
                            >
                                <LogOut className="size-3" aria-hidden />
                                sign out
                            </button>
                        </div>
                    </div>
                ) : checked ? (
                    <p className="mt-4 text-[11px] text-axi-muted">No active key in this browser yet.</p>
                ) : null}

                {/* ── three ways in ──────────────────────────────────────── */}
                <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
                    <div className="rounded border border-axi-line bg-axi-void/60 p-3">
                        <Sparkles className="size-4 text-axi-emerald" aria-hidden />
                        <h2 className="mt-2 text-xs font-semibold text-axi-text">mint a throwaway</h2>
                        <p className="mt-1 text-[11px] leading-relaxed text-axi-muted">
                            Fastest way in. A key is generated and kept in this browser only.
                        </p>
                        <button
                            type="button"
                            onClick={generate}
                            disabled={busy !== null}
                            className="mt-3 inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2.5 py-1.5 text-[11px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                        >
                            <RefreshCw className={cn('size-3', busy === 'generate' && 'animate-spin')} aria-hidden />
                            generate key
                        </button>
                    </div>

                    <div className="rounded border border-axi-line bg-axi-void/60 p-3">
                        <KeyRound className="size-4 text-axi-cyan" aria-hidden />
                        <h2 className="mt-2 text-xs font-semibold text-axi-text">bring your own</h2>
                        <p className="mt-1 text-[11px] leading-relaxed text-axi-muted">
                            Paste an <span className="font-mono">nsec1…</span> or a raw hex secret. Never a public key.
                        </p>
                        <form onSubmit={importKey} className="mt-3 space-y-2">
                            <input
                                value={importValue}
                                onChange={(event) => setImportValue(event.target.value)}
                                placeholder="nsec1…"
                                className={inputClass}
                                autoComplete="off"
                                spellCheck={false}
                            />
                            <button
                                type="submit"
                                disabled={busy !== null || !importValue.trim()}
                                className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2.5 py-1.5 text-[11px] text-axi-muted transition-colors hover:border-axi-cyan hover:text-axi-cyan disabled:opacity-60"
                            >
                                import
                            </button>
                        </form>
                    </div>

                    <div className="rounded border border-axi-line bg-axi-void/60 p-3">
                        <ShieldCheck className="size-4 text-axi-amber" aria-hidden />
                        <h2 className="mt-2 text-xs font-semibold text-axi-text">browser extension</h2>
                        <p className="mt-1 text-[11px] leading-relaxed text-axi-muted">
                            {extensionAvailable
                                ? 'A NIP-07 signer was detected on this page.'
                                : 'No NIP-07 signer detected — install one, then reload.'}
                        </p>
                        <button
                            type="button"
                            onClick={() => void signInWithExtension()}
                            disabled={busy !== null || !extensionAvailable}
                            className="mt-3 inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2.5 py-1.5 text-[11px] text-axi-muted transition-colors hover:border-axi-amber hover:text-axi-amber disabled:opacity-60"
                        >
                            {busy === 'extension' ? (
                                <RefreshCw className="size-3 animate-spin" aria-hidden />
                            ) : (
                                <ShieldCheck className="size-3" aria-hidden />
                            )}
                            use extension
                        </button>
                    </div>
                </div>

                {notice ? (
                    <p
                        className={cn(
                            'mt-4 flex items-start gap-1.5 text-[11px]',
                            notice.tone === 'ok' ? 'text-axi-emerald-glow' : 'text-axi-rose',
                        )}
                    >
                        {notice.tone === 'ok' ? (
                            <Check className="mt-0.5 size-3 shrink-0" aria-hidden />
                        ) : (
                            <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                        )}
                        {notice.text}
                    </p>
                ) : null}

                <footer className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-axi-line pt-3 text-[11px] text-axi-muted">
                    <span>Keys are stored in this browser&apos;s localStorage under axi:nostr:secret.</span>
                    <button
                        type="button"
                        onClick={() => router.push(npub ? '/market' : '/docs')}
                        className="underline decoration-dotted hover:text-axi-text"
                    >
                        {npub ? 'back to the marketplace' : 'how axi works →'}
                    </button>
                </footer>
            </section>
        </main>
    );
}
