import { db } from "./db.ts";
import { bus } from "./bus.ts";

export type ReplyStyle = "brief" | "full";

export type Conversation = {
  id: string;
  botId: string | null;
  groupId: string | null;
  title: string;
  archived: boolean;
  cursorAgentId: string | null;
  replyStyle: ReplyStyle;
  createdAt: number;
};

function parseReplyStyle(value: unknown): ReplyStyle {
  return value === "brief" ? "brief" : "full";
}

function rowToConversation(row: Record<string, unknown>): Conversation {
  return {
    id: String(row.id),
    botId: row.bot_id ? String(row.bot_id) : null,
    groupId: row.group_id ? String(row.group_id) : null,
    title: String(row.title),
    archived: Number(row.archived) === 1,
    cursorAgentId: row.cursor_agent_id ? String(row.cursor_agent_id) : null,
    replyStyle: parseReplyStyle(row.reply_style),
    createdAt: Number(row.created_at),
  };
}

function stampTitle(at = Date.now()): string {
  return `Чат · ${new Date(at).toLocaleString("ru", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

function conversationHasMessages(id: string): boolean {
  const row = db.prepare("SELECT 1 FROM messages WHERE conversation_id = ? LIMIT 1").get(id);
  return Boolean(row);
}

function discardIfEmpty(id: string): void {
  if (conversationHasMessages(id)) return;
  db.prepare("DELETE FROM conversations WHERE id = ?").run(id);
}

function titleFromMessages(conversationId: string): string | undefined {
  const row = db
    .prepare(
      "SELECT content FROM messages WHERE conversation_id = ? AND role = 'user' ORDER BY created_at ASC LIMIT 1",
    )
    .get(conversationId) as { content: string } | undefined;
  const text = row?.content?.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, 56) : undefined;
}

export function listConversations(input: { botId?: string; groupId?: string; archived?: boolean }): Conversation[] {
  const archived = input.archived ? 1 : 0;
  if (input.botId) {
    const rows = db
      .prepare(
        "SELECT * FROM conversations WHERE bot_id = ? AND (group_id IS NULL OR group_id = '') AND archived = ? ORDER BY created_at DESC",
      )
      .all(input.botId, archived) as Record<string, unknown>[];
    return rows.map(rowToConversation);
  }
  if (input.groupId) {
    const rows = db
      .prepare("SELECT * FROM conversations WHERE group_id = ? AND archived = ? ORDER BY created_at DESC")
      .all(input.groupId, archived) as Record<string, unknown>[];
    return rows.map(rowToConversation);
  }
  return [];
}

export function conversationBundle(input: { botId?: string; groupId?: string }): {
  open: Conversation;
  archived: Conversation[];
} {
  const open = openConversation(input);
  const archived = listConversations({ ...input, archived: true });
  return { open, archived };
}

export function getConversation(id: string): Conversation | undefined {
  const row = db.prepare("SELECT * FROM conversations WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return row ? rowToConversation(row) : undefined;
}

export function openConversation(input: { botId?: string; groupId?: string }): Conversation {
  if (input.groupId) {
    const row = db
      .prepare(
        "SELECT * FROM conversations WHERE group_id = ? AND archived = 0 ORDER BY created_at DESC LIMIT 1",
      )
      .get(input.groupId) as Record<string, unknown> | undefined;
    if (row) return rowToConversation(row);
    return createConversation({ groupId: input.groupId, title: stampTitle() });
  }
  if (input.botId) {
    const row = db
      .prepare(
        "SELECT * FROM conversations WHERE bot_id = ? AND (group_id IS NULL OR group_id = '') AND archived = 0 ORDER BY created_at DESC LIMIT 1",
      )
      .get(input.botId) as Record<string, unknown> | undefined;
    if (row) return rowToConversation(row);
    return createConversation({ botId: input.botId, title: stampTitle() });
  }
  throw new Error("botId or groupId required");
}

export function createConversation(input: {
  botId?: string;
  groupId?: string;
  title?: string;
  replyStyle?: ReplyStyle;
}): Conversation {
  const conv: Conversation = {
    id: crypto.randomUUID(),
    botId: input.botId ?? null,
    groupId: input.groupId ?? null,
    title: (input.title ?? stampTitle()).trim() || stampTitle(),
    archived: false,
    cursorAgentId: null,
    replyStyle: input.replyStyle === "full" ? "full" : input.replyStyle === "brief" ? "brief" : "brief",
    createdAt: Date.now(),
  };
  db.prepare(
    "INSERT INTO conversations (id, bot_id, group_id, title, archived, cursor_agent_id, reply_style, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)",
  ).run(conv.id, conv.botId, conv.groupId, conv.title, conv.cursorAgentId, conv.replyStyle, conv.createdAt);
  bus.emitEvent({ type: "conversations", botId: conv.botId ?? undefined, groupId: conv.groupId ?? undefined });
  return conv;
}

export function archiveConversation(id: string): Conversation | undefined {
  const current = getConversation(id);
  if (!current) return undefined;
  const title =
    current.title.startsWith("Чат") ? titleFromMessages(id) || current.title : current.title;
  db.prepare("UPDATE conversations SET archived = 1, title = ? WHERE id = ?").run(title, id);
  bus.emitEvent({ type: "conversations", botId: current.botId ?? undefined, groupId: current.groupId ?? undefined });
  return { ...current, archived: true, title };
}

export function startNewChat(input: { botId?: string; groupId?: string }): Conversation {
  const open = openConversation(input);
  if (!conversationHasMessages(open.id)) return open;
  archiveConversation(open.id);
  return createConversation({ ...input, title: stampTitle(), replyStyle: open.replyStyle });
}

export function activateConversation(id: string): Conversation {
  const target = getConversation(id);
  if (!target) throw new Error("Чат не найден");
  const key = target.groupId ? { groupId: target.groupId } : { botId: target.botId ?? undefined };
  const current = openConversation(key);
  if (current.id !== target.id) {
    if (conversationHasMessages(current.id)) archiveConversation(current.id);
    else discardIfEmpty(current.id);
  }
  db.prepare("UPDATE conversations SET archived = 0 WHERE id = ?").run(id);
  bus.emitEvent({ type: "conversations", botId: target.botId ?? undefined, groupId: target.groupId ?? undefined });
  const next = getConversation(id);
  if (!next) throw new Error("Чат не найден");
  return next;
}

export function bindConversationAgent(input: { botId?: string; groupId?: string }, agentId: string | null): void {
  const open = openConversation(input);
  db.prepare("UPDATE conversations SET cursor_agent_id = ? WHERE id = ?").run(agentId, open.id);
}

export function updateConversation(
  id: string,
  patch: { replyStyle?: ReplyStyle; title?: string },
): Conversation | undefined {
  const current = getConversation(id);
  if (!current) return undefined;
  const replyStyle = patch.replyStyle ?? current.replyStyle;
  const title = typeof patch.title === "string" && patch.title.trim() ? patch.title.trim() : current.title;
  db.prepare("UPDATE conversations SET reply_style = ?, title = ? WHERE id = ?").run(replyStyle, title, id);
  bus.emitEvent({ type: "conversations", botId: current.botId ?? undefined, groupId: current.groupId ?? undefined });
  return getConversation(id);
}

export function backfillConversations(): void {
  const bots = db.prepare("SELECT DISTINCT bot_id FROM messages WHERE group_id IS NULL OR group_id = ''").all() as Array<{
    bot_id: string;
  }>;
  for (const row of bots) {
    const conv = openConversation({ botId: row.bot_id });
    db.prepare(
      "UPDATE messages SET conversation_id = ? WHERE bot_id = ? AND (group_id IS NULL OR group_id = '') AND (conversation_id IS NULL OR conversation_id = '')",
    ).run(conv.id, row.bot_id);
  }
  const groups = db
    .prepare("SELECT DISTINCT group_id FROM messages WHERE group_id IS NOT NULL AND group_id != ''")
    .all() as Array<{ group_id: string }>;
  for (const row of groups) {
    const conv = openConversation({ groupId: row.group_id });
    db.prepare(
      "UPDATE messages SET conversation_id = ? WHERE group_id = ? AND (conversation_id IS NULL OR conversation_id = '')",
    ).run(conv.id, row.group_id);
  }
}
