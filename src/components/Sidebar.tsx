"use client";

import {
  Check,
  KeyRound,
  MessageSquarePlus,
  Moon,
  Pencil,
  Search,
  Settings,
  Sun,
  Trash2,
  User,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatMoney,
  type ChatAccount,
  type ClientProviderAccess,
} from "@/lib/account-types";
import { getModelOrDefault, PROVIDER_IDS } from "@/lib/models";
import type { Chat } from "@/lib/types";
import { cn, formatRelativeTime } from "@/lib/utils";
import ProviderMark from "./ProviderMark";

interface SidebarProps {
  chats: Chat[];
  activeChatId: string | null;
  theme: "dark" | "light";
  account: ChatAccount;
  providerAccess: ClientProviderAccess;
  remainingUsd: number;
  onNewChat: () => void;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteAll: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onClose: () => void;
}

export default function Sidebar({
  chats,
  activeChatId,
  theme,
  account,
  providerAccess,
  remainingUsd,
  onNewChat,
  onSelectChat,
  onDeleteChat,
  onRenameChat,
  onDeleteAll,
  onOpenSettings,
  onToggleTheme,
  onClose,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [confirmingClearAll, setConfirmingClearAll] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const selfHosted = account.mode === "self-hosted";

  useEffect(() => {
    if (editingId) inputRef.current?.focus();
  }, [editingId]);

  const ordered = useMemo(() => {
    const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
    const q = search.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (chat) =>
        chat.title.toLowerCase().includes(q) ||
        chat.messages.some((m) => m.content.toLowerCase().includes(q)),
    );
  }, [chats, search]);

  const commitRename = () => {
    if (editingId) onRenameChat(editingId, draft);
    setEditingId(null);
  };

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-r border-line bg-surface-1">
      <div className="flex items-center justify-between gap-2 px-3 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent/20 text-sm font-bold text-accent">
            R
          </span>
          <span className="truncate text-sm font-semibold tracking-tight">Router</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sidebar"
          className="focus-ring rounded-lg p-1.5 text-ink-muted hover:bg-surface-2 hover:text-ink md:hidden"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="space-y-2 px-3 pb-2">
        <button
          type="button"
          onClick={onNewChat}
          className="focus-ring flex w-full items-center justify-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm font-medium transition hover:border-accent/50 hover:bg-surface-3"
        >
          <MessageSquarePlus className="h-4 w-4" aria-hidden />
          New chat
        </button>

        {chats.length > 3 && (
          <label className="flex items-center gap-2 rounded-lg border border-line bg-surface-0 px-2.5 py-1.5 text-xs focus-within:border-accent/50">
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search chats…"
              aria-label="Search chats"
              className="w-full bg-transparent text-ink outline-none placeholder:text-ink-faint"
            />
          </label>
        )}
      </div>

      <nav className="scrollbar-slim flex-1 overflow-y-auto px-2 pb-2">
        <p className="px-2 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          Chats · {ordered.length}
        </p>
        <ul className="space-y-0.5">
          {ordered.map((chat) => {
            const model = getModelOrDefault(chat.modelId);
            const isActive = chat.id === activeChatId;
            const isEditing = editingId === chat.id;

            return (
              <li key={chat.id}>
                <div
                  className={cn(
                    "group relative flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition",
                    isActive ? "bg-surface-3 text-ink" : "text-ink-muted hover:bg-surface-2",
                  )}
                >
                  <ProviderMark provider={model.provider} />

                  {isEditing ? (
                    <input
                      ref={inputRef}
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") commitRename();
                        if (event.key === "Escape") setEditingId(null);
                      }}
                      className="focus-ring w-full rounded bg-surface-0 px-1.5 py-0.5 text-sm text-ink"
                      aria-label="Chat title"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectChat(chat.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="block truncate font-medium">{chat.title}</span>
                      <span className="block truncate text-[11px] text-ink-faint">
                        {model.label} · {formatRelativeTime(chat.updatedAt)}
                      </span>
                    </button>
                  )}

                  {!isEditing && (
                    <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        aria-label={`Rename ${chat.title}`}
                        onClick={() => {
                          setEditingId(chat.id);
                          setDraft(chat.title);
                        }}
                        className="focus-ring rounded p-1 text-ink-faint hover:bg-surface-0 hover:text-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${chat.title}`}
                        onClick={() => onDeleteChat(chat.id)}
                        className="focus-ring rounded p-1 text-ink-faint hover:bg-surface-0 hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="space-y-1 border-t border-line p-2">
        {selfHosted ? (
          <button
            type="button"
            onClick={onOpenSettings}
            className="focus-ring flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <KeyRound className="h-4 w-4 shrink-0 text-accent" aria-hidden />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate">API Keys (.env)</span>
              <span className="block truncate text-[11px] text-ink-faint">
                {providerAccess.gatewayConfigured
                  ? "AI Gateway connected"
                  : `${providerAccess.readyProviders.length}/${PROVIDER_IDS.length} providers ready`}
              </span>
            </span>
          </button>
        ) : (
          <Link
            href="/account"
            className="focus-ring flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <User className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate">{account.email}</span>
              <span className="block truncate text-[11px] text-ink-faint">
                {account.planName} · {formatMoney(remainingUsd)} left
              </span>
            </span>
          </Link>
        )}

        <button
          type="button"
          onClick={onOpenSettings}
          className="focus-ring flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink"
        >
          <Settings className="h-4 w-4" aria-hidden />
          Preferences
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          className="focus-ring flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink-muted transition hover:bg-surface-2 hover:text-ink"
        >
          {theme === "dark" ? (
            <Sun className="h-4 w-4" aria-hidden />
          ) : (
            <Moon className="h-4 w-4" aria-hidden />
          )}
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </button>

        <button
          type="button"
          onClick={() => {
            if (confirmingClearAll) {
              onDeleteAll();
              setConfirmingClearAll(false);
            } else {
              setConfirmingClearAll(true);
              setTimeout(() => setConfirmingClearAll(false), 4000);
            }
          }}
          className={cn(
            "focus-ring flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition",
            confirmingClearAll
              ? "bg-red-500/10 text-danger"
              : "text-ink-muted hover:bg-surface-2 hover:text-ink",
          )}
        >
          {confirmingClearAll ? (
            <Check className="h-4 w-4" aria-hidden />
          ) : (
            <Trash2 className="h-4 w-4" aria-hidden />
          )}
          {confirmingClearAll ? "Click again to confirm" : "Delete all chats"}
        </button>
      </div>
    </aside>
  );
}
