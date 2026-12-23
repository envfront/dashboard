/**
 * Single-use tokens arrive in the URL (/verify/:token, /reset-password/:token). We want them out of the address bar,
 * history and Referer before anything else happens, but a raw history.replaceState is observed by the router and
 * re-matches the (tokenless) path. So the token route stashes the token here and navigates (replace) to the tokenless
 * route, whose component takes it exactly once.
 */
const stash = new Map<string, string>()

export function stashToken(kind: string, token: string): void {
  stash.set(kind, token)
}

/** Returns the stashed token and forgets it; null on a direct visit without a token. */
export function takeToken(kind: string): string | null {
  const t = stash.get(kind) ?? null
  stash.delete(kind)
  return t
}
