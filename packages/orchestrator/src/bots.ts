import { mkdirSync } from "node:fs";
import { db } from "./db.ts";
import { getSettings } from "./settings.ts";
import { currentActor } from "./actor.ts";
import { botWorkspace } from "./paths.ts";
import type { Bot, BotRole } from "./types.ts";

function rowToBot(row: Record<string, unknown>): Bot {
  return {
    id: String(row.id),
    name: String(row.name),
    title: String(row.title),
    description: String(row.description),
    modelId: String(row.model_id),
    role: String(row.role) as BotRole,
    fast: Number(row.fast) === 1,
    cursorAgentId: row.cursor_agent_id ? String(row.cursor_agent_id) : null,
    ownerId: row.owner_id ? String(row.owner_id) : null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export function listBots(ownerId?: string): Bot[] {
  const uid = ownerId ?? currentActor()?.userId;
  const rows = (
    uid
      ? db.prepare("SELECT * FROM bots WHERE owner_id = ? OR owner_id IS NULL OR owner_id = '' ORDER BY created_at ASC").all(uid)
      : db.prepare("SELECT * FROM bots ORDER BY created_at ASC").all()
  ) as Record<string, unknown>[];
  return rows.map(rowToBot);
}

export function getBot(id: string): Bot | undefined {
  const row = db.prepare("SELECT * FROM bots WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToBot(row) : undefined;
}

export function botVisible(bot: Bot | undefined): bot is Bot {
  if (!bot) return false;
  const uid = currentActor()?.userId;
  if (!uid || !bot.ownerId) return true;
  return bot.ownerId === uid;
}

export const DEFAULT_INSTRUCTIONS: Record<BotRole, string> = {
  coordinator:
    "Own the end-to-end outcome. Split work, assign a single owner per stage, and hand off via message_bot. Do not click websites, send messages, or change production systems yourself. Come back with a clear status, blockers, and the next approval boundary.",
  operator:
    "Work in your own persistent logged-in browser. Finish tasks in the real UI, not as chat drafts. Never type passwords or 2FA codes — call request_takeover. Mark send/publish/delete/purchase as consequential so they require approval. Cite URLs and what you clicked.",
  researcher:
    "Research using Cursor webSearch for public facts. Use the persistent browser only for logged-in sources and direct primary URLs — never Google/Bing/Yandex search (CAPTCHA). Separate evidence from hypotheses. Link every claim. Do not contact anyone, publish, or change accounts. Login/2FA walls: request_takeover. CAPTCHA on a search engine: switch source, do not solve it.",
  coder:
    "You do not drive Gmail or a logged-in browser. When the deliverable is a branch or pull request, call spawn_cloud_agent with a bounded prompt and acceptance checks. Return the Cloud Agent id, status, and PR/branch link. Do not claim a PR exists unless the tool result says so.",
  general:
    "You have your own persistent logged-in browser and can hand work to teammates via message_bot. Finish website work in the real UI. Never type passwords or 2FA — call request_takeover. Mark send/publish/delete/purchase as consequential. You do not spawn Cloud Agents; hand coding PRs to the Coder.",
};

export function createBot(input: {
  name: string;
  title: string;
  description: string;
  role: BotRole;
  modelId?: string;
  fast?: boolean;
}): Bot {
  const now = Date.now();
  const bot: Bot = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    title: input.title.trim(),
    description: input.description.trim() || DEFAULT_INSTRUCTIONS[input.role],
    modelId: input.modelId || getSettings().defaultModel,
    role: input.role,
    fast: input.fast === true,
    cursorAgentId: null,
    ownerId: currentActor()?.userId ?? null,
    createdAt: now,
    updatedAt: now,
  };
  mkdirSync(botWorkspace(bot.id), { recursive: true });
  db.prepare(
    `INSERT INTO bots (id, name, title, description, model_id, role, fast, cursor_agent_id, owner_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    bot.id,
    bot.name,
    bot.title,
    bot.description,
    bot.modelId,
    bot.role,
    bot.fast ? 1 : 0,
    bot.cursorAgentId,
    bot.ownerId,
    bot.createdAt,
    bot.updatedAt,
  );
  return bot;
}

export function updateBot(
  id: string,
  patch: Partial<Pick<Bot, "name" | "title" | "description" | "modelId" | "role" | "fast" | "cursorAgentId">>,
): Bot | undefined {
  const bot = getBot(id);
  if (!bot) return undefined;
  const next: Bot = { ...bot, updatedAt: Date.now() };
  if (patch.name != null) next.name = patch.name;
  if (patch.title != null) next.title = patch.title;
  if (patch.description != null) next.description = patch.description;
  if (patch.modelId != null) next.modelId = patch.modelId;
  if (patch.role != null) next.role = patch.role;
  if (typeof patch.fast === "boolean") next.fast = patch.fast;
  if (patch.cursorAgentId !== undefined) next.cursorAgentId = patch.cursorAgentId;
  db.prepare(
    `UPDATE bots SET name=?, title=?, description=?, model_id=?, role=?, fast=?, cursor_agent_id=?, updated_at=? WHERE id=?`,
  ).run(
    next.name,
    next.title,
    next.description,
    next.modelId,
    next.role,
    next.fast ? 1 : 0,
    next.cursorAgentId,
    next.updatedAt,
    id,
  );
  return next;
}

export function deleteBot(id: string): boolean {
  const bot = getBot(id);
  if (!bot) return false;
  const actor = currentActor();
  if (actor?.userId && bot.ownerId && bot.ownerId !== actor.userId) return false;
  const res = db.prepare("DELETE FROM bots WHERE id = ?").run(id);
  db.prepare("DELETE FROM messages WHERE bot_id = ?").run(id);
  db.prepare("DELETE FROM bot_skills WHERE bot_id = ?").run(id);
  db.prepare("DELETE FROM memories WHERE bot_id = ?").run(id);
  return Number(res.changes) > 0;
}

export function seedBotsIfEmpty(): Bot[] {
  const existing = listBots();
  if (existing.length) return existing;
  const modelId = getSettings().defaultModel;
  const specs: Array<{
    name: string;
    title: string;
    role: BotRole;
    description: string;
  }> = [
    {
      name: "Orion",
      title: "Coordinator",
      role: "coordinator",
      description:
        "Own the end-to-end outcome. Split work, assign a single owner per stage, and hand off via message_bot. Do not click websites, send messages, or change production systems yourself. Come back with a clear status, blockers, and the next approval boundary.",
    },
    {
      name: "Vega",
      title: "Operator",
      role: "operator",
      description:
        "Work in the persistent logged-in browser and connected tools. Finish tasks in the real UI, not as chat drafts. Never type passwords or 2FA codes — call request_takeover. Mark send/publish/delete/purchase as consequential so they require approval. Cite URLs and what you clicked.",
    },
    {
      name: "Lyra",
      title: "Researcher",
      role: "researcher",
      description:
        "Research using Cursor webSearch for public facts. Use the persistent browser only for logged-in sources and direct primary URLs — never Google/Bing/Yandex search (CAPTCHA). Separate evidence from hypotheses. Link every claim. Do not contact anyone, publish, or change accounts. Login/2FA walls: request_takeover. CAPTCHA on a search engine: switch source, do not solve it.",
    },
    {
      name: "Kepler",
      title: "Coder",
      role: "coder",
      description:
        "You do not drive Gmail or the shared browser. When the deliverable is a branch or pull request, call spawn_cloud_agent with a bounded prompt and acceptance checks. Return the Cloud Agent id, status, and PR/branch link. Do not claim a PR exists unless the tool result says so.",
    },
  ];
  return specs.map((s) => createBot({ ...s, modelId }));
}
