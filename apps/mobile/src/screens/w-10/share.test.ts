import { expect, test } from "bun:test";
import { VISIT_TRIP_LEAD_MS } from "@plannearby/domain";
import { nextTripEdge, tripOffer } from "./share";

const booked = { startsAt: 10 * 3_600_000, endsAt: 11 * 3_600_000 };
const opens = booked.startsAt - VISIT_TRIP_LEAD_MS;
const closes = booked.endsAt + 3 * 3_600_000;

test("the switch appears, and sharing starts, only from the moment the trip opens", () => {
  expect(tripOffer(booked, opens - 1, true, false)).toEqual({ shareable: false, starts: false });
  expect(tripOffer(booked, opens, true, false)).toEqual({ shareable: true, starts: true });
  expect(tripOffer(booked, closes, true, false)).toEqual({ shareable: false, starts: false });
});

test("sharing starts only when the switch is on and nothing is shared yet", () => {
  expect(tripOffer(booked, opens, false, false).starts).toBe(false);
  expect(tripOffer(booked, opens, null, false).starts).toBe(false);
  expect(tripOffer(booked, opens, true, true).starts).toBe(false);
});

test("the sheet is told when its offer changes by itself", () => {
  expect(nextTripEdge(booked, opens - 5)).toBe(opens);
  expect(nextTripEdge(booked, opens)).toBe(closes);
  expect(nextTripEdge(booked, closes)).toBeNull();
});
