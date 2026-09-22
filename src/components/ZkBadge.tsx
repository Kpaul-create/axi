'use client';

import { useCallback, useState } from 'react';
import { LoaderCircle, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import { verifyProofPayload } from '@/lib/zk';
import { cn, shortHex } from '@/lib/format';
import type { ZkVerification } from '@/types';

export interface ZkBadgeProps {
    /** Groth16 payload taken straight off the listing (untrusted until verified). */
    payload?: unknown;
    /** Render the verified public signals under the badge. */
    showSignals?: boolean;
    className?: string;
}

const SOURCE_STYLE: Record<ZkVerification['source'], { tone: string; label: string }> = {
    verified: { tone: 'border-axi-emerald-dim bg-axi-emerald/10 text-axi-emerald-glow', label: 'verified locally' },
    'invalid-proof': { tone: 'border-axi-rose/40 bg-axi-rose/10 text-axi-rose', label: 'invalid proof' },
    'artifacts-missing': { tone: 'border-axi-amber/40 bg-axi-amber/10 text-axi-amber', label: 'artifacts missing' },
    error: { tone: 'border-axi-amber/40 bg-axi-amber/10 text-axi-amber', label: 'verification error' },
};

/**
 * Groth16 badge. Nothing is trusted from the relay: the proof is only ever shown
 * as verified after `snarkjs.groth16.verify` succeeds in this tab.
 */
export function ZkBadge({ payload, showSignals = false, className }: ZkBadgeProps) {
    const [verification, setVerification] = useState<ZkVerification | null>(null);
    const [busy, setBusy] = useState(false);

    const run = useCallback(async () => {
        setBusy(true);
        try {
            setVerification(await verifyProofPayload(payload));
        } finally {
            setBusy(false);
        }
    }, [payload]);

    if (!payload) {
        return (
            <span className={cn('inline-flex items-center gap-1.5 rounded border border-axi-line px-2 py-1 text-[11px] text-axi-muted', className)}>
                <Sparkles className="size-3" aria-hidden />
                no zk proof
            </span>
        );
    }

    const style = verification ? SOURCE_STYLE[verification.source] : null;

    return (
        <span className={cn('inline-flex flex-col gap-1', className)}>
            <button
                type="button"
                onClick={run}
                disabled={busy}
                title={verification?.detail ?? 'Verify this proof in your browser (snarkjs, no server)'}
                className={cn(
                    'inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition-colors disabled:opacity-60',
                    style
                        ? style.tone
                        : 'border-axi-line-bright bg-axi-panel-2 text-axi-muted hover:border-axi-emerald-dim hover:text-axi-emerald-glow',
                )}
            >
                {busy ? (
                    <LoaderCircle className="size-3 animate-spin" aria-hidden />
                ) : verification?.ok ? (
                    <ShieldCheck className="size-3" aria-hidden />
                ) : verification ? (
                    <ShieldAlert className="size-3" aria-hidden />
                ) : (
                    <Sparkles className="size-3" aria-hidden />
                )}
                {busy ? 'verifying…' : (style?.label ?? 'verify groth16')}
            </button>

            {(showSignals || verification?.source === 'artifacts-missing') && verification ? (
                <span className="max-w-[22rem] text-[10px] leading-snug text-axi-muted">
                    {verification.detail
                        ? verification.detail
                        : `signals: ${verification.publicSignals?.map((signal) => shortHex(signal, 6, 4)).join(', ')}`}
                </span>
            ) : null}
        </span>
    );
}

export default ZkBadge;
