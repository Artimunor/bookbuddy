import { afterEach, expect, mock, spyOn, test } from "bun:test";
import type { AuthBindings } from "../src/config";
import { canSendMail, createMailDelivery } from "../src/providers/mail";
import type { MailFetch } from "../src/providers/resend";

const resendEnv: AuthBindings = {
  MAIL_TRANSPORT: "resend",
  MAIL_FROM: "no-reply@mail.plannearby.com",
  RESEND_API_KEY: "re_test_secret_key_do_not_leak",
};

const sampleMessage = {
  to: "person@example.test",
  subject: "Plan Nearby sign-in code",
  text: "Your code is 482910",
  syntheticOtp: "123456",
};

afterEach(() => {
  mock.restore();
});

test("Resend transport sends the expected request shape, headers, idempotency key, and extracts providerRef", async () => {
  let calledUrl: string | undefined;
  let calledInit: RequestInit | undefined;
  const fakeFetch = mock<MailFetch>(async (url, init) => {
    calledUrl = url;
    calledInit = init;
    return new Response(JSON.stringify({ id: "re_msg_123" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  });

  const delivery = createMailDelivery(resendEnv, fakeFetch);
  expect(delivery).not.toBeNull();
  const result = await delivery!.send(sampleMessage, "effect-row-42");

  expect(fakeFetch).toHaveBeenCalledTimes(1);
  expect(calledUrl).toBe("https://api.resend.com/emails");
  expect(calledInit?.method).toBe("POST");
  expect(calledInit?.redirect).toBe("manual");
  expect(calledInit?.signal).toBeInstanceOf(AbortSignal);
  expect(calledInit?.headers).toEqual({
    Authorization: `Bearer ${resendEnv.RESEND_API_KEY}`,
    "Content-Type": "application/json",
    "User-Agent": "plannearby-api",
    "Idempotency-Key": "effect-row-42",
  });
  expect(JSON.parse(calledInit?.body as string)).toEqual({
    from: "Plan Nearby <no-reply@mail.plannearby.com>",
    to: ["person@example.test"],
    subject: "Plan Nearby sign-in code",
    text: "Your code is 482910",
  });
  expect(result).toEqual({ state: "delivered", providerRef: "re_msg_123" });
});

test("Resend transport classifies every provider status and transport failure", async () => {
  const cases: Array<{
    name: string;
    respond: () => Promise<Response>;
    expected: { state: "delivered"; providerRef?: string } | { state: "failed" | "retryable" | "unknown"; tryAgain?: true };
  }> = [
    {
      name: "200 with id",
      respond: async () => new Response(JSON.stringify({ id: "re_ok_1" }), { status: 200 }),
      expected: { state: "delivered", providerRef: "re_ok_1" },
    },
    {
      name: "200 without id",
      respond: async () => new Response(JSON.stringify({}), { status: 200 }),
      expected: { state: "delivered" },
    },
    {
      name: "200 with unreadable body",
      respond: async () => new Response("not json", { status: 200 }),
      expected: { state: "delivered" },
    },
    {
      name: "429 daily_quota_exceeded",
      respond: async () => new Response(JSON.stringify({ name: "daily_quota_exceeded" }), { status: 429 }),
      expected: { state: "failed", tryAgain: true },
    },
    {
      name: "429 monthly_quota_exceeded",
      respond: async () => new Response(JSON.stringify({ name: "monthly_quota_exceeded" }), { status: 429 }),
      expected: { state: "failed", tryAgain: true },
    },
    {
      name: "429 rate_limit_exceeded",
      respond: async () => new Response(JSON.stringify({ name: "rate_limit_exceeded" }), { status: 429 }),
      expected: { state: "retryable" },
    },
    {
      name: "429 unreadable body",
      respond: async () => new Response("rate limited", { status: 429 }),
      expected: { state: "retryable" },
    },
    {
      name: "409 idempotency conflict",
      respond: async () => new Response(JSON.stringify({ name: "concurrent_idempotent_requests" }), { status: 409 }),
      expected: { state: "unknown", tryAgain: true },
    },
    {
      name: "409 key already used for other content",
      respond: async () => new Response(JSON.stringify({ name: "invalid_idempotent_request" }), { status: 409 }),
      expected: { state: "unknown" },
    },
    {
      name: "400 validation error",
      respond: async () => new Response(JSON.stringify({ name: "validation_error" }), { status: 400 }),
      expected: { state: "failed" },
    },
    {
      name: "401 invalid key",
      respond: async () => new Response(JSON.stringify({ name: "invalid_api_key" }), { status: 401 }),
      expected: { state: "failed", tryAgain: true },
    },
    {
      name: "403 unverified domain",
      respond: async () => new Response(JSON.stringify({ name: "validation_error" }), { status: 403 }),
      expected: { state: "failed", tryAgain: true },
    },
    {
      name: "422 unprocessable",
      respond: async () => new Response(JSON.stringify({ name: "validation_error" }), { status: 422 }),
      expected: { state: "failed" },
    },
    {
      name: "302 redirect",
      respond: async () => new Response(null, { status: 302, headers: { Location: "https://evil.example" } }),
      expected: { state: "unknown", tryAgain: true },
    },
    {
      name: "500 server error",
      respond: async () => new Response(JSON.stringify({ name: "application_error" }), { status: 500 }),
      expected: { state: "unknown", tryAgain: true },
    },
    {
      name: "503 service unavailable",
      respond: async () => new Response("unavailable", { status: 503 }),
      expected: { state: "unknown", tryAgain: true },
    },
    {
      name: "fetch rejection",
      respond: async () => { throw new Error("network down"); },
      expected: { state: "unknown", tryAgain: true },
    },
  ];

  for (const entry of cases) {
    const fakeFetch = mock<MailFetch>(() => entry.respond());
    const delivery = createMailDelivery(resendEnv, fakeFetch)!;
    const result = await delivery.send(sampleMessage, `effect-${entry.name}`);
    expect({ name: entry.name, result, calls: fakeFetch.mock.calls.length }).toEqual({
      name: entry.name,
      result: entry.expected,
      calls: 1,
    });
  }
});

test("Resend transport never logs or surfaces the API key, recipient, or mail body on errors or rejections", async () => {
  const spies = [
    spyOn(console, "log").mockImplementation(() => {}),
    spyOn(console, "info").mockImplementation(() => {}),
    spyOn(console, "warn").mockImplementation(() => {}),
    spyOn(console, "error").mockImplementation(() => {}),
    spyOn(console, "debug").mockImplementation(() => {}),
  ];

  const throwingFetch = mock<MailFetch>(async () => {
    throw new Error(`request failed key=${resendEnv.RESEND_API_KEY} to=${sampleMessage.to} body=${sampleMessage.text}`);
  });
  const rejectionResult = await createMailDelivery(resendEnv, throwingFetch)!.send(sampleMessage, "effect-throw");
  expect(rejectionResult).toEqual({ state: "unknown", tryAgain: true });

  const echoing403Fetch = mock<MailFetch>(async () => new Response(
    JSON.stringify({
      name: "validation_error",
      message: `cannot send to ${sampleMessage.to} with ${resendEnv.RESEND_API_KEY}: ${sampleMessage.text}`,
    }),
    { status: 403 },
  ));
  const refusalResult = await createMailDelivery(resendEnv, echoing403Fetch)!.send(sampleMessage, "effect-403");
  expect(refusalResult).toEqual({ state: "failed", tryAgain: true });

  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

test("both transports pass a reply address in its own field", async () => {
  const fetcher = mock<MailFetch>(async () => new Response(JSON.stringify({ id: "re_reply" }), { status: 200 }));
  const send = mock(async (_message: unknown) => ({ messageId: "cf-reply" }));
  const message = { to: sampleMessage.to, replyTo: "sender@example.test", subject: "Subject", text: "Text" };
  await createMailDelivery(resendEnv, fetcher)!.send(message, "effect-reply");
  await createMailDelivery({ MAIL_TRANSPORT: "cloudflare", MAIL_FROM: resendEnv.MAIL_FROM, SEND_EMAIL: { send } as unknown as SendEmail })!
    .send(message, "effect-reply");
  expect(JSON.parse(fetcher.mock.calls[0]![1].body as string)).toMatchObject({ to: [message.to], reply_to: message.replyTo });
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: message.to, replyTo: message.replyTo }));
});

test("transport selection never falls back across transports and fails closed on missing or invalid config", async () => {
  const bindingSend = mock(async () => ({ messageId: "cf-id" }));
  const binding = { send: bindingSend } as unknown as SendEmail;
  const fakeFetch = mock<MailFetch>(async () => new Response(JSON.stringify({ id: "re_selected" }), { status: 200 }));

  const resendWithBinding: AuthBindings = { ...resendEnv, SEND_EMAIL: binding };
  expect(canSendMail(resendWithBinding)).toBe(true);
  const delivery = createMailDelivery(resendWithBinding, fakeFetch);
  expect(delivery).not.toBeNull();
  expect(await delivery!.send(sampleMessage, "effect-select")).toEqual({ state: "delivered", providerRef: "re_selected" });
  expect(fakeFetch).toHaveBeenCalledTimes(1);
  expect(bindingSend).not.toHaveBeenCalled();

  const cloudflareWithKey: AuthBindings = {
    MAIL_TRANSPORT: "cloudflare",
    MAIL_FROM: resendEnv.MAIL_FROM,
    RESEND_API_KEY: resendEnv.RESEND_API_KEY,
    SEND_EMAIL: binding,
  };
  expect(canSendMail(cloudflareWithKey)).toBe(true);
  const cfDelivery = createMailDelivery(cloudflareWithKey, fakeFetch);
  expect(cfDelivery).not.toBeNull();
  expect(await cfDelivery!.send(sampleMessage, "effect-select-cf")).toEqual({ state: "delivered", providerRef: "cf-id" });
  expect(bindingSend).toHaveBeenCalledTimes(1);
  expect(fakeFetch).toHaveBeenCalledTimes(1);

  const unavailable: Record<string, AuthBindings> = {
    "resend without key": { MAIL_TRANSPORT: "resend", MAIL_FROM: resendEnv.MAIL_FROM, SEND_EMAIL: binding },
    "resend with blank key": { MAIL_TRANSPORT: "resend", MAIL_FROM: resendEnv.MAIL_FROM, RESEND_API_KEY: "   " },
    "cloudflare without binding": { MAIL_TRANSPORT: "cloudflare", MAIL_FROM: resendEnv.MAIL_FROM, RESEND_API_KEY: resendEnv.RESEND_API_KEY },
    "missing transport with both configured": { MAIL_FROM: resendEnv.MAIL_FROM, RESEND_API_KEY: resendEnv.RESEND_API_KEY, SEND_EMAIL: binding },
    "unknown transport": { MAIL_TRANSPORT: "smtp", MAIL_FROM: resendEnv.MAIL_FROM, RESEND_API_KEY: resendEnv.RESEND_API_KEY, SEND_EMAIL: binding },
    "fixture flag OTP_MAIL_DEV": { ...resendEnv, OTP_MAIL_DEV: "false" },
    "fixture flag OTP_DEV_LOG_CODE": { ...resendEnv, OTP_DEV_LOG_CODE: "false" },
    "fixture flag OTP_DEV_TEST_CODE": { ...resendEnv, OTP_DEV_TEST_CODE: "" },
  };

  for (const [name, env] of Object.entries(unavailable)) {
    expect({ name, available: canSendMail(env), delivery: createMailDelivery(env, fakeFetch) }).toEqual({
      name,
      available: false,
      delivery: null,
    });
  }
  expect(fakeFetch).toHaveBeenCalledTimes(1);
  expect(bindingSend).toHaveBeenCalledTimes(1);
});
