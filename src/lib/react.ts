/**
 * Tiny effect helpers shared by every page that bootstraps from `localStorage`.
 *
 * AXI has no server state: keys, Cashu proofs and escrow contracts all live in
 * the browser, and `localStorage` does not exist while React renders the server
 * copy of the page. So the read has to happen *after* mount, and React's
 * `set-state-in-effect` rule insists the synchronous half of an effect only
 * talks to external systems. Scheduling the state write one tick later —
 * still before paint — satisfies both.
 *
 * Returns a cleanup that cancels the pending task, so an effect can return it
 * straight through.
 */
export function afterMount(task: () => void): () => void {
    const handle = setTimeout(task, 0);
    return () => clearTimeout(handle);
}
