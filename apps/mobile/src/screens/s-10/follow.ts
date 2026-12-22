// A chat reader is "following" while the newest message is in view. Anything the feed does
// while they are following keeps them at the newest; anything it does while they are reading
// further up must leave their place alone.

/** Distance from the end that still counts as being at the newest message (sub-row jitter, rubber-banding). */
const bottomThreshold = 48;

export type ScrollMetrics = { offset: number; viewport: number; content: number };
export type Reader = { following: boolean; offset: number };
export const startReader: Reader = { following: true, offset: 0 };

export function readerAt(metrics: ScrollMetrics): Reader {
  // A feed shorter than the viewport yields a negative distance, so it is always followed.
  return { following: metrics.content - (metrics.offset + metrics.viewport) <= bottomThreshold, offset: metrics.offset };
}

/** What changed in the feed since the last content-size event. `ownTail` is true when the newest item is the viewer's own. */
export type FeedChange = { initial: boolean; head: boolean; tail: boolean; ownTail: boolean };
export const noChange: FeedChange = { initial: false, head: false, tail: false, ownTail: false };

export function mergeChange(earlier: FeedChange | null, later: FeedChange): FeedChange {
  return earlier
    ? { initial: earlier.initial || later.initial, head: earlier.head || later.head, tail: earlier.tail || later.tail, ownTail: later.ownTail }
    : later;
}

export type Decision = { scroll: "end" | { y: number } | null; unread: boolean };

export function decideContentChange(change: FeedChange, reader: Reader, size: { before: number; after: number; viewport: number }, unread: boolean): Decision {
  if (change.initial) return { scroll: "end", unread: false };
  if (change.tail) {
    // Sending, or already being at the newest, never leaves the reader behind.
    return reader.following || change.ownTail ? { scroll: "end", unread: false } : { scroll: null, unread: true };
  }
  if (change.head) {
    // Older history was inserted above: keep the same message under the reader's eye.
    const furthest = Math.max(0, size.after - size.viewport);
    return { scroll: { y: Math.min(furthest, Math.max(0, reader.offset + size.after - size.before)) }, unread };
  }
  // Images, translations and the keyboard resize rows: only a follower is carried along.
  return reader.following ? { scroll: "end", unread: false } : { scroll: null, unread };
}
