import { homedir } from "node:os";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { db } from "./db.ts";

export type McpServerPublic = {
  name: string;
  source: "cursor" | "custom";
  enabled: boolean;
  command?: string;
  url?: string;
  kind?: string;
};

export type McpSdkConfig =
  | {
      type?: "stdio";
      command: string;
      args?: string[];
      env?: Record<string, string>;
      cwd?: string;
    }
  | {
      type?: "http" | "sse";
      url: string;
      headers?: Record<string, string>;
    };

type StoredRow = {
  name: string;
  source: string;
  enabled: number;
  kind: string | null;
  command: string | null;
  args: string | null;
  url: string | null;
  env: string | null;
  headers: string | null;
  created_at: number;
};

function cursorMcpPath(): string {
  return path.join(homedir(), ".cursor", "mcp.json");
}

function parseJsonRecord(raw: string | null): Record<string, string> | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const out: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (typeof val === "string") out[k] = val;
    }
    return Object.keys(out).length ? out : undefined;
  } catch {
    return undefined;
  }
}

function parseArgs(raw: string | null): string[] | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw) as unknown;
    if (Array.isArray(v)) return v.map(String);
  } catch {
    /* plain string */
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  return parts.length ? parts : undefined;
}

function readCursorFile(): Record<string, Record<string, unknown>> {
  const file = cursorMcpPath();
  if (!existsSync(file)) return {};
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { mcpServers?: Record<string, unknown> };
    const servers = raw.mcpServers ?? {};
    const out: Record<string, Record<string, unknown>> = {};
    for (const [name, cfg] of Object.entries(servers)) {
      if (cfg && typeof cfg === "object") out[name] = cfg as Record<string, unknown>;
    }
    return out;
  } catch {
    return {};
  }
}

function rowToPublic(row: StoredRow): McpServerPublic {
  return {
    name: row.name,
    source: row.source === "custom" ? "custom" : "cursor",
    enabled: row.enabled !== 0,
    command: row.command ?? undefined,
    url: row.url ?? undefined,
    kind: row.kind ?? undefined,
  };
}

function upsertCursor(name: string, rec: Record<string, unknown>): void {
  const existing = db.prepare("SELECT enabled FROM mcp_servers WHERE name = ?").get(name) as
    | { enabled: number }
    | undefined;
  const command = typeof rec.command === "string" ? rec.command : null;
  const url =
    typeof rec.url === "string" ? rec.url : typeof rec.serverUrl === "string" ? rec.serverUrl : null;
  const args = Array.isArray(rec.args) ? JSON.stringify(rec.args) : null;
  const env = rec.env && typeof rec.env === "object" ? JSON.stringify(rec.env) : null;
  const headers = rec.headers && typeof rec.headers === "object" ? JSON.stringify(rec.headers) : null;
  const kind =
    typeof rec.type === "string" ? rec.type : command ? "stdio" : url ? "http" : null;
  const enabled = existing ? existing.enabled : 1;
  db.prepare(
    `INSERT INTO mcp_servers (name, source, enabled, kind, command, args, url, env, headers, created_at)
     VALUES (?, 'cursor', ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET
       source='cursor',
       kind=excluded.kind,
       command=excluded.command,
       args=excluded.args,
       url=excluded.url,
       env=excluded.env,
       headers=excluded.headers`,
  ).run(name, enabled, kind, command, args, url, env, headers, Date.now());
}

export function syncCursorMcp(): void {
  const file = readCursorFile();
  const names = new Set(Object.keys(file));
  for (const [name, rec] of Object.entries(file)) {
    upsertCursor(name, rec);
  }
  const rows = db.prepare("SELECT name FROM mcp_servers WHERE source = 'cursor'").all() as Array<{ name: string }>;
  for (const row of rows) {
    if (!names.has(row.name)) {
      db.prepare("DELETE FROM mcp_servers WHERE name = ? AND source = 'cursor'").run(row.name);
    }
  }
}

export function listMcpServers(): McpServerPublic[] {
  syncCursorMcp();
  const rows = db
    .prepare("SELECT * FROM mcp_servers ORDER BY source, name")
    .all() as StoredRow[];
  return rows.map(rowToPublic);
}

export function setMcpEnabled(name: string, enabled: boolean): McpServerPublic {
  const row = db.prepare("SELECT * FROM mcp_servers WHERE name = ?").get(name) as StoredRow | undefined;
  if (!row) throw new Error("MCP-сервер не найден");
  db.prepare("UPDATE mcp_servers SET enabled = ? WHERE name = ?").run(enabled ? 1 : 0, name);
  return { ...rowToPublic(row), enabled };
}

