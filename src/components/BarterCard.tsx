'use client';

import { useCallback, useState } from 'react';
import {
    ArrowRightLeft,
    Briefcase,
    Check,
    Copy,
    Layers,
    Lock,
    MessageSquare,
    Package,
    Send,
    ShieldCheck,
    Undo2,
    Wallet,
} from 'lucide-react';
import { ZkBadge } from './ZkBadge';
import { holdsCommitment } from '@/lib/escrow-actions';
import { cn, formatSats, relativeTime, shortHex } from '@/lib/format';
import { toHexPubkey, toNpub } from '@/lib/nostr';
import type { BarterOffer, EscrowState, Hex } from '@/types';

export interface BarterCardProps {
    offer: BarterOffer;
    /** Hex pubkey of the signed-in identity — drives owner/recipient actions. */
    viewerPubkey?: Hex | null;
    /** Start an encrypted thread with the publisher. */
    onOpenChat?: (offer: BarterOffer) => void;
    /** Redeem a legacy plaintext escrow token attached to this listing. */
    onRedeem?: (offer: BarterOffer) => void;
    /** Owner only: seal the committed token to one counterparty. */
    onReleaseEscrow?: (offer: BarterOffer, recipient: Hex) => void;
    /** Recipient only: open the seal, check the hash, spend at the mint. */
    onRedeemEscrow?: (offer: BarterOffer) => void;
    /** Owner only: pull an unopened seal back. */
    onRevokeEscrow?: (offer: BarterOffer) => void;
    /** Disables the escrow buttons while a transition is in flight. */
    escrowBusy?: boolean;
    className?: string;
}

const STATUS_TONE: Record<string, string> = {
    open: 'border-axi-emerald-dim text-axi-emerald-glow',
    pending: 'border-axi-amber/40 text-axi-amber',
    settled: 'border-axi-line-bright text-axi-muted',
};

const ESCROW_TONE: Record<EscrowState, { className: string; label: string }> = {
    none: { className: 'border-axi-line text-axi-muted', label: 'no escrow' },
    committed: { className: 'border-axi-emerald-dim bg-axi-emerald/10 text-axi-emerald-glow', label: 'escrow locked' },
    released: { className: 'border-axi-cyan/40 bg-axi-cyan/10 text-axi-cyan', label: 'released to seller' },
    redeemed: { className: 'border-axi-line-bright text-axi-muted', label: 'redeemed' },
};

function mintHost(url: string): string {
    if (!url) return 'no mint';
    try {
        return new URL(url).host;
    } catch {
        return url;
    }
}

function deadlineLabel(unixSeconds: number): string {
    const delta = unixSeconds * 1000 - Date.now();
    if (delta <= 0) return 'past due';
    const days = Math.ceil(delta / 86_400_000);
    return `due in ${days}d`;
}

