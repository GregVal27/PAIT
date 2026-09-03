import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { botWorkspace, WORKSPACE_DIR } from "./paths.ts";
import { currentActor } from "./actor.ts";
import { getBot } from "./bots.ts";

export type Artifact = {
  botId: string;
  relative: string;
  size: number;
  updatedAt: number;
};

function walk(dir: string, root: string, out: Artifact[], botId: string, depth = 0): void {
  if (depth > 4 || out.length >= 80) return;
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (name.startsWith(".")) continue;
    const full = path.join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      walk(full, root, out, botId, depth + 1);
    } else {
      out.push({
        botId,
        relative: path.relative(root, full).split(path.sep).join("/"),
        size: st.size,
        updatedAt: st.mtimeMs,
      });
    }
  }
}

export function listArtifacts(botId?: string): Artifact[] {
  const actor = currentActor();
  const ids = botId
    ? [botId]
    : readdirSync(WORKSPACE_DIR, { withFileTypes: true })
        .filter((d) => d.isDirectory() && d.name !== "screenshots")
        .map((d) => d.name);
  const out: Artifact[] = [];
  for (const id of ids) {
    const bot = getBot(id);
    if (!bot) continue;
    if (actor?.userId && bot.ownerId && bot.ownerId !== actor.userId) continue;
    walk(botWorkspace(id), botWorkspace(id), out, id);
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 80);
}

export function artifactAbs(botId: string, relative: string): string | undefined {
  const root = botWorkspace(botId);
  const abs = path.resolve(root, relative);
  if (!abs.startsWith(root)) return undefined;
  return abs;
}
