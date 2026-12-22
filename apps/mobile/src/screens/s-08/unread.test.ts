import { expect, test } from "bun:test";
import { afterThreadRead, messagesBadge } from "./unread";

test("the badge totals job and session threads and is empty without a count", () => {
  expect(messagesBadge({ unreadMessages: { jobs: 2, sessions: 1 } })).toBe(3);
  expect(messagesBadge({})).toBe(0);
  expect(messagesBadge(null)).toBe(0);
});

test("reading a session thread lowers only the session count, and never below zero", () => {
  const home = { unreadCount: 4, unreadMessages: { jobs: 2, sessions: 1 } };
  expect(afterThreadRead(home, "session")).toEqual({ unreadCount: 4, unreadMessages: { jobs: 2, sessions: 0 } });
  expect(afterThreadRead(home, "crew")?.unreadMessages).toEqual({ jobs: 1, sessions: 1 });
  expect(afterThreadRead({ unreadMessages: { jobs: 0, sessions: 0 } }, "job")).toBeNull();
});

test("a home read from a server without counts is left alone", () => {
  expect(afterThreadRead({ unreadCount: 1 }, "job")).toBeNull();
  expect(afterThreadRead(null, "job")).toBeNull();
});
