import { getSettings } from "./settings.ts";
import { listRoutines, updateRoutine, type Routine } from "./routines.ts";
import { addMessage } from "./messages.ts";
import { bus } from "./bus.ts";

let lastTick = Date.now();
let missed = 0;

function minutesNow(d = new Date()): number {
  return d.getHours() * 60 + d.getMinutes();
}

function inQuiet(start: number | null, end: number | null, now = minutesNow()): boolean {
  const s = getSettings();
  const qs = start ?? parseHm(s.quietHoursStart);
  const qe = end ?? parseHm(s.quietHoursEnd);
  if (qs == null || qe == null) return false;
  if (qs === qe) return false;
  if (qs < qe) return now >= qs && now < qe;
  return now >= qs || now < qe;
}

function parseHm(raw: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function isQuietNow(routine?: Routine): boolean {
  return inQuiet(routine?.quietStart ?? null, routine?.quietEnd ?? null);
}

export function noteSchedulerTick(): { slept: boolean; missed: number } {
  const now = Date.now();
  const gap = now - lastTick;
  lastTick = now;
  if (gap > 10 * 60_000) {
    missed += 1;
    return { slept: true, missed };
  }
  return { slept: false, missed };
}

export function takeMissed(): number {
  const n = missed;
  missed = 0;
  return n;
}

export function announceSleepCatchup(count: number): void {
  if (count <= 0) return;
  addMessage({
    botId: listRoutines().find((r) => r.enabled)?.ownerKind === "bot"
      ? listRoutines().find((r) => r.enabled && r.ownerKind === "bot")?.ownerId || "system"
      : listRoutines().find((r) => r.ownerKind === "bot")?.ownerId || "system",
    role: "event",
    content: `Хост спал. Пропущено сценариев: ${count}. Их можно запустить пачкой.`,
    meta: { kind: "catchup", missed: count },
  });
}

export function skipDueForSleep(routines: Routine[]): void {
  const now = Date.now();
  for (const routine of routines) {
    updateRoutine(routine.id, {
      nextRunAt: now + routine.intervalMinutes * 60_000,
    });
    bus.emitEvent({ type: "routines", ownerKind: routine.ownerKind, ownerId: routine.ownerId });
  }
}

export function eventRoutines(eventType: "mail" | "mcp"): Routine[] {
  return listRoutines().filter(
    (r) => r.enabled && r.triggerKind === "event" && r.eventType === eventType && !isQuietNow(r),
  );
}
