import { expect, test } from "bun:test";
import { decideContentChange, mergeChange, noChange, readerAt, startReader, type FeedChange } from "./follow";

const size = { before: 1000, after: 1200, viewport: 600 };
const change = (patch: Partial<FeedChange>): FeedChange => ({ ...noChange, ...patch });
const scrolledUp = { following: false, offset: 100 };

test("a feed shorter than the viewport, or within the bottom margin, is followed", () => {
  expect(readerAt({ offset: 0, viewport: 600, content: 200 }).following).toBe(true);
  expect(readerAt({ offset: 0, viewport: 600, content: 0 }).following).toBe(true);
  expect(readerAt({ offset: 360, viewport: 600, content: 1000 }).following).toBe(true);
  expect(readerAt({ offset: 300, viewport: 600, content: 1000 }).following).toBe(false);
});

test("a thread opens at its newest message", () => {
  expect(decideContentChange(change({ initial: true, head: true, tail: true }), startReader, size, false)).toEqual({ scroll: "end", unread: false });
});

test("a message arriving while the reader is further up leaves them in place and offers the way down", () => {
  expect(decideContentChange(change({ tail: true }), scrolledUp, size, false)).toEqual({ scroll: null, unread: true });
  // Later row growth (photo thumbnails) neither moves them nor forgets the pending notice.
  expect(decideContentChange(noChange, scrolledUp, { ...size, before: 1200, after: 1300 }, true)).toEqual({ scroll: null, unread: true });
});

test("a follower stays at the newest, and so does a reader who sends while scrolled up", () => {
  expect(decideContentChange(change({ tail: true }), startReader, size, false)).toEqual({ scroll: "end", unread: false });
  expect(decideContentChange(change({ tail: true, ownTail: true }), scrolledUp, size, true)).toEqual({ scroll: "end", unread: false });
});

test("a follower is carried along when rows grow or the keyboard resizes the viewport", () => {
  expect(decideContentChange(noChange, startReader, size, false)).toEqual({ scroll: "end", unread: false });
});

test("loading history above keeps the same message under the reader", () => {
  expect(decideContentChange(change({ head: true }), { following: false, offset: 0 }, size, false)).toEqual({ scroll: { y: 200 }, unread: false });
  expect(decideContentChange(change({ head: true }), scrolledUp, size, true)).toEqual({ scroll: { y: 300 }, unread: true });
});

test("history inserted into a thread shorter than the screen never scrolls past the content", () => {
  const short = { before: 300, after: 800, viewport: 700 };
  expect(decideContentChange(change({ head: true }), startReader, short, false)).toEqual({ scroll: { y: 100 }, unread: false });
  // A shrinking top row (the load button disappearing) cannot push the offset negative.
  expect(decideContentChange(change({ head: true }), startReader, { before: 700, after: 650, viewport: 700 }, false)).toEqual({ scroll: { y: 0 }, unread: false });
});

test("a new message outranks history inserted in the same pass, and changes accumulate until the next size event", () => {
  expect(decideContentChange(change({ head: true, tail: true }), scrolledUp, size, false)).toEqual({ scroll: null, unread: true });
  const merged = mergeChange(mergeChange(null, change({ tail: true, ownTail: true })), change({ head: true, ownTail: false }));
  expect(merged).toEqual({ initial: false, head: true, tail: true, ownTail: false });
});
