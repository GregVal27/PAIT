import { bus } from "./bus.ts";
import type { ActivityStatus, BotActivity } from "./types.ts";

export type ActivityKind = ActivityStatus;

type ActiveRun = {
  cancel: () => Promise<void>;
  generation: number;
};

const status = new Map<string, ActivityKind>();
const detail = new Map<string, string>();
const active = new Map<string, ActiveRun>();
const generation = new Map<string, number>();

function emit(botId: string): void {
  bus.emitEvent({
    type: "activity",
    activity: snapshot(botId),
  });
}

export function snapshot(botId: string): BotActivity {
  return {
    botId,
    status: status.get(botId) ?? "ready",
    detail: detail.get(botId),
  };
}

export function listActivity(): BotActivity[] {
  const ids = new Set([...status.keys(), ...active.keys()]);
  return [...ids].map(snapshot);
}

export function setActivity(botId: string, next: ActivityKind, note?: string): void {
  const prev = status.get(botId) ?? "ready";
  const prevNote = detail.get(botId);
  const nextNote = note?.trim() ? note.trim() : undefined;
  if (prev === next && prevNote === nextNote) return;
  status.set(botId, next);
  if (nextNote) detail.set(botId, nextNote);
  else detail.delete(botId);
  emit(botId);
}

export function bumpGeneration(botId: string): number {
  const n = (generation.get(botId) ?? 0) + 1;
  generation.set(botId, n);
  return n;
}

export function currentGeneration(botId: string): number {
  return generation.get(botId) ?? 0;
}

export function attachRun(botId: string, cancel: () => Promise<void>): number {
  const gen = currentGeneration(botId);
  active.set(botId, { cancel, generation: gen });
  return gen;
}

export function detachRun(botId: string, gen: number): void {
  const cur = active.get(botId);
  if (cur && cur.generation === gen) active.delete(botId);
}

export function isCancelled(botId: string, gen: number): boolean {
  return currentGeneration(botId) !== gen;
}

export function hasActiveRun(botId: string): boolean {
  return active.has(botId);
}

export async function stopBot(botId: string): Promise<boolean> {
  bumpGeneration(botId);
  const cur = active.get(botId);
  active.delete(botId);
  setActivity(botId, "stopped");
  if (!cur) return false;
  try {
    await cur.cancel();
  } catch {
    /* ignore */
  }
  return true;
}
