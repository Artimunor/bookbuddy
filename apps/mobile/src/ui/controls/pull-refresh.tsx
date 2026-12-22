import { useMemo, useRef, useState, type ReactElement } from "react";
import { RefreshControl } from "react-native";
import { useBeaconTheme } from "../theme";
import { singleFlight } from "./refresh-flight";

/**
 * The spinner for a screen's own scroller. `onRefresh` must repeat only reads the screen already
 * has enabled; it is never called on focus or on a timer.
 */
export function usePullRefresh(onRefresh?: () => Promise<unknown>): ReactElement | undefined {
  const { color } = useBeaconTheme();
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(onRefresh);
  latest.current = onRefresh;
  const pull = useMemo(() => singleFlight(() => latest.current?.() ?? Promise.resolve(), setRefreshing), []);
  if (!onRefresh) return undefined;
  return <RefreshControl refreshing={refreshing} onRefresh={pull} tintColor={color.brandInk} colors={[color.brandInk]} progressBackgroundColor={color.surface} />;
}
