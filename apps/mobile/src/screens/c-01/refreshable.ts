import { useRef } from "react";
import { useSession } from "../../session";
import { holdRead, type Held } from "../../ui/controls/hold-read";

/** Wrap a screen's primary read; `scope` names anything besides account and context that selects its data. */
export function useRefreshable<R extends { status: string; data: unknown }>(read: R, scope = ""): R {
  const { session } = useSession();
  const held = useRef<Held>(null);
  const result = holdRead(held.current, read, `${session?.sessionId}:${session?.activeContext?.contextId}:${scope}`);
  held.current = result.held;
  return result.view;
}
