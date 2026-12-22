import { expect, test } from "bun:test";
import { foldLine, utcStamp, visitCalendar, type CalendarVisit } from "./calendar";

const visit: CalendarVisit = {
  visitId: "visit-1042", startsAt: Date.UTC(2027, 0, 5, 8, 30), endsAt: Date.UTC(2027, 0, 5, 12, 0),
  summary: "Plumbing · Acme", location: "Home", description: "BB-1042",
};
const stamp = Date.UTC(2026, 11, 22, 23, 5, 9, 412);
const unfold = (text: string) => text.replace(/\r\n /g, "");
const octets = (line: string) => new TextEncoder().encode(line).length;

test("times are UTC with no offset or milliseconds", () => {
  const text = visitCalendar(visit, stamp);
  expect(text).toContain("\r\nDTSTART:20270105T083000Z\r\n");
  expect(text).toContain("\r\nDTEND:20270105T120000Z\r\n");
  expect(text).toContain("\r\nDTSTAMP:20261222T230509Z\r\n");
  expect(utcStamp(0)).toBe("19700101T000000Z");
});

test("every line ends in CRLF and none ends in a bare LF", () => {
  const text = visitCalendar(visit, stamp);
  expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
  expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  expect(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
});

test("text values escape separators, backslashes and line breaks", () => {
  const text = unfold(visitCalendar({ ...visit, summary: "Pipes; joints, taps\\valves", description: "first\r\nsecond\nthird\u0007" }, stamp));
  expect(text).toContain("SUMMARY:Pipes\\; joints\\, taps\\\\valves\r\n");
  expect(text).toContain("DESCRIPTION:first\\nsecond\\nthird\r\n");
});

test("a visit cannot inject a calendar property through its text", () => {
  const text = visitCalendar({ ...visit, location: "Home\r\nATTENDEE:mailto:evil@example.com" }, stamp);
  expect(text.split("\r\n")).not.toContain("ATTENDEE:mailto:evil@example.com");
});

test("long lines fold at 75 octets without splitting a multi-byte character", () => {
  const summary = "Fuite d’eau à réparer ".repeat(8) + "水漏れ修理".repeat(12);
  const text = visitCalendar({ ...visit, summary }, stamp);
  const lines = text.split("\r\n").slice(0, -1);
  expect(lines.every((line) => octets(line) <= 75)).toBe(true);
  expect(lines.some((line) => line.startsWith(" "))).toBe(true);
  expect(unfold(text)).toContain(`SUMMARY:${summary}\r\n`);
  const folded = foldLine("X".repeat(200)).split("\r\n");
  expect(folded.map(octets)).toEqual([75, 75, 52]);
  expect(folded.slice(1).every((line) => line.startsWith(" "))).toBe(true);
});

test("the UID depends only on the visit so a download after a revision replaces the event", () => {
  const first = visitCalendar(visit, stamp);
  const revised = visitCalendar({ ...visit, startsAt: visit.startsAt + 3_600_000, endsAt: visit.endsAt + 3_600_000 }, stamp + 86_400_000);
  const uid = (text: string) => text.match(/^UID:(.*)$/m)?.[1];
  expect(uid(first)).toBe("visit-1042@plannearby.com");
  expect(uid(revised)).toBe(uid(first));
  expect(uid(visitCalendar({ ...visit, visitId: "visit-2000" }, stamp))).not.toBe(uid(first));
});
