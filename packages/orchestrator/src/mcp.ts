import { homedir } from "node:os";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

export type McpServerPublic = {
  name: string;
  command?: string;
  url?: string;
  source: string;
};

const SECRET_KEY = /^(authorization|token|key|secret|password|api[-_]?key|headers)$/i;

function publicFromConfig(name: string, raw: unknown, source: string): McpServerPublic {
  const rec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const command = typeof rec.command === "string" ? rec.command : undefined;
  const url =
    typeof rec.url === "string"
      ? rec.url
      : typeof rec.serverUrl === "string"
        ? rec.serverUrl
        : undefined;
  void SECRET_KEY;
  return { name, command, url, source };
}

function readMcpFile(file: string, source: string): McpServerPublic[] {
  if (!existsSync(file)) return [];
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as {
      mcpServers?: Record<string, unknown>;
    };
    const servers = raw.mcpServers ?? {};
    return Object.entries(servers).map(([name, cfg]) => publicFromConfig(name, cfg, source));
  } catch {
    return [];
  }
}

export function listCursorMcpServers(): McpServerPublic[] {
  const home = homedir();
  const files: Array<[string, string]> = [
    [path.join(home, ".cursor", "mcp.json"), "user"],
    [path.join(home, ".cursor", "mcp.json.bak"), "user-bak"],
  ];
  const seen = new Set<string>();
  const out: McpServerPublic[] = [];
  for (const [file, source] of files) {
    if (source === "user-bak") continue;
    for (const server of readMcpFile(file, source)) {
      const key = server.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(server);
    }
  }
  return out;
}
