import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

/**
 * Application-level encryption for data at rest.
 *
 * One operator secret, APP_ENCRYPTION_KEY (32 random bytes, base64), is the
 * root. Each use gets its own subkey through HKDF, so the key that encrypts
 * chats is never the key that pseudonymises rate-limit identifiers.
 *
 * Blob format (version 1):
 *
 *   [0x01][key id: 4 bytes][IV: 12 bytes][GCM tag: 16 bytes][ciphertext]
 *
 * AES-256-GCM is authenticated, so a modified blob fails to decrypt instead of
 * decrypting to garbage. Every call also binds "associated data" — for a chat,
 * the owner's user id and the chat id — so a row copied onto another user or
 * another chat id fails to decrypt too.
 *
 * Rotation: set the new key as APP_ENCRYPTION_KEY and move the old one into
 * APP_ENCRYPTION_KEY_PREVIOUS (comma-separated). New writes use the new key;
 * old rows still decrypt and are re-encrypted the next time they are saved.
 */

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_ID_BYTES = 4;
const HEADER_BYTES = 1 + KEY_ID_BYTES + IV_BYTES + TAG_BYTES;

export type KeyPurpose = "chat-v1" | "ratelimit-v1" | "enduser-v1";

export class EncryptionNotConfiguredError extends Error {
  constructor() {
    super(
      "APP_ENCRYPTION_KEY is not set. Generate one with `openssl rand -base64 32`.",
    );
    this.name = "EncryptionNotConfiguredError";
  }
}

export class DecryptionError extends Error {
  constructor(message = "Stored data could not be decrypted.") {
    super(message);
    this.name = "DecryptionError";
  }
}

interface RootKey {
  id: Buffer;
  material: Buffer;
}

/** Decodes and validates one configured key; a bad key is a hard error. */
export function parseRootKey(value: string, name = "APP_ENCRYPTION_KEY"): RootKey {
  const trimmed = value.trim();
  const material = Buffer.from(trimmed, "base64");
  // Round-trip check rejects strings that are not actually base64.
  if (
    material.length !== 32 ||
    material.toString("base64").replace(/=+$/, "") !== trimmed.replace(/=+$/, "")
  ) {
    throw new Error(
      `${name} must be exactly 32 bytes encoded as base64. Generate one with \`openssl rand -base64 32\`.`,
    );
  }
  const id = createHash("sha256")
    .update("router-key-id")
    .update(material)
    .digest()
    .subarray(0, KEY_ID_BYTES);
  return { id, material };
}

let cache: { signature: string; keys: RootKey[] } | null = null;

/** Current key first, then any previous keys still accepted for decryption. */
function rootKeys(): RootKey[] {
  const current = process.env.APP_ENCRYPTION_KEY?.trim() ?? "";
  const previous = process.env.APP_ENCRYPTION_KEY_PREVIOUS?.trim() ?? "";
  const signature = `${current}|${previous}`;
  if (cache?.signature === signature) return cache.keys;

  const keys: RootKey[] = [];
  if (current) keys.push(parseRootKey(current));
  for (const entry of previous.split(",").map((v) => v.trim()).filter(Boolean)) {
    keys.push(parseRootKey(entry, "APP_ENCRYPTION_KEY_PREVIOUS"));
  }
  cache = { signature, keys };
  return keys;
}

export function encryptionConfigured(): boolean {
  try {
    return rootKeys().length > 0 && Boolean(process.env.APP_ENCRYPTION_KEY?.trim());
  } catch {
    return false;
  }
}

function subkey(root: RootKey, purpose: KeyPurpose): Buffer {
  return Buffer.from(
    hkdfSync("sha256", root.material, Buffer.from("router"), Buffer.from(purpose), 32),
  );
}

export function encrypt(
  plaintext: Buffer | string,
  purpose: KeyPurpose,
  associatedData: string,
): Buffer {
  const [root] = rootKeys();
  if (!root || !process.env.APP_ENCRYPTION_KEY?.trim()) {
    throw new EncryptionNotConfiguredError();
  }

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", subkey(root, purpose), iv);
  cipher.setAAD(Buffer.from(`${purpose}\u0000${associatedData}`));
  const body = Buffer.concat([
    cipher.update(typeof plaintext === "string" ? Buffer.from(plaintext) : plaintext),
    cipher.final(),
  ]);
  return Buffer.concat([Buffer.from([VERSION]), root.id, iv, cipher.getAuthTag(), body]);
}

export function decrypt(
  blob: Buffer | Uint8Array,
  purpose: KeyPurpose,
  associatedData: string,
): Buffer {
  const data = Buffer.from(blob);
  if (data.length < HEADER_BYTES || data[0] !== VERSION) {
    throw new DecryptionError("Unrecognised ciphertext format.");
  }

  const keyId = data.subarray(1, 1 + KEY_ID_BYTES);
  const root = rootKeys().find((key) => key.id.equals(keyId));
  if (!root) {
    throw new DecryptionError(
      "Data was encrypted with a key that is no longer configured. Add it to APP_ENCRYPTION_KEY_PREVIOUS.",
    );
  }

  const ivStart = 1 + KEY_ID_BYTES;
  const iv = data.subarray(ivStart, ivStart + IV_BYTES);
  const tag = data.subarray(ivStart + IV_BYTES, HEADER_BYTES);
  const body = data.subarray(HEADER_BYTES);

  try {
    const decipher = createDecipheriv("aes-256-gcm", subkey(root, purpose), iv);
    decipher.setAAD(Buffer.from(`${purpose}\u0000${associatedData}`));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]);
  } catch {
    // Wrong key, wrong owner/id, or tampered bytes: all look the same on purpose.
    throw new DecryptionError();
  }
}

/** True when a blob was written with a key other than the current one. */
export function needsReencryption(blob: Buffer | Uint8Array): boolean {
  const [current] = rootKeys();
  if (!current) return false;
  return !Buffer.from(blob).subarray(1, 1 + KEY_ID_BYTES).equals(current.id);
}

/**
 * Keyed, one-way pseudonym for an identifier (an IP address, an email) that
 * has to be compared but never read back. With no encryption key configured it
 * degrades to a salted SHA-256, which still keeps raw values out of the table.
 */
export function pseudonymise(value: string, purpose: KeyPurpose = "ratelimit-v1"): string {
  let root: RootKey | undefined;
  try {
    root = rootKeys()[0];
  } catch {
    root = undefined;
  }
  if (root) {
    return createHmac("sha256", subkey(root, purpose)).update(value).digest("base64url");
  }
  return createHash("sha256").update(`router:${purpose}:${value}`).digest("base64url");
}

/** Random URL-safe token and the SHA-256 that is stored in its place. */
export function newOpaqueToken(bytes = 32): { token: string; hash: string } {
  const token = randomBytes(bytes).toString("base64url");
  return { token, hash: hashOpaqueToken(token) };
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
