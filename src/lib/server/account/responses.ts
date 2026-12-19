import { NextResponse } from "next/server";

/** Every auth/account response is uncacheable by construction. */
export function accountJson(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/** Cookies must be Secure whenever the browser reached us over TLS. */
export function isSecureRequest(request: Request): boolean {
  return (
    new URL(request.url).protocol === "https:" ||
    request.headers.get("x-forwarded-proto") === "https"
  );
}

export function requestContext(request: Request) {
  return {
    ip:
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      undefined,
    userAgent: request.headers.get("user-agent") ?? undefined,
  };
}
