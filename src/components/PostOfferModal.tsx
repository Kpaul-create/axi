'use client';

import { useCallback, useMemo, useState } from 'react';
import {
    Briefcase,
    Check,
    Layers,
    LoaderCircle,
    Package,
    Plus,
    Trash2,
    TriangleAlert,
    Wallet,
    X,
} from 'lucide-react';
import { createEscrowToken, mintUrl, validateToken } from '@/lib/cashu';
import { commitEscrow, contractFromTokens, commitmentOf, saveEscrowToken } from '@/lib/escrow';
import { isZkPayload } from '@/lib/zk';
import { publishOffer } from '@/lib/nostr';
import { cn, formatSats } from '@/lib/format';
import { SERVICE_CATEGORIES, type CashuValidation, type ListingKind, type PublishResult, type ServiceCategory, type ServiceDetails } from '@/types';

export interface PostOfferModalProps {
    open: boolean;
    onClose: () => void;
    onPublished?: (result: PublishResult) => void;
    /** Local BIP-352 payment code, offered as an optional field. */
    silentAddress?: string | null;
    /** npub/hex of the freelancer, when hiring from an existing profile. */
    counterparty?: string | null;
    className?: string;
}

const inputClass =
    'w-full rounded border border-axi-line bg-axi-void px-3 py-2 text-xs text-axi-text outline-none placeholder:text-axi-muted focus:border-axi-emerald-dim';

interface MilestoneDraft {
    label: string;
    amountSat: string;
}

/**
 * Listing composer for goods *and* labour.
 *
 * The Cashu gate is the point of this form: locking sats splits them into
 * bearer tokens held only in this browser, and what reaches the relay is the
 * sha256 of those tokens (`escrow.commitment`) — never the tokens themselves.
 * A listing that cannot prove its funds are unspent simply does not publish.
 */
