import { EventEmitter } from "node:events";
import type { BusEvent } from "./types.ts";

class Bus extends EventEmitter {
  emitEvent(event: BusEvent): void {
    this.emit("event", event);
  }

  subscribe(handler: (event: BusEvent) => void): () => void {
    this.on("event", handler);
    return () => this.off("event", handler);
  }
}

export const bus = new Bus();
