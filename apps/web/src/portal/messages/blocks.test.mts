import { expect, test } from "bun:test";
import { chatDays, type ChatMessage, type ChatUpdate } from "./blocks";

const message = (id: string, at: number, name: string, own = false): ChatMessage => ({ kind: "message", id, at, author: { name, own }, text: id });
const update = (id: string, at: number): ChatUpdate => ({ kind: "update", id, at, update: { kind: "working", id, recordedAt: at, sharedByName: "Mateo" } as unknown as ChatUpdate["update"] });

const shape = (items: Parameters<typeof chatDays>[0]) => chatDays(items, at => at < 10 ? "Mon" : "Tue").map(({ day, blocks }) => [day, blocks.map(block =>
  block.kind === "updates" ? block.updates.map(({ id }) => id).join("+") : `${block.first ? "[" : ""}${block.message.id}${block.last ? "]" : ""}`)]);

test("a sender is named again after a job update, another sender with the same name, or a new day", () => {
  expect(shape([
    message("a", 1, "Sam"), message("b", 2, "Sam"), update("u1", 3), update("u2", 4), message("c", 5, "Sam"),
    message("d", 6, "Sam", true), message("e", 11, "Sam", true),
  ])).toEqual([["Mon", ["[a", "b]", "u1+u2", "[c]", "[d]"]], ["Tue", ["[e]"]]]);
});

test("older messages from the same sender join the run without wrapping or replacing the messages already shown", () => {
  const shown = [message("c", 3, "Sam"), message("d", 4, "Sam")];
  expect(shape(shown)).toEqual([["Mon", ["[c", "d]"]]]);
  expect(shape([message("a", 1, "Sam"), message("b", 2, "Sam"), ...shown])).toEqual([["Mon", ["[a", "b", "c", "d]"]]]);
});
