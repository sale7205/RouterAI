import { HttpError } from "./http";

/**
 * Caps simultaneous upstream streams. Rate limiting bounds requests per minute;
 * this bounds how many long-lived connections one instance can be holding open
 * at once, which is what a slow-stream flood would otherwise exhaust.
 */
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_STREAMS ?? 8);

let active = 0;

export function acquireStreamSlot(): () => void {
  if (active >= MAX_CONCURRENT) {
    throw new HttpError(
      "This server is already handling its maximum number of concurrent replies. Try again in a moment.",
      503,
      "server_busy",
      { "Retry-After": "5" },
    );
  }
  active += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    active = Math.max(0, active - 1);
  };
}

export function activeStreamCount(): number {
  return active;
}
