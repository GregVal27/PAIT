import { db } from "./db.ts";
import { bus } from "./bus.ts";
import { currentActor } from "./actor.ts";

export type Task = {
  id: string;
  ownerId: string | null;
  botId: string | null;
  groupId: string | null;
  conversationId: string | null;
  title: string;
  goal: string;
  sources: string;
  requireApproval: boolean;
  deliverable: string;
  status: "open" | "done" | "cancelled";
  createdAt: number;
};

function rowToTask(row: Record<string, unknown>): Task {
  return {
    id: String(row.id),
    ownerId: row.owner_id ? String(row.owner_id) : null,
    botId: row.bot_id ? String(row.bot_id) : null,
    groupId: row.group_id ? String(row.group_id) : null,
    conversationId: row.conversation_id ? String(row.conversation_id) : null,
    title: String(row.title),
    goal: String(row.goal),
    sources: String(row.sources),
    requireApproval: Number(row.require_approval) === 1,
    deliverable: String(row.deliverable),
    status: String(row.status) as Task["status"],
    createdAt: Number(row.created_at),
  };
}

export function listTasks(input: { botId?: string; groupId?: string; ownerId?: string }): Task[] {
  if (input.groupId) {
    const rows = db
      .prepare("SELECT * FROM tasks WHERE group_id = ? ORDER BY created_at DESC LIMIT 40")
      .all(input.groupId) as Record<string, unknown>[];
    return rows.map(rowToTask);
  }
  if (input.botId) {
    const rows = db
      .prepare("SELECT * FROM tasks WHERE bot_id = ? ORDER BY created_at DESC LIMIT 40")
      .all(input.botId) as Record<string, unknown>[];
    return rows.map(rowToTask);
  }
  const ownerId = input.ownerId ?? currentActor()?.userId;
  if (!ownerId) return [];
  const rows = db
    .prepare("SELECT * FROM tasks WHERE owner_id = ? ORDER BY created_at DESC LIMIT 40")
    .all(ownerId) as Record<string, unknown>[];
  return rows.map(rowToTask);
}

export function getTask(id: string): Task | undefined {
  const row = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return row ? rowToTask(row) : undefined;
}

export function createTask(input: {
  botId?: string;
  groupId?: string;
  conversationId?: string;
  title: string;
  goal: string;
  sources?: string;
  requireApproval?: boolean;
  deliverable?: string;
}): Task {
  const title = input.title.trim();
  const goal = input.goal.trim();
  if (!title || !goal) throw new Error("title and goal are required");
  const task: Task = {
    id: crypto.randomUUID(),
    ownerId: currentActor()?.userId ?? null,
    botId: input.botId ?? null,
    groupId: input.groupId ?? null,
    conversationId: input.conversationId ?? null,
    title,
    goal,
    sources: (input.sources ?? "").trim(),
    requireApproval: input.requireApproval !== false,
    deliverable: (input.deliverable ?? "").trim(),
    status: "open",
    createdAt: Date.now(),
  };
  db.prepare(
    `INSERT INTO tasks (id, owner_id, bot_id, group_id, conversation_id, title, goal, sources, require_approval, deliverable, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    task.id,
    task.ownerId,
    task.botId,
    task.groupId,
    task.conversationId,
    task.title,
    task.goal,
    task.sources,
    task.requireApproval ? 1 : 0,
    task.deliverable,
    task.status,
    task.createdAt,
  );
  bus.emitEvent({ type: "tasks" });
  return task;
}

export function updateTask(id: string, patch: Partial<Pick<Task, "status" | "title" | "goal" | "deliverable">>): Task | undefined {
  const current = getTask(id);
  if (!current) return undefined;
  const next = { ...current, ...patch };
  db.prepare("UPDATE tasks SET title=?, goal=?, deliverable=?, status=? WHERE id=?").run(
    next.title,
    next.goal,
    next.deliverable,
    next.status,
    id,
  );
  bus.emitEvent({ type: "tasks" });
  return getTask(id);
}

export function formatOpenTasks(botId: string, groupId?: string | null): string {
  const items = groupId ? listTasks({ groupId }) : listTasks({ botId });
  const open = items.filter((t) => t.status === "open").slice(0, 5);
  if (!open.length) return "";
  return [
    "Open task cards (treat as the job, not as chat smalltalk):",
    ...open.map((t) => {
      const bits = [
        `«${t.title}» goal: ${t.goal}`,
        t.sources ? `sources: ${t.sources}` : "",
        t.requireApproval ? "Do not send/publish without request_approval." : "",
        t.deliverable ? `deliver: ${t.deliverable}` : "",
      ].filter(Boolean);
      return `- ${bits.join(" | ")}`;
    }),
  ].join("\n");
}
