/**
 * Only same-site paths are accepted as a post-login destination. "//evil.com"
 * and "/\evil.com" both start with "/" yet are read by browsers as another
 * host, so a plain startsWith("/") check is an open redirect.
 */
export function safeNextPath(next: string | null | undefined, fallback = "/chat"): string {
  if (!next || typeof next !== "string" || next.length > 512) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  // Control characters (tab, newline) are stripped by URL parsers and can turn
  // "/\t/evil.com" into "//evil.com".
  if (/[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  return next;
}
