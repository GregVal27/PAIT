import { db } from "./db.ts";

export type Routine = {
  id: string;
  ownerKind: "bot" | "group";
  ownerId: string;
  name: string;
  instructions: string;
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt: number | null;
  nextRunAt: number | null;
  triggerKind: "interval" | "event";
  eventType: "mail" | "mcp" | null;
  quietStart: number | null;
  quietEnd: number | null;
  createdAt: number;
};

function rowToRoutine(row: Record<string, unknown>): Routine {
  return {
    id: String(row.id),
    ownerKind: String(row.owner_kind) as Routine["ownerKind"],
    ownerId: String(row.owner_id),
    name: String(row.name),
    instructions: String(row.instructions),
    intervalMinutes: Number(row.interval_minutes),
    enabled: Number(row.enabled) === 1,
    lastRunAt: row.last_run_at == null ? null : Number(row.last_run_at),
    nextRunAt: row.next_run_at == null ? null : Number(row.next_run_at),
    triggerKind: row.trigger_kind === "event" ? "event" : "interval",
    eventType: row.event_type === "mcp" ? "mcp" : row.event_type === "mail" ? "mail" : null,
    quietStart: row.quiet_start == null ? null : Number(row.quiet_start),
    quietEnd: row.quiet_end == null ? null : Number(row.quiet_end),
    createdAt: Number(row.created_at),
  };
}

export function listRoutines(ownerKind?: string, ownerId?: string): Routine[] {
  if (ownerKind && ownerId) {
    const rows = db
      .prepare(
        "SELECT * FROM routines WHERE owner_kind = ? AND owner_id = ? ORDER BY created_at ASC",
      )
      .all(ownerKind, ownerId) as Record<string, unknown>[];
    return rows.map(rowToRoutine);
  }
  const rows = db.prepare("SELECT * FROM routines ORDER BY created_at ASC").all() as Record<
    string,
    unknown
  >[];
  return rows.map(rowToRoutine);
}

export function getRoutine(id: string): Routine | undefined {
  const row = db.prepare("SELECT * FROM routines WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToRoutine(row) : undefined;
}

export function createRoutine(input: {
  ownerKind: "bot" | "group";
  ownerId: string;
  name: string;
  instructions: string;
  intervalMinutes: number;
  triggerKind?: "interval" | "event";
  eventType?: "mail" | "mcp" | null;
}): Routine {
  const now = Date.now();
  const intervalMinutes = Math.max(1, Math.round(input.intervalMinutes));
  const triggerKind = input.triggerKind === "event" ? "event" : "interval";
  const routine: Routine = {
    id: crypto.randomUUID(),
    ownerKind: input.ownerKind,
    ownerId: input.ownerId,
    name: input.name.trim(),
    instructions: input.instructions.trim(),
    intervalMinutes,
    enabled: true,
    lastRunAt: null,
    nextRunAt: triggerKind === "interval" ? now + intervalMinutes * 60_000 : null,
    triggerKind,
    eventType: triggerKind === "event" ? input.eventType ?? "mail" : null,
    quietStart: null,
    quietEnd: null,
    createdAt: now,
  };
  db.prepare(
    `INSERT INTO routines (id, owner_kind, owner_id, name, instructions, interval_minutes, enabled, last_run_at, next_run_at, trigger_kind, event_type, quiet_start, quiet_end, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    routine.id,
    routine.ownerKind,
    routine.ownerId,
    routine.name,
    routine.instructions,
    routine.intervalMinutes,
    1,
    null,
    routine.nextRunAt,
    routine.triggerKind,
    routine.eventType,
    null,
    null,
    routine.createdAt,
  );
  return routine;
}

export function updateRoutine(
  id: string,
  patch: Partial<
    Pick<
      Routine,
      | "name"
      | "instructions"
      | "intervalMinutes"
      | "enabled"
      | "lastRunAt"
      | "nextRunAt"
      | "triggerKind"
      | "eventType"
      | "quietStart"
      | "quietEnd"
    >
  >,
): Routine | undefined {
  const current = getRoutine(id);
  if (!current) return undefined;
  const next: Routine = { ...current, ...patch };
  if (patch.intervalMinutes != null) {
    next.intervalMinutes = Math.max(1, Math.round(patch.intervalMinutes));
    if (next.enabled) next.nextRunAt = Date.now() + next.intervalMinutes * 60_000;
  }
  db.prepare(
    `UPDATE routines SET name=?, instructions=?, interval_minutes=?, enabled=?, last_run_at=?, next_run_at=?, trigger_kind=?, event_type=?, quiet_start=?, quiet_end=? WHERE id=?`,
  ).run(
    next.name,
    next.instructions,
    next.intervalMinutes,
    next.enabled ? 1 : 0,
    next.lastRunAt,
    next.nextRunAt,
    next.triggerKind,
    next.eventType,
    next.quietStart,
    next.quietEnd,
    id,
  );
  return getRoutine(id);
}

export function deleteRoutine(id: string): boolean {
  const res = db.prepare("DELETE FROM routines WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}

export function dueRoutines(now = Date.now()): Routine[] {
  const rows = db
    .prepare(
      "SELECT * FROM routines WHERE enabled = 1 AND trigger_kind = 'interval' AND next_run_at IS NOT NULL AND next_run_at <= ?",
    )
    .all(now) as Record<string, unknown>[];
  return rows.map(rowToRoutine);
}

export function markRan(id: string): void {
  const routine = getRoutine(id);
  if (!routine) return;
  const now = Date.now();
  updateRoutine(id, {
    lastRunAt: now,
    nextRunAt: now + routine.intervalMinutes * 60_000,
  });
}
