import { db } from "./db.ts";
import { bus } from "./bus.ts";
import { openConversation } from "./conversations.ts";
import type { ChatMessage } from "./types.ts";

function rowToMessage(row: Record<string, unknown>, reactions: string[] = []): ChatMessage {
  return {
    id: String(row.id),
    botId: String(row.bot_id),
    groupId: row.group_id ? String(row.group_id) : null,
    parentId: row.parent_id ? String(row.parent_id) : null,
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    role: String(row.role) as ChatMessage["role"],
    content: String(row.content),
    meta: JSON.parse(String(row.meta || "{}")),
    createdAt: Number(row.created_at),
    reactions,
  };
}

function reactionMap(ids: string[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  if (!ids.length) return map;
  const placeholders = ids.map(() => "?").join(",");
  const rows = db
    .prepare(`SELECT message_id, emoji FROM message_reactions WHERE message_id IN (${placeholders})`)
    .all(...ids) as Array<{ message_id: string; emoji: string }>;
  for (const row of rows) {
    const list = map.get(row.message_id) ?? [];
    list.push(row.emoji);
    map.set(row.message_id, list);
  }
  return map;
}

function withReactions(rows: Record<string, unknown>[]): ChatMessage[] {
  const ids = rows.map((r) => String(r.id));
  const map = reactionMap(ids);
  return rows.map((row) => rowToMessage(row, map.get(String(row.id)) ?? []));
}

export function getMessage(id: string): ChatMessage | undefined {
  const row = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return undefined;
  const map = reactionMap([id]);
  return rowToMessage(row, map.get(id) ?? []);
}

export function listThreadContext(parentId: string, limit = 12): ChatMessage[] {
  const parent = getMessage(parentId);
  const rows = db
    .prepare(
      "SELECT * FROM messages WHERE parent_id = ? OR id = ? ORDER BY created_at ASC LIMIT ?",
    )
    .all(parentId, parentId, limit) as Record<string, unknown>[];
  const msgs = withReactions(rows);
  if (parent && !msgs.some((m) => m.id === parent.id)) msgs.unshift(parent);
  return msgs;
}

export function listBotMessages(botId: string, limit = 200, conversationId?: string): ChatMessage[] {
  const conv = conversationId || openConversation({ botId }).id;
  const rows = db
    .prepare(
      "SELECT * FROM messages WHERE bot_id = ? AND (group_id IS NULL OR group_id = '') AND conversation_id = ? ORDER BY created_at ASC LIMIT ?",
    )
    .all(botId, conv, limit) as Record<string, unknown>[];
  return withReactions(rows);
}

export function listGroupMessages(groupId: string, limit = 200, conversationId?: string): ChatMessage[] {
  const conv = conversationId || openConversation({ groupId }).id;
  const rows = db
    .prepare(
      "SELECT * FROM messages WHERE group_id = ? AND conversation_id = ? ORDER BY created_at ASC LIMIT ?",
    )
    .all(groupId, conv, limit) as Record<string, unknown>[];
  return withReactions(rows);
}

export function addMessage(input: {
  botId: string;
  groupId?: string | null;
  parentId?: string | null;
  conversationId?: string | null;
  role: ChatMessage["role"];
  content: string;
  meta?: Record<string, unknown>;
}): ChatMessage {
  const conversationId =
    input.conversationId ??
    (input.groupId ? openConversation({ groupId: input.groupId }).id : openConversation({ botId: input.botId }).id);
  const message: ChatMessage = {
    id: crypto.randomUUID(),
    botId: input.botId,
    groupId: input.groupId ?? null,
    parentId: input.parentId ?? null,
    conversationId,
    role: input.role,
    content: input.content,
    meta: input.meta ?? {},
    createdAt: Date.now(),
    reactions: [],
  };
  db.prepare(
    `INSERT INTO messages (id, bot_id, group_id, parent_id, conversation_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    message.id,
    message.botId,
    message.groupId,
    message.parentId,
    message.conversationId,
    message.role,
    message.content,
    JSON.stringify(message.meta),
    message.createdAt,
  );
  bus.emitEvent({ type: "message", message });
  return message;
}

export function listMessageReactions(messageId: string): string[] {
  const rows = db
    .prepare("SELECT emoji FROM message_reactions WHERE message_id = ? ORDER BY emoji")
    .all(messageId) as Array<{ emoji: string }>;
  return rows.map((r) => r.emoji);
}

export function toggleReaction(messageId: string, emoji: string): string[] | undefined {
  if (!getMessage(messageId)) return undefined;
  const mark = emoji.trim().slice(0, 16);
  if (!mark) return listMessageReactions(messageId);
  const existing = db
    .prepare("SELECT emoji FROM message_reactions WHERE message_id = ? AND emoji = ?")
    .get(messageId, mark) as { emoji: string } | undefined;
  if (existing) {
    db.prepare("DELETE FROM message_reactions WHERE message_id = ? AND emoji = ?").run(messageId, mark);
  } else {
    db.prepare("INSERT INTO message_reactions (message_id, emoji) VALUES (?, ?)").run(messageId, mark);
  }
  const reactions = listMessageReactions(messageId);
  bus.emitEvent({ type: "reaction", messageId, reactions });
  return reactions;
}

export function lastTranscript(botId: string, groupId?: string | null, limit = 12): ChatMessage[] {
  const convId = groupId ? openConversation({ groupId }).id : openConversation({ botId }).id;
  const rows = (
    groupId
      ? db
          .prepare(
            "SELECT * FROM messages WHERE group_id = ? AND conversation_id = ? AND role IN ('user','assistant') ORDER BY created_at DESC LIMIT ?",
          )
          .all(groupId, convId, limit)
      : db
          .prepare(
            "SELECT * FROM messages WHERE bot_id = ? AND (group_id IS NULL OR group_id = '') AND conversation_id = ? AND role IN ('user','assistant') ORDER BY created_at DESC LIMIT ?",
          )
          .all(botId, convId, limit)
  ) as Record<string, unknown>[];
  return withReactions(rows).reverse();
}

export function formatReactionHints(botId: string, groupId?: string | null): string {
  const convId = groupId ? openConversation({ groupId }).id : openConversation({ botId }).id;
  const rows = (
    groupId
      ? db
          .prepare(
            "SELECT * FROM messages WHERE group_id = ? AND conversation_id = ? ORDER BY created_at DESC LIMIT 30",
          )
          .all(groupId, convId)
      : db
          .prepare(
            "SELECT * FROM messages WHERE bot_id = ? AND (group_id IS NULL OR group_id = '') AND conversation_id = ? ORDER BY created_at DESC LIMIT 30",
          )
          .all(botId, convId)
  ) as Record<string, unknown>[];
  const msgs = withReactions(rows).filter((m) => m.reactions.length);
  if (!msgs.length) return "";
  const meaning: Record<string, string> = {
    "✅": "done / accepted",
    "👀": "still watching / follow up",
    "👍": "acknowledged",
    "❤️": "save this",
  };
  return [
    "User reactions on recent messages (treat as task status, not bookmarks):",
    ...msgs.slice(0, 8).map((m) => {
      const marks = m.reactions.map((e) => `${e} (${meaning[e] || "note"})`).join(", ");
      return `- ${marks} on «${m.content.slice(0, 120)}»`;
    }),
  ].join("\n");
}
