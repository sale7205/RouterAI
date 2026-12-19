import { NextResponse } from "next/server";

/** Hard ceiling on a request body, before any parsing happens. */
export const MAX_REQUEST_BYTES = Number(
  process.env.MAX_REQUEST_BYTES ?? 1_000_000,
);

export class HttpError extends Error {
  status: number;
  code: string;
  headers?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    code: string,
    headers?: Record<string, string>,
  ) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

/**
 * Reads a JSON body with a byte ceiling enforced *while streaming*, so an
 * oversized or chunked request is dropped before it can be buffered. Using
 * `request.json()` directly would materialise the whole payload first.
 */
export async function readJsonBody<T>(
  request: Request,
  maxBytes = MAX_REQUEST_BYTES,
): Promise<T> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new HttpError(
      `Request body too large (limit ${maxBytes} bytes).`,
      413,
      "payload_too_large",
    );
  }

  if (!request.body) {
    throw new HttpError("Request body was empty.", 400, "bad_request");
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let received = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new HttpError(
          `Request body too large (limit ${maxBytes} bytes).`,
          413,
          "payload_too_large",
        );
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
  } finally {
    reader.releaseLock?.();
  }

  try {
    return JSON.parse(chunks.join("")) as T;
  } catch {
    throw new HttpError("Request body was not valid JSON.", 400, "bad_request");
  }
}

/** JSON error response with caching disabled. */
export function errorJson(
  message: string,
  status: number,
  code: string,
  headers: Record<string, string> = {},
) {
  return NextResponse.json(
    { error: { message, code } },
    { status, headers: { "Cache-Control": "no-store", ...headers } },
  );
}

export function fromHttpError(error: HttpError) {
  return errorJson(error.message, error.status, error.code, error.headers ?? {});
}
