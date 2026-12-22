import type { UnreadMessages } from "@plannearby/api-contract";
import { useMemo, useSyncExternalStore } from "react";
import { useSession } from "./index";

export type UnreadCounts = { notices: number; messages: number };

// One slot, keyed by session and context: counts of another account or role are never shown, and
// nothing outlives the sign-in that produced them. Web hides session threads, so only job threads count.
let slot: { key: string; counts: UnreadCounts } | null = null;
const listeners = new Set<() => void>();

function write(key: string, counts: UnreadCounts) {
  slot = { key, counts };
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function useUnreadKey() {
  const { bootstrap, activeContext } = useSession();
  return bootstrap ? `${bootstrap.sessionId}:${activeContext?.contextId ?? ""}` : null;
}

/** Null until Now or Bookings has loaded in this session and context. */
export function useUnread(): UnreadCounts | null {
  const key = useUnreadKey();
  const current = useSyncExternalStore(subscribe, () => slot, () => null);
  return key !== null && current?.key === key ? current.counts : null;
}

export function useUnreadFeed() {
  const key = useUnreadKey();
  return useMemo(() => ({
    seed(read: { unreadCount: number; unreadMessages?: UnreadMessages }) {
      if (key === null) return;
      write(key, { notices: read.unreadCount, messages: read.unreadMessages?.jobs ?? (slot?.key === key ? slot.counts.messages : 0) });
    },
    markAllRead() {
      if (key !== null) write(key, { notices: 0, messages: 0 });
    },
    // The thread was unread when it was opened, so it leaves the count by exactly one.
    threadRead() {
      if (slot?.key !== key || slot.counts.messages === 0) return;
      write(slot.key, { ...slot.counts, messages: slot.counts.messages - 1 });
    },
  }), [key]);
}
