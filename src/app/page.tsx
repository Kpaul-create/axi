import Link from 'next/link';
import {
    ArrowRight,
    Boxes,
    Briefcase,
    KeyRound,
    Lock,
    MessageSquare,
    Scroll,
    ShieldCheck,
    Sparkles,
    Wallet,
} from 'lucide-react';
import { SciFiGlobe } from '@/components/SciFiGlobe';

/**
 * Landing page — a Server Component, so the copy ships as static HTML.
 *
 * The only client code here is `SciFiGlobe`, which needs `window` for WebGL.
 */

const PILLARS = [
    {
        icon: Briefcase,
        title: 'services, not just stuff',
        body: 'Post a gig or a job: category, deliverable, turnaround, skills and deadline. Products get the same feed, the same escrow, the same rules.',
    },
    {
        icon: Lock,
        title: 'milestone escrow',
        body: 'Split the payment into milestones before work starts. Each one locks as its own Cashu token in your browser — release as they land, refund what never shipped.',
    },
    {
        icon: ShieldCheck,
        title: 'provably unspent',
        body: 'Relays carry sha256 of the token, never the token. The mint is asked whether every proof is unspent before a listing can claim escrow.',
    },
    {
        icon: Sparkles,
        title: 'verified in your tab',
        body: 'Groth16 badges are checked client-side with snarkjs. No server ever sees a proof it could rubber-stamp.',
    },
    {
        icon: MessageSquare,
        title: 'private by default',
        body: 'Deal-making happens in a NIP-44 inbox wrapped in NIP-59 gift wraps. Settle out of band with BIP-352 silent payment codes.',
    },
    {
        icon: Wallet,
        title: 'no accounts',
        body: 'A key is minted in your browser on first load. Bring an nsec or a NIP-07 extension if you prefer — there is no signup to speak of.',
    },
] as const;

const FLOW = [
    { step: '01', title: 'agree the schedule', body: 'Client and freelancer settle on milestones — discovery, first cut, hand-off — each with its own sat amount.' },
    { step: '02', title: 'lock the funds', body: 'The client locks every milestone from their balance. Only a sha256 commitment is published; tokens stay local.' },
    { step: '03', title: 'do the work', body: 'Progress is negotiated in the encrypted inbox. Nothing can be spent while the tokens sit unreleased.' },
    { step: '04', title: 'release or refund', body: 'A released milestone hands its token over and the freelancer redeems at the mint. An unfinished one is simply kept.' },
] as const;

