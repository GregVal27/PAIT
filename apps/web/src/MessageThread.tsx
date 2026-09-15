import { useState, type ReactNode } from "react";
import type { Bot, ChatMessage } from "./types";
import { Markdown } from "./Markdown";
import { notify } from "./feedback";

const EMOJIS = ["👍", "👀", "✅", "❤️"];

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const el = document.createElement("textarea");
      el.value = text;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.left = "-9999px";
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand("copy");
      el.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

export function CopyMessageButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={`copy-btn${copied ? " on" : ""}`}
      title="Копировать сообщение"
      onClick={() => {
        void copyText(text).then((ok) => {
          if (!ok) {
            notify("err", "Не удалось скопировать");
            return;
          }
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        });
      }}
    >
      {copied ? (
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="5.2" y="5.2" width="8" height="8" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
          <path d="M10.5 5.2V3.6A1.1 1.1 0 0 0 9.4 2.5H3.6A1.1 1.1 0 0 0 2.5 3.6v5.8A1.1 1.1 0 0 0 3.6 10.5h1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
        </svg>
      )}
      {copied ? "Скопировано" : "Копировать"}
    </button>
  );
}

function Bubble({
  message,
  bots,
  showWho,
  onReply,
  onReact,
}: {
  message: ChatMessage;
  bots: Bot[];
  showWho: boolean;
  onReply: (m: ChatMessage) => void;
  onReact: (id: string, emoji: string) => void;
}) {
  if (message.meta?.kind === "tool") return null;
  const reactions = message.reactions ?? [];
  return (
    <div className={`bubble ${message.role}`}>
      {showWho && message.role !== "user" && (
        <small className="bubble-who">{bots.find((b) => b.id === message.botId)?.name}</small>
      )}
      {message.role === "assistant" || message.role === "user" ? (
        <Markdown text={message.content} />
      ) : (
        message.content
      )}
      {reactions.length > 0 && (
        <div className="bubble-reactions">
          {reactions.map((emoji, idx) => (
            <button
              key={`${emoji}-${idx}`}
              type="button"
              className="reaction-badge"
              onClick={() => onReact(message.id, emoji)}
              title="Нажмите, чтобы убрать или добавить реакцию"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
      {message.role !== "event" && message.role !== "handoff" && (
        <div className="bubble-tools">
          <CopyMessageButton text={message.content} />
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className={reactions.includes(emoji) ? "on" : ""}
              onClick={() => onReact(message.id, emoji)}
            >
              {emoji}
            </button>
          ))}
          <button
            type="button"
            className="reply-btn"
            title="Ответить на сообщение"
            onClick={() => onReply(message)}
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M6.5 4.5 3 8l3.5 3.5" />
              <path d="M3 8h7a3.5 3.5 0 0 1 3.5 3.5v1" />
            </svg>
            <span>Ответ</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function MessageThread({
  messages,
  bots,
  showWho,
  onReply,
  onReact,
}: {
  messages: ChatMessage[];
  bots: Bot[];
  showWho: boolean;
  onReply: (m: ChatMessage) => void;
  onReact: (id: string, emoji: string) => void;
}) {
  const byParent = new Map<string | null, ChatMessage[]>();
  const ids = new Set(messages.map((m) => m.id));
  for (const message of messages) {
    const parent = message.parentId && ids.has(message.parentId) ? message.parentId : null;
    const list = byParent.get(parent) ?? [];
    list.push(message);
    byParent.set(parent, list);
  }

  function render(parentId: string | null, depth: number): ReactNode {
    const list = byParent.get(parentId) ?? [];
    return list.map((message) => (
      <div key={message.id} className={depth ? "thread-child" : undefined}>
        <Bubble message={message} bots={bots} showWho={showWho} onReply={onReply} onReact={onReact} />
        {render(message.id, depth + 1)}
      </div>
    ));
  }

  return <>{render(null, 0)}</>;
}
