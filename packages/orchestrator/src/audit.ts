import { db } from "./db.ts";
import { currentActor } from "./actor.ts";

export type AuditEntry = {
  id: string;
  at: number;
  userId: string | null;
  source: string;
  botId: string | null;
  action: string;
  tool: string | null;
  host: string | null;
  decision: string | null;
  detail: string | null;
};

function rowToAudit(row: Record<string, unknown>): AuditEntry {
  return {
    id: String(row.id),
    at: Number(row.at),
    userId: row.user_id ? String(row.user_id) : null,
    source: String(row.source),
    botId: row.bot_id ? String(row.bot_id) : null,
    action: String(row.action),
    tool: row.tool ? String(row.tool) : null,
    host: row.host ? String(row.host) : null,
    decision: row.decision ? String(row.decision) : null,
    detail: row.detail ? String(row.detail) : null,
  };
}

export function writeAudit(input: {
  action: string;
  botId?: string | null;
  tool?: string | null;
  host?: string | null;
  decision?: string | null;
  detail?: string | null;
  source?: string;
  userId?: string | null;
}): AuditEntry {
  const actor = currentActor();
  const entry: AuditEntry = {
    id: crypto.randomUUID(),
    at: Date.now(),
    userId: input.userId ?? actor?.userId ?? null,
    source: input.source ?? actor?.source ?? "system",
    botId: input.botId ?? null,
    action: input.action,
    tool: input.tool ?? null,
    host: input.host ?? actor?.host ?? null,
    decision: input.decision ?? null,
    detail: input.detail ?? null,
  };
  db.prepare(
    `INSERT INTO audit_log (id, at, user_id, source, bot_id, action, tool, host, decision, detail)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.id,
    entry.at,
    entry.userId,
    entry.source,
    entry.botId,
    entry.action,
    entry.tool,
    entry.host,
    entry.decision,
    entry.detail,
  );
  return entry;
}

export function listAudit(limit = 80, userId?: string): AuditEntry[] {
  if (userId) {
    const rows = db
      .prepare("SELECT * FROM audit_log WHERE user_id = ? OR user_id IS NULL ORDER BY at DESC LIMIT ?")
      .all(userId, limit) as Record<string, unknown>[];
    return rows.map(rowToAudit);
  }
  const rows = db.prepare("SELECT * FROM audit_log ORDER BY at DESC LIMIT ?").all(limit) as Record<
    string,
    unknown
  >[];
  return rows.map(rowToAudit);
}
