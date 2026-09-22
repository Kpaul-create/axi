'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
    Check,
    Copy,
    LoaderCircle,
    Lock,
    Plus,
    RefreshCw,
    Send,
    ShieldAlert,
    Trash2,
    TriangleAlert,
    Undo2,
    Wallet,
} from 'lucide-react';
import { CashuFaucetButton } from '@/components/CashuFaucetButton';
import { balanceOf, mintUrl, redeemToken, validateToken } from '@/lib/cashu';
import {
    PHASE_LABEL,
    commitmentOf,
    contractTotals,
    fundContract,
    loadContracts,
    refundMilestone,
    releaseMilestone,
    removeContract,
    validateTokens,
    verifyCommitment,
} from '@/lib/escrow';
import { cn, formatSats } from '@/lib/format';
import { toHexPubkey } from '@/lib/nostr';
import { afterMount } from '@/lib/react';
import type { EscrowContract, EscrowPhase } from '@/types';

const inputClass =
    'w-full rounded border border-axi-line bg-axi-void px-3 py-2 text-xs text-axi-text outline-none placeholder:text-axi-muted focus:border-axi-emerald-dim';

const PHASE_TONE: Record<EscrowPhase, string> = {
    draft: 'border-axi-line text-axi-muted',
    funded: 'border-axi-emerald-dim bg-axi-emerald/10 text-axi-emerald-glow',
    active: 'border-axi-cyan/40 bg-axi-cyan/10 text-axi-cyan',
    settled: 'border-axi-line-bright text-axi-muted',
    refunded: 'border-axi-amber/40 bg-axi-amber/10 text-axi-amber',
    disputed: 'border-axi-rose/40 bg-axi-rose/10 text-axi-rose',
};

interface MilestoneDraft {
    label: string;
    amountSat: string;
}

/**
 * Escrow vault for freelancers and their clients.
 *
 * The client locks one Cashu token per milestone; the vault is the only place
 * those tokens exist. Releasing hands a token over, refunding keeps it, and the
 * freelancer redeems at the mint — no third party sits in the middle.
 */
