import Link from 'next/link';
import type { Metadata } from 'next';
import { BookOpen, Boxes, KeyRound, Lock, Scroll, ShieldCheck, Terminal } from 'lucide-react';

export const metadata: Metadata = {
    title: 'AXI · documentation',
    description:
        'How AXI works: Nostr Kind 31112 listings, Cashu milestone escrow for freelancers, Groth16 badges and BIP-352 silent payments.',
};

/**
 * Static documentation. A Server Component by default — no hooks, no client
 * bundle, and the headings are real anchors so they can be linked to.
 */

const SECTIONS = [
    { id: 'overview', label: 'overview' },
    { id: 'routes', label: 'routes' },
    { id: 'listings', label: 'listings' },
    { id: 'escrow', label: 'escrow' },
    { id: 'events', label: 'event kinds' },
    { id: 'libraries', label: 'libraries' },
    { id: 'config', label: 'configuration' },
    { id: 'security', label: 'security notes' },
] as const;

const ROUTES = [
    { path: '/', what: 'Landing page — hero, escrow walkthrough, entry points.' },
    { path: '/market', what: 'Live Kind 31112 feed with product / service / escrow filters and the listing composer.' },
    { path: '/escrow', what: 'Milestone escrow vault: lock, release, refund, redeem.' },
    { path: '/chat', what: 'NIP-44 / NIP-59 encrypted inbox.' },
    { path: '/profile', what: 'Identity, BIP-352 silent payments, ecash vault, circuit artifacts.' },
    { path: '/login', what: 'Choose a signing key: mint one, import an nsec, or use a NIP-07 extension.' },
    { path: '/docs', what: 'This page.' },
] as const;

const EVENT_KINDS = [
    { kind: '31112', name: 'addressable listing', body: 'Title, give/want, kind (product | service), service block, milestone schedule, escrow commitment.' },
    { kind: '1059', name: 'gift wrap', body: 'Outer envelope for every private message. Relays only ever see this.' },
    { kind: '14', name: 'private DM', body: 'NIP-17 rumor sealed inside the gift wrap — negotiating a job, handing over a released token.' },
    { kind: '13', name: 'seal', body: 'NIP-44 ciphertext that carries the rumor to exactly one recipient.' },
] as const;

const LIBRARIES = [
    { file: 'src/lib/nostr.ts', exports: 'relayUrls · fetchOffers · subscribeOffers · publishOffer · parseOfferEvent · getActiveIdentity', note: 'Kind 31112 codec and the NDK relay pool.' },
    { file: 'src/lib/cashu.ts', exports: 'balanceOf · claimFaucet · createEscrowToken · validateToken · redeemToken', note: 'Cashu wallet, faucet and the spend-check gate.' },
    { file: 'src/lib/escrow.ts', exports: 'fundContract · releaseMilestone · refundMilestone · commitmentOf · commitEscrow · redeemCommitted', note: 'Milestone contracts plus the commit-reveal helpers.' },
    { file: 'src/lib/chat.ts', exports: 'sendChatMessage · fetchChatMessages · subscribeChatMessages · conversationKey', note: 'NIP-44 encryption inside NIP-59 wraps.' },
    { file: 'src/lib/zk.ts', exports: 'verifyProofPayload · isZkPayload · artifactsAvailable', note: 'Client-side Groth16 verification with snarkjs.' },
    { file: 'src/lib/silent-payments.ts', exports: 'deriveSilentIdentity', note: 'BIP-352 payment codes derived from your Nostr key.' },
] as const;

const CONFIG = [
    { key: 'NEXT_PUBLIC_CASHU_MINT', value: 'https://testnut.cashu.space', note: 'Mint used by the faucet and by every escrow lock.' },
    { key: 'NEXT_PUBLIC_CASHU_UNIT', value: 'sat', note: 'Cashu unit.' },
    { key: 'NEXT_PUBLIC_NOSTR_RELAYS', value: 'wss://relay.damus.io,…', note: 'Comma-separated relay pool.' },
    { key: 'NEXT_PUBLIC_ZK_BASE', value: '/circuits', note: 'Where the wasm / zkey / vkey artifacts are served from.' },
    { key: 'NEXT_PUBLIC_FAUCET_SAT', value: '1', note: 'Sats handed out per faucet click.' },
] as const;

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
    return (
        <section id={id} className="scroll-mt-24 border-t border-axi-line pt-6 first:border-t-0 first:pt-0">
            <h2 className="text-base font-semibold text-axi-text">{title}</h2>
            <div className="mt-3 space-y-3 text-sm leading-relaxed text-axi-muted">{children}</div>
        </section>
    );
}

