# AXI · products, services & escrow

A peer-to-peer marketplace for **products and services**, built on Nostr, with
**Cashu milestone escrow** designed around how freelancers actually get paid.
There is no API server: every page talks straight to relays and mints, and
everything verifiable is verified in your browser.

## Routes

| path        | what lives there                                                            |
| ----------- | --------------------------------------------------------------------------- |
| `/`         | Landing page — `SciFiGlobe` three.js hero, escrow walkthrough, entry points. |
| `/market`   | Live Kind 31112 feed with product / service / escrow filters and the composer. |
| `/escrow`   | Milestone escrow vault: lock, release, refund, redeem.                       |
| `/chat`     | NIP-44 / NIP-59 encrypted inbox.                                            |
| `/profile`  | Identity, BIP-352 silent payments, ecash vault, circuit artifacts.           |
| `/login`    | Choose a signing key: mint one, import an `nsec`, or use a NIP-07 extension. |
| `/docs`     | Full documentation — event kinds, escrow model, source map, configuration.   |

## How the escrow works

Cashu tokens are bearer instruments: holding the token is holding the sats.
AXI turns that into escrow without a custodian.

1. **Lock** — the client's balance is split with `createEscrowToken()`. Tokens
   stay in `localStorage` (`axi:escrow:contracts`, `axi:escrow:tokens`).
2. **Commit** — only `sha256(token)` is published with the listing, so nobody
   reading the relay can race the client to the mint.
3. **Release** — the token is NIP-44-sealed to one counterparty's pubkey and
   republished as `escrow.state = "released"` (same addressable `d` tag).
4. **Redeem** — the counterparty opens the seal, re-checks the hash, and spends
   at the mint; the listing is republished as `"redeemed"`.
5. **Refund** — for milestone contracts, an unfinished milestone is simply never
   released. Nothing left the client's browser, so nobody can refuse the refund.

Multi-milestone contracts (split a freelance payment into discovery / first cut /
hand-off) live at `/escrow`; a listing-level escrow is a single lock created in
the composer.

## Getting started

```bash
npm install
cp .env.example .env.local   # optional — defaults work on testnet
npm run dev
```

Open http://localhost:3000, sign in at `/login`, claim test sats from the
faucet, then publish a listing or lock a contract.

```bash
npm run verify   # tsc --noEmit && eslint
npm run build    # production build
```

## Stack

- Next.js 16 (App Router) · React 19 · Tailwind v4 (CSS-first tokens)
- three.js — `src/components/SciFiGlobe.tsx`, the landing-page hero
- `@nostr-dev-kit/ndk` v3 + `nostr-tools` — listings, gift wraps, NIP-44
- `@cashu/cashu-ts` v4 — ecash wallet, escrow locks, faucet
- `snarkjs` — client-side Groth16 badge verification
- `@noble/*` — sha256 commitments and BIP-352 silent payments
