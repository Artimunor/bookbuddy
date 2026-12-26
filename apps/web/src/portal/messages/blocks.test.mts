import { expect, test } from "bun:test";
import { chatDays, type ChatMessage, type ChatUpdate } from "./blocks";

const message = (id: string, at: number, name: string, own = false): ChatMessage => ({ kind: "message", id, at, author: { name, own }, text: id });
const update = (id: string, at: number): ChatUpdate => ({ kind: "update", id, at, update: { kind: "working", id, recordedAt: at, sharedByName: "Mateo" } as unknown as ChatUpdate["update"] });

test("a sender is named again after a job update, another sender with the same name, or a new day", () => {
  const days = chatDays([
    message("a", 1, "Sam"), message("b", 2, "Sam"), update("u1", 3), update("u2", 4), message("c", 5, "Sam"),
    message("d", 6, "Sam", true), message("e", 11, "Sam", true),
  ], at => at < 10 ? "Mon" : "Tue");
  expect(days.map(({ day, blocks }) => [day, blocks.map(block => block.kind === "run" ? block.messages.map(({ id }) => id) : block.updates.map(({ id }) => id))])).toEqual([
    ["Mon", [["a", "b"], ["u1", "u2"], ["c"], ["d"]]], ["Tue", [["e"]]],
  ]);
});
