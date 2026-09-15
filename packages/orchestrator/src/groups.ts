import { db } from "./db.ts";
import { getBot } from "./bots.ts";
import { currentActor } from "./actor.ts";

export type Group = {
  id: string;
  name: string;
  memberIds: string[];
  ownerId: string | null;
  createdAt: number;
};

function membersOf(groupId: string): string[] {
  const rows = db
    .prepare("SELECT bot_id FROM group_members WHERE group_id = ?")
    .all(groupId) as Array<{ bot_id: string }>;
  return rows.map((r) => r.bot_id);
}

export function listGroups(): Group[] {
  const uid = currentActor()?.userId;
  const rows = (
    uid
      ? db.prepare("SELECT * FROM groups WHERE owner_id = ? OR owner_id IS NULL OR owner_id = '' ORDER BY created_at ASC").all(uid)
      : db.prepare("SELECT * FROM groups ORDER BY created_at ASC").all()
  ) as Array<{
    id: string;
    name: string;
    created_at: number;
    owner_id?: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    memberIds: membersOf(r.id),
    ownerId: r.owner_id ? String(r.owner_id) : null,
    createdAt: Number(r.created_at),
  }));
}

export function getGroup(id: string): Group | undefined {
  const row = db.prepare("SELECT * FROM groups WHERE id = ?").get(id) as
    | { id: string; name: string; created_at: number }
    | undefined;
  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name,
    memberIds: membersOf(id),
    ownerId: (row as { owner_id?: string | null }).owner_id
      ? String((row as { owner_id?: string }).owner_id)
      : null,
    createdAt: Number(row.created_at),
  };
}

export function createGroup(name: string, memberIds: string[]): Group {
  const unique = [...new Set(memberIds.filter((id) => getBot(id)))];
  if (unique.length < 2) throw new Error("Group needs at least two bots");
  const group: Group = {
    id: crypto.randomUUID(),
    name: name.trim() || unique.map((id) => getBot(id)?.name).join(", "),
    memberIds: unique,
    ownerId: currentActor()?.userId ?? null,
    createdAt: Date.now(),
  };
  db.prepare("INSERT INTO groups (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)").run(
    group.id,
    group.name,
    group.ownerId,
    group.createdAt,
  );
  const insert = db.prepare("INSERT INTO group_members (group_id, bot_id) VALUES (?, ?)");
  for (const botId of unique) insert.run(group.id, botId);
  return group;
}

export function updateGroup(
  id: string,
  patch: { name?: string; memberIds?: string[] },
): Group | undefined {
  const current = getGroup(id);
  if (!current) return undefined;
  if (patch.name != null) {
    db.prepare("UPDATE groups SET name = ? WHERE id = ?").run(patch.name.trim() || current.name, id);
  }
  if (patch.memberIds) {
    const unique = [...new Set(patch.memberIds.filter((botId) => getBot(botId)))];
    if (unique.length < 2) throw new Error("Group needs at least two bots");
    db.prepare("DELETE FROM group_members WHERE group_id = ?").run(id);
    const insert = db.prepare("INSERT INTO group_members (group_id, bot_id) VALUES (?, ?)");
    for (const botId of unique) insert.run(id, botId);
  }
  return getGroup(id);
}

export function pruneGroupsForBot(botId: string): void {
  db.prepare("DELETE FROM group_members WHERE bot_id = ?").run(botId);
  db.prepare("DELETE FROM routines WHERE owner_kind = 'bot' AND owner_id = ?").run(botId);
  for (const group of listGroups()) {
    if (group.memberIds.length < 2) deleteGroup(group.id);
  }
}

export function deleteGroup(id: string): boolean {
  db.prepare("DELETE FROM group_members WHERE group_id = ?").run(id);
  db.prepare("DELETE FROM messages WHERE group_id = ?").run(id);
  db.prepare("DELETE FROM conversations WHERE group_id = ?").run(id);
  db.prepare("DELETE FROM tasks WHERE group_id = ?").run(id);
  db.prepare("DELETE FROM routines WHERE owner_kind = 'group' AND owner_id = ?").run(id);
  const res = db.prepare("DELETE FROM groups WHERE id = ?").run(id);
  return Number(res.changes) > 0;
}
