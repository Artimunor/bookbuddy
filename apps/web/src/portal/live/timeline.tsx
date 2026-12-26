import { TwoClock } from "../../ui";
import { useTimes } from "../now/common";
import type { Times } from "../time";

/** Items already in time order, split at each change of day on the site's clock. */
export function groupByDay<Item extends { at: number }>(items: readonly Item[], day: (at: number) => string) {
  const groups: { day: string; at: number; items: Item[] }[] = [];
  for (const item of items) {
    const label = day(item.at);
    const last = groups.at(-1);
    if (last?.day === label) last.items.push(item);
    else groups.push({ day: label, at: item.at, items: [item] });
  }
  return groups;
}

export const siteDay = (times: Times, zone: string | null) => (at: number) => times.clock(at, zone, { show: "date" }).main.value;

/** Names the zone once when the reader's clock differs, so the times under the day can stay short. */
export function dayLabel(times: Times, at: number, zone: string | null) {
  const site = times.clock(at, zone, { show: "time" }).main;
  const reader = times.clock(at, null, { show: "time" }).main;
  const day = siteDay(times, zone)(at);
  return site.value === reader.value ? day : `${day} · ${site.zoneLabel}`;
}

/** For use under a `dayLabel`. The reader's own clock keeps its label, or it could be taken for the site's. */
export function TimeOfDay({ at, zone }: { at: number; zone: string | null }) {
  const { main, own } = useTimes().clock(at, zone, { show: "time" });
  return <TwoClock main={{ ...main, zoneLabel: "" }} own={own} />;
}
