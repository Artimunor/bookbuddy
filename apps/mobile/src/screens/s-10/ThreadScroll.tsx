import { useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { ScrollView, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Button } from "../../ui/controls";
import { controlMetrics } from "../../ui/controls/shared";
import { useBeaconTheme } from "../../ui/theme";
import { decideContentChange, mergeChange, noChange, readerAt, startReader, type FeedChange, type Reader } from "./follow";

export type FeedEdges = { first: string | null; last: string | null; ownLast: boolean };

/**
 * The shared Screen scroller always starts at the top, so the thread owns its own: it opens at the newest message,
 * keeps the reader's place when history is inserted above, and offers a way down instead of jumping when a message
 * arrives while the reader is further up. Mount it once per thread.
 */
export function ThreadScroll({ edges, docked, newLabel, children }: { edges: FeedEdges; docked: boolean; newLabel: string; children: ReactNode }) {
  const { field, space } = useBeaconTheme();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const reader = useRef<Reader>(startReader);
  const viewport = useRef(0);
  const content = useRef(0);
  const seen = useRef<Pick<FeedEdges, "first" | "last">>({ first: null, last: null });
  const change = useRef<FeedChange | null>(null);
  const unreadNow = useRef(false);
  const [unread, setUnread] = useState(false);
  const showUnread = (value: boolean) => { unreadNow.current = value; setUnread(value); };

  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = { first: edges.first, last: edges.last };
    if (edges.last === null) { reader.current = startReader; change.current = null; if (unreadNow.current) showUnread(false); return; }
    change.current = mergeChange(change.current, { initial: before.last === null, head: before.first !== edges.first, tail: before.last !== edges.last, ownTail: edges.ownLast });
  }, [edges.first, edges.last, edges.ownLast]);

  const toEnd = (animated: boolean) => {
    scroller.current?.scrollToEnd({ animated });
    reader.current = { following: true, offset: Math.max(0, content.current - viewport.current) };
  };
  const onContentSizeChange = (_width: number, height: number) => {
    const before = content.current; content.current = height;
    const decision = decideContentChange(change.current ?? noChange, reader.current, { before, after: height, viewport: viewport.current }, unreadNow.current);
    change.current = null;
    if (decision.scroll === "end") toEnd(false);
    else if (decision.scroll) {
      scroller.current?.scrollTo({ y: decision.scroll.y, animated: false });
      reader.current = readerAt({ offset: decision.scroll.y, viewport: viewport.current, content: height });
    }
    if (decision.unread !== unreadNow.current) showUnread(decision.unread);
  };
  const onScroll = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    content.current = nativeEvent.contentSize.height;
    reader.current = readerAt({ offset: nativeEvent.contentOffset.y, viewport: nativeEvent.layoutMeasurement.height, content: nativeEvent.contentSize.height });
    if (reader.current.following && unreadNow.current) showUnread(false);
  };
  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    const resized = viewport.current !== nativeEvent.layout.height;
    viewport.current = nativeEvent.layout.height;
    // The keyboard shrinks the viewport from below; a follower would otherwise lose the newest rows behind the composer.
    if (resized && reader.current.following) toEnd(false);
  };

  return <View style={{ flex: 1 }}>
    <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={16}
      onContentSizeChange={onContentSizeChange} onScroll={onScroll} onLayout={onLayout}
      contentContainerStyle={{ paddingHorizontal: space.contentInset, paddingTop: space.grid[2], paddingBottom: docked ? space.grid[8] : space.grid[6], gap: controlMetrics(field).controlGap }}>
      {children}
    </ScrollView>
    {unread && <View pointerEvents="box-none" style={{ position: "absolute", left: 0, right: 0, bottom: space.grid[3], alignItems: "center" }}>
      <Button variant="neutral" label={newLabel} onPress={() => { toEnd(true); showUnread(false); }} />
    </View>}
  </View>;
}
