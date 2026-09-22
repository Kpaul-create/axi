'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, Filter, LoaderCircle, Lock, Package, Plus, RefreshCw, Sparkles, Terminal } from 'lucide-react';
import { BarterCard } from '@/components/BarterCard';
import { CashuFaucetButton } from '@/components/CashuFaucetButton';
import { PostOfferModal } from '@/components/PostOfferModal';
import { balanceOf, redeemToken } from '@/lib/cashu';
import { isEscrowed } from '@/lib/escrow';
import { redeemEscrow, releaseEscrow, revokeEscrow } from '@/lib/escrow-actions';
import { cn, formatSats, shortHex } from '@/lib/format';
import { afterMount } from '@/lib/react';
import {
    createLocalIdentity,
    dedupeOffers,
    fetchOffers,
    getStoredSecretKey,
    pubkeyFromSecretKey,
    relayUrls,
    subscribeOffers,
    toNpub,
} from '@/lib/nostr';
import { deriveSilentIdentity } from '@/lib/silent-payments';
import type { BarterOffer, Hex, SilentIdentity } from '@/types';

type Filter = 'all' | 'product' | 'service' | 'escrow';

const FILTERS: Array<{ value: Filter; label: string; icon: typeof Filter }> = [
    { value: 'all', label: 'everything', icon: Filter },
    { value: 'product', label: 'products', icon: Package },
    { value: 'service', label: 'services', icon: Briefcase },
    { value: 'escrow', label: 'escrowed', icon: Lock },
];

/**
 * Marketplace terminal: the Kind 31112 feed plus the listing composer.
 *
 * A local key is provisioned on first load so the page is usable without an
 * extension — publishing still requires an explicit click.
 */
