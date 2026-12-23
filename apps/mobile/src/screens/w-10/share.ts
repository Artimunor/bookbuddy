import { visitTripRange, withinVisitTrip } from "@plannearby/domain";

type Booked = { startsAt: number; endsAt: number };

/** What the sheet offers at `now`. The sender must use this very answer, not ask the clock again when the button is tapped. */
export function tripOffer(booked: Booked, now: number, share: boolean | null, sharing: boolean) {
  const shareable = withinVisitTrip(booked, now);
  return { shareable, starts: shareable && share === true && !sharing };
}

/** The next moment at which `tripOffer` changes by itself. */
export function nextTripEdge(booked: Booked, now: number): number | null {
  const { opensAt, closesAt } = visitTripRange(booked);
  return [opensAt, closesAt].find(edge => edge > now) ?? null;
}
