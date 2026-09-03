import { listBots, getBot } from "./bots.ts";
import { listGroups } from "./groups.ts";
import { listRoutines, getRoutine } from "./routines.ts";
import { listSkills, getSkill, getSkillBySlug } from "./skills.ts";

export type MessageOpts = {
  mentions?: string[];
  parentId?: string;
  skillId?: string;
  forceApproval?: boolean;
};

export type ResolvedMentions = {
  everyone: boolean;
  botIds: string[];
  groupIds: string[];
  routineIds: string[];
  skillIds: string[];
};

const TOKEN = /(?:^|\s)@([\p{L}\p{N}_-]+)/gu;
const SLASH = /(?:^|\s)\/([A-Za-z0-9_-]+)/g;

function norm(s: string): string {
  return s.trim().toLowerCase();
}

export function resolveMentions(text: string, explicit?: MessageOpts): ResolvedMentions {
  const everyone = Boolean(
    explicit?.mentions?.some((m) => norm(m) === "everyone") || /(?:^|[\s])@everyone\b/i.test(text),
  );
  const tokens = [...text.matchAll(TOKEN)].map((m) => m[1]);
  const slashes = [...text.matchAll(SLASH)].map((m) => m[1]);
  const raw = [...(explicit?.mentions ?? []), ...tokens];

  const botIds: string[] = [];
  const groupIds: string[] = [];
  const routineIds: string[] = [];
  const skillIds: string[] = [];

  const bots = listBots();
  const groups = listGroups();
  const routines = listRoutines();
  const skills = listSkills();

  const pushUnique = (arr: string[], id: string) => {
    if (!arr.includes(id)) arr.push(id);
  };

  for (const token of raw) {
    const t = norm(token);
    if (!t || t === "everyone") continue;
    const byIdBot = getBot(token);
    if (byIdBot) {
      pushUnique(botIds, byIdBot.id);
      continue;
    }
    const bot = bots.find((b) => norm(b.name) === t || norm(b.id) === t);
    if (bot) {
      pushUnique(botIds, bot.id);
      continue;
    }
    const group = groups.find((g) => norm(g.name.replace(/\s+/g, "-")) === t || norm(g.name) === t || g.id === token);
    if (group) {
      pushUnique(groupIds, group.id);
      continue;
    }
    const routine =
      getRoutine(token) ||
      routines.find((r) => norm(r.name.replace(/\s+/g, "-")) === t || norm(r.name) === t);
    if (routine) {
      pushUnique(routineIds, routine.id);
      continue;
    }
  }

  if (explicit?.skillId) {
    const skill = getSkill(explicit.skillId);
    if (skill) pushUnique(skillIds, skill.id);
  }
  for (const slug of slashes) {
    const skill = getSkillBySlug(slug) || skills.find((s) => norm(s.name.replace(/\s+/g, "-")) === norm(slug));
    if (skill) pushUnique(skillIds, skill.id);
  }

  return { everyone, botIds, groupIds, routineIds, skillIds };
}

export function composerDirectory() {
  return {
    bots: listBots().map((b) => ({ id: b.id, name: b.name, title: b.title, role: b.role })),
    groups: listGroups().map((g) => ({ id: g.id, name: g.name })),
    routines: listRoutines().map((r) => ({
      id: r.id,
      name: r.name,
      ownerKind: r.ownerKind,
      ownerId: r.ownerId,
    })),
    skills: listSkills().map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.name,
      requiresApproval: s.requiresApproval,
    })),
  };
}
