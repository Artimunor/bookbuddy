export type Day<Item> = { key: string; label: string; items: Item[] };

/** Splits a newest-first list by the reader's own calendar day. */
export function byDay<Item extends { createdAt: number }>(items: readonly Item[], locale: string, timeZone: string | undefined, now: number): Day<Item>[] {
  const key = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone });
  const tag = /^en(?:-|$)/i.test(locale) ? "en-GB" : locale;
  const today = key.format(now);
  // A calendar day can last 23 or 25 hours, so yesterday is counted in dates.
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  const relative = new Intl.RelativeTimeFormat(tag, { numeric: "auto" });
  const label = (day: string, at: number) => {
    const text = day === today ? relative.format(0, "day") : day === yesterday ? relative.format(-1, "day")
      : new Intl.DateTimeFormat(tag, { weekday: "long", day: "numeric", month: "long", timeZone, ...(day.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }) }).format(at);
    return text.charAt(0).toLocaleUpperCase(tag) + text.slice(1);
  };
  const days: Day<Item>[] = [];
  for (const item of items) {
    const day = key.format(item.createdAt);
    const last = days.at(-1);
    if (last?.key === day) last.items.push(item);
    else days.push({ key: day, label: label(day, item.createdAt), items: [item] });
  }
  return days;
}
