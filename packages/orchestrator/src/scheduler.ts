import { dueRoutines, getRoutine, markRan, listRoutines, type Routine } from "./routines.ts";
import { handleGroupMessage, handleUserMessage } from "./runner.ts";
import { getBot } from "./bots.ts";
import { getGroup } from "./groups.ts";
import { bus } from "./bus.ts";
import { addMessage } from "./messages.ts";
import {
  eventRoutines,
  isQuietNow,
  noteSchedulerTick,
  skipDueForSleep,
  takeMissed,
} from "./triggers.ts";

let timer: ReturnType<typeof setInterval> | undefined;

function promptFor(routine: Routine, extra?: string): string {
  const head = extra ? `${extra}\n` : "";
  return `${head}Сценарий «${routine.name}». Выполни сейчас:\n${routine.instructions}`;
}

async function executeRoutine(routine: Routine, extra?: string): Promise<void> {
  if (isQuietNow(routine)) return;
  if (routine.ownerKind === "bot") {
    if (!getBot(routine.ownerId)) throw new Error("Bot not found");
    await handleUserMessage(routine.ownerId, promptFor(routine, extra));
  } else {
    if (!getGroup(routine.ownerId)) throw new Error("Group not found");
    await handleGroupMessage(routine.ownerId, promptFor(routine, extra));
  }
  if (routine.triggerKind === "interval") markRan(routine.id);
  bus.emitEvent({ type: "routines", ownerKind: routine.ownerKind, ownerId: routine.ownerId });
}

async function tick(): Promise<void> {
  const { slept } = noteSchedulerTick();
  const due = dueRoutines();
  if (slept && due.length) {
    skipDueForSleep(due);
    const n = due.length;
    const first = due[0];
    addMessage({
      botId: first.ownerKind === "bot" ? first.ownerId : getGroup(first.ownerId)?.memberIds[0] || first.ownerId,
      groupId: first.ownerKind === "group" ? first.ownerId : null,
      role: "event",
      content: `Хост спал. Пропущено сценариев: ${n}. Запустите пачкой, если нужно догнать.`,
      meta: { kind: "catchup", missed: n },
    });
    return;
  }
  for (const routine of due) {
    if (isQuietNow(routine)) continue;
    try {
      await executeRoutine(routine);
    } catch (err) {
      console.error("routine failed", routine.id, err);
      markRan(routine.id);
      bus.emitEvent({ type: "routines", ownerKind: routine.ownerKind, ownerId: routine.ownerId });
    }
  }
}

export function startScheduler(): void {
  if (timer) return;
  timer = setInterval(() => {
    void tick();
  }, 20_000);
  void tick();
}

export async function runRoutineNow(id: string): Promise<Routine> {
  const routine = getRoutine(id);
  if (!routine) throw new Error("Routine not found");
  await executeRoutine(routine);
  return getRoutine(id)!;
}

export async function runCatchup(): Promise<number> {
  const n = takeMissed();
  const enabled = listRoutines().filter((r) => r.enabled && r.triggerKind === "interval");
  for (const routine of enabled) {
    try {
      await executeRoutine(routine, "Догон после сна хоста.");
    } catch (err) {
      console.error("catchup failed", routine.id, err);
    }
  }
  return enabled.length || n;
}

export async function wakeEvent(type: "mail" | "mcp"): Promise<number> {
  const items = eventRoutines(type);
  for (const routine of items) {
    try {
      await executeRoutine(routine, `Событие: ${type === "mail" ? "письмо" : "MCP"}.`);
    } catch (err) {
      console.error("event routine failed", routine.id, err);
    }
  }
  return items.length;
}