export default function EscrowPage() {
    const [contracts, setContracts] = useState<EscrowContract[]>([]);
    const [balance, setBalance] = useState(0);
    const [loaded, setLoaded] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);

    /* new contract form */
    const [title, setTitle] = useState('');
    const [counterparty, setCounterparty] = useState('');
    const [milestones, setMilestones] = useState<MilestoneDraft[]>([{ label: 'discovery', amountSat: '1000' }]);

    /* freelancer side */
    const [incoming, setIncoming] = useState('');
    const [incomingCommitment, setIncomingCommitment] = useState('');
    const [incomingState, setIncomingState] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

    const refresh = useCallback(() => {
        setContracts(loadContracts());
        setBalance(balanceOf().amountSat);
        setLoaded(true);
    }, []);

    useEffect(() => {
        return afterMount(refresh);
    }, [refresh]);

    const total = useMemo(
        () => milestones.reduce((sum, row) => sum + (Math.floor(Number(row.amountSat)) || 0), 0),
        [milestones],
    );

    const updateRow = (index: number, patch: Partial<MilestoneDraft>) => {
        setMilestones((rows) => rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
    };

    const create = useCallback(
        async (event: React.FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            setError(null);
            setNotice(null);

            if (counterparty.trim() && !toHexPubkey(counterparty)) {
                setError('Counterparty must be an npub1… code or a 64-character hex pubkey.');
                return;
            }

            setBusy('fund');
            try {
                const contract = await fundContract({
                    title,
                    counterparty: counterparty.trim(),
                    role: 'hiring',
                    milestones: milestones.map((row) => ({
                        label: row.label.trim(),
                        amountSat: Math.floor(Number(row.amountSat)) || 0,
                    })),
                });
                setBalance(balanceOf().amountSat);
                refresh();
                setTitle('');
                setCounterparty('');
                setMilestones([{ label: 'discovery', amountSat: '1000' }]);
                setNotice(`locked ${contract.milestones.length} milestone(s) for "${contract.title}"`);
            } catch (caught) {
                setError((caught as Error).message);
            } finally {
                setBusy(null);
            }
        },
        [counterparty, milestones, refresh, title],
    );

    const run = useCallback(
        async (key: string, action: () => void) => {
            setBusy(key);
            setError(null);
            try {
                action();
                refresh();
            } catch (caught) {
                setError((caught as Error).message);
            } finally {
                setBusy(null);
            }
        },
        [refresh],
    );

    const release = useCallback(
        (contract: EscrowContract, index: number) => {
            run(`release:${contract.id}:${index}`, () => {
                const result = releaseMilestone(contract, index);
                setContracts((current) => current.map((entry) => (entry.id === result.contract.id ? result.contract : entry)));
                setNotice(`milestone ${index + 1} released — paste the token into the encrypted chat`);
                void navigator.clipboard
                    .writeText(result.token)
                    .then(() => setNotice((text) => (text ? `${text} (copied to clipboard)` : text)))
                    .catch(() => undefined);
            });
        },
        [run],
    );

    const refund = useCallback(
        (contract: EscrowContract, index: number) => {
            run(`refund:${contract.id}:${index}`, () => {
                refundMilestone(contract, index);
                setNotice(`milestone ${index + 1} refunded — the token never left your vault`);
            });
        },
        [run],
    );

    const destroy = useCallback(
        (contract: EscrowContract) => {
            run(`remove:${contract.id}`, () => {
                removeContract(contract.id);
                setNotice(`removed "${contract.title}" from the local vault`);
            });
        },
        [run],
    );

    /** Freelancer side: validate, then take custody of a released token. */
    const redeemIncoming = useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setIncomingState({ tone: 'ok', text: 'checking the token against the mint…' });
        try {
            const validation = await validateToken(incoming.trim());
            if (!validation.valid) {
                setIncomingState({ tone: 'error', text: validation.reason ?? 'The mint rejected this token.' });
                return;
            }
            const proofs = await redeemToken(incoming.trim());
            setBalance(balanceOf().amountSat);
            setIncoming('');
            setIncomingState({
                tone: 'ok',
                text: `redeemed ${formatSats(validation.amountSat)} · ${proofs.length} proof(s) in your vault`,
            });
        } catch (caught) {
            setIncomingState({ tone: 'error', text: (caught as Error).message });
        }
    }, [incoming]);

    /** Optional pre-check: does the pasted set hash to the published commitment? */
    const checkCommitment = useCallback(async () => {
        const tokens = incoming
            .split(/[\n,]+/)
            .map((entry) => entry.trim())
            .filter(Boolean);
        setBusy('commit');
        try {
            if (incomingCommitment.trim() && !verifyCommitment(tokens, incomingCommitment.trim())) {
                setIncomingState({
                    tone: 'error',
                    text: `hash mismatch — sha256 of the pasted token(s) is ${commitmentOf(tokens).slice(0, 24)}…`,
                });
                return;
            }
            const results = await validateTokens(tokens);
            const bad = results.find((result) => !result.valid);
            setIncomingState(
                bad
                    ? { tone: 'error', text: bad.reason ?? 'One of the tokens is not spendable.' }
                    : { tone: 'ok', text: `mint reports ${results.length} unspent token(s)` },
            );
        } catch (caught) {
            setIncomingState({ tone: 'error', text: (caught as Error).message });
        } finally {
            setBusy(null);
        }
    }, [incoming, incomingCommitment]);

    return (
        <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-6">
            <section className="panel scanlines p-4">
                <div className="flex items-center justify-between gap-3">
                    <h1 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                        <Lock className="size-4 text-axi-emerald" aria-hidden />
                        escrow vault
                    </h1>
                    <button
                        type="button"
                        onClick={refresh}
                        className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow"
                    >
                        <RefreshCw className="size-3.5" aria-hidden />
                        refresh
                    </button>
                </div>

                <p className="mt-2 max-w-3xl text-[11px] leading-relaxed text-axi-muted">
                    Split a freelance payment into milestones, lock them from your balance, and release each one as
                    the work lands. Tokens live only in this browser: an unreleased milestone is a refund that needs
                    nobody&apos;s permission.
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-axi-muted">
                    <span>
                        vault <span className="font-mono text-axi-emerald-glow">{formatSats(balance)}</span>
                    </span>
                    <span>
                        mint <span className="font-mono text-axi-text">{mintUrl()}</span>
                    </span>
                    <span>
                        contracts <span className="font-mono text-axi-text">{contracts.length}</span>
                    </span>
                    <CashuFaucetButton
                        className="-mt-1 border-0 bg-transparent p-0 shadow-none"
                        onMinted={() => setBalance(balanceOf().amountSat)}
                    />
                </div>
            </section>

            {notice ? (
                <p className="rounded border border-axi-line bg-axi-panel-2 px-3 py-2 text-[11px] text-axi-muted">{notice}</p>
            ) : null}
            {error ? (
                <p className="flex items-start gap-1.5 rounded border border-axi-rose/40 bg-axi-rose/5 px-3 py-2 text-[11px] text-axi-rose">
                    <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                    {error}
                </p>
            ) : null}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[3fr_2fr]">
                {/* ── contracts ─────────────────────────────────────────── */}
                <section className="space-y-3">
                    <h2 className="text-[11px] uppercase tracking-widest text-axi-muted">contracts</h2>

                    {!loaded ? (
                        <p className="inline-flex items-center gap-2 text-xs text-axi-muted">
                            <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                            reading the local vault…
                        </p>
                    ) : contracts.length === 0 ? (
                        <div className="panel p-6 text-center">
                            <p className="prompt-line text-xs text-axi-muted">
                                no contracts yet — lock your first milestone
                            </p>
                            <p className="mt-2 text-[11px] text-axi-muted">
                                Or browse <Link href="/market" className="text-axi-emerald-glow underline decoration-dotted">the marketplace</Link>{' '}
                                for work that already carries escrow.
                            </p>
                        </div>
                    ) : (
                        contracts.map((contract) => {
                            const totals = contractTotals(contract);
                            return (
                                <article key={contract.id} className="panel p-4">
                                    <header className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <h3 className="truncate text-sm font-semibold text-axi-text">{contract.title}</h3>
                                            <p className="mt-0.5 truncate font-mono text-[10px] text-axi-muted">
                                                {contract.counterparty || 'counterparty not set yet'}
                                            </p>
                                        </div>
                                        <span
                                            className={cn(
                                                'shrink-0 rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wider',
                                                PHASE_TONE[contract.phase],
                                            )}
                                        >
                                            {PHASE_LABEL[contract.phase]}
                                        </span>
                                    </header>

                                    <p className="mt-2 text-[11px] text-axi-muted">
                                        locked <span className="font-mono text-axi-text">{formatSats(totals.lockedSat)}</span> · released{' '}
                                        <span className="font-mono text-axi-emerald-glow">{formatSats(totals.releasedSat)}</span> · held{' '}
                                        <span className="font-mono text-axi-amber">{formatSats(totals.heldSat)}</span>
                                    </p>

                                    <div className="mt-3 h-1 w-full overflow-hidden rounded bg-axi-panel-2">
                                        <div
                                            className="h-full bg-axi-emerald transition-all"
                                            style={{ width: `${totals.total ? (totals.releasedCount / totals.total) * 100 : 0}%` }}
                                        />
                                    </div>

                                    <ul className="mt-3 space-y-2">
                                        {contract.milestones.map((milestone, index) => (
                                            <li
                                                key={`${milestone.label}-${index}`}
                                                className="flex flex-wrap items-center justify-between gap-2 rounded border border-axi-line bg-axi-void/50 px-2 py-1.5"
                                            >
                                                <span className="min-w-0">
                                                    <span className="block truncate text-[11px] text-axi-text">
                                                        {index + 1}. {milestone.label}
                                                    </span>
                                                    <span className="font-mono text-[10px] text-axi-muted">
                                                        {formatSats(milestone.amountSat)} · {milestone.status}
                                                    </span>
                                                </span>
                                                <span className="flex shrink-0 gap-1.5">
                                                    {milestone.status === 'locked' ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => release(contract, index)}
                                                                disabled={busy !== null}
                                                                className="inline-flex items-center gap-1 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2 py-1 text-[10px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                                                            >
                                                                <Send className="size-3" aria-hidden />
                                                                release
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => refund(contract, index)}
                                                                disabled={busy !== null}
                                                                className="inline-flex items-center gap-1 rounded border border-axi-line px-2 py-1 text-[10px] text-axi-muted transition-colors hover:border-axi-amber/40 hover:text-axi-amber disabled:opacity-60"
                                                            >
                                                                <Undo2 className="size-3" aria-hidden />
                                                                refund
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <span
                                                            className={cn(
                                                                'inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px]',
                                                                milestone.status === 'released'
                                                                    ? 'border-axi-cyan/40 text-axi-cyan'
                                                                    : 'border-axi-amber/40 text-axi-amber',
                                                            )}
                                                        >
                                                            {milestone.status === 'released' ? (
                                                                <Check className="size-3" aria-hidden />
                                                            ) : (
                                                                <Undo2 className="size-3" aria-hidden />
                                                            )}
                                                            {milestone.status}
                                                        </span>
                                                    )}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>

                                    <footer className="mt-3 flex items-center justify-between border-t border-axi-line pt-2">
                                        <span className="text-[10px] text-axi-muted">
                                            {totals.releasedCount}/{totals.total} released
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => destroy(contract)}
                                            disabled={busy !== null}
                                            className="inline-flex items-center gap-1 text-[10px] text-axi-muted transition-colors hover:text-axi-rose disabled:opacity-60"
                                        >
                                            <Trash2 className="size-3" aria-hidden />
                                            remove
                                        </button>
                                    </footer>
                                </article>
                            );
                        })
                    )}
                </section>

                {/* ── side panels ──────────────────────────────────────── */}
                <aside className="space-y-4">
                    <section className="panel p-4">
                        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                            <Plus className="size-4 text-axi-emerald" aria-hidden />
                            new contract
                        </h2>

                        <form onSubmit={create} className="mt-3 space-y-3">
                            <label className="block space-y-1">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">project</span>
                                <input
                                    value={title}
                                    onChange={(event) => setTitle(event.target.value)}
                                    placeholder="nostr relay dashboard"
                                    className={inputClass}
                                    required
                                />
                            </label>

                            <label className="block space-y-1">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">
                                    freelancer (npub, optional)
                                </span>
                                <input
                                    value={counterparty}
                                    onChange={(event) => setCounterparty(event.target.value)}
                                    placeholder="npub1…"
                                    className={cn(inputClass, 'font-mono')}
                                />
                            </label>

                            <div className="space-y-2">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">milestones</span>
                                {milestones.map((row, index) => (
                                    <div key={index} className="flex items-center gap-2">
                                        <input
                                            value={row.label}
                                            onChange={(event) => updateRow(index, { label: event.target.value })}
                                            placeholder={`milestone ${index + 1}`}
                                            className={cn(inputClass, 'flex-1')}
                                        />
                                        <input
                                            value={row.amountSat}
                                            onChange={(event) => updateRow(index, { amountSat: event.target.value })}
                                            inputMode="numeric"
                                            pattern="[0-9]*"
                                            aria-label={`milestone ${index + 1} amount in sats`}
                                            className={cn(inputClass, 'w-24 text-right')}
                                        />
                                        <button
                                            type="button"
                                            aria-label={`remove milestone ${index + 1}`}
                                            onClick={() => setMilestones((rows) => rows.filter((_, position) => position !== index))}
                                            disabled={milestones.length === 1}
                                            className="rounded border border-axi-line px-2 py-2 text-axi-muted transition-colors hover:border-axi-rose/40 hover:text-axi-rose disabled:opacity-40"
                                        >
                                            <Trash2 className="size-3" aria-hidden />
                                        </button>
                                    </div>
                                ))}
                                <div className="flex items-center justify-between">
                                    <button
                                        type="button"
                                        onClick={() => setMilestones((rows) => [...rows, { label: '', amountSat: '0' }])}
                                        className="inline-flex items-center gap-1 text-[10px] text-axi-muted transition-colors hover:text-axi-emerald-glow"
                                    >
                                        <Plus className="size-3" aria-hidden />
                                        add milestone
                                    </button>
                                    <span className="text-[10px] text-axi-muted">
                                        total <span className="font-mono text-axi-emerald-glow">{formatSats(total)}</span>
                                    </span>
                                </div>
                            </div>

                            <button
                                type="submit"
                                disabled={busy !== null}
                                className="inline-flex w-full items-center justify-center gap-2 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-3 py-2 text-xs text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                            >
                                {busy === 'fund' ? (
                                    <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                                ) : (
                                    <Wallet className="size-3.5" aria-hidden />
                                )}
                                lock {formatSats(total)} from balance
                            </button>
                            <p className="text-[10px] leading-relaxed text-axi-muted">
                                Needs at least that much in your vault — grab test sats from the faucet above.
                            </p>
                        </form>
                    </section>

                    <section className="panel p-4">
                        <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                            <Send className="size-4 text-axi-cyan" aria-hidden />
                            redeem a release
                        </h2>
                        <p className="mt-2 text-[11px] leading-relaxed text-axi-muted">
                            Freelancer side: paste the token a client released. It is checked against the mint before
                            anything is claimed.
                        </p>

                        <form onSubmit={redeemIncoming} className="mt-3 space-y-2">
                            <textarea
                                value={incoming}
                                onChange={(event) => setIncoming(event.target.value)}
                                rows={3}
                                placeholder="cashuB… (or several, one per line)"
                                className={cn(inputClass, 'font-mono text-[10px]')}
                            />
                            <label className="block space-y-1">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">
                                    expected sha256 commitment (optional)
                                </span>
                                <input
                                    value={incomingCommitment}
                                    onChange={(event) => setIncomingCommitment(event.target.value)}
                                    placeholder="hex…"
                                    className={cn(inputClass, 'font-mono text-[10px]')}
                                />
                            </label>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => void checkCommitment()}
                                    disabled={busy !== null || !incoming.trim()}
                                    className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2.5 py-1.5 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow disabled:opacity-60"
                                >
                                    {busy === 'commit' ? (
                                        <LoaderCircle className="size-3 animate-spin" aria-hidden />
                                    ) : (
                                        <ShieldAlert className="size-3" aria-hidden />
                                    )}
                                    verify
                                </button>
                                <button
                                    type="submit"
                                    disabled={!incoming.trim()}
                                    className="inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2.5 py-1.5 text-[11px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                                >
                                    <Check className="size-3" aria-hidden />
                                    redeem
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!incoming.trim()) return;
                                        void navigator.clipboard
                                            .writeText(incoming.trim())
                                            .then(() => setIncomingState({ tone: 'ok', text: 'token copied' }))
                                            .catch(() => undefined);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded border border-axi-line px-2.5 py-1.5 text-[11px] text-axi-muted transition-colors hover:text-axi-text"
                                >
                                    <Copy className="size-3" aria-hidden />
                                    copy
                                </button>
                            </div>
                        </form>

                        {incomingState ? (
                            <p
                                className={cn(
                                    'mt-2 flex items-start gap-1.5 text-[11px]',
                                    incomingState.tone === 'ok' ? 'text-axi-emerald-glow' : 'text-axi-rose',
                                )}
                            >
                                {incomingState.tone === 'ok' ? (
                                    <Check className="mt-0.5 size-3 shrink-0" aria-hidden />
                                ) : (
                                    <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                                )}
                                {incomingState.text}
                            </p>
                        ) : null}
                    </section>
                </aside>
            </div>
        </main>
    );
}