function Code({ children }: { children: React.ReactNode }) {
    return <code className="rounded bg-axi-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-axi-emerald-glow">{children}</code>;
}

export default function DocsPage() {
    return (
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
            <header className="panel scanlines p-5">
                <p className="inline-flex items-center gap-2 text-[11px] uppercase tracking-widest text-axi-emerald-glow">
                    <Scroll className="size-3.5" aria-hidden />
                    documentation
                </p>
                <h1 className="mt-2 text-xl font-semibold text-axi-text">
                    AXI — a marketplace where the money is in the browser
                </h1>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-axi-muted">
                    AXI is a peer-to-peer marketplace for <strong className="text-axi-text">products and services</strong>{' '}
                    built on Nostr, with Cashu ecash escrow designed around how freelancers actually get paid: in
                    milestones. There is no API server — every page talks straight to relays and mints, and everything
                    verifiable is verified in your tab.
                </p>

                <nav className="mt-4 flex flex-wrap gap-1.5">
                    {SECTIONS.map((section) => (
                        <a
                            key={section.id}
                            href={`#${section.id}`}
                            className="rounded border border-axi-line px-2 py-1 text-[11px] text-axi-muted transition-colors hover:border-axi-emerald-dim hover:text-axi-emerald-glow"
                        >
                            {section.label}
                        </a>
                    ))}
                </nav>
            </header>

            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_15rem]">
                <div className="space-y-8">
                    <Section id="overview" title="Overview">
                        <p>
                            Three primitives do all the work: <Code>listings</Code> are addressable Nostr events anyone
                            can read, <Code>escrow</Code> is Cashu ecash split into bearer tokens the relay never sees,
                            and <Code>identity</Code> is a secp256k1 key that stays in your browser.
                        </p>
                        <ul className="list-inside list-disc space-y-1 text-sm">
                            <li>Publish a gig (&quot;I will build you X&quot;) or a job (&quot;hiring for Y&quot;) — same feed, same filters.</li>
                            <li>Lock payment per milestone before work starts.</li>
                            <li>Release each milestone as it lands; refund anything unfinished.</li>
                            <li>Negotiate in an encrypted inbox; settle out of band with BIP-352 silent payment codes.</li>
                        </ul>
                        <p>
                            New here? <Link href="/login" className="text-axi-emerald-glow underline decoration-dotted">Sign in</Link> (a
                            key is minted for you), grab test sats from the faucet, then open{' '}
                            <Link href="/market" className="text-axi-emerald-glow underline decoration-dotted">the marketplace</Link>.
                        </p>
                    </Section>

                    <Section id="routes" title="Routes">
                        <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                                <thead>
                                    <tr className="text-[10px] uppercase tracking-widest text-axi-muted">
                                        <th className="py-2 pr-4 font-normal">path</th>
                                        <th className="py-2 font-normal">what lives there</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ROUTES.map((route) => (
                                        <tr key={route.path} className="border-t border-axi-line align-top">
                                            <td className="py-2 pr-4 font-mono text-axi-emerald-glow">{route.path}</td>
                                            <td className="py-2 text-axi-muted">{route.what}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </Section>

                    <Section id="listings" title="Listings: products and services">
                        <p>
                            Every listing carries a <Code>kind</Code> — <Code>product</Code> or <Code>service</Code>.
                            Services add a structured block so they are searchable rather than prose:
                        </p>
                        <pre className="overflow-x-auto rounded border border-axi-line bg-axi-void p-3 font-mono text-[11px] leading-relaxed text-axi-text">
{`{
  v: 2,
  kind: "service",
  role: "offering" | "hiring",
  title: "i will build your relay dashboard",
  give: "shipped dashboard + source",
  want: "21 000 sat",
  amountSat: 21000,
  service: {
    category: "development",     // design, dev, writing, video…
    deliverable: "deployed app + repo",
    duration: "2 weeks",
    deadline: 1790000000,        // unix seconds
    skills: ["next.js", "nostr"]
  },
  milestones: [                 // labels + amounts only, never tokens
    { label: "discovery", amountSat: 5000,  status: "locked" },
    { label: "first cut", amountSat: 8000,  status: "locked" },
    { label: "hand-off",  amountSat: 8000,  status: "locked" }
  ],
  escrow: { state: "committed", amountSat: 21000, mint: "…", commitment: "sha256…" }
}`}
                        </pre>
                        <p>
                            The composer refuses to publish an escrow claim the mint cannot back: every proof in the
                            token must still report <Code>UNSPENT</Code>.
                        </p>
                    </Section>

                    <Section id="escrow" title="Escrow for freelancers">
                        <p>
                            Cashu tokens are bearer instruments — holding the token is holding the sats. AXI turns
                            that into escrow without a custodian:
                        </p>
                        <ol className="list-inside list-decimal space-y-1.5 text-sm">
                            <li>
                                <strong className="text-axi-text">Lock</strong> — the client&apos;s balance is split into one
                                token per milestone via <Code>createEscrowToken</Code>. Tokens are kept in{' '}
                                <Code>localStorage</Code> under <Code>axi:escrow:contracts</Code>.
                            </li>
                            <li>
                                <strong className="text-axi-text">Commit</strong> — only <Code>sha256(tokens)</Code> is
                                published with the listing, so a relay reader cannot race you to the mint.
                            </li>
                            <li>
                                <strong className="text-axi-text">Release</strong> — handing milestone <em>i</em> over
                                returns its token; the client pastes it into the encrypted chat.
                            </li>
                            <li>
                                <strong className="text-axi-text">Redeem</strong> — the freelancer validates the token,
                                checks it against the published commitment, and calls <Code>redeemToken</Code>.
                            </li>
                            <li>
                                <strong className="text-axi-text">Refund</strong> — an unfinished milestone is simply
                                never released. Nothing left the client&apos;s browser, so no third party can refuse the refund.
                            </li>
                        </ol>
                        <p className="text-xs">
                            Contract phases: <Code>draft</Code> → <Code>funded</Code> → <Code>active</Code> →{' '}
                            <Code>settled</Code>, with <Code>refunded</Code> and <Code>disputed</Code> as the unhappy
                            paths. Everything above lives at{' '}
                            <Link href="/escrow" className="text-axi-emerald-glow underline decoration-dotted">/escrow</Link>.
                        </p>
                    </Section>

                    <Section id="events" title="Event kinds">
                        <div className="space-y-2">
                            {EVENT_KINDS.map((entry) => (
                                <div key={entry.kind} className="rounded border border-axi-line bg-axi-void/50 p-3">
                                    <p className="font-mono text-xs text-axi-emerald-glow">
                                        kind {entry.kind} <span className="text-axi-muted">· {entry.name}</span>
                                    </p>
                                    <p className="mt-1 text-xs leading-relaxed text-axi-muted">{entry.body}</p>
                                </div>
                            ))}
                        </div>
                        <p className="text-xs">
                            Listings are filtered by the <Code>axi</Code> tag on <Code>t</Code>, with{' '}
                            <Code>product</Code> / <Code>service</Code> added as a second <Code>t</Code> value for cheap
                            relay-side filtering.
                        </p>
                    </Section>

                    <Section id="libraries" title="Source map">
                        <div className="space-y-2">
                            {LIBRARIES.map((entry) => (
                                <div key={entry.file} className="rounded border border-axi-line bg-axi-void/50 p-3">
                                    <p className="font-mono text-xs text-axi-text">{entry.file}</p>
                                    <p className="mt-1 text-[11px] leading-relaxed text-axi-muted">{entry.note}</p>
                                    <p className="mt-1 break-words font-mono text-[10px] text-axi-emerald-glow">{entry.exports}</p>
                                </div>
                            ))}
                        </div>
                    </Section>

                    <Section id="config" title="Configuration">
                        <p>
                            Everything is <Code>NEXT_PUBLIC_*</Code> — copy <Code>.env.example</Code> to{' '}
                            <Code>.env.local</Code>. Never put a private key in there; keys live in localStorage.
                        </p>
                        <div className="space-y-1.5">
                            {CONFIG.map((entry) => (
                                <div key={entry.key} className="rounded border border-axi-line bg-axi-void/50 p-2.5">
                                    <p className="font-mono text-[11px] text-axi-emerald-glow">
                                        {entry.key} <span className="text-axi-muted">= {entry.value}</span>
                                    </p>
                                    <p className="mt-0.5 text-[11px] text-axi-muted">{entry.note}</p>
                                </div>
                            ))}
                        </div>
                    </Section>

                    <Section id="security" title="Security notes">
                        <ul className="list-inside list-disc space-y-1.5 text-sm">
                            <li>
                                <strong className="text-axi-text">Tokens are never published.</strong> Relays carry a
                                sha256 commitment; the token moves through your encrypted inbox.
                            </li>
                            <li>
                                <strong className="text-axi-text">Spend-check before publish.</strong> A listing cannot
                                claim escrow unless the mint still reports every proof unspent.
                            </li>
                            <li>
                                <strong className="text-axi-text">ZK badges are untrusted until checked.</strong>{' '}
                                Groth16 proofs are verified with snarkjs in your tab, never on a server.
                            </li>
                            <li>
                                <strong className="text-axi-text">Keys are device-local.</strong> Losing the browser
                                profile loses the key — export your <Code>nsec</Code> from{' '}
                                <Link href="/profile" className="text-axi-emerald-glow underline decoration-dotted">/profile</Link> if
                                it matters to you.
                            </li>
                            <li>
                                <strong className="text-axi-text">Escrow is only as good as the mint.</strong> Testnet
                                mints are for demos; point <Code>NEXT_PUBLIC_CASHU_MINT</Code> at a mint you trust for
                                real amounts.
                            </li>
                        </ul>
                    </Section>
                </div>

                {/* ── aside ─────────────────────────────────────────────── */}
                <aside className="space-y-3">
                    <div className="panel p-4">
                        <h2 className="inline-flex items-center gap-2 text-[11px] uppercase tracking-widest text-axi-muted">
                            <BookOpen className="size-3.5" aria-hidden />
                            jump in
                        </h2>
                        <ul className="mt-2 space-y-1.5 text-xs">
                            <li>
                                <Link href="/login" className="inline-flex items-center gap-1.5 text-axi-muted hover:text-axi-emerald-glow">
                                    <KeyRound className="size-3" aria-hidden /> sign in
                                </Link>
                            </li>
                            <li>
                                <Link href="/market" className="inline-flex items-center gap-1.5 text-axi-muted hover:text-axi-emerald-glow">
                                    <Terminal className="size-3" aria-hidden /> marketplace
                                </Link>
                            </li>
                            <li>
                                <Link href="/escrow" className="inline-flex items-center gap-1.5 text-axi-muted hover:text-axi-emerald-glow">
                                    <Lock className="size-3" aria-hidden /> escrow vault
                                </Link>
                            </li>
                            <li>
                                <Link href="/profile" className="inline-flex items-center gap-1.5 text-axi-muted hover:text-axi-emerald-glow">
                                    <ShieldCheck className="size-3" aria-hidden /> identity
                                </Link>
                            </li>
                        </ul>
                    </div>

                    <div className="panel p-4">
                        <h2 className="inline-flex items-center gap-2 text-[11px] uppercase tracking-widest text-axi-muted">
                            <Boxes className="size-3.5" aria-hidden />
                            stack
                        </h2>
                        <ul className="mt-2 space-y-1 font-mono text-[10px] text-axi-muted">
                            <li>next.js 16 · react 19</li>
                            <li>tailwind v4 (css-first)</li>
                            <li>three.js — SciFiGlobe hero</li>
                            <li>ndk v3 · nostr-tools</li>
                            <li>@cashu/cashu-ts v4</li>
                            <li>snarkjs groth16</li>
                        </ul>
                    </div>

                    <div className="panel p-4">
                        <p className="text-[11px] leading-relaxed text-axi-muted">
                            Questions the docs do not answer? Open a thread on{' '}
                            <Link href="/chat" className="text-axi-cyan underline decoration-dotted">the inbox</Link> once
                            you have a counterparty, or read the source — it is short and commented.
                        </p>
                    </div>
                </aside>
            </div>
        </main>
    );
}
