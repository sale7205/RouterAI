/**
 * Reads `#token=…` from the address bar and removes it straight away, so the
 * token is not left in history, a bookmark, or a screenshot of the URL bar.
 */
export function takeFragmentToken(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const token = params.get("token");
  if (window.location.hash) {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  return token;
}
