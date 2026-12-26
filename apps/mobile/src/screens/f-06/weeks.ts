import { addDays, siteDate } from "../../ui/controls/calendar";

type Window = { startsAt: number };

/** The Monday that opens the week of a date, which is how the server cuts its weeks. */
export function weekStart(date: string): string {
  return addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
}

const upcoming = (windows: readonly Window[], now: number) =>
  windows.filter(({ startsAt }) => startsAt > now).sort((a, b) => a.startsAt - b.startsAt);

/**
 * The week to open the schedule on: that of the earliest unsent window still to come. Undefined leaves the choice of the
 * current week to the server. The site's zone is unknown before the first answer, so `zone` is a guess; `missingWeek`
 * finds what a wrong guess left out.
 */
export function openingWeek(windows: readonly Window[], now: number, zone: string): string | undefined {
  const first = upcoming(windows, now)[0];
  const week = first && weekStart(siteDate(first.startsAt, zone));
  return week === weekStart(siteDate(now, zone)) ? undefined : week;
}

/**
 * The next week to read for an unsent window still to come, or null when nothing is left to ask for. A week in `read`
 * has been answered, so a day it lacked is not asked for again. `earliest` marks the week the screen should show.
 */
export function missingWeek(windows: readonly Window[], { now, zone, days, read }: {
  now: number; zone: string; days: { has: (date: string) => boolean }; read: { has: (week: string) => boolean };
}): { week: string; earliest: boolean } | null {
  for (const [index, { startsAt }] of upcoming(windows, now).entries()) {
    const date = siteDate(startsAt, zone), week = weekStart(date);
    if (!days.has(date) && !read.has(week)) return { week, earliest: index === 0 };
  }
  return null;
}
