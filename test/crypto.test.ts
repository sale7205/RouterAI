import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import {
  DecryptionError,
  EncryptionNotConfiguredError,
  decrypt,
  encrypt,
  encryptionConfigured,
  hashOpaqueToken,
  needsReencryption,
  newOpaqueToken,
  parseRootKey,
  pseudonymise,
} from "@/lib/server/crypto";

const keyA = randomBytes(32).toString("base64");
const keyB = randomBytes(32).toString("base64");

beforeEach(() => {
  process.env.APP_ENCRYPTION_KEY = keyA;
  delete process.env.APP_ENCRYPTION_KEY_PREVIOUS;
});

describe("encryption", () => {
  it("round-trips with the same associated data", () => {
    const blob = encrypt("hello, world", "chat-v1", "user1:chat1");
    assert.equal(decrypt(blob, "chat-v1", "user1:chat1").toString(), "hello, world");
  });

  it("never produces the same ciphertext twice", () => {
    const a = encrypt("same", "chat-v1", "u:c");
    const b = encrypt("same", "chat-v1", "u:c");
    assert.notDeepEqual(a, b);
  });

  it("does not contain the plaintext", () => {
    const blob = encrypt("a very recognisable secret phrase", "chat-v1", "u:c");
    assert.equal(blob.includes(Buffer.from("recognisable")), false);
  });

  it("refuses a blob moved to another user or chat", () => {
    const blob = encrypt("mine", "chat-v1", "alice:chat1");
    assert.throws(() => decrypt(blob, "chat-v1", "mallory:chat1"), DecryptionError);
    assert.throws(() => decrypt(blob, "chat-v1", "alice:chat2"), DecryptionError);
  });

  it("refuses a blob decrypted under another purpose", () => {
    const blob = encrypt("mine", "chat-v1", "u:c");
    assert.throws(() => decrypt(blob, "ratelimit-v1", "u:c"), DecryptionError);
  });

  it("detects any single flipped byte", () => {
    const blob = encrypt("integrity matters", "chat-v1", "u:c");
    for (const index of [0, 3, 10, 25, blob.length - 1]) {
      const tampered = Buffer.from(blob);
      tampered[index] ^= 0x01;
      assert.throws(() => decrypt(tampered, "chat-v1", "u:c"), DecryptionError, `byte ${index}`);
    }
  });

  it("still reads old data after a key rotation, and flags it for re-encryption", () => {
    const old = encrypt("before rotation", "chat-v1", "u:c");
    process.env.APP_ENCRYPTION_KEY = keyB;
    process.env.APP_ENCRYPTION_KEY_PREVIOUS = keyA;
    assert.equal(decrypt(old, "chat-v1", "u:c").toString(), "before rotation");
    assert.equal(needsReencryption(old), true);
    assert.equal(needsReencryption(encrypt("new", "chat-v1", "u:c")), false);
  });

  it("cannot read data once its key is dropped", () => {
    const old = encrypt("before rotation", "chat-v1", "u:c");
    process.env.APP_ENCRYPTION_KEY = keyB;
    assert.throws(() => decrypt(old, "chat-v1", "u:c"), DecryptionError);
  });

  it("reports when no key is configured", () => {
    delete process.env.APP_ENCRYPTION_KEY;
    assert.equal(encryptionConfigured(), false);
    assert.throws(() => encrypt("x", "chat-v1", "u:c"), EncryptionNotConfiguredError);
  });

  it("rejects keys that are not 32 bytes of base64", () => {
    assert.throws(() => parseRootKey("too-short"));
    assert.throws(() => parseRootKey(randomBytes(16).toString("base64")));
    assert.throws(() => parseRootKey("!".repeat(44)));
    assert.doesNotThrow(() => parseRootKey(keyA));
  });
});

describe("pseudonymise", () => {
  it("is stable for one key and differs across keys", () => {
    const first = pseudonymise("203.0.113.7");
    assert.equal(pseudonymise("203.0.113.7"), first);
    assert.notEqual(pseudonymise("203.0.113.8"), first);
    process.env.APP_ENCRYPTION_KEY = keyB;
    assert.notEqual(pseudonymise("203.0.113.7"), first);
  });

  it("never returns the input", () => {
    assert.equal(pseudonymise("someone@example.com").includes("example"), false);
  });
});

describe("opaque tokens", () => {
  it("are 43 url-safe characters and stored only as a hash", () => {
    const { token, hash } = newOpaqueToken();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(hash, hashOpaqueToken(token));
    assert.notEqual(hash, token);
  });
});