export default function LandingPage() {
    return (
        <main className="flex-1">
            {/* ── hero ─────────────────────────────────────────────────────── */}
            <section className="relative overflow-hidden border-b border-axi-line">
                <div className="mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-6 px-4 py-10 lg:grid-cols-2 lg:py-16">
                    <div className="relative z-10">
                        <p className="inline-flex items-center gap-2 rounded border border-axi-emerald-dim bg-axi-emerald/5 px-2.5 py-1 text-[11px] uppercase tracking-widest text-axi-emerald-glow">
                            <Sparkles className="size-3" aria-hidden />
                            barter terminal · services + products
                        </p>

                        <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight text-axi-text md:text-5xl">
                            Hire freelancers.
                            <br />
                            Sell your work.
                            <br />
                            <span className="text-axi-emerald text-glow">Escrow holds the sats.</span>
                        </h1>

                        <p className="mt-4 max-w-lg text-sm leading-relaxed text-axi-muted">
                            AXI is a peer-to-peer marketplace over Nostr where every promise is backed by Cashu
                            ecash locked in the buyer&apos;s own browser. Products, services, milestones — no
                            platform, no custodian, no chargebacks.
                        </p>

                        <div className="mt-6 flex flex-wrap items-center gap-3">
                            <Link
                                href="/market"
                                className="inline-flex items-center gap-2 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-4 py-2 text-sm text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20"
                            >
                                open the marketplace
                                <ArrowRight className="size-4" aria-hidden />
                            </Link>
                            <Link
                                href="/escrow"
                                className="inline-flex items-center gap-2 rounded border border-axi-line-bright px-4 py-2 text-sm text-axi-muted transition-colors hover:border-axi-cyan hover:text-axi-cyan"
                            >
                                <Lock className="size-4" aria-hidden />
                                escrow a project
                            </Link>
                            <Link href="/docs" className="text-xs text-axi-muted underline decoration-dotted hover:text-axi-text">
                                read the docs
                            </Link>
                        </div>

                        <dl className="mt-8 grid max-w-md grid-cols-3 gap-4 text-[11px]">
                            <div>
                                <dt className="text-axi-muted">kinds</dt>
                                <dd className="font-mono text-axi-text">31112 · 1059 · 14</dd>
                            </div>
                            <div>
                                <dt className="text-axi-muted">escrow</dt>
                                <dd className="font-mono text-axi-text">cashu · sha256</dd>
                            </div>
                            <div>
                                <dt className="text-axi-muted">proofs</dt>
                                <dd className="font-mono text-axi-text">groth16</dd>
                            </div>
                        </dl>
                    </div>

                    {/* 3D scifi core */}
                    <div className="relative">
                        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_center,rgba(16,185,129,0.18),transparent_65%)]" />
                        <SciFiGlobe className="h-[300px] w-full md:h-[420px]" />
                        <p className="mt-1 text-center font-mono text-[10px] uppercase tracking-widest text-axi-muted">
                            axi core · live over relays
                        </p>
                    </div>
                </div>
            </section>

            {/* ── escrow flow ──────────────────────────────────────────────── */}
            <section className="border-b border-axi-line bg-axi-panel/40">
                <div className="mx-auto w-full max-w-6xl px-4 py-12">
                    <h2 className="text-lg font-semibold text-axi-text">
                        <span className="text-axi-emerald">$</span> escrow that suits the way freelancers actually work
                    </h2>
                    <p className="mt-2 max-w-2xl text-sm text-axi-muted">
                        A single up-front payment is the wrong shape for most contracts. AXI locks money per
                        milestone, so the risk shrinks with every delivered piece instead of sitting in one lump sum.
                    </p>

                    <ol className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        {FLOW.map((item) => (
                            <li key={item.step} className="panel p-4">
                                <span className="font-mono text-xs text-axi-emerald">{item.step}</span>
                                <h3 className="mt-2 text-sm font-semibold text-axi-text">{item.title}</h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-axi-muted">{item.body}</p>
                            </li>
                        ))}
                    </ol>
                </div>
            </section>

            {/* ── pillars ──────────────────────────────────────────────────── */}
            <section className="mx-auto w-full max-w-6xl px-4 py-12">
                <div className="flex items-center justify-between gap-4">
                    <h2 className="text-lg font-semibold text-axi-text">what is actually running</h2>
                    <Link href="/docs" className="inline-flex items-center gap-1 text-xs text-axi-muted hover:text-axi-emerald-glow">
                        <Scroll className="size-3.5" aria-hidden />
                        documentation
                    </Link>
                </div>

                <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {PILLARS.map((pillar) => {
                        const Icon = pillar.icon;
                        return (
                            <article key={pillar.title} className="panel p-4 transition-colors hover:border-axi-emerald-dim/60">
                                <Icon className="size-4 text-axi-emerald" aria-hidden />
                                <h3 className="mt-3 text-sm font-semibold text-axi-text">{pillar.title}</h3>
                                <p className="mt-1.5 text-xs leading-relaxed text-axi-muted">{pillar.body}</p>
                            </article>
                        );
                    })}
                </div>
            </section>

            {/* ── closing ──────────────────────────────────────────────────── */}
            <section className="border-t border-axi-line">
                <div className="mx-auto flex w-full max-w-6xl flex-col items-start gap-4 px-4 py-12 md:flex-row md:items-center md:justify-between">
                    <div>
                        <h2 className="text-lg font-semibold text-axi-text">
                            Bring a key, or let us mint you one.
                        </h2>
                        <p className="mt-1.5 text-sm text-axi-muted">
                            Nothing is stored on our side — there is no our side.
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                        <Link
                            href="/login"
                            className="inline-flex items-center gap-2 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-4 py-2 text-sm text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20"
                        >
                            <KeyRound className="size-4" aria-hidden />
                            sign in
                        </Link>
                        <Link
                            href="/market"
                            className="inline-flex items-center gap-2 rounded border border-axi-line-bright px-4 py-2 text-sm text-axi-muted transition-colors hover:border-axi-text hover:text-axi-text"
                        >
                            <Boxes className="size-4" aria-hidden />
                            browse listings
                        </Link>
                    </div>
                </div>
            </section>
        </main>
    );
}
