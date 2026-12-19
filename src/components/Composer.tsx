"use client";

import { ArrowUp, Square } from "lucide-react";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  forwardRef,
  type KeyboardEvent,
} from "react";
import { cn } from "@/lib/utils";

export interface ComposerHandle {
  setValue: (value: string) => void;
  focus: () => void;
}

interface ComposerProps {
  onSend: (text: string) => void;
  onStop: () => void;
  isStreaming: boolean;
  modelLabel: string;
  /** Shown above the box; when `blocked`, sending is refused until it clears. */
  disabledReason?: string;
  blocked?: boolean;
  noticeAction?: { label: string; onClick: () => void; busy?: boolean };
  /** One line about where this conversation is kept. */
  storageNote: string;
}

const MAX_HEIGHT = 200;

const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(
  {
    onSend,
    onStop,
    isStreaming,
    modelLabel,
    disabledReason,
    blocked = false,
    noticeAction,
    storageNote,
  },
  ref,
) {
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const resize = () => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, MAX_HEIGHT)}px`;
  };

  useEffect(resize, [value]);

  useImperativeHandle(ref, () => ({
    setValue: (next: string) => {
      setValue(next);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        const length = next.length;
        textareaRef.current?.setSelectionRange(length, length);
      });
    },
    focus: () => textareaRef.current?.focus(),
  }));

  const submit = () => {
    const text = value.trim();
    // Sending would only come back as an error, so it is not attempted.
    if (!text || isStreaming || blocked) return;
    onSend(text);
    setValue("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter (and IME composition) inserts a newline.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className="border-t border-line bg-surface-0/80 px-4 py-3 backdrop-blur">
      <div className="mx-auto w-full max-w-3xl">
        {disabledReason && (
          <div
            role="status"
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-warn"
          >
            <span>{disabledReason}</span>
            {noticeAction && (
              <button
                type="button"
                onClick={noticeAction.onClick}
                disabled={noticeAction.busy}
                className="focus-ring rounded-md border border-amber-500/40 px-2 py-1 font-medium transition hover:bg-amber-500/10 disabled:opacity-60"
              >
                {noticeAction.label}
              </button>
            )}
          </div>
        )}

        <div
          className={cn(
            "flex items-end gap-2 rounded-2xl border border-line bg-surface-1 p-2 transition",
            "focus-within:border-accent/50 focus-within:ring-1 focus-within:ring-accent/30",
          )}
        >
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={`Message ${modelLabel}…`}
            aria-label="Message"
            className="scrollbar-slim max-h-[200px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] leading-6 text-ink outline-none placeholder:text-ink-faint"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              className="focus-ring grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-ink transition hover:bg-surface-3"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!value.trim() || blocked}
              aria-label="Send message"
              className="focus-ring grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-white transition enabled:hover:brightness-110 disabled:cursor-not-allowed disabled:bg-surface-3 disabled:text-ink-faint"
            >
              <ArrowUp className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>

        <p className="mt-1.5 px-1 text-center text-[11px] text-ink-faint">
          <kbd className="rounded border border-line px-1">Enter</kbd> to send ·{" "}
          <kbd className="rounded border border-line px-1">Shift</kbd>+
          <kbd className="rounded border border-line px-1">Enter</kbd> for a new line ·{" "}
          {storageNote}
        </p>
      </div>
    </div>
  );
});

export default Composer;
