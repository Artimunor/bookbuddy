import type { CompletionProjection, JobDetail } from "@plannearby/api-contract";
import { expect, test } from "bun:test";
import { canTakeBack, takeBackRevision } from "./take-back";

type Foreman = Extract<CompletionProjection, { audience: "foreman" }>;
const completion = (state: string | null) => ({ audience: "foreman", submission: state === null ? null : { state } }) as unknown as Foreman;
const job = (audience: string, view: string, state: string) => ({ audience, job: { view, state, revision: 7 } }) as unknown as JobDetail;

test("only a submitted completion can be taken back", () => {
  expect(canTakeBack(completion("submitted"))).toBe(true);
  for (const state of ["returned", "signed_off", "superseded", null]) expect(canTakeBack(completion(state))).toBe(false);
  expect(canTakeBack(null)).toBe(false);
});

test("the revision to send comes only from the foreman's whole view of an open job", () => {
  expect(takeBackRevision(job("foreman", "whole", "open"))).toBe(7);
  expect(takeBackRevision(job("foreman", "whole", "cancelled"))).toBeNull();
  expect(takeBackRevision(job("foreman", "today", "open"))).toBeNull();
  expect(takeBackRevision(job("customer", "whole", "open"))).toBeNull();
});

test("once a refresh shows the customer signed off, or the job closed, take back is no longer offered", () => {
  const shown = completion("submitted");
  expect(canTakeBack(shown)).toBe(true);
  const refreshed = completion("signed_off");
  expect(canTakeBack(refreshed)).toBe(false);
  expect(takeBackRevision(job("foreman", "whole", "closed"))).toBeNull();
});
