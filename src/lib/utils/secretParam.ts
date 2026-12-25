/**
 * One-time and personal codes in links. New links carry them after "#" (never sent to a server);
 * links sent before that carried them in the query string, which is still understood.
 */
export function readSecretParam(hashName: string, queryName: string = hashName): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.hash.slice(1)).get(hashName)
    ?? new URLSearchParams(window.location.search).get(queryName);
}

/** Takes the code out of the address bar, so it is not in a screenshot, a re-shared link or the history. */
export function stripSecretParam(hashName: string, queryName: string = hashName): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete(queryName);
    const hash = new URLSearchParams(url.hash.slice(1));
    if (hash.has(hashName)) { hash.delete(hashName); url.hash = hash.toString(); }
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch { /* ignore */ }
}