export function addCustomMcp(input: { name: string; command?: string; args?: string | string[]; url?: string }): McpServerPublic {
  const name = input.name.trim();
  if (!name) throw new Error("Нужно имя сервера");
  const existing = db.prepare("SELECT name FROM mcp_servers WHERE name = ?").get(name);
  if (existing) throw new Error("Сервер с таким именем уже есть");
  const command = input.command?.trim() || null;
  const url = input.url?.trim() || null;
  if (!command && !url) throw new Error("Укажите команду (stdio) или URL (http/sse)");
  const args = Array.isArray(input.args)
    ? JSON.stringify(input.args)
    : input.args?.trim()
      ? JSON.stringify(input.args.trim().split(/\s+/).filter(Boolean))
      : null;
  const kind = command ? "stdio" : "http";
  db.prepare(
    `INSERT INTO mcp_servers (name, source, enabled, kind, command, args, url, env, headers, created_at)
     VALUES (?, 'custom', 1, ?, ?, ?, ?, NULL, NULL, ?)`,
  ).run(name, kind, command, args, url, Date.now());
  return {
    name,
    source: "custom",
    enabled: true,
    command: command ?? undefined,
    url: url ?? undefined,
    kind,
  };
}

export function deleteCustomMcp(name: string): boolean {
  const row = db.prepare("SELECT source FROM mcp_servers WHERE name = ?").get(name) as
    | { source: string }
    | undefined;
  if (!row) return false;
  if (row.source !== "custom") throw new Error("Серверы из Cursor удаляются в ~/.cursor/mcp.json");
  db.prepare("DELETE FROM mcp_servers WHERE name = ?").run(name);
  return true;
}

function sdkFromRaw(rec: Record<string, unknown>): McpSdkConfig | undefined {
  if (typeof rec.command === "string" && rec.command.trim()) {
    const env = rec.env && typeof rec.env === "object" && !Array.isArray(rec.env)
      ? Object.fromEntries(
          Object.entries(rec.env as Record<string, unknown>).filter(([, v]) => typeof v === "string") as Array<
            [string, string]
          >,
        )
      : undefined;
    return {
      type: "stdio",
      command: rec.command,
      args: Array.isArray(rec.args) ? rec.args.map(String) : undefined,
      env: env && Object.keys(env).length ? env : undefined,
      cwd: typeof rec.cwd === "string" ? rec.cwd : undefined,
    };
  }
  const url =
    typeof rec.url === "string" ? rec.url : typeof rec.serverUrl === "string" ? rec.serverUrl : undefined;
  if (!url) return undefined;
  const headers = rec.headers && typeof rec.headers === "object" && !Array.isArray(rec.headers)
    ? Object.fromEntries(
        Object.entries(rec.headers as Record<string, unknown>).filter(([, v]) => typeof v === "string") as Array<
          [string, string]
        >,
      )
    : undefined;
  return {
    type: rec.type === "sse" ? "sse" : "http",
    url,
    headers: headers && Object.keys(headers).length ? headers : undefined,
  };
}

function sdkFromRow(row: StoredRow, live?: Record<string, unknown>): McpSdkConfig | undefined {
  if (live) {
    const fromFile = sdkFromRaw(live);
    if (fromFile) return fromFile;
  }
  if (row.command) {
    return {
      type: "stdio",
      command: row.command,
      args: parseArgs(row.args),
      env: parseJsonRecord(row.env),
    };
  }
  if (row.url) {
    return {
      type: row.kind === "sse" ? "sse" : "http",
      url: row.url,
      headers: parseJsonRecord(row.headers),
    };
  }
  return undefined;
}

export function enabledMcpServers(): Record<string, McpSdkConfig> {
  syncCursorMcp();
  const live = readCursorFile();
  const rows = db.prepare("SELECT * FROM mcp_servers WHERE enabled = 1").all() as StoredRow[];
  const out: Record<string, McpSdkConfig> = {};
  for (const row of rows) {
    const cfg = sdkFromRow(row, row.source === "cursor" ? live[row.name] : undefined);
    if (cfg) out[row.name] = cfg;
  }
  return out;
}

export function mcpFingerprint(): string {
  const enabled = enabledMcpServers();
  const keys = Object.keys(enabled).sort();
  return keys
    .map((name) => {
      const cfg = enabled[name];
      if ("command" in cfg) return `${name}:stdio:${cfg.command}:${(cfg.args ?? []).join(",")}`;
      return `${name}:${cfg.type ?? "http"}:${cfg.url}`;
    })
    .join("|");
}

export const MCP_HINT =
  "OAuth для Gmail / Calendar / Notion по-прежнему делается в Cursor: сервер должен оставаться в ~/.cursor/mcp.json. Свои stdio/URL PAIT запускает сам. Секреты в интерфейсе не показываются.";
