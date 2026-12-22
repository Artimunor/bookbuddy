type Counts = { jobs: number; sessions: number };
type WithUnread = { unreadMessages?: Counts };

/** Threads with something unread, job and session alike; mobile lists both kinds in one inbox. */
export function messagesBadge(home: WithUnread | null | undefined): number {
  return home?.unreadMessages ? home.unreadMessages.jobs + home.unreadMessages.sessions : 0;
}

/**
 * The home read with one fewer unread thread, for after a thread's read position was saved. Null when the
 * read carries no count (an older server): there is nothing to correct and the next home read stays the truth.
 */
export function afterThreadRead<H extends WithUnread>(home: H | null | undefined, audience: "session" | "job" | "crew"): H | null {
  const counts = home?.unreadMessages;
  if (!home || !counts) return null;
  const key = audience === "session" ? "sessions" : "jobs";
  if (counts[key] === 0) return null;
  return { ...home, unreadMessages: { ...counts, [key]: counts[key] - 1 } };
}
