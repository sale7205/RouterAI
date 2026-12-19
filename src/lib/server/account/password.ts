import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import { promisify } from "node:util";

// promisify loses the overload that takes options, so it is restored here.
const scryptAsync = promisify(scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: ScryptOptions,
) => Promise<Buffer>;

/**
 * scrypt from Node's standard library: memory-hard, no native dependency to
 * compile, and no third-party package in the path of every login.
 *
 * N=2^16 with r=8 costs roughly 64MB and ~100ms per hash on a modern server,
 * which is the point — it is what makes an offline attack on a stolen hash
 * expensive.
 */
const SCRYPT_N = 65_536;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;
/** scrypt needs headroom above 128 * N * r bytes or it refuses to run. */
const MAX_MEM = 192 * SCRYPT_N * SCRYPT_R;

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 200;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scryptAsync(password.normalize("NFKC"), salt, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: MAX_MEM,
  });

  // Parameters travel with the hash so they can be raised later without
  // invalidating everyone's password.
  return [
    "scrypt",
    SCRYPT_N,
    SCRYPT_R,
    SCRYPT_P,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, n, r, p, saltB64, hashB64] = parts;
  const salt = Buffer.from(saltB64, "base64url");
  const expected = Buffer.from(hashB64, "base64url");
  if (salt.length === 0 || expected.length === 0) return false;

  const N = Number(n);
  const R = Number(r);
  const P = Number(p);
  if (!Number.isFinite(N) || !Number.isFinite(R) || !Number.isFinite(P)) return false;

  try {
    const derived = await scryptAsync(
      password.normalize("NFKC"),
      salt,
      expected.length,
      { N, r: R, p: P, maxmem: Math.max(MAX_MEM, 192 * N * R) },
    );
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** Rejects the passwords that account takeovers actually use. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  const lowered = password.toLowerCase();
  const common = [
    "password",
    "12345678",
    "qwerty",
    "letmein",
    "iloveyou",
    "admin123",
    "welcome1",
    "changeme",
  ];
  if (common.some((entry) => lowered.includes(entry))) {
    return "That password is too easy to guess.";
  }
  if (/^(.)\1+$/.test(password)) {
    return "That password is too easy to guess.";
  }
  return null;
}
