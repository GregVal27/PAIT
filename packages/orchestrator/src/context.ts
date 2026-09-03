import { ApprovalHub, type ApprovalRequest, type ApprovalRule } from "@pait/approvals";
import { PersistentComputer } from "@pait/computer";
import { db } from "./db.ts";
import { chromeProfileDir, SCREENSHOT_DIR } from "./paths.ts";
import { bus } from "./bus.ts";
import { notifyApproval } from "./notify.ts";
import { protectProfile, unprotectProfile } from "./vault.ts";
import { writeAudit } from "./audit.ts";

function persistApproval(request: ApprovalRequest): void {
  db.prepare(
    `INSERT INTO approvals (id, bot_id, action, summary, payload, status, created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET status=excluded.status, resolved_at=excluded.resolved_at`,
  ).run(
    request.id,
    request.botId,
    request.action,
    request.summary,
    JSON.stringify(request.payload),
    request.status,
    request.createdAt,
    request.resolvedAt ?? null,
  );
  bus.emitEvent({ type: "approval", approval: request });
  if (request.status === "pending") notifyApproval(request.summary);
  writeAudit({
    action: "approval",
    botId: request.botId,
    tool: request.action,
    host: typeof request.payload.host === "string" ? request.payload.host : undefined,
    decision: request.status === "pending" ? "pending" : request.status,
    detail: request.summary,
  });
}

export const approvals = new ApprovalHub({
  save: persistApproval,
  saveRule(rule: ApprovalRule) {
    db.prepare(
      "INSERT INTO approval_rules (id, action, host, kind) VALUES (?, ?, ?, ?)",
    ).run(rule.id, rule.action, rule.host ?? null, rule.kind);
    bus.emitEvent({ type: "rules" });
  },
  deleteRule(id: string) {
    db.prepare("DELETE FROM approval_rules WHERE id = ?").run(id);
    bus.emitEvent({ type: "rules" });
  },
  loadRules(): ApprovalRule[] {
    const rows = db.prepare("SELECT id, action, host, kind FROM approval_rules").all() as Array<{
      id: string;
      action: string;
      host: string | null;
      kind: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      action: r.action,
      host: r.host ?? undefined,
      kind: r.kind === "require" ? "require" : "always_allow",
    }));
  },
});

export const computer = new PersistentComputer(chromeProfileDir(), SCREENSHOT_DIR, {
  beforeLaunch: (botId) => unprotectProfile(botId),
  afterClose: (botId) => protectProfile(botId),
});

export function listStoredApprovals(limit = 50) {
  return db
    .prepare(
      "SELECT * FROM approvals ORDER BY created_at DESC LIMIT ?",
    )
    .all(limit) as Array<Record<string, unknown>>;
}
