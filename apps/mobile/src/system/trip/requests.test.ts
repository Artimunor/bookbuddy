import { expect, test } from "bun:test";
import type { DepartRequest } from "./controller";
import { createTripRequests } from "./requests";

const request = { params: { id: "assignment" }, body: { operationId: "operation",
  payload: { id: "departure", band: { startsAt: 1_000, endsAt: 2_000 }, expectedAudience: "crew_only" } } } as DepartRequest;
const meta = { requestId: "request", serverTime: 1_000 };
const refusal = (code: string, status: number) => async () => Response.json({ ok: false, error: { code }, meta }, { status });

async function depart(fetch: (url: string, init: RequestInit) => Promise<Response>, signal = new AbortController().signal) {
  return (await createTripRequests({ baseUrl: "https://app.example.test/api/v1", getSession: () => "bearer", getLocale: () => "en", fetch }).depart(request, signal)).state;
}

test("only the server's own verdict settles a departure; anything that leaves it open is unanswered", async () => {
  expect(await depart(async () => Response.json({ ok: true, data: { ...request.body.payload, expectedAudience: undefined, audience: "crew_only", at: 1_500, foremanName: "Mateo" }, meta }))).toBe("recorded");
  expect(await depart(refusal("CONFLICT", 409))).toBe("refused");
  expect(await depart(refusal("UNAUTHENTICATED", 401))).toBe("refused");
  expect(await depart(refusal("RATE_LIMITED", 429))).toBe("unanswered");
  expect(await depart(async () => new Response("bad gateway", { status: 502 }))).toBe("unanswered");
  const limit = new AbortController();
  const hanging = depart((_url, { signal }) => new Promise((_resolve, reject) => { signal!.addEventListener("abort", () => reject(new Error("aborted"))); }), limit.signal);
  setTimeout(() => limit.abort(), 1);
  expect(await hanging).toBe("unanswered");
});
