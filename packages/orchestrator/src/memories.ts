import { db } from "./db.ts";
import { bus } from "./bus.ts";

export type MemoryKind = "fact" | "preference";

export type Memory = {
  id: string;
  botId: string;
  kind: MemoryKind;
  content: string;
  createdAt: number;
};

function rowToMemory(row: Record<string, unknown>): Memory {
  return {
    id: String(row.id),
    botId: String(row.bot_id),
    kind: String(row.kind) === "preference" ? "preference" : "fact",
    content: String(row.content),
    createdAt: Number(row.created_at),
  };
}

export function listMemories(botId: string): Memory[] {
  const rows = db
    .prepare("SELECT * FROM memories WHERE bot_id = ? ORDER BY created_at ASC")
    .all(botId) as Record<string, unknown>[];
  return rows.map(rowToMemory);
}

export function addMemory(input: { botId: string; kind: MemoryKind; content: string }): Memory {
  const content = input.content.trim();
  if (!content) throw new Error("content is required");
  const memory: Memory = {
    id: crypto.randomUUID(),
    botId: input.botId,
    kind: input.kind === "preference" ? "preference" : "fact",
    content,
    createdAt: Date.now(),
  };
  db.prepare(
    "INSERT INTO memories (id, bot_id, kind, content, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(memory.id, memory.botId, memory.kind, memory.content, memory.createdAt);
  bus.emitEvent({ type: "memories", botId: memory.botId });
  return memory;
}

export function getMemory(id: string): Memory | undefined {
  const row = db.prepare("SELECT * FROM memories WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToMemory(row) : undefined;
}

export function deleteMemory(id: string): Memory | undefined {
  const row = db.prepare("SELECT * FROM memories WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return undefined;
  const memory = rowToMemory(row);
  db.prepare("DELETE FROM memories WHERE id = ?").run(id);
  bus.emitEvent({ type: "memories", botId: memory.botId });
  return memory;
}

export function formatMemories(botId: string): string {
  const items = listMemories(botId);
  if (!items.length) return "";
  return [
    "Role memory (facts and preferences, separate from the chat transcript):",
    ...items.map((m) => `- [${m.kind} id=${m.id}] ${m.content}`),
  ].join("\n");
}
