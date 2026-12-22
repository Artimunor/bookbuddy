import { getHomeRoute } from "@plannearby/api-contract";
import { useRemote } from "../../api";
import { useRefreshable } from "../c-01/refreshable";
import { messagesBadge } from "./unread";

/**
 * Watches the home read the Now tab already makes; `loadOnMount: false` means the tab bar never adds a request.
 * The count is therefore whatever that read (or a thread-read reseed) last confirmed, and 0 before it first loads
 * or while offline, since the offline cache does not keep it.
 */
export function useMessagesBadge(): number {
  const home = useRefreshable(useRemote(getHomeRoute, { query: {} }, { cache: { kind: "home" }, loadOnMount: false }));
  return home.status === "ready" ? messagesBadge(home.data) : 0;
}
