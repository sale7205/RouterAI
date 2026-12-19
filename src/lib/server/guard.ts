import { HttpError } from "./http";

/**
 * Cross-site request forgery defence for the API routes.
 *
 * The app has no user accounts, but it does hold something worth stealing the
 * *use* of: a provider API key. Without a check, any page a victim visits can
 * POST to their instance and spend that key. A JSON content type alone is not
 * enough — `text/plain` makes the request a CORS "simple request" that is sent
 * without a preflight — so both the content type and the origin are enforced.
 */

const SAFE_CONTENT_TYPES = ["application/json"];

/** Names that can only ever mean this machine. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

/** Hosts the operator has declared this app is served on. */
function allowedHosts(): string[] {
  const listed = (process.env.ALLOWED_HOSTS ?? "")
    .split(",")
    .map((value) => hostnameOf(value))
    .filter(Boolean);

  // An operator who configured ALLOWED_ORIGINS has already named their hosts.
  const fromOrigins = allowedOrigins().map((origin) => {
    try {
      return hostnameOf(new URL(origin).host);
    } catch {
      return "";
    }
  });

  // Convenience for the platforms that inject their own hostname.
  const platform = [
    process.env.VERCEL_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter(Boolean)
    .map((value) => hostnameOf(String(value)));

  return [...listed, ...fromOrigins, ...platform].filter(Boolean);
}

/** Strips the port, keeping IPv6 literals in their bracketed form. */
function hostnameOf(value: string): string {
  const trimmed = value.trim().toLowerCase().replace(/^https?:\/\//, "");
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed : trimmed.slice(0, end + 1);
  }
  return trimmed.split(":")[0].replace(/\/$/, "");
}

function isIpLiteral(host: string): boolean {
  if (host.startsWith("[") && host.endsWith("]")) return true;
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host);
}

function hostMatches(host: string, pattern: string): boolean {
  if (pattern === host) return true;
  // A single leading wildcard covers preview deployments under one domain.
  if (pattern.startsWith("*.")) return host.endsWith(pattern.slice(1));
  return false;
}

/**
 * Rejects a Host header this app was never configured to answer on.
 *
 * Without this, the same-origin check below can be satisfied by an attacker:
 * in a DNS rebinding attack the victim's browser loads a page on a name the
 * attacker controls, that name is re-pointed at the app's address, and the
 * browser then sends `Host: attacker.example` with a matching `Origin` — which
 * the browser genuinely considers same-origin. Deriving the expected origin
 * from the Host header alone would accept it.
 *
 * A literal IP address cannot be rebound this way (an attacker cannot serve a
 * page from an address they do not control), and loopback names always mean
 * this machine, so both are allowed without configuration. Any other name has
 * to be declared.
 */
export function assertKnownHost(request: Request): void {
  const header = request.headers.get("host");
  // Browsers always send Host; its absence means a non-browser client, which
  // cannot mount this attack and is still subject to every other control.
  if (!header) return;

  const host = hostnameOf(header);
  if (!host || LOOPBACK_HOSTS.has(host) || isIpLiteral(host)) return;
  if (allowedHosts().some((pattern) => hostMatches(host, pattern))) return;

  throw new HttpError(
    `This app is not configured to answer on host "${host}". Set ALLOWED_HOSTS to the hostname you serve it on.`,
    403,
    "unexpected_host",
  );
}

/** Extra origins allowed to call the API, e.g. a separate front end. */
function allowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

/**
 * The origin this request was addressed to, as the client sees it.
 *
 * `x-forwarded-*` is attacker-controlled unless something in front of the app
 * actually sets it, so forging those headers must not be able to make a
 * hostile origin look local. They are honoured only when the operator opts in
 * with TRUST_PROXY_HEADERS=true.
 */
function selfOrigins(request: Request): string[] {
  const url = new URL(request.url);
  const hosts = new Set<string>();

  const host = request.headers.get("host");
  if (host) hosts.add(host);
  hosts.add(url.host);

  const protocols = new Set<string>([url.protocol.replace(":", "")]);

  if (process.env.TRUST_PROXY_HEADERS === "true") {
    const forwardedHost = request.headers.get("x-forwarded-host");
    if (forwardedHost) hosts.add(forwardedHost.split(",")[0].trim());
    const forwardedProto = request.headers.get("x-forwarded-proto");
    if (forwardedProto) protocols.add(forwardedProto.split(",")[0].trim());
  }

  // A proxy that terminates TLS leaves the internal request on http while the
  // browser reports https. Both schemes of the *same host* are equivalent for
  // this check, so accepting each one costs nothing.
  protocols.add("http");
  protocols.add("https");

  const origins: string[] = [];
  for (const h of hosts) {
    for (const p of protocols) origins.push(`${p}://${h}`);
  }
  return origins;
}

export function assertJsonContentType(request: Request): void {
  const contentType = (request.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();

  if (!SAFE_CONTENT_TYPES.includes(contentType)) {
    throw new HttpError(
      "Requests to this endpoint must use Content-Type: application/json.",
      415,
      "unsupported_media_type",
    );
  }
}

export function assertSameOrigin(request: Request): void {
  // Fetch metadata is the strongest signal where the browser sends it.
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    throw new HttpError(
      "Cross-site requests to this endpoint are not allowed.",
      403,
      "cross_origin_blocked",
    );
  }

  const origin = request.headers.get("origin");
  if (origin) {
    const normalised = origin.replace(/\/$/, "");
    const permitted = [...selfOrigins(request), ...allowedOrigins()];
    if (!permitted.includes(normalised)) {
      throw new HttpError(
        "Cross-site requests to this endpoint are not allowed.",
        403,
        "cross_origin_blocked",
      );
    }
    return;
  }

  // No Origin header: a same-origin browser POST always carries one, so this is
  // a non-browser client (curl, a script, a server). It cannot ride a victim's
  // session, but it is still rate limited and, where configured, gated by
  // APP_ACCESS_TOKEN.
}

/** Every request-shape check, in the order that gives the clearest error. */
export function assertBrowserSafeRequest(request: Request): void {
  // Host first: the origin check trusts it to decide what "same origin" means.
  assertKnownHost(request);
  assertSameOrigin(request);
  assertJsonContentType(request);
}

/**
 * A key typed by a user must be usable as an HTTP header value. Node rejects
 * control characters at the parser, so this is about returning a clear error
 * instead of an opaque one, and about refusing absurd sizes.
 */
export function assertUsableApiKey(key: string): void {
  if (key.length > 512) {
    throw new HttpError(
      "That API key is too long to be valid.",
      400,
      "invalid_api_key_format",
    );
  }
  // Printable ASCII only: no CR/LF, tabs or other control characters.
  if (!/^[\x21-\x7e]+$/.test(key)) {
    throw new HttpError(
      "That API key contains characters an HTTP header cannot carry. Re-copy it from the provider console.",
      400,
      "invalid_api_key_format",
    );
  }
}
