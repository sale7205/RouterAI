"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_MODEL_ID, getModelOrDefault } from "@/lib/models";
import {
  DEFAULT_SETTINGS,
  clearLocalChats,
  loadActiveChatId,
  loadLocalChats,
  loadSettings,
  saveActiveChatId,
  saveLocalChats,
  saveSettings,
  takeLegacyChats,
  type AppSettings,
} from "@/lib/storage";
import type { Chat, ChatMessage, StreamEvent } from "@/lib/types";
import { createId, titleFromMessage } from "@/lib/utils";
import {
  deleteAllRemoteChats,
  deleteRemoteChat,
  fetchServerChats,
  mergeChats,
  pushChat,
} from "./chatSync";

/**
 * Where conversations are kept for this session:
 * - "server": encrypted on the server and synced between devices;
 * - "local": this browser only (the server has no encryption key configured,
 *   or could not be reached when the page loaded).
 */
export type SyncMode = "pending" | "server" | "local";

const SYNC_DEBOUNCE_MS = 800;
const SYNC_RETRY_MS = 10_000;

export interface UseChats {
  hydrated: boolean;
  syncMode: SyncMode;
  /** Set when saving to the server is failing; cleared once it recovers. */
  syncError: string | null;
  chats: Chat[];
  activeChat: Chat | null;
  activeChatId: string | null;
  settings: AppSettings;
  isStreaming: boolean;
  updateSettings: (patch: Partial<AppSettings>) => void;
  newChat: () => void;
  selectChat: (id: string) => void;
  deleteChat: (id: string) => void;
  renameChat: (id: string, title: string) => void;
  deleteAllChats: () => void;
  setActiveModel: (modelId: string) => void;
  sendMessage: (text: string) => void;
  regenerate: () => void;
  stop: () => void;
}

interface SendOptions {
  chat: Chat;
  history: ChatMessage[];
}

export interface UseChatsOptions {
  /** Self-hosted mode stores chats locally and never calls /api/chats. */
  mode: "self-hosted" | "saas";
  /** Storage is namespaced by account so people sharing a browser stay apart. */
  userId: string;
  /** Called with the balance left after each reply, to keep the header honest. */
  onSpend?: (remainingUsd: number | undefined, costUsd?: number) => void;
  /** True when the user's plan covers a model. */
  isModelAllowed: (modelId: string) => boolean;
  /** What new chats start on when the remembered model is not in the plan. */
  defaultModelId: string;
}