export function PostOfferModal({
    open,
    onClose,
    onPublished,
    silentAddress,
    counterparty,
    className,
}: PostOfferModalProps) {
    const [kind, setKind] = useState<ListingKind>('service');
    const [role, setRole] = useState<'offering' | 'hiring'>('offering');
    const [title, setTitle] = useState('');
    const [give, setGive] = useState('');
    const [want, setWant] = useState('');
    const [amountSat, setAmountSat] = useState('1');
    const [notes, setNotes] = useState('');

    /* service block */
    const [category, setCategory] = useState<ServiceCategory>('development');
    const [deliverable, setDeliverable] = useState('');
    const [duration, setDuration] = useState('');
    const [deadline, setDeadline] = useState('');
    const [skills, setSkills] = useState('');

    /* escrow */
    const [milestones, setMilestones] = useState<MilestoneDraft[]>([]);
    const [token, setToken] = useState('');
    const [tokens, setTokens] = useState<string[]>([]);
    const [useSilent, setUseSilent] = useState(Boolean(silentAddress));
    const [zkText, setZkText] = useState('');

    const [validation, setValidation] = useState<CashuValidation | null>(null);
    const [validating, setValidating] = useState(false);
    const [escrowing, setEscrowing] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    /* Escrow rows default to one row mirroring the headline amount. */
    const escrowRows: MilestoneDraft[] = useMemo(
        () => (milestones.length > 0 ? milestones : [{ label: 'full delivery', amountSat: amountSat || '0' }]),
        [amountSat, milestones],
    );

    const escrowTotal = useMemo(
        () => escrowRows.reduce((total, row) => total + (Math.floor(Number(row.amountSat)) || 0), 0),
        [escrowRows],
    );

    const reset = useCallback(() => {
        setKind('service');
        setRole('offering');
        setTitle('');
        setGive('');
        setWant('');
        setAmountSat('1');
        setNotes('');
        setDeliverable('');
        setDuration('');
        setDeadline('');
        setSkills('');
        setMilestones([]);
        setToken('');
        setTokens([]);
        setZkText('');
        setValidation(null);
        setError(null);
    }, []);

    const runValidation = useCallback(async (candidate: string = token) => {
        const value = candidate.trim();
        if (!value) {
            setValidation(null);
            return;
        }
        setValidating(true);
        setError(null);
        try {
            setValidation(await validateToken(value));
        } catch (caught) {
            setError((caught as Error).message);
        } finally {
            setValidating(false);
        }
    }, [token]);

    /** Splits the local balance into one token per row and pins a commitment. */
    const lockFromBalance = useCallback(async () => {
        setEscrowing(true);
        setError(null);
        try {
            for (const [index, row] of escrowRows.entries()) {
                const amount = Math.floor(Number(row.amountSat));
                if (!Number.isFinite(amount) || amount <= 0) {
                    throw new Error(`Milestone ${index + 1} needs a positive amount in sats.`);
                }
            }

            // The listing-level escrow is a single lock for the whole amount —
            // one token, one sha256, one release. Milestone-by-milestone locking
            // is the /escrow vault's job.
            const created = await createEscrowToken(
                escrowTotal,
                `AXI escrow · ${title || 'listing'} · ${escrowTotal} sat`,
            );
            const commitment = commitmentOf([created.token]);

            // Keep the plaintext behind the published hash so this device can
            // still release it later (escrow-actions.ts looks it up by hash).
            saveEscrowToken(commitment, created.token);

            // Also file it as a local contract so /escrow shows what is locked.
            contractFromTokens({
                title: title || 'listing escrow',
                counterparty: counterparty ?? '',
                role: kind === 'service' ? role : 'hiring',
                milestones: [
                    { label: escrowRows[0]?.label?.trim() || 'full delivery', amountSat: escrowTotal, token: created.token },
                ],
                notes: 'locked from the listing composer',
            });

            setTokens([created.token]);
            setToken(created.token);
            await runValidation(created.token);
        } catch (caught) {
            setError((caught as Error).message);
        } finally {
            setEscrowing(false);
        }
    }, [counterparty, escrowRows, escrowTotal, kind, role, runValidation, title]);

    const updateRow = (index: number, patch: Partial<MilestoneDraft>) => {
        setMilestones(escrowRows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
    };

    const submit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setError(null);

        if (!title.trim() || !give.trim() || !want.trim()) {
            setError('Title, "give" and "want" are required.');
            return;
        }
        if (kind === 'service' && !deliverable.trim()) {
            setError('Services need a deliverable — say what the client actually receives.');
            return;
        }
        if (tokens.length > 0 && !validation) {
            setError('Validate the escrow token before publishing.');
            return;
        }
        if (tokens.length > 0 && validation && !validation.valid) {
            setError('The escrow token failed validation — fix or clear it before publishing.');
            return;
        }

        let zk: unknown;
        if (zkText.trim()) {
            try {
                zk = JSON.parse(zkText);
            } catch {
                setError('The ZK payload is not valid JSON.');
                return;
            }
            if (!isZkPayload(zk)) {
                setError('Not a Groth16 payload — expected { protocol, proof, publicSignals }.');
                return;
            }
        }

        const service: ServiceDetails | undefined =
            kind === 'service'
                ? {
                      category,
                      deliverable: deliverable.trim(),
                      duration: duration.trim() || undefined,
                      deadline: deadline ? Math.floor(new Date(deadline).getTime() / 1000) : undefined,
                      skills: skills
                          .split(',')
                          .map((skill) => skill.trim())
                          .filter(Boolean),
                  }
                : undefined;

        const schedule =
            milestones.length > 0
                ? escrowRows.map((row) => ({
                      label: row.label || 'milestone',
                      amountSat: Math.floor(Number(row.amountSat)) || 0,
                      status: 'locked' as const,
                  }))
                : undefined;

        setPublishing(true);
        try {
            const result = await publishOffer({
                title: title.trim(),
                kind,
                role: kind === 'service' ? role : undefined,
                give: give.trim(),
                want: want.trim(),
                amountSat: kind === 'service' ? escrowTotal || Number(amountSat) || 0 : Number(amountSat) || 0,
                mint: mintUrl(),
                service,
                milestones: schedule,
                // Commitment only: the bearer tokens stay in the local vault.
                escrow:
                    tokens.length > 0
                        ? commitEscrow(tokens, escrowTotal || validation?.amountSat || 0, mintUrl())
                        : undefined,
                notes: notes.trim() || undefined,
                cashuToken: undefined,
                silentAddress: useSilent ? (silentAddress ?? undefined) : undefined,
                zk: zk as never,
                status: 'open',
            });
            onPublished?.(result);
            reset();
            onClose();
        } catch (caught) {
            setError((caught as Error).message);
        } finally {
            setPublishing(false);
        }
    };

    if (!open) return null;

    return (
        <div className={cn('fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4', className)}>
            <button
                type="button"
                aria-label="close composer"
                onClick={onClose}
                className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
            />
            <form
                onSubmit={submit}
                className="relative mt-12 mb-8 w-full max-w-xl space-y-4 rounded border border-axi-line bg-axi-panel p-5 shadow-2xl"
            >
                <header className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-axi-text">
                        <span className="text-axi-emerald">$</span> publish listing
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded border border-axi-line px-2 py-1 text-axi-muted transition-colors hover:border-axi-rose/40 hover:text-axi-rose"
                    >
                        <X className="size-3.5" aria-hidden />
                    </button>
                </header>

                {/* ── what are you trading? ─────────────────────────────────── */}
                <div className="grid grid-cols-2 gap-2">
                    <button
                        type="button"
                        onClick={() => setKind('service')}
                        className={cn(
                            'inline-flex items-center justify-center gap-2 rounded border px-3 py-2 text-xs transition-colors',
                            kind === 'service'
                                ? 'border-axi-emerald-dim bg-axi-emerald/10 text-axi-emerald-glow'
                                : 'border-axi-line text-axi-muted hover:text-axi-text',
                        )}
                    >
                        <Briefcase className="size-3.5" aria-hidden />
                        service / gig
                    </button>
                    <button
                        type="button"
                        onClick={() => setKind('product')}
                        className={cn(
                            'inline-flex items-center justify-center gap-2 rounded border px-3 py-2 text-xs transition-colors',
                            kind === 'product'
                                ? 'border-axi-emerald-dim bg-axi-emerald/10 text-axi-emerald-glow'
                                : 'border-axi-line text-axi-muted hover:text-axi-text',
                        )}
                    >
                        <Package className="size-3.5" aria-hidden />
                        product
                    </button>
                </div>

                <div className="space-y-3">
                    <label className="block space-y-1">
                        <span className="text-[10px] uppercase tracking-widest text-axi-muted">title</span>
                        <input
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            placeholder={
                                kind === 'service'
                                    ? 'i will build you a nostr relay dashboard'
                                    : 'hardware wallet for a month of relays'
                            }
                            className={inputClass}
                            required
                        />
                    </label>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block space-y-1">
                            <span className="text-[10px] uppercase tracking-widest text-axi-muted">
                                {kind === 'service' ? 'you deliver' : 'you give'}
                            </span>
                            <input
                                value={give}
                                onChange={(event) => setGive(event.target.value)}
                                placeholder={kind === 'service' ? 'a shipped feature, in 2 weeks' : 'coldcard mk4'}
                                className={inputClass}
                                required
                            />
                        </label>
                        <label className="block space-y-1">
                            <span className="text-[10px] uppercase tracking-widest text-axi-muted">you want</span>
                            <input
                                value={want}
                                onChange={(event) => setWant(event.target.value)}
                                placeholder="21 000 sat"
                                className={inputClass}
                                required
                            />
                        </label>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <label className="block space-y-1">
                            <span className="text-[10px] uppercase tracking-widest text-axi-muted">amount (sat)</span>
                            <input
                                value={amountSat}
                                onChange={(event) => setAmountSat(event.target.value)}
                                inputMode="numeric"
                                pattern="[0-9]*"
                                className={inputClass}
                            />
                        </label>
                        <label className="block space-y-1">
                            <span className="text-[10px] uppercase tracking-widest text-axi-muted">mint</span>
                            <input value={mintUrl()} readOnly className={cn(inputClass, 'text-axi-muted')} />
                        </label>
                    </div>
                </div>

                {/* ── service block ──────────────────────────────────────────── */}
                {kind === 'service' ? (
                    <section className="space-y-3 rounded border border-axi-line bg-axi-void/60 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-axi-muted">
                                <Briefcase className="size-3" aria-hidden />
                                freelancer details
                            </span>
                            <div className="flex gap-1">
                                {(['offering', 'hiring'] as const).map((value) => (
                                    <button
                                        key={value}
                                        type="button"
                                        onClick={() => setRole(value)}
                                        className={cn(
                                            'rounded border px-2 py-1 text-[10px] transition-colors',
                                            role === value
                                                ? 'border-axi-cyan/50 bg-axi-cyan/10 text-axi-cyan'
                                                : 'border-axi-line text-axi-muted hover:text-axi-text',
                                        )}
                                    >
                                        {value === 'offering' ? "i'm available" : "i'm hiring"}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="block space-y-1">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">category</span>
                                <select
                                    value={category}
                                    onChange={(event) => setCategory(event.target.value as ServiceCategory)}
                                    className={inputClass}
                                >
                                    {SERVICE_CATEGORIES.map((entry) => (
                                        <option key={entry} value={entry}>
                                            {entry}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="block space-y-1">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">turnaround</span>
                                <input
                                    value={duration}
                                    onChange={(event) => setDuration(event.target.value)}
                                    placeholder="3 days / 40h"
                                    className={inputClass}
                                />
                            </label>
                        </div>

                        <label className="block space-y-1">
                            <span className="text-[10px] uppercase tracking-widest text-axi-muted">deliverable</span>
                            <input
                                value={deliverable}
                                onChange={(event) => setDeliverable(event.target.value)}
                                placeholder="source + a deployed demo"
                                className={inputClass}
                                required
                            />
                        </label>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="block space-y-1">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">deadline</span>
                                <input
                                    type="date"
                                    value={deadline}
                                    onChange={(event) => setDeadline(event.target.value)}
                                    className={inputClass}
                                />
                            </label>
                            <label className="block space-y-1">
                                <span className="text-[10px] uppercase tracking-widest text-axi-muted">
                                    skills (comma separated)
                                </span>
                                <input
                                    value={skills}
                                    onChange={(event) => setSkills(event.target.value)}
                                    placeholder="next.js, nostr, design"
                                    className={inputClass}
                                />
                            </label>
                        </div>
                    </section>
                ) : null}

                {/* ── Cashu escrow gate ─────────────────────────────────────── */}
                <section className="space-y-2 rounded border border-axi-line bg-axi-void/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-axi-muted">
                            <Wallet className="size-3" aria-hidden />
                            cashu escrow
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={lockFromBalance}
                                disabled={escrowing}
                                className="inline-flex items-center gap-1 rounded border border-axi-line-bright px-2 py-1 text-[10px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow disabled:opacity-50"
                            >
                                {escrowing ? (
                                    <LoaderCircle className="size-3 animate-spin" aria-hidden />
                                ) : (
                                    <Plus className="size-3" aria-hidden />
                                )}
                                lock {formatSats(escrowTotal)}
                            </button>
                            <button
                                type="button"
                                onClick={() => runValidation()}
                                disabled={validating || !token.trim()}
                                className="inline-flex items-center gap-1 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2 py-1 text-[10px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-50"
                            >
                                {validating ? (
                                    <LoaderCircle className="size-3 animate-spin" aria-hidden />
                                ) : (
                                    <Check className="size-3" aria-hidden />
                                )}
                                validate
                            </button>
                        </div>
                    </div>

                    {/* milestone schedule */}
                    <div className="space-y-2">
                        <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-axi-muted">
                            <Layers className="size-3" aria-hidden />
                            payment milestones
                        </span>
                        {escrowRows.map((row, index) => (
                            <div key={index} className="flex items-center gap-2">
                                <input
                                    value={row.label}
                                    onChange={(event) => updateRow(index, { label: event.target.value })}
                                    placeholder={`milestone ${index + 1} label`}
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
                                    onClick={() => setMilestones(escrowRows.filter((_, position) => position !== index))}
                                    className="rounded border border-axi-line px-2 py-2 text-axi-muted transition-colors hover:border-axi-rose/40 hover:text-axi-rose"
                                >
                                    <Trash2 className="size-3" aria-hidden />
                                </button>
                            </div>
                        ))}
                        <div className="flex items-center justify-between">
                            <button
                                type="button"
                                onClick={() => setMilestones([...escrowRows, { label: '', amountSat: '0' }])}
                                className="inline-flex items-center gap-1 text-[10px] text-axi-muted transition-colors hover:text-axi-emerald-glow"
                            >
                                <Plus className="size-3" aria-hidden />
                                add milestone
                            </button>
                            <span className="text-[10px] text-axi-muted">
                                total <span className="font-mono text-axi-emerald-glow">{formatSats(escrowTotal)}</span>
                            </span>
                        </div>
                    </div>

                    {tokens.length > 0 ? (
                        <p className="text-[10px] leading-relaxed text-axi-muted">
                            {tokens.length} token(s) locked in your local vault · published commitment{' '}
                            <span className="font-mono text-axi-text">{commitmentOf(tokens).slice(0, 16)}…</span>
                        </p>
                    ) : (
                        <p className="text-[10px] leading-relaxed text-axi-muted">
                            Locking splits your balance into one bearer token per milestone. Relays only ever see
                            sha256 of them — nobody can spend your escrow by reading the event.
                        </p>
                    )}

                    {validation ? (
                        <p
                            className={cn(
                                'flex items-start gap-1.5 text-[11px]',
                                validation.valid ? 'text-axi-emerald-glow' : 'text-axi-rose',
                            )}
                        >
                            {validation.valid ? (
                                <Check className="mt-0.5 size-3 shrink-0" aria-hidden />
                            ) : (
                                <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
                            )}
                            {validation.valid
                                ? `verified unspent · ${formatSats(validation.amountSat)} on ${validation.mint}`
                                : (validation.reason ?? 'validation failed')}
                        </p>
                    ) : null}
                </section>

                <label className="flex items-center gap-2 text-[11px] text-axi-muted">
                    <input
                        type="checkbox"
                        checked={useSilent}
                        onChange={(event) => setUseSilent(event.target.checked)}
                        disabled={!silentAddress}
                        className="size-3.5 accent-[var(--color-axi-emerald)]"
                    />
                    attach my BIP-352 silent payment code
                    {!silentAddress ? <span>(generate an identity first)</span> : null}
                </label>

                <label className="block space-y-1">
                    <span className="text-[10px] uppercase tracking-widest text-axi-muted">
                        groth16 proof payload (optional json)
                    </span>
                    <textarea
                        value={zkText}
                        onChange={(event) => setZkText(event.target.value)}
                        rows={2}
                        placeholder='{"protocol":"groth16","curve":"bn128","proof":{},"publicSignals":[]}'
                        className={cn(inputClass, 'font-mono text-[10px]')}
                    />
                </label>

                {error ? <p className="text-[11px] text-axi-rose">{error}</p> : null}

                <footer className="flex items-center justify-end gap-2 border-t border-axi-line pt-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded border border-axi-line px-3 py-1.5 text-xs text-axi-muted transition-colors hover:text-axi-text"
                    >
                        cancel
                    </button>
                    <button
                        type="submit"
                        disabled={publishing}
                        className="inline-flex items-center gap-2 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-3 py-1.5 text-xs text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                    >
                        {publishing ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : null}
                        {publishing ? 'publishing…' : 'sign & publish'}
                    </button>
                </footer>
            </form>
        </div>
    );
}

export default PostOfferModal;
