import { DEFAULT_MODEL_ID } from "./models";
import type { Chat } from "./types";

/**
 * Browser storage.
 *
 * When the server has chat sync enabled, conversations live on the server
 * (encrypted) and nothing but preferences is kept here. Without it, chats fall
 * back to localStorage — namespaced per account, so a second person signing in
 * on the same browser does not see the first person's history.
 */

const PREFIX = "router.v1";

const LEGACY_KEYS = {
  chats: `${PREFIX}.chats`,
  activeChat: `${PREFIX}.activeChatId`,
  apiKeys: `${PREFIX}.apiKeys`,
} as const;

const SETTINGS_KEY = `${PREFIX}.settings`;

function chatsKey(userId: string) {
  return `${PREFIX}.chats.${userId}`;
}
function activeKey(userId: string) {
  return `${PREFIX}.activeChatId.${userId}`;
}

export interface AppSettings {
  systemPrompt: string;
  temperature: number;
  lastModelId: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  systemPrompt: "",
  temperature: 0.7,
  lastModelId: DEFAULT_MODEL_ID,
};

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    // Corrupt or blocked storage should never take the app down.
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota exceeded or storage disabled (private mode); keep running in memory.
  }
}

function remove(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to do.
  }
}

function sanitiseChats(value: unknown): Chat[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((chat): chat is Chat => Boolean(chat) && typeof chat.id === "string")
    .map((chat) => ({
      ...chat,
      modelId: chat.modelId || DEFAULT_MODEL_ID,
      messages: Array.isArray(chat.messages) ? chat.messages : [],
    }));
}

export function loadLocalChats(userId: string): Chat[] {
  return sanitiseChats(read<unknown>(chatsKey(userId), []));
}

export function saveLocalChats(userId: string, chats: Chat[]): void {
  write(chatsKey(userId), chats);
}

export function clearLocalChats(userId: string): void {
  remove(chatsKey(userId));
}

/**
 * Chats saved by older versions, before storage was per-account. They are
 * handed to whoever signs in next on this browser exactly once, then removed.
 */
export function takeLegacyChats(): Chat[] {
  const chats = sanitiseChats(read<unknown>(LEGACY_KEYS.chats, []));
  remove(LEGACY_KEYS.chats);
  remove(LEGACY_KEYS.activeChat);
  // Earlier versions kept provider API keys here; they are no longer used.
  remove(LEGACY_KEYS.apiKeys);
  return chats;
}

export const loadActiveChatId = (userId: string) =>
  read<string | null>(activeKey(userId), null);

export const saveActiveChatId = (userId: string, id: string | null) =>
  write(activeKey(userId), id);

export const loadSettings = (): AppSettings => ({
  ...DEFAULT_SETTINGS,
  ...read<Partial<AppSettings>>(SETTINGS_KEY, {}),
});

export const saveSettings = (settings: AppSettings) => write(SETTINGS_KEY, settings);

/**
 * Called on sign-out. Per-account keys stay (they hold the only copy of
 * history when server sync is off, and are never shown to another account);
 * the old shared keys, which any account would have read, are removed.
 */
export function clearPersonalData(): void {
  remove(LEGACY_KEYS.chats);
  remove(LEGACY_KEYS.activeChat);
  remove(LEGACY_KEYS.apiKeys);
}
