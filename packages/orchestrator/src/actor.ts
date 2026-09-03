import { AsyncLocalStorage } from "node:async_hooks";

export type ActorSource = "dashboard" | "telegram" | "system";

export type Actor = {
  userId: string;
  source: ActorSource;
  host?: string;
};

export const actorStore = new AsyncLocalStorage<Actor>();

export function currentActor(): Actor | undefined {
  return actorStore.getStore();
}

export function runAs<T>(actor: Actor, fn: () => T): T {
  return actorStore.run(actor, fn);
}
