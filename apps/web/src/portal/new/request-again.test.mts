import { expect, test } from "bun:test";
import { manageActions, type WholeJob } from "../jobs/hub";
import { requestAgainFrom } from "./request-again";

const job = {
  jobId: "job-1", state: "open", journey: { step: "booked", cancelled: false, complete: false },
  place: { placeId: "place-1", alias: "Home" }, providerName: "Acme", siteZone: "Europe/Madrid", nextVisit: null,
  requestText: { text: "Leaking tap", language: null },
} as unknown as WholeJob;

test("the new-request page reads what the job hub sends, also after history state is serialised", () => {
  const sent = manageActions(job).requestAgain;
  expect(requestAgainFrom(sent)).toEqual({ text: "Leaking tap", placeId: "place-1", language: null });
  expect(requestAgainFrom(JSON.parse(JSON.stringify(sent)))).toEqual({ text: "Leaking tap", placeId: "place-1", language: null });
});

test("request again keeps the language the request was written in", () => {
  const written = { ...job, requestText: { text: "Grifo roto", language: "es" } } as unknown as WholeJob;
  expect(requestAgainFrom(JSON.parse(JSON.stringify(manageActions(written).requestAgain)))).toEqual({ text: "Grifo roto", placeId: "place-1", language: "es" });
  // A tag this client cannot read must not reach the form.
  expect(requestAgainFrom({ requestAgain: { text: "Grifo roto", language: "not a tag!" } })?.language).toBeNull();
});

test("a malformed or empty state starts no request", () => {
  expect(requestAgainFrom(null)).toBeNull();
  expect(requestAgainFrom({ requestAgain: { text: "  " } })).toBeNull();
  expect(requestAgainFrom({ requestAgain: { text: "Leaking tap", placeId: 7 } })).toEqual({ text: "Leaking tap", placeId: null, language: null });
});