export function useChats({
  mode,
  userId,
  onSpend,
  isModelAllowed,
  defaultModelId,
}: UseChatsOptions): UseChats {
  const [hydrated, setHydrated] = useState(false);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [isStreaming, setIsStreaming] = useState(false);
  const [syncMode, setSyncMode] = useState<SyncMode>("pending");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncTick, setSyncTick] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const streamingChatId = useRef<string | null>(null);

  /** Chat id -> the updatedAt the server has confirmed. */
  const synced = useRef(new Map<string, number>());
  const inFlight = useRef(new Set<string>());
  const pendingDeletes = useRef(new Set<string>());

  // --- hydrate after mount so SSR markup stays stable -------------------------
  useEffect(() => {
    let cancelled = false;

    const storedSettings = loadSettings();
    // A remembered model the plan no longer covers would make the first
    // message fail, so new chats start on one the plan includes.
    if (!isModelAllowed(storedSettings.lastModelId)) {
      storedSettings.lastModelId = defaultModelId;
    }
    setSettings(storedSettings);

    const localById = new Map<string, Chat>();
    for (const chat of [...takeLegacyChats(), ...loadLocalChats(userId)]) {
      const existing = localById.get(chat.id);
      if (!existing || chat.updatedAt > existing.updatedAt) localById.set(chat.id, chat);
    }
    const local = [...localById.values()].sort((a, b) => b.updatedAt - a.updatedAt);
    const storedActive = loadActiveChatId(userId);

    const finish = (list: Chat[], mode: SyncMode) => {
      const usable = list.length > 0 ? list : [blankChat(storedSettings.lastModelId)];
      setChats(usable);
      setActiveChatId(usable.some((c) => c.id === storedActive) ? storedActive : usable[0].id);
      setSyncMode(mode);
      setHydrated(true);
    };

    if (mode === "self-hosted") {
      finish(local, "local");
      return () => {
        cancelled = true;
      };
    }

    fetchServerChats()
      .then((listing) => {
        if (cancelled) return;
        if (!listing.enabled) {
          finish(local, "local");
          return;
        }
        for (const chat of listing.chats) synced.current.set(chat.id, chat.updatedAt);
        // Anything only this browser has is left unsynced, so the sync effect
        // below uploads it — that is how existing local history moves over.
        const { merged } = mergeChats(local, listing.chats, listing.deleted);
        finish(merged, "server");
      })
      .catch(() => {
        if (cancelled) return;
        setSyncError("Could not reach the server, so chats are being kept in this browser for now.");
        finish(local, "local");
      });

    return () => {
      cancelled = true;
    };
    // Hydration runs once per account; the plan checks only seed defaults.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // --- persistence ------------------------------------------------------------
  useEffect(() => {
    if (!hydrated) return;

    if (syncMode === "local") {
      saveLocalChats(userId, chats);
      return;
    }
    if (syncMode !== "server") return;

    const unsynced = chats.filter(
      (chat) =>
        chat.messages.length > 0 &&
        synced.current.get(chat.id) !== chat.updatedAt &&
        // A reply that is still streaming is saved once it finishes.
        !(isStreaming && chat.id === streamingChatId.current),
    );

    // Until the server confirms them, unsynced chats are also kept locally so
    // closing the tab mid-save loses nothing. Synced chats are not.
    if (unsynced.length > 0) saveLocalChats(userId, unsynced);
    else if (pendingDeletes.current.size === 0) clearLocalChats(userId);

    if (unsynced.length === 0 && pendingDeletes.current.size === 0) return;

    let retry: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      let failed = false;

      for (const id of [...pendingDeletes.current]) {
        if (await deleteRemoteChat(id)) pendingDeletes.current.delete(id);
        else failed = true;
      }

      for (const chat of unsynced) {
        if (inFlight.current.has(chat.id)) continue;
        inFlight.current.add(chat.id);
        const outcome = await pushChat(chat);
        inFlight.current.delete(chat.id);

        if (outcome === "saved" || outcome === "stale") {
          synced.current.set(chat.id, chat.updatedAt);
        } else if (outcome === "deleted") {
          // Deleted on another device: honour that here too.
          synced.current.delete(chat.id);
          setChats((prev) => prev.filter((c) => c.id !== chat.id));
        } else {
          failed = true;
        }
      }

      setSyncError(failed ? "Some changes have not been saved to your account yet. Retrying…" : null);
      if (failed) retry = setTimeout(() => setSyncTick((n) => n + 1), SYNC_RETRY_MS);
      else setSyncTick((n) => n + 1);
    }, SYNC_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      if (retry) clearTimeout(retry);
    };
  }, [chats, hydrated, syncMode, isStreaming, syncTick, userId]);

  useEffect(() => {
    if (hydrated) saveActiveChatId(userId, activeChatId);
  }, [activeChatId, hydrated, userId]);

  // Keep the selection valid when a chat disappears (deleted elsewhere).
  useEffect(() => {
    if (!hydrated || chats.some((chat) => chat.id === activeChatId)) return;
    if (chats.length > 0) {
      setActiveChatId(chats[0].id);
    } else {
      const chat = blankChat(settings.lastModelId);
      setChats([chat]);
      setActiveChatId(chat.id);
    }
  }, [chats, activeChatId, hydrated, settings.lastModelId]);

  useEffect(() => {
    if (hydrated) saveSettings(settings);
  }, [settings, hydrated]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const activeChat = useMemo(
    () => chats.find((chat) => chat.id === activeChatId) ?? null,
    [chats, activeChatId],
  );

  const patchChat = useCallback(
    (chatId: string, updater: (chat: Chat) => Chat) => {
      setChats((prev) =>
        prev.map((chat) => (chat.id === chatId ? updater(chat) : chat)),
      );
    },
    [],
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const newChat = useCallback(() => {
    abortRef.current?.abort();
    setChats((prev) => {
      // Reuse an untouched empty chat instead of stacking blank entries.
      const existingEmpty = prev.find((chat) => chat.messages.length === 0);
      if (existingEmpty) {
        setActiveChatId(existingEmpty.id);
        return prev;
      }
      const chat = blankChat(settings.lastModelId);
      setActiveChatId(chat.id);
      return [chat, ...prev];
    });
  }, [settings.lastModelId]);

  const selectChat = useCallback((id: string) => {
    abortRef.current?.abort();
    setActiveChatId(id);
  }, []);

  const forgetRemote = useCallback(
    (id: string) => {
      if (syncMode !== "server") return;
      synced.current.delete(id);
      pendingDeletes.current.add(id);
      void deleteRemoteChat(id).then((ok) => {
        if (ok) pendingDeletes.current.delete(id);
        else setSyncTick((n) => n + 1);
      });
    },
    [syncMode],
  );

  const deleteChat = useCallback(
    (id: string) => {
      abortRef.current?.abort();
      forgetRemote(id);
      setChats((prev) => {
        const next = prev.filter((chat) => chat.id !== id);
        if (next.length === 0) {
          const chat = blankChat(settings.lastModelId);
          setActiveChatId(chat.id);
          return [chat];
        }
        setActiveChatId((current) => (current === id ? next[0].id : current));
        return next;
      });
    },
    [settings.lastModelId, forgetRemote],
  );

  const deleteAllChats = useCallback(() => {
    abortRef.current?.abort();
    if (syncMode === "server") {
      synced.current.clear();
      pendingDeletes.current.clear();
      void deleteAllRemoteChats().then((ok) => {
        if (!ok) setSyncError("Could not delete your saved chats on the server. Try again.");
      });
    }
    clearLocalChats(userId);
    const chat = blankChat(settings.lastModelId);
    setChats([chat]);
    setActiveChatId(chat.id);
  }, [settings.lastModelId, syncMode, userId]);

  const renameChat = useCallback(
    (id: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      patchChat(id, (chat) => ({ ...chat, title: clean, updatedAt: Date.now() }));
    },
    [patchChat],
  );

  const setActiveModel = useCallback(
    (modelId: string) => {
      setSettings((prev) => ({ ...prev, lastModelId: modelId }));
      if (activeChatId) {
        patchChat(activeChatId, (chat) => ({ ...chat, modelId }));
      }
    },
    [activeChatId, patchChat],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  }, []);

  /** Streams one assistant reply into `chat`, given the history to send. */
  const runCompletion = useCallback(
    async ({ chat, history }: SendOptions) => {
      const model = getModelOrDefault(chat.modelId);
      const assistantId = createId();

      patchChat(chat.id, (current) => ({
        ...current,
        updatedAt: Date.now(),
        messages: [
          ...current.messages,
          {
            id: assistantId,
            role: "assistant",
            content: "",
            modelId: model.id,
            createdAt: Date.now(),
          },
        ],
      }));

      const controller = new AbortController();
      abortRef.current = controller;
      streamingChatId.current = chat.id;
      setIsStreaming(true);

      const applyToAssistant = (patch: Partial<ChatMessage>) => {
        patchChat(chat.id, (current) => ({
          ...current,
          updatedAt: Date.now(),
          messages: current.messages.map((message) =>
            message.id === assistantId ? { ...message, ...patch } : message,
          ),
        }));
      };

      let content = "";
      let reasoning = "";
      let failed = false;

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            modelId: model.id,
            systemPrompt: settings.systemPrompt,
            temperature: settings.temperature,
            messages: history.map((m) => ({ role: m.role, content: m.content })),
          }),
          signal: controller.signal,
        });

        // Validation failures (bad model, missing key) come back as plain JSON;
        // only a 200 carries the NDJSON event stream.
        if (!response.ok) {
          const payload = await response.json().catch(() => null);
          throw new Error(
            payload?.error?.message ?? `Request failed (HTTP ${response.status}).`,
          );
        }
        if (!response.body) throw new Error("The server returned an empty response.");

        for await (const event of readNdjson(response.body, controller.signal)) {
          if (event.type === "delta") {
            content += event.text;
            applyToAssistant({ content });
          } else if (event.type === "reasoning") {
            reasoning += event.text;
            applyToAssistant({ reasoning });
          } else if (event.type === "done") {
            if (
              typeof event.inputTokens === "number" ||
              typeof event.outputTokens === "number"
            ) {
              applyToAssistant({
                usage: {
                  inputTokens: event.inputTokens ?? 0,
                  outputTokens: event.outputTokens ?? 0,
                  costUsd: event.costUsd,
                },
              });
            }
            onSpend?.(event.remainingUsd, event.costUsd);
          } else if (event.type === "error") {
            failed = true;
            applyToAssistant({ error: event.message });
            break;
          }
        }

        if (!failed && !content && !reasoning) {
          applyToAssistant({
            error: "The model returned an empty response. Try sending it again.",
          });
        }
      } catch (error) {
        if ((error as Error)?.name === "AbortError") {
          applyToAssistant({
            content: content || "",
            error: content ? undefined : "Stopped before the model replied.",
          });
        } else {
          applyToAssistant({
            error:
              error instanceof Error
                ? error.message
                : "Something went wrong while contacting the model.",
          });
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        streamingChatId.current = null;
        setIsStreaming(false);
      }
    },
    [onSpend, patchChat, settings.systemPrompt, settings.temperature],
  );

  const sendMessage = useCallback(
    (text: string) => {
      const content = text.trim();
      if (!content || !activeChat || isStreaming) return;

      const userMessage: ChatMessage = {
        id: createId(),
        role: "user",
        content,
        createdAt: Date.now(),
      };

      const isFirst = activeChat.messages.length === 0;
      const updated: Chat = {
        ...activeChat,
        title: isFirst ? titleFromMessage(content) : activeChat.title,
        messages: [...activeChat.messages, userMessage],
        updatedAt: Date.now(),
      };

      setChats((prev) =>
        prev.map((chat) => (chat.id === updated.id ? updated : chat)),
      );

      void runCompletion({ chat: updated, history: updated.messages });
    },
    [activeChat, isStreaming, runCompletion],
  );

  const regenerate = useCallback(() => {
    if (!activeChat || isStreaming) return;

    // Drop trailing assistant turns, then replay the history up to the last user turn.
    const messages = [...activeChat.messages];
    while (messages.length && messages[messages.length - 1].role === "assistant") {
      messages.pop();
    }
    if (messages.length === 0) return;

    const trimmed: Chat = { ...activeChat, messages, updatedAt: Date.now() };
    setChats((prev) =>
      prev.map((chat) => (chat.id === trimmed.id ? trimmed : chat)),
    );
    void runCompletion({ chat: trimmed, history: messages });
  }, [activeChat, isStreaming, runCompletion]);

  return {
    hydrated,
    syncMode,
    syncError,
    chats,
    activeChat,
    activeChatId,
    settings,
    isStreaming,
    updateSettings,
    newChat,
    selectChat,
    deleteChat,
    renameChat,
    deleteAllChats,
    setActiveModel,
    sendMessage,
    regenerate,
    stop,
  };
}

function blankChat(modelId: string): Chat {
  const now = Date.now();
  return {
    id: createId(),
    title: "New chat",
    messages: [],
    modelId: modelId || DEFAULT_MODEL_ID,
    createdAt: now,
    updatedAt: now,
  };
}

/** Reads the newline-delimited JSON stream produced by /api/chat. */
async function* readNdjson(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const onAbort = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", onAbort);

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let index: number;
      while ((index = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, index).trim();
        buffer = buffer.slice(index + 1);
        if (!line) continue;
        try {
          yield JSON.parse(line) as StreamEvent;
        } catch {
          // Ignore a partial or malformed frame rather than killing the stream.
        }
      }
    }
    const tail = buffer.trim();
    if (tail) {
      try {
        yield JSON.parse(tail) as StreamEvent;
      } catch {
        // Same as above.
      }
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
