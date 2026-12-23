import { expect, test } from "bun:test";
import { createExpoPush } from "../src/providers/expo-push";
import type { ExpoFetch, ExpoMessage } from "../src/providers/expo-push";

const message = { to: "ExpoPushToken[a]", title: "t", body: "b", data: { url: "https://plannearby.test/l/x" } } as ExpoMessage;

test("sends never ask for redirect: error, which workerd rejects", async () => {
  const inits: RequestInit[] = [];
  const transport: ExpoFetch = async (_url, init) => {
    inits.push(init);
    return Response.json({ data: [{ status: "ok", id: "ticket" }] });
  };
  const push = createExpoPush("token", transport);
  expect(await push.send([message])).toEqual([{ state: "accepted", id: "ticket" }]);
  await push.receipts(["ticket"]);
  expect(inits.map(({ redirect }) => redirect)).toEqual(["manual", "manual"]);
});

test("a redirect answer is an unknown outcome and nothing follows it", async () => {
  let calls = 0;
  const transport: ExpoFetch = async () => {
    calls++;
    return new Response(null, { status: 307, headers: { Location: "https://elsewhere.test/send" } });
  };
  const push = createExpoPush("token", transport);
  expect(await push.send([message])).toEqual([{ state: "unknown" }]);
  expect(await push.receipts(["ticket"])).toEqual([{ state: "unknown" }]);
  expect(calls).toBe(2);
});
