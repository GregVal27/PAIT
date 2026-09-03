import type { ReactNode } from "react";
import type { Bot, ChatMessage } from "./types";
import { Markdown } from "./Markdown";

const EMOJIS = ["👍", "👀", "✅", "❤️"];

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
  if (message.meta?.kind === "tool") {
    return (
      <div className="tool-card">
        <b>{String(message.meta.name || "tool")}</b>
        <span className="muted"> {message.content}</span>
      </div>
    );
  }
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
      {message.role !== "event" && message.role !== "handoff" && (
        <div className="bubble-tools">
          {EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className={(message.reactions ?? []).includes(emoji) ? "on" : ""}
              onClick={() => onReact(message.id, emoji)}
            >
              {emoji}
            </button>
          ))}
          <button type="button" onClick={() => onReply(message)}>
            Ответ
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
