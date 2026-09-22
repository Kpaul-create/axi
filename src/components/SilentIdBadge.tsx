'use client';

import { useCallback, useMemo, useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { cn, shortHex } from '@/lib/format';
import { decodeSilentAddress, isSilentAddress } from '@/lib/silent-payments';
import type { SilentIdentity } from '@/types';

export interface SilentIdBadgeProps {
    /** Full identity (address + private material). Only `address` is ever displayed. */
    identity?: SilentIdentity | null;
    /** Raw `sp1…` code. Used when only the public half is known (other people's listings). */
    address?: string | null;
    /** Optional QR renderer — see the note in the component body. */
    renderQr?: (value: string) => React.ReactNode;
    className?: string;
}

/**
 * BIP-352 contact code.
 *
 * The bech32m `sp1…` string is the whole point: a fresh taproot output key is
 * derived per payment, so publishing this code never lets an observer cluster
 * the recipient's on-chain history.
 *
 * QR: pass `renderQr` to slot in a QR implementation (e.g. `qrcode`). A
 * hand-rolled encoder is deliberately not shipped here — an unverified QR matrix
 * would scan to a *wrong* payment code, which is worse than no QR at all.
 */
export function SilentIdBadge({ identity, address, renderQr, className }: SilentIdBadgeProps) {
    const [copied, setCopied] = useState(false);

    const code = identity?.address.encoded ?? address ?? null;
    const decoded = useMemo(() => {
        if (!code || !isSilentAddress(code)) return null;
        try {
            return decodeSilentAddress(code);
        } catch {
            return null;
        }
    }, [code]);

    const copy = useCallback(async () => {
        if (!code) return;
        try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {
            setCopied(false);
        }
    }, [code]);

    if (!code) {
        return (
            <div className={cn('panel p-4 text-xs text-axi-muted', className)}>
                No silent payment code yet — generate a local identity first.
            </div>
        );
    }

    return (
        <div className={cn('panel p-4', className)}>
            <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest text-axi-muted">
                    <KeyRound className="size-3" aria-hidden />
                    bip-352 silent id
                </span>
                <button
                    type="button"
                    onClick={copy}
                    className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow"
                >
                    {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
                    {copied ? 'copied' : 'copy code'}
                </button>
            </div>

            <p className="mt-3 font-mono text-xs leading-relaxed break-all text-axi-emerald-glow scanlines">
                {code}
            </p>

            {decoded ? (
                <dl className="mt-3 grid grid-cols-1 gap-1 text-[10px] text-axi-muted sm:grid-cols-2">
                    <div>
                        <dt className="inline">scan key </dt>
                        <dd className="inline font-mono text-axi-text">{shortHex(decoded.scanPubkey)}</dd>
                    </div>
                    <div>
                        <dt className="inline">spend key </dt>
                        <dd className="inline font-mono text-axi-text">{shortHex(decoded.spendPubkey)}</dd>
                    </div>
                </dl>
            ) : (
                <p className="mt-3 text-[10px] text-axi-rose">This code failed bech32m validation.</p>
            )}

            {renderQr ? <div className="mt-4 flex justify-center">{renderQr(code)}</div> : null}

            {identity ? (
                <p className="mt-3 text-[10px] text-axi-muted">
                    Derived from your Nostr key · scan secret {shortHex(identity.scanPrivateKey, 6, 4)} stays on this
                    device.
                </p>
            ) : null}
        </div>
    );
}

export default SilentIdBadge;
