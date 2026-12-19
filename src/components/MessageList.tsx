"use client";

import { ArrowDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Chat } from "@/lib/types";
import MessageItem from "./MessageItem";

interface MessageListProps {
  chat: Chat;
  isStreaming: boolean;
  onRegenerate: () => void;
}

export default function MessageList({
  chat,
  isStreaming,
  onRegenerate,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pinnedToBottom, setPinnedToBottom] = useState(true);
  const lastMessage = chat.messages[chat.messages.length - 1];

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const node = containerRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior });
  }, []);

  // Follow the stream only while the reader is already at the bottom, so
  // scrolling up to read earlier output is not yanked back down.
  useEffect(() => {
    if (pinnedToBottom) scrollToBottom(isStreaming ? "auto" : "smooth");
  }, [
    chat.messages.length,
    lastMessage?.content,
    lastMessage?.reasoning,
    pinnedToBottom,
    isStreaming,
    scrollToBottom,
  ]);

  useEffect(() => {
    setPinnedToBottom(true);
    scrollToBottom("auto");
  }, [chat.id, scrollToBottom]);

  const handleScroll = () => {
    const node = containerRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    setPinnedToBottom(distance < 80);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="scrollbar-slim h-full overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-3xl py-4">
          {chat.messages.map((message, index) => {
            const isLast = index === chat.messages.length - 1;
            return (
              <MessageItem
                key={message.id}
                message={message}
                streaming={isStreaming && isLast && message.role === "assistant"}
                onRegenerate={
                  !isStreaming && isLast && message.role === "assistant"
                    ? onRegenerate
                    : undefined
                }
              />
            );
          })}
        </div>
      </div>

      {!pinnedToBottom && (
        <button
          type="button"
          onClick={() => {
            setPinnedToBottom(true);
            scrollToBottom();
          }}
          aria-label="Scroll to latest message"
          className="focus-ring absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-line bg-surface-2 p-2 text-ink-muted shadow-lg transition hover:text-ink"
        >
          <ArrowDown className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  );
}
