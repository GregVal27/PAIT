import { db } from "./db.ts";
import { bus } from "./bus.ts";

export type Conversation = {
  id: string;
  botId: string | null;
  groupId: string | null;
  title: string;
  archived: boolean;
  createdAt: number;
};

function rowToConversation(row: Record<string, unknown>): Conversation {
  return {
    id: String(row.id),
    botId: row.bot_id ? String(row.bot_id) : null,
    groupId: row.group_id ? String(row.group_id) : null,
    title: String(row.title),
    archived: Number(row.archived) === 1,
    createdAt: Number(row.created_at),
  };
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
    return createConversation({ groupId: input.groupId, title: "Чат" });
  }
  if (input.botId) {
    const row = db
      .prepare(
        "SELECT * FROM conversations WHERE bot_id = ? AND (group_id IS NULL OR group_id = '') AND archived = 0 ORDER BY created_at DESC LIMIT 1",
      )
      .get(input.botId) as Record<string, unknown> | undefined;
    if (row) return rowToConversation(row);
    return createConversation({ botId: input.botId, title: "Чат" });
  }
  throw new Error("botId or groupId required");
}

export function createConversation(input: { botId?: string; groupId?: string; title?: string }): Conversation {
  const conv: Conversation = {
    id: crypto.randomUUID(),
    botId: input.botId ?? null,
    groupId: input.groupId ?? null,
    title: (input.title ?? "Чат").trim() || "Чат",
    archived: false,
    createdAt: Date.now(),
  };
  db.prepare(
    "INSERT INTO conversations (id, bot_id, group_id, title, archived, created_at) VALUES (?, ?, ?, ?, 0, ?)",
  ).run(conv.id, conv.botId, conv.groupId, conv.title, conv.createdAt);
  bus.emitEvent({ type: "conversations", botId: conv.botId ?? undefined, groupId: conv.groupId ?? undefined });
  return conv;
}

export function archiveConversation(id: string): Conversation | undefined {
  const current = getConversation(id);
  if (!current) return undefined;
  db.prepare("UPDATE conversations SET archived = 1 WHERE id = ?").run(id);
  bus.emitEvent({ type: "conversations", botId: current.botId ?? undefined, groupId: current.groupId ?? undefined });
  return { ...current, archived: true };
}

export function startNewChat(input: { botId?: string; groupId?: string }): Conversation {
  const open = openConversation(input);
  archiveConversation(open.id);
  return createConversation({ ...input, title: "Чат" });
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