/** A single Kind 31112 listing — goods or services. */
export function BarterCard({
    offer,
    viewerPubkey,
    onOpenChat,
    onRedeem,
    onReleaseEscrow,
    onRedeemEscrow,
    onRevokeEscrow,
    escrowBusy,
    className,
}: BarterCardProps) {
    const [copied, setCopied] = useState<'token' | 'silent' | 'commitment' | null>(null);
    const [releaseTo, setReleaseTo] = useState('');
    const [askingRecipient, setAskingRecipient] = useState(false);
    const [releaseError, setReleaseError] = useState<string | null>(null);

    const copy = useCallback(async (value: string, kind: 'token' | 'silent' | 'commitment') => {
        try {
            await navigator.clipboard.writeText(value);
            setCopied(kind);
            setTimeout(() => setCopied(null), 1600);
        } catch {
            setCopied(null);
        }
    }, []);

    const status = offer.status ?? 'open';
    const isService = offer.kind === 'service';
    const escrow = offer.escrow;
    const escrowStyle = ESCROW_TONE[escrow?.state ?? 'none'];
    const milestones = offer.milestones ?? [];
    const releasedCount = milestones.filter((milestone) => milestone.status === 'released').length;
    const milestoneTotal = milestones.reduce((total, milestone) => total + milestone.amountSat, 0);

    const isOwner = Boolean(viewerPubkey) && offer.pubkey === viewerPubkey;
    const isRecipient = Boolean(viewerPubkey) && escrow?.sealedTo === viewerPubkey;
    // Releasing needs the plaintext behind the published hash, which only ever
    // lives on the device that locked it — so offer the button only there.
    const holdsLock = holdsCommitment(escrow);
    const canRelease = Boolean(isOwner && escrow?.state === 'committed' && holdsLock && onReleaseEscrow);
    const canRevoke = Boolean(isOwner && escrow?.state === 'released' && onRevokeEscrow);
    const canRedeem = Boolean(isRecipient && escrow?.state === 'released' && onRedeemEscrow);
    const lockElsewhere = Boolean(isOwner && escrow?.state === 'committed' && !holdsLock);
    const showSealInfo =
        escrow?.state === 'released' && !canRelease && !canRedeem && !canRevoke;

    const confirmRelease = useCallback(() => {
        setReleaseError(null);
        const recipient = toHexPubkey(releaseTo);
        if (!recipient) {
            setReleaseError('Enter an npub1… code or a 64-character hex pubkey.');
            return;
        }
        if (recipient === viewerPubkey) {
            setReleaseError('That is your own key — sealing to yourself changes nothing.');
            return;
        }
        onReleaseEscrow?.(offer, recipient);
        setAskingRecipient(false);
    }, [offer, onReleaseEscrow, releaseTo, viewerPubkey]);

    return (
        <article className={cn('panel flex flex-col gap-3 p-4', className)}>
            <header className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <span
                        className={cn(
                            'mb-1.5 inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wider',
                            isService ? 'border-axi-cyan/40 bg-axi-cyan/10 text-axi-cyan' : 'border-axi-line text-axi-muted',
                        )}
                    >
                        {isService ? <Briefcase className="size-3" aria-hidden /> : <Package className="size-3" aria-hidden />}
                        {isService ? (offer.role === 'hiring' ? 'hiring' : 'service') : 'product'}
                    </span>
                    <h3 className="text-sm font-semibold text-axi-text">{offer.title}</h3>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                    <span
                        className={cn(
                            'rounded border px-1.5 py-0.5 text-[10px] uppercase tracking-wider',
                            STATUS_TONE[status] ?? STATUS_TONE.settled,
                        )}
                    >
                        {status}
                    </span>
                    <span className="text-[10px] text-axi-muted">{relativeTime(offer.createdAt)}</span>
                </div>
            </header>

            <div className="flex items-center gap-2 text-xs">
                <span className="rounded bg-axi-panel-2 px-2 py-1 text-axi-text">{offer.give || '—'}</span>
                <ArrowRightLeft className="size-3.5 shrink-0 text-axi-emerald" aria-hidden />
                <span className="rounded bg-axi-panel-2 px-2 py-1 text-axi-text">{offer.want || '—'}</span>
            </div>

            {/* ── service block ─────────────────────────────────────────────── */}
            {isService && offer.service ? (
                <div className="space-y-1.5 rounded border border-axi-line bg-axi-void/50 p-2 text-[11px]">
                    <p className="text-axi-text">
                        <span className="text-axi-muted">delivers </span>
                        {offer.service.deliverable}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-axi-muted">
                        <span>{offer.service.category}</span>
                        {offer.service.duration ? <span>{offer.service.duration}</span> : null}
                        {offer.service.deadline ? <span className="text-axi-amber">{deadlineLabel(offer.service.deadline)}</span> : null}
                    </p>
                    {offer.service.skills?.length ? (
                        <p className="flex flex-wrap gap-1">
                            {offer.service.skills.map((skill) => (
                                <span key={skill} className="rounded bg-axi-panel-2 px-1.5 py-0.5 text-[10px] text-axi-muted">
                                    {skill}
                                </span>
                            ))}
                        </p>
                    ) : null}
                </div>
            ) : null}

            <dl className="grid grid-cols-2 gap-2 text-[11px] text-axi-muted">
                <div>
                    <dt className="inline">amount </dt>
                    <dd className="inline font-mono text-axi-emerald-glow">{formatSats(offer.amountSat)}</dd>
                </div>
                <div className="truncate">
                    <dt className="inline">mint </dt>
                    <dd className="inline font-mono text-axi-text" title={offer.mint}>
                        {mintHost(offer.mint)}
                    </dd>
                </div>
            </dl>

            {offer.notes ? <p className="text-xs leading-relaxed text-axi-muted">{offer.notes}</p> : null}

            {/* ── milestone schedule ────────────────────────────────────────── */}
            {milestones.length > 0 ? (
                <div className="rounded border border-axi-line bg-axi-void/50 p-2">
                    <p className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-axi-muted">
                        <Layers className="size-3" aria-hidden />
                        milestones · {releasedCount}/{milestones.length} released · {formatSats(milestoneTotal)}
                    </p>
                    <ul className="mt-2 space-y-1">
                        {milestones.map((milestone, index) => (
                            <li key={`${milestone.label}-${index}`} className="flex items-center justify-between gap-2 text-[11px]">
                                <span className={cn('truncate', milestone.status === 'released' ? 'text-axi-muted line-through' : 'text-axi-text')}>
                                    {index + 1}. {milestone.label}
                                </span>
                                <span className="shrink-0 font-mono text-axi-muted">{formatSats(milestone.amountSat)}</span>
                            </li>
                        ))}
                    </ul>
                    <div className="mt-2 h-1 w-full overflow-hidden rounded bg-axi-panel-2">
                        <div
                            className="h-full bg-axi-emerald transition-all"
                            style={{ width: `${milestones.length ? (releasedCount / milestones.length) * 100 : 0}%` }}
                        />
                    </div>
                </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
                <ZkBadge payload={offer.zk} />

                {/* Escrow state: committed funds are provable from the hash alone. */}
                <span
                    className={cn(
                        'inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px]',
                        escrowStyle.className,
                    )}
                    title={escrow?.commitment}
                >
                    <Lock className="size-3" aria-hidden />
                    {escrow && escrow.state !== 'none' ? formatSats(escrow.amountSat) : escrowStyle.label}
                </span>

                {escrow?.commitment ? (
                    <button
                        type="button"
                        onClick={() => copy(escrow.commitment as string, 'commitment')}
                        className="inline-flex items-center gap-1.5 rounded border border-axi-line px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow"
                    >
                        {copied === 'commitment' ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
                        {copied === 'commitment' ? 'copied' : 'sha256 commitment'}
                    </button>
                ) : null}

                {offer.silentAddress ? (
                    <button
                        type="button"
                        onClick={() => copy(offer.silentAddress as string, 'silent')}
                        title={offer.silentAddress}
                        className="inline-flex items-center gap-1.5 rounded border border-axi-line px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-cyan hover:text-axi-cyan"
                    >
                        {copied === 'silent' ? (
                            <Check className="size-3" aria-hidden />
                        ) : (
                            <Copy className="size-3" aria-hidden />
                        )}
                        {copied === 'silent' ? 'copied' : `sp1 ${shortHex(offer.silentAddress, 6, 4)}`}
                    </button>
                ) : null}

                {offer.cashuToken ? (
                    <>
                        <button
                            type="button"
                            onClick={() => copy(offer.cashuToken as string, 'token')}
                            className="inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/5 px-2 py-1 text-[11px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/15"
                        >
                            {copied === 'token' ? (
                                <Check className="size-3" aria-hidden />
                            ) : (
                                <Copy className="size-3" aria-hidden />
                            )}
                            {copied === 'token' ? 'copied' : 'copy escrow token'}
                        </button>
                        {onRedeem ? (
                            <button
                                type="button"
                                onClick={() => onRedeem(offer)}
                                className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow"
                            >
                                <Wallet className="size-3" aria-hidden />
                                redeem
                            </button>
                        ) : null}
                    </>
                ) : null}
            </div>

            {/* ── escrow transitions ───────────────────────────────────────── */}
            {canRelease || canRevoke || canRedeem || showSealInfo || lockElsewhere ? (
                <div className="space-y-2 rounded border border-axi-line bg-axi-void/50 p-2">
                    <p className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-axi-muted">
                        <Lock className="size-3" aria-hidden />
                        escrow · {escrowStyle.label}
                        {escrow ? ` · ${formatSats(escrow.amountSat)}` : ''}
                    </p>

                    {lockElsewhere ? (
                        <p className="text-[10px] leading-relaxed text-axi-muted">
                            You published this commitment, but the plaintext token is not in this browser — lock and
                            release it from the device that funded it.
                        </p>
                    ) : null}

                    {canRelease && !askingRecipient ? (
                        <button
                            type="button"
                            onClick={() => setAskingRecipient(true)}
                            disabled={escrowBusy}
                            className="inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2 py-1 text-[11px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                        >
                            <Send className="size-3" aria-hidden />
                            release to counterparty
                        </button>
                    ) : null}

                    {canRelease && askingRecipient ? (
                        <div className="space-y-1.5">
                            <input
                                value={releaseTo}
                                onChange={(event) => setReleaseTo(event.target.value)}
                                placeholder="npub1… of whoever you are releasing to"
                                className="w-full rounded border border-axi-line bg-axi-void px-2 py-1.5 font-mono text-[10px] text-axi-text outline-none placeholder:text-axi-muted focus:border-axi-emerald-dim"
                            />
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={confirmRelease}
                                    disabled={escrowBusy || !releaseTo.trim()}
                                    className="inline-flex items-center gap-1 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2 py-1 text-[10px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                                >
                                    <Send className="size-3" aria-hidden />
                                    seal &amp; publish
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAskingRecipient(false);
                                        setReleaseError(null);
                                    }}
                                    className="rounded border border-axi-line px-2 py-1 text-[10px] text-axi-muted transition-colors hover:text-axi-text"
                                >
                                    cancel
                                </button>
                            </div>
                            {releaseError ? <p className="text-[10px] text-axi-rose">{releaseError}</p> : null}
                        </div>
                    ) : null}

                    {canRedeem ? (
                        <button
                            type="button"
                            onClick={() => onRedeemEscrow?.(offer)}
                            disabled={escrowBusy}
                            className="inline-flex items-center gap-1.5 rounded border border-axi-cyan/40 bg-axi-cyan/10 px-2 py-1 text-[11px] text-axi-cyan transition-colors hover:bg-axi-cyan/20 disabled:opacity-60"
                        >
                            <Wallet className="size-3" aria-hidden />
                            open seal &amp; redeem
                        </button>
                    ) : null}

                    {canRevoke ? (
                        <button
                            type="button"
                            onClick={() => onRevokeEscrow?.(offer)}
                            disabled={escrowBusy}
                            className="inline-flex items-center gap-1.5 rounded border border-axi-line px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-amber/40 hover:text-axi-amber disabled:opacity-60"
                        >
                            <Undo2 className="size-3" aria-hidden />
                            revoke seal
                        </button>
                    ) : null}

                    {showSealInfo ? (
                        <p className="text-[10px] text-axi-muted">
                            sealed to{' '}
                            <span className="font-mono text-axi-text">
                                {escrow?.sealedTo ? shortHex(toNpub(escrow.sealedTo), 10, 6) : '—'}
                            </span>
                        </p>
                    ) : null}
                </div>
            ) : null}

            <footer className="flex items-center justify-between gap-2 border-t border-axi-line pt-3">
                <span className="inline-flex items-center gap-1.5 text-[10px] text-axi-muted">
                    <ShieldCheck className="size-3" aria-hidden />
                    {shortHex(toNpub(offer.pubkey), 12, 6)}
                </span>
                {onOpenChat ? (
                    <button
                        type="button"
                        onClick={() => onOpenChat(offer)}
                        className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-cyan hover:text-axi-cyan"
                    >
                        <MessageSquare className="size-3" aria-hidden />
                        encrypted chat
                    </button>
                ) : null}
            </footer>
        </article>
    );
}

export default BarterCard;
