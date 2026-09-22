/** Small, dependency-free formatting helpers shared by the terminal UI. */

/** `abcdef…123456` — readable short form of a hex key or event id. */
export function shortHex(value: string | undefined, head = 8, tail = 6): string {
    if (!value) return '—';
    if (value.length <= head + tail + 1) return value;
    return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** `1,234 sat` */
export function formatSats(amount: number): string {
    return `${amount.toLocaleString('en-US')} sat`;
}

/** Compact relative time, e.g. `4m ago`. */
export function relativeTime(unixSeconds: number): string {
    const seconds = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
}

export function clockTime(unixSeconds: number): string {
    return new Date(unixSeconds * 1000).toLocaleTimeString('en-US', { hour12: false });
}

/** Joins conditional class names (tiny `cn` helper). */
export function cn(...values: Array<string | false | null | undefined>): string {
    return values.filter(Boolean).join(' ');
}
