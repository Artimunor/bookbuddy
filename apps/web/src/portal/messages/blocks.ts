import type { ChatEntryProjection, CustomerUpdate } from "@plannearby/api-contract";
import { groupByDay } from "../live/timeline";

export type ChatMessage = { kind: "message"; id: string; at: number; author: { name: string; own: boolean }; entry?: ChatEntryProjection; text?: string };
export type ChatUpdate = { kind: "update"; id: string; at: number; update: CustomerUpdate };
export type ChatBlock = { kind: "message"; message: ChatMessage; first: boolean; last: boolean } | { kind: "updates"; updates: ChatUpdate[] };

/**
 * A sender is named once per run; a job update, another sender or a new day starts the next one. A run is only marked on its
 * messages, not wrapped around them: older messages can join it later, and a changed wrapper would remount the ones on screen.
 */
export function chatDays(items: readonly (ChatMessage | ChatUpdate)[], day: (at: number) => string) {
  return groupByDay(items, day).map(({ day, at, items }) => {
    const blocks: ChatBlock[] = [];
    for (const item of items) {
      const previous = blocks.at(-1);
      if (item.kind === "update") {
        if (previous?.kind === "updates") previous.updates.push(item);
        else blocks.push({ kind: "updates", updates: [item] });
        continue;
      }
      const joins = previous?.kind === "message" && previous.message.author.own === item.author.own && previous.message.author.name === item.author.name;
      if (joins) previous.last = false;
      blocks.push({ kind: "message", message: item, first: !joins, last: true });
    }
    return { day, at, blocks };
  });
}
