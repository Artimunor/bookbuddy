import { mock } from "bun:test";
import type { Bindings } from "../src/bindings";

// Bun has no Workers runtime module. Whatever needs it is imported after this call, so every file shares one replacement.
export function replaceWorkersModule() {
  mock.module("cloudflare:workers", () => ({
    DurableObject: class {
      constructor(protected readonly ctx: DurableObjectState, protected readonly env: Bindings) {}
    },
  }));
}