export default function MarketPage() {
    const [offers, setOffers] = useState<BarterOffer[]>([]);
    const [loading, setLoading] = useState(true);
    const [status, setStatus] = useState('connecting to relays…');
    const [secretKey, setSecretKey] = useState<string | null>(null);
    const [balance, setBalance] = useState(0);
    const [composerOpen, setComposerOpen] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');
    const [escrowBusy, setEscrowBusy] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const relays = useMemo(() => relayUrls(), []);

    /* identity: reuse the stored key or mint a throwaway one */
    useEffect(() => {
        return afterMount(() => {
            let key = getStoredSecretKey();
            if (!key) key = createLocalIdentity().secretKey;
            setSecretKey(key);
            setBalance(balanceOf().amountSat);
        });
    }, []);

    const silentIdentity: SilentIdentity | null = useMemo(() => {
        if (!secretKey) return null;
        try {
            return deriveSilentIdentity(pubkeyFromSecretKey(secretKey), secretKey);
        } catch {
            return null;
        }
    }, [secretKey]);

    const publicKey = useMemo(() => {
        if (!secretKey) return null;
        try {
            return pubkeyFromSecretKey(secretKey);
        } catch {
            return null;
        }
    }, [secretKey]);

    /* live feed */
    useEffect(() => {
        let cancelled = false;

        fetchOffers()
            .then((initial) => {
                if (cancelled) return;
                setOffers(initial);
                setStatus(`loaded ${initial.length} listing(s) from cache/relays`);
            })
            .catch((error: unknown) => {
                if (!cancelled) setStatus(`fetch failed: ${(error as Error).message}`);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        const subscription = subscribeOffers({
            onOffer: (offer) => setOffers((current) => dedupeOffers([...current, offer])),
            onEose: () => {
                if (!cancelled) setStatus('live · end of stored events');
            },
        });

        return () => {
            cancelled = true;
            subscription.close();
        };
    }, []);

    const refresh = useCallback(async () => {
        setLoading(true);
        try {
            const next = await fetchOffers();
            setOffers(next);
            setStatus(`refreshed · ${next.length} listing(s)`);
        } catch (error) {
            setStatus(`refresh failed: ${(error as Error).message}`);
        } finally {
            setLoading(false);
        }
    }, []);

    const redeem = useCallback(async (offer: BarterOffer) => {
        if (!offer.cashuToken) return;
        setNotice(`redeeming ${formatSats(offer.amountSat)}…`);
        try {
            const proofs = await redeemToken(offer.cashuToken);
            setBalance(balanceOf().amountSat);
            setNotice(`redeemed ${proofs.length} proof(s) from "${offer.title}"`);
        } catch (error) {
            setNotice(`redeem failed: ${(error as Error).message}`);
        }
    }, []);

    /** Listing-level escrow: commit → release (seal) → redeem, all republished. */
    const runEscrow = useCallback(
        async (label: string, action: () => Promise<{ relayCount: number }>) => {
            setEscrowBusy(true);
            try {
                const result = await action();
                setNotice(`${label} · republished to ${result.relayCount} relay(s)`);
                await refresh();
            } catch (caught) {
                setNotice(`escrow failed: ${(caught as Error).message}`);
            } finally {
                setEscrowBusy(false);
            }
        },
        [refresh],
    );

    const releaseEscrowListing = useCallback(
        (offer: BarterOffer, recipient: Hex) =>
            runEscrow(`escrow released to ${shortHex(recipient, 10, 6)}`, () => releaseEscrow(offer, recipient)),
        [runEscrow],
    );

    const redeemEscrowListing = useCallback(
        (offer: BarterOffer) =>
            runEscrow('escrow redeemed', async () => {
                const result = await redeemEscrow(offer);
                setBalance(balanceOf().amountSat);
                return result;
            }),
        [runEscrow],
    );

    const revokeEscrowListing = useCallback(
        (offer: BarterOffer) => runEscrow('escrow seal revoked', () => revokeEscrow(offer)),
        [runEscrow],
    );

    const stats = useMemo(() => {
        const services = offers.filter((offer) => offer.kind === 'service').length;
        const escrowed = offers.filter(isEscrowed).length;
        const proven = offers.filter((offer) => Boolean(offer.zk)).length;
        const volume = offers.reduce((total, offer) => total + offer.amountSat, 0);
        return { services, escrowed, proven, volume };
    }, [offers]);

    const visible = useMemo(() => {
        switch (filter) {
            case 'product':
                return offers.filter((offer) => offer.kind !== 'service');
            case 'service':
                return offers.filter((offer) => offer.kind === 'service');
            case 'escrow':
                return offers.filter(isEscrowed);
            default:
                return offers;
        }
    }, [filter, offers]);

    return (
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
                <section className="panel scanlines p-4">
                    <div className="flex items-center justify-between gap-3">
                        <h1 className="inline-flex items-center gap-2 text-sm font-semibold text-axi-text">
                            <Terminal className="size-4 text-axi-emerald" aria-hidden />
                            kind 31112 · marketplace
                        </h1>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={refresh}
                                disabled={loading}
                                className="inline-flex items-center gap-1.5 rounded border border-axi-line-bright px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow disabled:opacity-50"
                            >
                                <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} aria-hidden />
                                refresh
                            </button>
                            <button
                                type="button"
                                onClick={() => setComposerOpen(true)}
                                className="inline-flex items-center gap-1.5 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2 py-1 text-[11px] text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20"
                            >
                                <Plus className="size-3.5" aria-hidden />
                                new listing
                            </button>
                        </div>
                    </div>

                    <p className="mt-2 font-mono text-[11px] text-axi-muted">
                        <span className="text-axi-emerald">$</span> {status}
                    </p>

                    <dl className="mt-3 grid grid-cols-4 gap-3 text-[11px]">
                        <div>
                            <dt className="text-axi-muted">listings</dt>
                            <dd className="font-mono text-axi-text">{offers.length}</dd>
                        </div>
                        <div>
                            <dt className="text-axi-muted">services</dt>
                            <dd className="font-mono text-axi-text">{stats.services}</dd>
                        </div>
                        <div>
                            <dt className="text-axi-muted">escrowed</dt>
                            <dd className="font-mono text-axi-text">{stats.escrowed}</dd>
                        </div>
                        <div>
                            <dt className="text-axi-muted">zk proven</dt>
                            <dd className="font-mono text-axi-text">{stats.proven}</dd>
                        </div>
                    </dl>

                    <div className="mt-3 flex flex-wrap gap-1.5">
                        {FILTERS.map((entry) => {
                            const Icon = entry.icon;
                            return (
                                <button
                                    key={entry.value}
                                    type="button"
                                    onClick={() => setFilter(entry.value)}
                                    className={cn(
                                        'inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] transition-colors',
                                        filter === entry.value
                                            ? 'border-axi-emerald-dim bg-axi-emerald/10 text-axi-emerald-glow'
                                            : 'border-axi-line text-axi-muted hover:text-axi-text',
                                    )}
                                >
                                    <Icon className="size-3" aria-hidden />
                                    {entry.label}
                                </button>
                            );
                        })}
                    </div>
                </section>

                <aside className="panel p-4">
                    <h2 className="text-[11px] uppercase tracking-widest text-axi-muted">your session</h2>
                    <p className="mt-2 font-mono text-xs text-axi-emerald-glow">
                        {publicKey ? shortHex(toNpub(publicKey), 16, 8) : 'no key'}
                    </p>
                    <p className="mt-1 text-[11px] text-axi-muted">
                        balance <span className="font-mono text-axi-text">{formatSats(balance)}</span>
                    </p>
                    <CashuFaucetButton
                        className="mt-3 border-0 bg-transparent p-0 shadow-none"
                        onMinted={() => setBalance(balanceOf().amountSat)}
                    />
                    <p className="mt-3 flex items-center gap-1.5 text-[11px] text-axi-muted">
                        <Sparkles className="size-3 text-axi-emerald" aria-hidden />
                        volume {formatSats(stats.volume)}
                    </p>
                    <p className="mt-1 text-[10px] leading-relaxed text-axi-muted">
                        relays: {relays.map((relay) => relay.replace('wss://', '')).join(' · ')}
                    </p>
                </aside>
            </div>

            {notice ? (
                <p className="mt-4 rounded border border-axi-line bg-axi-panel-2 px-3 py-2 text-[11px] text-axi-muted">
                    {notice}
                </p>
            ) : null}

            <section className="mt-6">
                {loading && offers.length === 0 ? (
                    <p className="inline-flex items-center gap-2 text-xs text-axi-muted">
                        <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
                        loading listings…
                    </p>
                ) : visible.length === 0 ? (
                    <div className="panel p-6 text-center">
                        <p className="prompt-line text-xs text-axi-muted">
                            {offers.length === 0
                                ? 'no listings yet — publish the first one'
                                : `nothing matches the "${filter}" filter`}
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {visible.map((offer) => (
                            <BarterCard
                                key={`${offer.pubkey}:${offer.id}`}
                                offer={offer}
                                viewerPubkey={publicKey}
                                onRedeem={redeem}
                                onReleaseEscrow={releaseEscrowListing}
                                onRedeemEscrow={redeemEscrowListing}
                                onRevokeEscrow={revokeEscrowListing}
                                escrowBusy={escrowBusy}
                            />
                        ))}
                    </div>
                )}
            </section>

            <PostOfferModal
                open={composerOpen}
                onClose={() => setComposerOpen(false)}
                silentAddress={silentIdentity?.address.encoded ?? null}
                onPublished={(result) =>
                    setNotice(`published ${shortHex(result.eventId, 10, 6)} to ${result.relayCount} relay(s)`)
                }
            />
        </main>
    );
}
