"use client";

import { Download, KeyRound, PanelLeft, Settings } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useChats } from "@/hooks/useChats";
import { useTheme } from "@/hooks/useTheme";
import {
  formatMoney,
  type ChatAccount,
  type ClientProviderAccess,
} from "@/lib/account-types";
import {
  defaultModelForProviders,
  defaultModelForTiers,
  getModelOrDefault,
  planCoversModel,
  PROVIDERS,
  PROVIDER_IDS,
} from "@/lib/models";
import type { Chat } from "@/lib/types";
import { cn } from "@/lib/utils";
import Composer, { type ComposerHandle } from "./Composer";
import EmptyState from "./EmptyState";
import MessageList from "./MessageList";
import ModelSelector from "./ModelSelector";
import PreferencesModal from "./PreferencesModal";
import Sidebar from "./Sidebar";

function exportChatMarkdown(chat: Chat) {
  const lines = [`# ${chat.title}`, ""];
  for (const message of chat.messages) {
    const label =
      message.role === "user"
        ? "You"
        : message.modelId
          ? getModelOrDefault(message.modelId).label
          : "Assistant";
    lines.push(`## ${label}`, "");
    if (message.reasoning) {
      lines.push("<details><summary>Reasoning</summary>", "", message.reasoning, "", "</details>", "");
    }
    lines.push(message.content, "");
  }

  const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const slug =
    chat.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "chat";
  link.href = url;
  link.download = `${slug}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ChatApp({
  account,
  providerAccess,
}: {
  account: ChatAccount;
  providerAccess: ClientProviderAccess;
}) {
  const selfHosted = account.mode === "self-hosted";
  const { theme, toggleTheme } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [remainingUsd, setRemainingUsd] = useState(account.remainingUsd);
  const [sessionSpendUsd, setSessionSpendUsd] = useState(0);
  const composerRef = useRef<ComposerHandle>(null);

  const onSpend = useCallback((remaining: number | undefined, costUsd?: number) => {
    if (typeof remaining === "number") setRemainingUsd(remaining);
    if (typeof costUsd === "number" && costUsd > 0) {
      setSessionSpendUsd((prev) => prev + costUsd);
    }
  }, []);

  const isModelAllowed = useCallback(
    (modelId: string) => {
      if (selfHosted) {
        if (providerAccess.readyProviders.length === 0) return true;
        const model = getModelOrDefault(modelId);
        return providerAccess.available[model.provider];
      }
      return planCoversModel(account.tiers, modelId);
    },
    [selfHosted, providerAccess, account.tiers],
  );

  const defaultModelId = selfHosted
    ? defaultModelForProviders(providerAccess.readyProviders)
    : defaultModelForTiers(account.tiers);

  const chat = useChats({
    mode: account.mode,
    userId: account.userId,
    onSpend,
    isModelAllowed,
    defaultModelId,
  });
  const [resend, setResend] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  const resendVerification = useCallback(async () => {
    setResend("sending");
    try {
      const response = await fetch("/api/auth/email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      setResend(response.ok ? "sent" : "failed");
    } catch {
      setResend("failed");
    }
  }, []);

  const activeModel = getModelOrDefault(
    chat.activeChat?.modelId ?? chat.settings.lastModelId,
  );
  const activeProvider = PROVIDERS[activeModel.provider];
  const providerReady = providerAccess.available[activeModel.provider];
  const modelIncluded = selfHosted || planCoversModel(account.tiers, activeModel.id);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        chat.newChat();
        composerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [chat]);

  if (!chat.hydrated) {
    return (
      <main className="grid h-dvh place-items-center bg-surface-0">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-accent" />
        <span className="sr-only">Loading chats…</span>
      </main>
    );
  }

  const needsVerification =
    !selfHosted && account.verificationRequired && !account.emailVerified;

  const composerNotice = selfHosted
    ? !providerReady
      ? `${activeProvider.label} needs ${activeProvider.envVar} in .env.local (or AI_GATEWAY_API_KEY).`
      : undefined
    : needsVerification
      ? resend === "sent"
        ? `We sent a new link to ${account.email}. Open it, then reload this page.`
        : resend === "failed"
          ? "Could not send the email just now. Try again in a few minutes."
          : `Confirm your email to start chatting. We sent a link to ${account.email}.`
      : !modelIncluded
        ? `${activeModel.label} is not included in the ${account.planName} plan. Pick another model or upgrade.`
        : remainingUsd <= 0
          ? "You have used this month's included usage."
          : chat.syncError ?? undefined;

  const composerBlocked = selfHosted
    ? !providerReady
    : needsVerification || !modelIncluded || remainingUsd <= 0;

  const storageNote =
    chat.syncMode === "server"
      ? "chats are encrypted and saved to your account"
      : "chats are stored locally in this browser";

  const sidebar = (onNavigate?: () => void) => (
    <Sidebar
      chats={chat.chats}
      activeChatId={chat.activeChatId}
      theme={theme}
      account={account}
      providerAccess={providerAccess}
      remainingUsd={remainingUsd}
      onNewChat={() => {
        chat.newChat();
        onNavigate?.();
      }}
      onSelectChat={(id) => {
        chat.selectChat(id);
        onNavigate?.();
      }}
      onDeleteChat={chat.deleteChat}
      onRenameChat={chat.renameChat}
      onDeleteAll={chat.deleteAllChats}
      onOpenSettings={() => {
        setSettingsOpen(true);
        onNavigate?.();
      }}
      onToggleTheme={toggleTheme}
      onClose={() => setSidebarOpen(false)}
    />
  );

  return (
    <div className="flex h-dvh overflow-hidden bg-surface-0">
      <div className="hidden md:flex">{sidebar()}</div>

      {sidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setSidebarOpen(false)}
            aria-hidden
          />
          <div className="absolute inset-y-0 left-0 animate-fade-in">
            {sidebar(() => setSidebarOpen(false))}
          </div>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {/* `backdrop-blur` makes the header its own stacking context, so it needs
            an explicit z-index to keep the model dropdown above the transcript. */}
        <header className="relative z-30 flex items-center gap-2 border-b border-line bg-surface-0/80 px-3 py-2.5 backdrop-blur">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open sidebar"
            className="focus-ring rounded-lg p-2 text-ink-muted hover:bg-surface-2 hover:text-ink md:hidden"
          >
            <PanelLeft className="h-4 w-4" aria-hidden />
          </button>

          <ModelSelector
            modelId={activeModel.id}
            onChange={chat.setActiveModel}
            mode={account.mode}
            providerAccess={providerAccess}
            planTiers={account.tiers}
            planName={account.planName}
            onOpenSettings={() => setSettingsOpen(true)}
            disabled={chat.isStreaming}
          />

          <h1 className="min-w-0 flex-1 truncate px-2 text-sm text-ink-muted">
            {chat.activeChat?.title ?? "New chat"}
          </h1>

          {chat.activeChat && chat.activeChat.messages.length > 0 && (
            <button
              type="button"
              onClick={() => chat.activeChat && exportChatMarkdown(chat.activeChat)}
              title="Export conversation as Markdown"
              aria-label="Export conversation as Markdown"
              className="focus-ring hidden rounded-lg p-2 text-ink-muted transition hover:bg-surface-2 hover:text-ink sm:inline-flex"
            >
              <Download className="h-4 w-4" aria-hidden />
            </button>
          )}

          {selfHosted ? (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="View connected API keys from .env"
              className={cn(
                "focus-ring hidden items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs tabular-nums transition hover:bg-surface-2 sm:inline-flex",
                providerAccess.readyProviders.length === 0 ? "text-warn" : "text-ink-muted",
              )}
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden />
              {providerAccess.gatewayConfigured
                ? "AI Gateway"
                : `${providerAccess.readyProviders.length}/${PROVIDER_IDS.length} APIs`}
              {sessionSpendUsd > 0 && (
                <span className="border-l border-line pl-1.5 font-mono">
                  {formatMoney(sessionSpendUsd)}
                </span>
              )}
            </button>
          ) : (
            <Link
              href="/account"
              title="Usage remaining this period"
              className={cn(
                "focus-ring hidden rounded-lg border border-line px-2.5 py-1.5 text-xs tabular-nums transition hover:bg-surface-2 sm:block",
                remainingUsd <= 0 ? "text-warn" : "text-ink-muted",
              )}
            >
              {formatMoney(remainingUsd)} left
            </Link>
          )}

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open preferences"
            className="focus-ring rounded-lg p-2 text-ink-muted transition hover:bg-surface-2 hover:text-ink"
          >
            <Settings className="h-4 w-4" aria-hidden />
          </button>
        </header>

        {chat.activeChat && chat.activeChat.messages.length > 0 ? (
          <MessageList
            chat={chat.activeChat}
            isStreaming={chat.isStreaming}
            onRegenerate={chat.regenerate}
          />
        ) : (
          <div className="scrollbar-slim flex min-h-0 flex-1 overflow-y-auto">
            <EmptyState
              modelId={activeModel.id}
              mode={account.mode}
              providerAccess={providerAccess}
              planName={account.planName}
              included={modelIncluded}
              onPick={(prompt) => composerRef.current?.setValue(prompt)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          </div>
        )}

        <Composer
          ref={composerRef}
          onSend={chat.sendMessage}
          onStop={chat.stop}
          isStreaming={chat.isStreaming}
          modelLabel={activeModel.label}
          disabledReason={composerNotice}
          blocked={composerBlocked}
          storageNote={storageNote}
          noticeAction={
            selfHosted && !providerReady
              ? {
                  label: "API key setup",
                  onClick: () => setSettingsOpen(true),
                }
              : needsVerification && resend !== "sent"
                ? {
                    label: resend === "sending" ? "Sending…" : "Resend email",
                    onClick: () => void resendVerification(),
                    busy: resend === "sending",
                  }
                : undefined
          }
        />
      </main>

      <PreferencesModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={chat.settings}
        onUpdateSettings={chat.updateSettings}
        account={account}
        providerAccess={providerAccess}
        remainingUsd={remainingUsd}
        sessionSpendUsd={sessionSpendUsd}
      />
    </div>
  );
}
