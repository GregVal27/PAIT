import { mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import path from "node:path";
import { db } from "./db.ts";
import { SKILLS_DIR } from "./paths.ts";
import { bus } from "./bus.ts";
import { currentActor } from "./actor.ts";

export type Skill = {
  id: string;
  slug: string;
  name: string;
  body: string;
  requiresApproval: boolean;
  ownerId: string | null;
  createdAt: number;
};

const SEED: Array<{ slug: string; name: string; body: string; requiresApproval: boolean }> = [
  {
    slug: "inbox-triage",
    name: "Разбор входящих",
    requiresApproval: true,
    body: `Когда использовать: пользователь просит проверить почту, «что нового во входящих», разбор писем.
Входы: ящик (по умолчанию основной), сколько писем (по умолчанию 15), что считать срочным.
Шаги:
1. Предпочитай MCP Gmail/почты, если коннектор доступен. Иначе — браузер этого бота, уже залогиненный ящик.
2. Не открывай письма, которые выглядят как пароль/2FA/оплата, пока пользователь не попросит.
3. Сгруппируй: срочно / ждать ответа / FYI / рассылки.
4. Для каждого срочного: отправитель, тема, одно предложение сути, предлагаемое действие.
Валидация: не выдумывай письма; если ящик недоступен — скажи, что нужно takeover для входа.
Approval: отправка, архив пачкой, удаление, пометка «прочитано» у чужих черновиков — только после request_approval.`,
  },
  {
    slug: "daily-brief",
    name: "Ежедневная сводка",
    requiresApproval: false,
    body: `Когда использовать: утренняя/вечерняя сводка, «что важно сегодня».
Входы: горизонт (сегодня), источники (календарь, почта, открытые задачи — что доступно).
Шаги:
1. Календарь через MCP, если есть; иначе не выдумывай встречи.
2. Почта — только заголовки непрочитанного, без тел, пока не попросили разбор.
3. 5–8 пунктов: что требует решения, что просто знать.
Валидация: помечайте, каких источников не хватило.
Approval: ничего не отправляй и не принимай приглашения без request_approval.`,
  },
];

function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9а-яё-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || `skill-${Date.now().toString(36)}`;
}

function rowToSkill(row: Record<string, unknown>): Skill {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    body: String(row.body),
    requiresApproval: Number(row.requires_approval) === 1,
    ownerId: row.owner_id ? String(row.owner_id) : null,
    createdAt: Number(row.created_at),
  };
}

function writeSkillFile(skill: Skill): void {
  mkdirSync(SKILLS_DIR, { recursive: true });
  const md = `# ${skill.name}\n\n${skill.body}\n`;
  writeFileSync(path.join(SKILLS_DIR, `${skill.slug}.md`), md, "utf8");
}

export function listSkills(): Skill[] {
  const uid = currentActor()?.userId;
  const rows = (
    uid
      ? db.prepare("SELECT * FROM skills WHERE owner_id = ? OR owner_id IS NULL OR owner_id = '' ORDER BY name ASC").all(uid)
      : db.prepare("SELECT * FROM skills ORDER BY name ASC").all()
  ) as Record<string, unknown>[];
  return rows.map(rowToSkill);
}

