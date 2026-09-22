'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, LoaderCircle, Wallet, Zap } from 'lucide-react';
import {
    balanceOf,
    createFaucetQuote,
    faucetAmountSat,
    mintFaucetQuote,
    sumProofs,
    waitForInvoicePaid,
    type FaucetQuote,
} from '@/lib/cashu';
import { cn, formatSats } from '@/lib/format';
import { afterMount } from '@/lib/react';

export interface CashuFaucetButtonProps {
    /** Called after proofs land in the local wallet. */
    onMinted?: (amountSat: number) => void;
    className?: string;
}

type Stage = 'idle' | 'quoting' | 'awaiting' | 'minting' | 'minted' | 'error';

/**
 * One-click testnet faucet.
 *
 * NUT-04 flow: ask the mint for a BOLT11 invoice → the invoice is shown while we
 * poll `checkMintQuoteBolt11` → once paid, mint the proofs and keep them locally.
 * Nothing leaves the browser except the mint HTTP call.
 */
export function CashuFaucetButton({ onMinted, className }: CashuFaucetButtonProps) {
    const [stage, setStage] = useState<Stage>('idle');
    const [quote, setQuote] = useState<FaucetQuote | null>(null);
    const [balance, setBalance] = useState(0);
    const [status, setStatus] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    const amount = faucetAmountSat();

    useEffect(() => {
        return afterMount(() => setBalance(balanceOf().amountSat));
    }, []);

    const claim = useCallback(async () => {
        setStatus(null);
        setStage('quoting');
        try {
            const nextQuote = await createFaucetQuote(amount);
            setQuote(nextQuote);
            setStage('awaiting');
            setStatus('waiting for the invoice to be paid…');

            await waitForInvoicePaid(nextQuote.quote, {
                onTick: (state) => setStatus(`quote state: ${state.toLowerCase()}`),
            });

            setStage('minting');
            const proofs = await mintFaucetQuote(nextQuote);
            const minted = sumProofs(proofs);
            setBalance(balanceOf().amountSat);
            setStage('minted');
            setStatus(`minted ${formatSats(minted)}`);
            onMinted?.(minted);
        } catch (error) {
            setStage('error');
            setStatus((error as Error).message);
        }
    }, [amount, onMinted]);

    const copyInvoice = useCallback(async () => {
        if (!quote) return;
        try {
            await navigator.clipboard.writeText(quote.invoice);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        } catch {
            setCopied(false);
        }
    }, [quote]);

    const busy = stage === 'quoting' || stage === 'awaiting' || stage === 'minting';

    return (
        <div className={cn('panel p-3', className)}>
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={claim}
                    disabled={busy}
                    className="inline-flex items-center gap-2 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-3 py-1.5 text-xs text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20 disabled:opacity-60"
                >
                    {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Zap className="size-3.5" aria-hidden />}
                    {busy ? 'claiming…' : `claim ${amount} sat`}
                </button>

                <span className="inline-flex items-center gap-1.5 text-[11px] text-axi-muted">
                    <Wallet className="size-3" aria-hidden />
                    balance <span className="font-mono text-axi-text">{formatSats(balance)}</span>
                </span>
            </div>

            {status ? (
                <p
                    className={cn(
                        'mt-2 text-[11px]',
                        stage === 'error' ? 'text-axi-rose' : stage === 'minted' ? 'text-axi-emerald-glow' : 'text-axi-muted',
                    )}
                >
                    {status}
                </p>
            ) : null}

            {quote && (stage === 'awaiting' || stage === 'minting') ? (
                <div className="mt-3 rounded border border-axi-line bg-axi-panel-2 p-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] uppercase tracking-widest text-axi-muted">pay this invoice</span>
                        <button
                            type="button"
                            onClick={copyInvoice}
                            className="inline-flex items-center gap-1 text-[10px] text-axi-muted hover:text-axi-emerald-glow"
                        >
                            {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
                            {copied ? 'copied' : 'copy'}
                        </button>
                    </div>
                    <p className="mt-1 font-mono text-[10px] leading-snug break-all text-axi-text">{quote.invoice}</p>
                    <a
                        href={quote.paymentUri}
                        className="mt-2 inline-block text-[10px] text-axi-cyan underline decoration-dotted"
                    >
                        open in lightning wallet
                    </a>
                </div>
            ) : null}
        </div>
    );
}

export default CashuFaucetButton;
