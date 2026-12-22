import { expect, test } from "bun:test";
import { holdRead } from "./hold-read";

const ready = { status: "ready", data: { n: 1 }, lastConfirmedAt: 5 };
const loading = { status: "loading", data: null, lastConfirmedAt: null };

test("a refresh keeps the confirmed data under a ready status", () => {
  const first = holdRead(null, ready, "a");
  const during = holdRead(first.held, loading, "a");
  expect(during.view.status).toBe("ready");
  expect(during.view.data).toEqual({ n: 1 });
});

test("another scope, such as a different account or segment, never sees held data", () => {
  const first = holdRead(null, ready, "account-1:past");
  const other = holdRead(first.held, loading, "account-2:past");
  expect(other.view).toBe(loading);
  expect(holdRead(first.held, loading, "account-1:active").view).toBe(loading);
});

test("a failed read drops held data so a retry starts from the loading state", () => {
  const first = holdRead(null, ready, "a");
  const failed = holdRead(first.held, { status: "error", data: null }, "a");
  expect(failed.held).toBeNull();
  expect(holdRead(failed.held, loading, "a").view).toBe(loading);
});

test("an offline read passes through and keeps the held data for the way back", () => {
  const first = holdRead(null, ready, "a");
  const offline = { status: "offline", data: null };
  const result = holdRead(first.held, offline, "a");
  expect(result.view).toBe(offline);
  expect(holdRead(result.held, loading, "a").view.data).toEqual({ n: 1 });
});
