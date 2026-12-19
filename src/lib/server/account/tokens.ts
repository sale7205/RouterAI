import { prisma } from "@/lib/db";
import type { TokenPurpose } from "@/generated/prisma";
import { hashOpaqueToken, newOpaqueToken } from "../crypto";

/**
 * Single-use tokens for links sent by email.
 *
 * Only a SHA-256 of each token is stored, so read access to the database does
 * not let anyone verify an address or reset a password. Issuing a new token
 * for a purpose revokes the old ones, and redeeming is atomic: two concurrent
 * requests with the same token cannot both succeed.
 */

const TTL_MS: Record<TokenPurpose, number> = {
  EMAIL_VERIFICATION: 48 * 60 * 60 * 1000,
  PASSWORD_RESET: 30 * 60 * 1000,
};

/** 32 random bytes in base64url is exactly 43 characters. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export function isTokenShaped(token: unknown): token is string {
  return typeof token === "string" && TOKEN_SHAPE.test(token);
}

export async function issueToken(userId: string, purpose: TokenPurpose): Promise<string> {
  const { token, hash } = newOpaqueToken(32);
  await prisma.$transaction([
    prisma.verificationToken.deleteMany({ where: { userId, purpose, consumedAt: null } }),
    prisma.verificationToken.create({
      data: {
        userId,
        purpose,
        tokenHash: hash,
        expiresAt: new Date(Date.now() + TTL_MS[purpose]),
      },
    }),
  ]);
  return token;
}

/** Marks the token used and returns its user id, or null if it is not valid. */
export async function redeemToken(token: string, purpose: TokenPurpose): Promise<string | null> {
  if (!isTokenShaped(token)) return null;
  const now = new Date();

  const row = await prisma.verificationToken.findUnique({
    where: { tokenHash: hashOpaqueToken(token) },
  });
  if (!row || row.purpose !== purpose || row.consumedAt || row.expiresAt <= now) {
    return null;
  }

  // Conditional update: only one redeemer can flip consumedAt from null.
  const { count } = await prisma.verificationToken.updateMany({
    where: { id: row.id, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now },
  });
  return count === 1 ? row.userId : null;
}

export async function revokeTokens(userId: string, purpose: TokenPurpose): Promise<void> {
  await prisma.verificationToken.deleteMany({ where: { userId, purpose, consumedAt: null } });
}
