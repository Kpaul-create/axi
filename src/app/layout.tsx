import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";

const geistSans = Geist({
    variable: "--font-geist-sans",
    subsets: ["latin"],
});

const geistMono = Geist_Mono({
    variable: "--font-geist-mono",
    subsets: ["latin"],
});

export const metadata: Metadata = {
    title: "AXI · products, services & escrow",
    description:
        "Peer-to-peer marketplace for products and services over Nostr Kind 31112, with Cashu milestone escrow for freelancers, client-verified Groth16 badges and BIP-352 silent payment identities.",
};

const NAV = [
    { href: "/", label: "home" },
    { href: "/market", label: "market" },
    { href: "/escrow", label: "escrow" },
    { href: "/chat", label: "inbox" },
    { href: "/profile", label: "identity" },
    { href: "/docs", label: "docs" },
] as const;

export default function RootLayout({ children }: LayoutProps<"/">) {
    return (
        <html
            lang="en"
            className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
        >
            <body className="flex min-h-full flex-col">
                <header className="sticky top-0 z-40 border-b border-axi-line bg-axi-void/85 backdrop-blur-sm">
                    <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3">
                        <Link href="/" className="flex items-baseline gap-2">
                            <span className="text-sm font-semibold tracking-tight text-axi-emerald text-glow">
                                axi
                            </span>
                            <span className="hidden text-xs text-axi-muted sm:inline">
                                {"// products · services · escrow"}
                            </span>
                        </Link>
                        <nav className="flex flex-wrap items-center justify-end gap-x-1 gap-y-1 text-xs">
                            {NAV.map((item) => (
                                <Link
                                    key={item.href}
                                    href={item.href}
                                    className="rounded px-2 py-1.5 text-axi-muted transition-colors hover:bg-axi-panel-2 hover:text-axi-text"
                                >
                                    {item.label}
                                </Link>
                            ))}
                            <Link
                                href="/login"
                                className="ml-1 rounded border border-axi-emerald-dim bg-axi-emerald/10 px-2.5 py-1.5 text-axi-emerald-glow transition-colors hover:bg-axi-emerald/20"
                            >
                                sign in
                            </Link>
                        </nav>
                    </div>
                </header>

                <div className="flex flex-1 flex-col">{children}</div>

                <footer className="border-t border-axi-line px-4 py-3">
                    <p className="mx-auto max-w-6xl text-[11px] text-axi-muted">
                        cashu · nostr · groth16 — everything below is verified in your browser
                    </p>
                </footer>
            </body>
        </html>
    );
}
