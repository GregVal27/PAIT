import { db } from "./db.ts";
import { bus } from "./bus.ts";
import type { RunRecord } from "./types.ts";

function rowToRun(row: Record<string, unknown>): RunRecord {
  return {
    id: String(row.id),
    botId: String(row.bot_id),
    provider: row.provider ? String(row.provider) : null,
    cursorRunId: row.cursor_run_id ? String(row.cursor_run_id) : null,
    cursorAgentId: row.cursor_agent_id ? String(row.cursor_agent_id) : null,
    status: String(row.status),
    modelId: String(row.model_id),
    createdAt: Number(row.created_at),
    finishedAt: row.finished_at == null ? null : Number(row.finished_at),
  };
}

export function listRuns(limit = 50): RunRecord[] {
  const rows = db
    .prepare("SELECT * FROM runs ORDER BY created_at DESC LIMIT ?")
    .all(limit) as Record<string, unknown>[];
  return rows.map(rowToRun);
}

export function createRun(botId: string, modelId: string, provider?: string): RunRecord {
  const run: RunRecord = {
    id: crypto.randomUUID(),
    botId,
    provider: provider ?? null,
    cursorRunId: null,
    cursorAgentId: null,
    status: "running",
    modelId,
    createdAt: Date.now(),
    finishedAt: null,
  };
  db.prepare(
    `INSERT INTO runs (id, bot_id, provider, cursor_run_id, cursor_agent_id, status, model_id, created_at, finished_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    run.id,
    run.botId,
    run.provider ?? null,
    run.cursorRunId,
    run.cursorAgentId,
    run.status,
    run.modelId,
    run.createdAt,
    run.finishedAt,
  );
  bus.emitEvent({ type: "run", run });
  return run;
}

export function patchRun(
  id: string,
  patch: Partial<Pick<RunRecord, "provider" | "cursorRunId" | "cursorAgentId" | "status" | "finishedAt">>,
): RunRecord | undefined {
  const row = db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) return undefined;
  const current = rowToRun(row);
  const next = { ...current, ...patch };
  db.prepare(
    `UPDATE runs SET provider=?, cursor_run_id=?, cursor_agent_id=?, status=?, finished_at=? WHERE id=?`,
  ).run(next.provider ?? null, next.cursorRunId, next.cursorAgentId, next.status, next.finishedAt, id);
  bus.emitEvent({ type: "run", run: next });
  return next;
}
