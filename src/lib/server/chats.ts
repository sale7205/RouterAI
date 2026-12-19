import { z } from "zod";
import { prisma } from "@/lib/db";
import type { Chat } from "@/lib/types";
import {
  DecryptionError,
  decrypt,
  encrypt,
  encryptionConfigured,
  needsReencryption,
} from "./crypto";
import { HttpError } from "./http";
import { reportError } from "./monitoring";

/**
 * Server-side chat history, encrypted at rest.
 *
 * Each conversation is stored as one AES-256-GCM blob whose associated data is
 * "<userId>:<chatId>". The database therefore holds nothing readable — not the
 * title, not the model, not a single message — and a blob moved onto another
 * user's row, or another chat id, fails authentication instead of decrypting.
 *
 * Every query is scoped by the signed-in user's id taken from the session, and
 * the primary key is (userId, id), so one user cannot address another's chats
 * even by guessing ids.
 */

export const MAX_CHAT_BYTES = 2 * 1024 * 1024;
const MAX_CHATS_PER_USER = 2_000;
const MAX_STORAGE_BYTES =
  Math.max(1, Number(process.env.CHAT_STORAGE_MAX_MB ?? 100)) * 1024 * 1024;
const LIST_LIMIT = 500;

const ID = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

const messageSchema = z.object({
  id: ID,
  role: z.enum(["user", "assistant", "system"]),
  content: z.string().max(400_000),
  reasoning: z.string().max(400_000).optional(),
  modelId: z.string().max(80).optional(),
  createdAt: z.number().int().nonnegative(),
  error: z.string().max(2_000).optional(),
});

export const chatSchema = z.object({
  id: ID,
  title: z.string().max(200),
  messages: z.array(messageSchema).max(1_000),
  modelId: z.string().max(80),
  systemPrompt: z.string().max(20_000).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export function chatSyncEnabled(): boolean {
  return encryptionConfigured();
}

function aad(userId: string, chatId: string): string {
  return `${userId}:${chatId}`;
}

export interface ChatListing {
  chats: Chat[];
  deleted: string[];
}

export async function listChats(userId: string): Promise<ChatListing> {
  const rows = await prisma.conversation.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: LIST_LIMIT,
  });

  const chats: Chat[] = [];
  const deleted: string[] = [];

  for (const row of rows) {
    if (row.deletedAt || !row.ciphertext) {
      deleted.push(row.id);
      continue;
    }
    try {
      const plain = decrypt(row.ciphertext, "chat-v1", aad(userId, row.id));
      const parsed = chatSchema.safeParse(JSON.parse(plain.toString("utf8")));
      if (!parsed.success || parsed.data.id !== row.id) {
        throw new DecryptionError("Stored chat failed validation.");
      }
      chats.push(parsed.data);

      // Rows written under a retired key are moved to the current one lazily.
      if (needsReencryption(row.ciphertext)) {
        void prisma.conversation
          .update({
            where: { userId_id: { userId, id: row.id } },
            data: { ciphertext: new Uint8Array(encrypt(plain, "chat-v1", aad(userId, row.id))) },
          })
          .catch(() => {});
      }
    } catch (error) {
      // One unreadable row must not hide the rest of someone's history.
      reportError(error, { where: "chats:decrypt", userId, tags: { chatId: row.id } });
    }
  }

  return { chats, deleted };
}

export type SaveResult = "saved" | "stale" | "deleted";

export async function saveChat(userId: string, chat: Chat): Promise<SaveResult> {
  const json = Buffer.from(JSON.stringify(chat), "utf8");
  if (json.length > MAX_CHAT_BYTES) {
    throw new HttpError(
      "This conversation is too large to save. Start a new chat.",
      413,
      "chat_too_large",
    );
  }

  // Copied into a plain Uint8Array, the type Prisma expects for a Bytes column.
  const ciphertext = new Uint8Array(encrypt(json, "chat-v1", aad(userId, chat.id)));
  const revision = BigInt(chat.updatedAt);

  const existing = await prisma.conversation.findUnique({
    where: { userId_id: { userId, id: chat.id } },
    select: { deletedAt: true, revision: true, sizeBytes: true },
  });

  if (existing?.deletedAt) return "deleted";
  if (existing && existing.revision >= revision) return "stale";

  // Storage quota, so one account cannot fill the database.
  const usage = await prisma.conversation.aggregate({
    where: { userId, deletedAt: null },
    _sum: { sizeBytes: true },
    _count: { _all: true },
  });
  const projected = (usage._sum.sizeBytes ?? 0) - (existing?.sizeBytes ?? 0) + ciphertext.length;
  if (projected > MAX_STORAGE_BYTES) {
    throw new HttpError(
      "Your saved chat history is full. Delete some old chats to keep saving new ones.",
      413,
      "chat_storage_full",
    );
  }
  if (!existing && usage._count._all >= MAX_CHATS_PER_USER) {
    throw new HttpError(
      `You have ${MAX_CHATS_PER_USER} saved chats, the most an account can keep. Delete some to save new ones.`,
      413,
      "chat_limit",
    );
  }

  if (existing) {
    // Conditional on the revision, so two devices racing cannot let the older
    // copy overwrite the newer one.
    const { count } = await prisma.conversation.updateMany({
      where: { userId, id: chat.id, deletedAt: null, revision: { lt: revision } },
      data: { ciphertext, sizeBytes: ciphertext.length, revision },
    });
    return count === 1 ? "saved" : "stale";
  }

  try {
    await prisma.conversation.create({
      data: { userId, id: chat.id, ciphertext, sizeBytes: ciphertext.length, revision },
    });
    return "saved";
  } catch {
    // Created concurrently by another request: let the next sync settle it.
    return "stale";
  }
}

export async function deleteChat(userId: string, chatId: string): Promise<void> {
  const now = new Date();
  await prisma.conversation.upsert({
    where: { userId_id: { userId, id: chatId } },
    create: {
      userId,
      id: chatId,
      ciphertext: null,
      sizeBytes: 0,
      revision: BigInt(now.getTime()),
      deletedAt: now,
    },
    // The plaintext is gone the moment the user deletes; only the id stays.
    update: { ciphertext: null, sizeBytes: 0, deletedAt: now },
  });
}

export async function deleteAllChats(userId: string): Promise<number> {
  const { count } = await prisma.conversation.updateMany({
    where: { userId, deletedAt: null },
    data: { ciphertext: null, sizeBytes: 0, deletedAt: new Date() },
  });
  return count;
}

export function assertChatSyncEnabled(): void {
  if (!chatSyncEnabled()) {
    throw new HttpError(
      "Chat sync is not configured on this server.",
      503,
      "chat_sync_disabled",
    );
  }
}
