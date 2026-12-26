import type { ChatEntryProjection, CustomerUpdate } from "@plannearby/api-contract";
import { groupByDay } from "../live/timeline";

export type ChatMessage = { kind: "message"; id: string; at: number; author: { name: string; own: boolean }; entry?: ChatEntryProjection; text?: string };
export type ChatUpdate = { kind: "update"; id: string; at: number; update: CustomerUpdate };
export type ChatBlock = { kind: "run"; author: ChatMessage["author"]; messages: ChatMessage[] } | { kind: "updates"; updates: ChatUpdate[] };

/** A sender is named once per run; a job update, another sender or a new day starts the next one. */
export function chatDays(items: readonly (ChatMessage | ChatUpdate)[], day: (at: number) => string) {
  return groupByDay(items, day).map(({ day, at, items }) => {
    const blocks: ChatBlock[] = [];
    for (const item of items) {
      const last = blocks.at(-1);
      if (item.kind === "update") {
        if (last?.kind === "updates") last.updates.push(item);
        else blocks.push({ kind: "updates", updates: [item] });
      } else if (last?.kind === "run" && last.author.own === item.author.own && last.author.name === item.author.name) last.messages.push(item);
      else blocks.push({ kind: "run", author: item.author, messages: [item] });
    }
    return { day, at, blocks };
  });
}
