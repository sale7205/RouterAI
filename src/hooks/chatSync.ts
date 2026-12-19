import type { Chat } from "@/lib/types";

/** Thin client for /api/chats. Every call is same-origin with the session cookie. */

export type ServerListing =
  | { enabled: false }
  | { enabled: true; chats: Chat[]; deleted: string[] };

export async function fetchServerChats(signal?: AbortSignal): Promise<ServerListing> {
  const response = await fetch("/api/chats", { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Could not load chats (HTTP ${response.status}).`);
  return (await response.json()) as ServerListing;
}

export type PushOutcome = "saved" | "stale" | "deleted" | "failed";

export async function pushChat(chat: Chat): Promise<PushOutcome> {
  try {
    const response = await fetch(`/api/chats/${encodeURIComponent(chat.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat }),
    });
    if (response.status === 410) return "deleted";
    if (!response.ok) return "failed";
    const data = (await response.json()) as { result?: "saved" | "stale" };
    return data.result ?? "saved";
  } catch {
    return "failed";
  }
}

export async function deleteRemoteChat(id: string): Promise<boolean> {
  try {
    const response = await fetch(`/api/chats/${encodeURIComponent(id)}`, { method: "DELETE" });
    return response.ok;
  } catch {
    return false;
  }
}

export async function deleteAllRemoteChats(): Promise<boolean> {
  try {
    const response = await fetch("/api/chats", { method: "DELETE" });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Combines what this browser has with what the server has. The newer copy of
 * each chat wins; anything the server says was deleted is dropped; local-only
 * chats are returned as `toUpload`.
 */
export function mergeChats(
  local: Chat[],
  server: Chat[],
  deleted: string[],
): { merged: Chat[]; toUpload: Chat[] } {
  const gone = new Set(deleted);
  const byId = new Map<string, Chat>();
  for (const chat of server) byId.set(chat.id, chat);

  const toUpload: Chat[] = [];
  for (const chat of local) {
    if (gone.has(chat.id) || chat.messages.length === 0) continue;
    const remote = byId.get(chat.id);
    if (!remote || chat.updatedAt > remote.updatedAt) {
      byId.set(chat.id, chat);
      toUpload.push(chat);
    }
  }

  const merged = [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  return { merged, toUpload };
}