export function getSkill(id: string): Skill | undefined {
  const row = db.prepare("SELECT * FROM skills WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  return row ? rowToSkill(row) : undefined;
}

export function getSkillBySlug(slug: string): Skill | undefined {
  const row = db.prepare("SELECT * FROM skills WHERE slug = ?").get(slug) as
    | Record<string, unknown>
    | undefined;
  return row ? rowToSkill(row) : undefined;
}

export function createSkill(input: {
  name: string;
  body: string;
  requiresApproval?: boolean;
  slug?: string;
}): Skill {
  const name = input.name.trim();
  const body = input.body.trim();
  if (!name || !body) throw new Error("name and body are required");
  let slug = (input.slug || slugify(name)).toLowerCase();
  if (getSkillBySlug(slug)) slug = `${slug}-${Date.now().toString(36)}`;
  const skill: Skill = {
    id: crypto.randomUUID(),
    slug,
    name,
    body,
    requiresApproval: input.requiresApproval === true,
    ownerId: currentActor()?.userId ?? null,
    createdAt: Date.now(),
  };
  db.prepare(
    "INSERT INTO skills (id, slug, name, body, requires_approval, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(skill.id, skill.slug, skill.name, skill.body, skill.requiresApproval ? 1 : 0, skill.ownerId, skill.createdAt);
  writeSkillFile(skill);
  bus.emitEvent({ type: "skills" });
  return skill;
}

export function updateSkill(
  id: string,
  patch: Partial<{ name: string; body: string; requiresApproval: boolean }>,
): Skill | undefined {
  const current = getSkill(id);
  if (!current) return undefined;
  const next: Skill = {
    ...current,
    name: typeof patch.name === "string" && patch.name.trim() ? patch.name.trim() : current.name,
    body: typeof patch.body === "string" && patch.body.trim() ? patch.body.trim() : current.body,
    requiresApproval:
      typeof patch.requiresApproval === "boolean" ? patch.requiresApproval : current.requiresApproval,
  };
  db.prepare("UPDATE skills SET name = ?, body = ?, requires_approval = ? WHERE id = ?").run(
    next.name,
    next.body,
    next.requiresApproval ? 1 : 0,
    id,
  );
  writeSkillFile(next);
  bus.emitEvent({ type: "skills" });
  return next;
}

export function deleteSkill(id: string): boolean {
  const current = getSkill(id);
  if (!current) return false;
  db.prepare("DELETE FROM bot_skills WHERE skill_id = ?").run(id);
  db.prepare("DELETE FROM skills WHERE id = ?").run(id);
  try {
    unlinkSync(path.join(SKILLS_DIR, `${current.slug}.md`));
  } catch {
    /* ignore */
  }
  bus.emitEvent({ type: "skills" });
  return true;
}

export function listBotSkillIds(botId: string): string[] | null {
  const rows = db
    .prepare("SELECT skill_id FROM bot_skills WHERE bot_id = ?")
    .all(botId) as Array<{ skill_id: string }>;
  if (!rows.length) return null;
  return rows.map((r) => r.skill_id);
}

export function setBotSkills(botId: string, skillIds: string[] | null): string[] | null {
  db.prepare("DELETE FROM bot_skills WHERE bot_id = ?").run(botId);
  if (skillIds === null) {
    bus.emitEvent({ type: "skills" });
    return null;
  }
  const insert = db.prepare("INSERT INTO bot_skills (bot_id, skill_id) VALUES (?, ?)");
  for (const skillId of skillIds) {
    if (getSkill(skillId)) insert.run(botId, skillId);
  }
  bus.emitEvent({ type: "skills" });
  return listBotSkillIds(botId);
}

export function skillsForBot(botId: string): Skill[] {
  const all = listSkills();
  const enabled = listBotSkillIds(botId);
  if (!enabled) return all;
  const set = new Set(enabled);
  return all.filter((s) => set.has(s.id));
}

export function formatSkills(botId: string): string {
  const items = skillsForBot(botId);
  if (!items.length) return "";
  return [
    "Enabled skills (follow when relevant; the user may attach one with /slug):",
    ...items.map(
      (s) =>
        `- /${s.slug} «${s.name}»${s.requiresApproval ? " (consequential steps need approval)" : ""}`,
    ),
  ].join("\n");
}

export function formatSkillBody(skill: Skill): string {
  return [
    `Follow this skill «${skill.name}» (/${skill.slug}) exactly.`,
    skill.requiresApproval ? "Consequential steps in this skill require request_approval." : "",
    skill.body,
  ]
    .filter(Boolean)
    .join("\n");
}

export function createSkillFromTranscript(input: {
  name: string;
  transcript: Array<{ role: string; content: string }>;
  requiresApproval?: boolean;
}): Skill {
  const steps = input.transcript
    .map((m) => `- ${m.role}: ${m.content.slice(0, 1200)}`)
    .join("\n");
  const body = `Когда использовать: повтор успешного прогона «${input.name}».
Входы: то, что пользователь указал в исходном чате.
Шаги (по транскрипту):
${steps}
Валидация: не выдумывай шаги, которых не было.
Approval: побочные действия — только после request_approval / submit_draft.`;
  return createSkill({
    name: input.name,
    body,
    requiresApproval: input.requiresApproval !== false,
  });
}

export function seedSkillsIfEmpty(): void {
  mkdirSync(SKILLS_DIR, { recursive: true });
  const count = db.prepare("SELECT COUNT(*) AS n FROM skills").get() as { n: number };
  if (count.n > 0) {
    for (const skill of listSkills()) writeSkillFile(skill);
    return;
  }
  for (const item of SEED) {
    createSkill(item);
  }
}
