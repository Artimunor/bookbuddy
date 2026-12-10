import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { expectedContextHeader, expectedSessionHeader, noExpectedContext } from "@plannearby/api-contract";
import type { EmailAttempt, OperationStatus, PlaceDetails, Result, SessionBootstrap } from "@plannearby/api-contract";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { localMailDelivery } from "../src/config";
import { runEffectBatch } from "../src/effects/index";
import { loadDeliveryKey, loadOtpKey, mailboxKey, randomToken } from "../src/modules/auth/crypto";
import { otpEmailEffect } from "../src/modules/auth/mail-effect";
import { hashSessionCredential, sessionCookieName } from "../src/modules/auth/session";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const origin = "https://plannearby.test";
const minute = 60_000;
const instant = 1_800_000_000_000;
const person = { email: "person@example.test", deviceId: "install-1", transport: "native" as const };
const open: TestD1[] = [];
let now = instant;

afterEach(() => {
  mock.restore();
  for (const db of open.splice(0)) db.close();
});

async function fixture() {
  const db = await createTestD1();
  open.push(db);
  now = instant;
  spyOn(Date, "now").mockImplementation(() => now);
  const wakes: string[] = [];
  const provider = mock(async (_message: EmailMessageBuilder | EmailMessage) => ({ messageId: "fixture-mail-id" }));
  const env = {
    DB: db, OTP_HMAC_KEY: "integration-fixture secret not for deployment",
    EFFECTS_ENCRYPTION_KEY: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    MAIL_FROM: "mail@example.test", SEND_EMAIL: { send: provider },
    EFFECTS: { async send({ workKeys }: { workKeys: string[] }) { wakes.push(...workKeys); } },
  } as unknown as Bindings;
  const app = createApp();
  app.onError((error) => { throw error; });
  function req(path: string, method = "GET", input?: unknown, headers?: HeadersInit) {
    const requestHeaders = new Headers(headers);
    if (input !== undefined) requestHeaders.set("Content-Type", "application/json");
    return app.request(`${origin}/api/v1${path}`, { method, headers: requestHeaders, body: JSON.stringify(input) }, env);
  }
  async function code() {
    const id = wakes.at(-1)!;
    const job = await db.prepare("SELECT id, kind, resource_ref FROM effect_outbox WHERE id = ?").bind(id)
      .first<{ id: string; kind: string; resource_ref: string }>();
    const key = await loadDeliveryKey(env.EFFECTS_ENCRYPTION_KEY);
    const message = await otpEmailEffect.prepareMail(key!, job!);
    const captured = /\b\d{6}\b/.exec(message?.text ?? "")?.[0];
    expect(captured).toMatch(/^\d{6}$/);
    return captured!;
  }
  return { db, env, wakes, req, code, provider };
}

const emailPath = (attemptId: string, action: string) => `/auth/email/${attemptId}/${action}`;
const resend = (expectedRevision: number, operationId = `reissue-${expectedRevision}`, payload = person) => ({ operationId, expectedRevision, payload });
const verify = (code: string, operationId = "verify-1", payload: { email: string; deviceId: string; transport: "native" | "web" } = person) =>
  ({ operationId, payload: { ...payload, code } });

type Verified = { status: "verified"; session: SessionBootstrap; credential?: string };
async function data<T>(response: Response): Promise<T> {
  const envelope = await response.json() as Result<T>;
  expect(response.status).toBe(200);
  if (!envelope.ok) throw new Error(envelope.error.code);
  return envelope.data;
}

async function error(response: Response, status: number) {
  expect(response.status).toBe(status);
  const envelope = await response.json() as Result<unknown>;
  if (envelope.ok) throw new Error("Expected an error envelope");
  return envelope.error;
}

const start = "/auth/email/start";
const auth = (credential: string) => ({ Authorization: `Bearer ${credential}` });

const boundCookie = (Cookie: string, session: SessionBootstrap) => ({
  Cookie, Origin: origin, [expectedSessionHeader]: session.sessionId,
  [expectedContextHeader]: session.activeContext?.contextId ?? noExpectedContext,
});

test("neutral start is possession-bound and replays a preallocated attempt without another send", async () => {
  const { db, req, wakes } = await fixture();
  await db.prepare("INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES (?, ?, ?, 'active')")
    .bind("exists", person.email, now).run();
  const supplied = randomToken();
  const first = await data<EmailAttempt>(await req(start, "POST", { ...person, attemptId: supplied }));
  const second = await data<EmailAttempt>(await req(start, "POST", { ...person, email: "new@example.test" }));
  expect({ ...first, attemptId: null }).toEqual({ ...second, attemptId: null });
  expect(first.attemptId).toBe(supplied);
  expect(await data<EmailAttempt>(await req(emailPath(supplied, "status")))).toEqual(first);
  await error(await req(emailPath(randomToken(), "status")), 404);
  expect(await data<EmailAttempt>(await req(start, "POST", { ...person, attemptId: supplied }))).toEqual(first);
  const row = await db.prepare("SELECT id, email_key, device_key, code_mac FROM otp_attempts WHERE state = 'pending' LIMIT 1").first();
  expect(JSON.stringify(row)).not.toContain(person.email);
  expect(JSON.stringify(row)).not.toContain(person.deviceId);
  expect(JSON.stringify(row)).not.toContain(supplied);
  expect(wakes).toHaveLength(2);
});

test("resend waits one minute, invalidates the prior code, and caps a rolling mailbox window", async () => {
  const { req, code, wakes } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const original = await code();
  const send = emailPath(attemptId, "resend");
  expect((await error(await req(send, "POST", resend(1)), 429)).retryAt).toBe(instant + minute);
  now += minute;
  const second = await data<EmailAttempt>(await req(send, "POST", resend(1)));
  expect(second.generation).toBe(2);
  expect(await code()).not.toBe(original);
  expect(await data(await req(emailPath(attemptId, "verify"), "POST", verify(original))))
    .toEqual({ status: "wrong_code", triesLeft: 4 });
  expect((await data<EmailAttempt>(await req(send, "POST", resend(1)))).generation).toBe(2);
  now += minute;
  expect((await data<EmailAttempt>(await req(send, "POST", resend(2)))).generation).toBe(3);
  expect(wakes).toHaveLength(3);
  now += minute;
  expect((await error(await req(send, "POST", resend(3)), 429)).retryAt).toBe(instant + 30 * minute);
  expect((await error(await req(start, "POST", { ...person, deviceId: "other-device" }), 429)).retryAt).toBe(instant + 30 * minute);
  now = instant + 30 * minute;
  expect((await data<EmailAttempt>(await req(send, "POST", resend(3)))).generation).toBe(4);
});

test("OTP expiry is exact and stale possession still permits a gated reissue", async () => {
  const { req, code } = await fixture();
  const { attemptId, expiresAt } = await data<EmailAttempt>(await req(start, "POST", person));
  const original = await code();
  now = expiresAt;
  expect((await data<EmailAttempt>(await req(emailPath(attemptId, "status")))).state).toBe("expired");
  expect(await data(await req(emailPath(attemptId, "verify"), "POST", verify(original)))).toEqual({ status: "expired" });
  expect((await data<EmailAttempt>(await req(emailPath(attemptId, "resend"), "POST", resend(1)))).state).toBe("pending");
});

test("verify uses one batch, consumes once, and only an exact bounded replay returns the same session", async () => {
  const { db, req, code } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const correct = await code();
  const confirm = emailPath(attemptId, "verify");
  const before = { ...db.calls };
  const result = await data<Verified>(await req(confirm, "POST", verify(correct)));
  expect(result.status).toBe("verified");
  expect(db.calls.batch - before.batch).toBe(1);
  expect(db.calls.query - before.query).toBe(0);
  expect(result.session.setup).toBe("required");
  expect(result.session.contexts).toHaveLength(1);
  expect(result.session.activeContext?.role).toBe("customer");
  expect(result.session.preferences).toEqual({
    uiLocale: null, readingLocale: null, displayZone: null, theme: "system", fieldMode: null, twoClock: false,
    shareDisplayZone: false, revision: 0,
  });
  expect((await data<Verified>(await req(confirm, "POST", verify(correct)))).credential).toBe(result.credential);
  await error(await req(confirm, "POST", verify(correct, "attempt-new-session")), 409);
  await error(await req(confirm, "POST", verify(correct, "verify-1", { ...person, deviceId: "another" })), 404);
  const stored = await db.prepare("SELECT count(*) AS count, secret_hash FROM sessions").first<{ count: number; secret_hash: string }>();
  expect(stored?.count).toBe(1);
  expect(stored?.secret_hash).not.toBe(result.credential);
  now += 2 * minute;
  await error(await req(confirm, "POST", verify(correct)), 409);
});

test("returning accounts get the keyed invite identity only on successful mailbox verification", async () => {
  const { db, env, req, code } = await fixture();
  await db.prepare("INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES ('existing', ?, ?, 'active')")
    .bind(person.email, now).run();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const confirm = emailPath(attemptId, "verify");
  const correct = await code();
  const wrong = correct === "999999" ? "000000" : "999999";
  await data(await req(confirm, "POST", verify(wrong, "wrong")));
  const stored = () => db.prepare("SELECT email_key AS key FROM accounts WHERE id = 'existing'").first<{ key: string | null }>();
  expect((await stored())?.key).toBeNull();
  expect((await data<Verified>(await req(confirm, "POST", verify(correct)))).session.account.id).toBe("existing");
  const key = await loadOtpKey(env.OTP_HMAC_KEY);
  expect((await stored())?.key).toBe(await mailboxKey(key!, person.email));
});

test("five wrong checks lock verify and reissue for exactly 15 minutes", async () => {
  const { req, code } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const correct = await code();
  const wrong = correct === "999999" ? "000000" : "999999";
  const confirm = emailPath(attemptId, "verify");
  for (let i = 1; i <= 4; i++) {
    expect(await data(await req(confirm, "POST", verify(wrong, `wrong-${i}`))))
      .toEqual({ status: "wrong_code", triesLeft: 5 - i });
  }
  const retryAt = instant + 15 * minute;
  expect((await error(await req(confirm, "POST", verify(wrong, "wrong-5")), 429)).retryAt).toBe(retryAt);
  const send = emailPath(attemptId, "resend");
  expect((await error(await req(confirm, "POST", verify(correct)), 429)).retryAt).toBe(retryAt);
  now = retryAt - 1;
  expect((await error(await req(send, "POST", resend(1)), 429)).retryAt).toBe(retryAt);
  now = retryAt;
  await data(await req(send, "POST", resend(1)));
  expect((await data<Verified>(await req(confirm, "POST", verify(await code())))).status).toBe("verified");
});

test("settings validate zones, consent and revisions; sign-out revokes the bearer and only its device's push", async () => {
  const { db, req, code } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const session = await data<Verified>(await req(emailPath(attemptId, "verify"), "POST", verify(await code())));
  const headers = auth(session.credential!);
  const before = db.calls.batch;
  expect((await error(await req("/account/settings", "PATCH", { operationId: "invalid", expectedRevision: 0, payload: { uiLocale: "fr-FR" } }, headers), 422)).fieldErrors)
    .toEqual([{ path: ["payload", "uiLocale"], code: "INVALID_VALUE" }]);
  await error(await req("/account/settings", "PATCH", {
    operationId: "invalid-zone", expectedRevision: 0, payload: { displayZone: "Europe/Not_A_Zone" },
  }, headers), 422);
  await error(await req("/account/settings", "PATCH", {
    operationId: "invalid-zone-consent", expectedRevision: 0, payload: { shareDisplayZone: "true" },
  }, headers), 422);
  expect(db.calls.batch).toBe(before);
  const patch = { operationId: "settings-1", expectedRevision: 0, payload: {
    displayName: "Name", uiLocale: "pt-PT", readingLocale: "de-DE", displayZone: "Europe/London", fieldMode: true, twoClock: true,
  } };
  const changed = await data<SessionBootstrap>(await req("/account/settings", "PATCH", patch, headers));
  expect(db.calls.batch).toBe(before + 1);
  expect(changed.setup).toBe("complete");
  expect(changed.preferences).toMatchObject({
    revision: 1, uiLocale: "pt-PT", readingLocale: "de-DE", displayZone: "Europe/London", fieldMode: true, twoClock: true,
    shareDisplayZone: false,
  });
  expect(await data(await req("/account/settings", "PATCH", patch, headers))).toEqual(changed);
  expect((await error(await req("/account/settings", "PATCH", { ...patch, operationId: "stale" }, headers), 409)).current)
    .toEqual({ kind: "revision", revision: 1 });
  const beforeConsent = { ...db.calls };
  const consented = await data<SessionBootstrap>(await req("/account/settings", "PATCH", {
    operationId: "share-zone", expectedRevision: 1, payload: { shareDisplayZone: true },
  }, headers));
  expect(db.calls.batch - beforeConsent.batch).toBe(1);
  expect(db.calls.query).toBe(beforeConsent.query);
  expect(consented.preferences).toMatchObject({ revision: 2, twoClock: true, shareDisplayZone: true });
  expect(await data(await req("/session", "GET", undefined, headers))).toEqual(consented);
  await data(await req("/push/installations/this-installation", "PUT", {
    operationId: "register-push", expectedRevision: 0, payload: { token: "ExpoPushToken[this_device]", platform: "ios" },
  }, { ...headers, "X-Operation-Id": "register-push" }));
  await db.batch([
    db.prepare(`INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES ('other-account', 'other@example.test', ?, 'active')`).bind(now),
    db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, device_id, issued_at, expires_at)
      SELECT 'other-account-session', 'other-account', 'other-account-hash', device_id, issued_at, expires_at FROM sessions WHERE id = ?
      UNION ALL SELECT 'other-device-session', account_id, 'other-device-hash', 'other-device', issued_at, expires_at FROM sessions WHERE id = ?`)
      .bind(session.session.sessionId, session.session.sessionId),
    db.prepare(`INSERT INTO push_installations (id, account_id, device_id, session_id, token, token_epoch, platform, state, updated_at)
      SELECT CASE id WHEN 'other-account-session' THEN 'other-account' ELSE 'other-device' END,
        account_id, device_id, id, 'ExpoPushToken[' || id || ']', 1, 'ios', 'active', ?
      FROM sessions WHERE id IN ('other-account-session', 'other-device-session')`).bind(now),
  ]);
  const endBefore = db.calls.batch;
  expect(await data(await req("/session/end", "POST", undefined, headers))).toEqual({ ended: true });
  expect({
    batches: db.calls.batch - endBefore,
    states: (await db.prepare("SELECT id, state, token_epoch FROM push_installations ORDER BY id").all()).results,
  }).toEqual({ batches: 1, states: [
    { id: "other-account", state: "active", token_epoch: 1 },
    { id: "other-device", state: "active", token_epoch: 1 },
    { id: "this-installation", state: "revoked", token_epoch: 1 },
  ] });
  await error(await req("/session", "GET", undefined, headers), 401);
  await error(await req(emailPath(attemptId, "verify"), "POST", verify(await code())), 409);
});

test("sessions capability opens every enabled market once the account has an active place", async () => {
  const { db, req, code } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const { credential, session } = await data<Verified>(await req(emailPath(attemptId, "verify"), "POST", verify(await code())));
  expect(session.capabilities).toEqual({ sessions: null });
  const { id } = session.account;
  await db.batch([
    db.prepare(`INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES
      ('market', 'Market', 'Europe/Madrid', '[[0,0]]'), ('other', 'Other', 'Europe/Madrid', '[[0,0]]'), ('closed', 'Closed', 'Europe/Madrid', '[[0,0]]')`),
    db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, pin, state) VALUES
      ('place', ?, 'Home', 'Home', '{"latitude":0,"longitude":0}', 'pending_location')`).bind(id),
    db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', ?, ?, ?)").bind(id, now, now),
    db.prepare(`INSERT INTO feature_flags (key, scope_key, enabled, config_version) VALUES
      ('sessions', 'market:pilates', 1, 1), ('sessions', 'market:yoga', 1, 1), ('sessions', 'other:yoga', 1, 1)`),
  ]);
  const read = () => req("/session", "GET", undefined, auth(credential!)).then(data<SessionBootstrap>);
  expect((await read()).capabilities).toEqual({ sessions: null });
  await db.prepare("UPDATE places SET state = 'active', named_approver_id = ? WHERE id = 'place'").bind(id).run();
  expect((await read()).capabilities).toEqual({ sessions: { areaIds: ["market", "other"] } });
  await db.prepare("UPDATE feature_flags SET enabled = 0 WHERE scope_key IN ('market:pilates', 'market:yoga')").run();
  expect((await read()).capabilities).toEqual({ sessions: { areaIds: ["other"] } });
  await db.prepare("UPDATE feature_flags SET enabled = 0 WHERE scope_key = 'other:yoga'").run();
  expect((await read()).capabilities).toEqual({ sessions: null });
});

test("context switching uses current grant authority and cannot replay a revoked role", async () => {
  const { db, req, code } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const { credential, session } = await data<Verified>(await req(emailPath(attemptId, "verify"), "POST", verify(await code())));
  const { id } = session.account;
  const headers = auth(credential!);
  await db.batch([
    db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Area', 'Europe/Madrid', '[[0,0]]')"),
    db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('business', 'Legal Name', 'Public Name', 'desk@example.test', 'area', 'approved')`),
    db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES ('membership', 'business', ?, 'active')").bind(id),
    db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
      VALUES ('grant', 'membership', 'business', ?, 'worker', ?)`).bind(id, now),
    db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
      VALUES ('worker-context', ?, 'worker', 'business', 'grant')`).bind(id),
    db.prepare(`INSERT INTO feature_flags (key, scope_key, enabled, config_version) VALUES ('sessions', 'business', 1, 1)`),
  ]);
  const worker = { operationId: "switch-worker", payload: { contextId: "worker-context" } };
  const switchTo = (input: unknown) => req("/session/context", "POST", input, headers);
  const cookie = `${sessionCookieName}=${credential}`;
  const before = { ...db.calls };
  const switched = await data<SessionBootstrap>(await req("/session/context", "POST", worker, boundCookie(cookie, session)));
  expect(switched).toMatchObject({
    activeContext: { role: "worker", businessName: "Public Name", membershipId: "membership" },
    capabilities: { sessions: { businessId: "business" } },
  });
  expect(db.calls.batch).toBe(before.batch + 1);
  expect(db.calls.query).toBe(before.query);
  expect((await error(await req("/account/settings", "PATCH", { operationId: "stale-context", expectedRevision: 0,
    payload: { uiLocale: "pt-PT" } }, boundCookie(cookie, session)), 409)).current).toEqual({ kind: "session_changed" });
  expect((await data<SessionBootstrap>(await req("/session", "GET", undefined, headers))).preferences.revision).toBe(0);
  await db.prepare("UPDATE membership_roles SET revoked_at = ?, revoked_by = ? WHERE id = 'grant'").bind(now, id).run();
  await error(await switchTo(worker), 404);
  const revoked = await data<SessionBootstrap>(await req("/session", "GET", undefined, headers));
  expect(revoked.activeContext).toBeNull();
  expect(revoked.capabilities).toEqual({ sessions: null });
  expect(revoked.contexts).toEqual(session.contexts);
  expect((await data<SessionBootstrap>(await req("/session/context", "POST", {
    operationId: "switch-customer", payload: { contextId: session.activeContext!.contextId },
  }, boundCookie(cookie, revoked)))).activeContext?.role).toBe("customer");
});

test("web verification uses an HttpOnly cookie and cookie writes require the same origin", async () => {
  const { env, req, code } = await fixture();
  const web = { ...person, transport: "web" as const };
  await error(await req(start, "POST", web, { Origin: "https://untrusted.test" }), 401);
  await error(await req(start, "POST", person, { Origin: origin }), 401);
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", web, { Origin: origin }));
  const response = await req(emailPath(attemptId, "verify"), "POST", verify(await code(), "web-verify", web), { Origin: origin });
  const cookie = response.headers.get("Set-Cookie")!;
  expect(cookie).toStartWith(`${sessionCookieName}=`);
  expect(cookie).toContain("Path=/; HttpOnly; Secure; SameSite=Lax");
  const verified = await data<Verified>(response);
  expect(verified.credential).toBeUndefined();
  const Cookie = cookie.split(";", 1)[0]!;
  await data(await req("/session", "GET", undefined, { Cookie }));
  const headers = boundCookie(Cookie, verified.session);
  const noOrigin = new Headers(headers); noOrigin.delete("Origin");
  await error(await req("/session/end", "POST", undefined, noOrigin), 401);
  await error(await req("/session/end", "POST", undefined, { ...headers, Origin: "https://untrusted.test" }), 401);
  expect((await error(await req("/session/end", "POST", undefined, { Cookie, Origin: origin }), 409)).current)
    .toEqual({ kind: "session_changed" });
  const closing = Promise.withResolvers<void>(), finishClose = Promise.withResolvers<void>();
  env.LIVE = { getByName: () => ({
    async closeSession() { closing.resolve(); await finishClose.promise; },
  }) } as unknown as Bindings["LIVE"];
  const signOut = req("/session/end", "POST", undefined, headers);
  let replacementCookie: string;
  try {
    await closing.promise;
    const replacement = { ...web, email: "next@example.test" };
    const { attemptId: nextAttempt } = await data<EmailAttempt>(await req(start, "POST", replacement, { Origin: origin }));
    const login = await req(emailPath(nextAttempt, "verify"), "POST", verify(await code(), "next-login", replacement), { Origin: origin });
    replacementCookie = login.headers.get("Set-Cookie")!.split(";", 1)[0]!;
    await data(login);
  } finally {
    finishClose.resolve();
  }
  const ended = await signOut;
  expect(ended.headers.get("Set-Cookie")).toBeNull();
  await data(ended);
  const revoked = await req("/session", "GET", undefined, { Cookie });
  expect(revoked.headers.get("Set-Cookie")).toBeNull();
  await error(revoked, 401);
  await data(await req("/session", "GET", undefined, { Cookie: replacementCookie }));
});

test("a place command requires the rendering session and context; receipts expose only an opted-in readable reference", async () => {
  const { db, req, code } = await fixture();
  async function signIn(email: string, deviceId: string) {
    const web = { email, deviceId, transport: "web" as const };
    const { attemptId } = await data<EmailAttempt>(await req(start, "POST", web, { Origin: origin }));
    const response = await req(emailPath(attemptId, "verify"), "POST", verify(await code(), `verify-${deviceId}`, web), { Origin: origin });
    const cookie = response.headers.get("Set-Cookie")!.split(";", 1)[0]!;
    return { cookie, session: (await data<Verified>(response)).session };
  }
  const first = await signIn("first@example.test", "first-browser");
  const second = await signIn("second@example.test", "second-browser");
  const rendered = boundCookie(first.cookie, first.session);
  const moved = { ...rendered, Cookie: second.cookie };
  const request = { operationId: "new-place", payload: { alias: "Studio", address: "Example Lane" } };
  const create = (headers: typeof rendered) => req("/places", "POST", request, { ...headers, "X-Operation-Id": request.operationId });
  for (const headers of [moved, { ...rendered, [expectedSessionHeader]: second.session.sessionId }]) {
    expect((await error(await create(headers), 409)).current).toEqual({ kind: "session_changed" });
  }
  expect(await db.prepare("SELECT count(*) FROM places").first<number>("count(*)")).toBe(0);
  const before = { ...db.calls };
  const place = await data<PlaceDetails>(await create(rendered));
  expect({ batch: db.calls.batch - before.batch, query: db.calls.query - before.query }).toEqual({ batch: 1, query: 0 });
  expect(await data<OperationStatus>(await req("/operations/new-place", "GET", undefined, rendered))).toEqual({
    operationId: request.operationId, status: "committed", committedAt: now,
  });
  const receiptPath = "/operations/new-place?resource=1";
  expect((await data<OperationStatus>(await req(receiptPath, "GET", undefined, rendered))).resource)
    .toEqual({ kind: "place", id: place.id });
  expect((await error(await req(receiptPath, "GET", undefined, moved), 409)).current).toEqual({ kind: "session_changed" });
  await error(await req(receiptPath, "GET", undefined, boundCookie(second.cookie, second.session)), 404);
  await db.prepare("UPDATE places SET state = 'restricted' WHERE id = ?").bind(place.id).run();
  expect((await data<OperationStatus>(await req(receiptPath, "GET", undefined, rendered))).resource).toBeUndefined();
});

test("OTP mail uses one structured send per intent and records acceptance receipts", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const secondEmail = "second@example.test";
  const second = await data<EmailAttempt>(await req(start, "POST", { ...person, email: secondEmail }));
  provider.mockImplementation(async ({ to }) => ({ messageId: to === person.email ? "cloudflare-mail-id" : "" }));

  const before = { ...db.calls };
  await runEffectBatch(env, wakes, now);
  expect(db.calls.batch - before.batch).toBe(2);
  expect(db.calls.query - before.query).toBe(2); // One exact durable start per send.
  for (const [i, to] of [person.email, secondEmail].entries()) {
    expect(provider).toHaveBeenCalledWith({
      from: { name: "Plan Nearby", email: env.MAIL_FROM }, to, subject: "Plan Nearby sign-in code",
      text: expect.stringMatching(/\b\d{6}\b/),
    });
    const id = i === 0 ? attemptId : second.attemptId;
    expect((await data<EmailAttempt>(await req(emailPath(id, "status")))).delivery).toBe("accepted");
    expect(await db.prepare("SELECT result_code, provider_ref, accepted_at FROM effect_claims WHERE effect_id = ?").bind(wakes[i]!).first())
      .toEqual({ result_code: "delivered", provider_ref: i === 0 ? "cloudflare-mail-id" : null, accepted_at: now });
  }
  expect(await db.prepare("SELECT count(*) FROM effect_outbox WHERE length(resource_ref) <> 87").first<number>("count(*)")).toBe(0);
  await runEffectBatch(env, wakes, now);
  expect(provider).toHaveBeenCalledTimes(2);
});

test("only definite quota refusals retry; permanent and ambiguous failures settle once", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  const recipients = ["rate@example.test", "daily@example.test", "suppressed@example.test", "unknown@example.test"];
  for (const email of recipients) await data<EmailAttempt>(await req(start, "POST", { ...person, email }));
  let rateRefused = false;
  provider.mockImplementation(async ({ to }) => {
    if (to === recipients[0] && rateRefused) return { messageId: "accepted-retry" };
    if (to === recipients[0]) rateRefused = true;
    const code = to === recipients[0] ? "E_RATE_LIMIT_EXCEEDED" : to === recipients[1] ? "E_DAILY_LIMIT_EXCEEDED"
      : to === recipients[2] ? "E_RECIPIENT_SUPPRESSED" : undefined;
    throw Object.assign(new Error("Provider did not return acceptance"), { code });
  });
  const receipts = async (i: number) => (await db.prepare(`SELECT attempt, fence, result_code, provider_ref
    FROM effect_claims WHERE effect_id = ? ORDER BY attempt`).bind(wakes[i]!).all()).results;
  const result = (attempt: number, result_code: string, provider_ref: string | null = null) =>
    ({ attempt, fence: attempt, result_code, provider_ref });

  await runEffectBatch(env, wakes, now);
  expect(provider).toHaveBeenCalledTimes(4);
  expect(await receipts(0)).toEqual([result(1, "retryable")]);
  expect(await receipts(2)).toEqual([result(1, "failed")]);
  expect(await receipts(3)).toEqual([result(1, "unknown")]);
  expect(await db.prepare("SELECT count(*) FROM effect_outbox WHERE state = 'pending' AND length(resource_ref) > 87")
    .first<number>("count(*)")).toBe(2);

  now += minute - 1;
  await runEffectBatch(env, wakes, now);
  expect(provider).toHaveBeenCalledTimes(4);
  now++;
  await runEffectBatch(env, wakes, now);
  expect(await receipts(0)).toEqual([result(1, "retryable"), result(2, "delivered", "accepted-retry")]);
  now += minute;
  await runEffectBatch(env, wakes, now);
  expect(await receipts(1)).toEqual([result(1, "retryable"), result(2, "retryable"), result(3, "failed")]);
  now += minute;
  await runEffectBatch(env, wakes, now);
  expect(provider).toHaveBeenCalledTimes(7);
  expect(await db.prepare("SELECT count(*) FROM effect_outbox WHERE length(resource_ref) <> 87").first<number>("count(*)")).toBe(0);
  expect(wakes).toHaveLength(4);
});

test("each claim sends at most 16 messages and leaves excess for the scheduled sweep", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  for (let i = 0; i < 18; i++) {
    await data<EmailAttempt>(await req(start, "POST", { ...person, email: `cap-${i}@example.test`, deviceId: `cap-install-${i}` }));
  }
  const before = { ...db.calls };
  await runEffectBatch(env, wakes, now);
  expect(db.calls.batch - before.batch).toBe(2);
  expect(db.calls.query - before.query).toBe(16);
  expect(provider).toHaveBeenCalledTimes(16);
  expect(await db.prepare("SELECT count(*) FROM effect_claims").first<number>("count(*)")).toBe(16);
  expect(await db.prepare("SELECT count(*) FROM effect_outbox WHERE state = 'pending'").first<number>("count(*)")).toBe(2);
  await runEffectBatch(env, null, now);
  expect(provider).toHaveBeenCalledTimes(18);
  expect(wakes).toHaveLength(18);
});

test("the exact started attempts retain late acceptance with or without an ID without reopening", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  await data<EmailAttempt>(await req(start, "POST", person));
  now++;
  await data<EmailAttempt>(await req(start, "POST", { ...person, email: "slow@example.test" }));
  const started = Promise.withResolvers<void>(), send = Promise.withResolvers<EmailSendResult>();
  provider.mockImplementation(async ({ to }) => {
    if (to === person.email) return { messageId: "early-mail-id" };
    started.resolve();
    return send.promise;
  });
  const drain = runEffectBatch(env, wakes, now);
  const receipts = () => db.prepare(`SELECT started_at, result_code, provider_ref, accepted_at FROM effect_claims c
    JOIN effect_outbox e ON e.id = c.effect_id ORDER BY e.due_at`).all();
  try {
    await Promise.race([started.promise, drain]);
    const startedAt = now;
    now += minute;
    await runEffectBatch(env, wakes, now);
    expect((await receipts()).results).toEqual([
      { started_at: startedAt, result_code: "unknown", provider_ref: null, accepted_at: null },
      { started_at: startedAt, result_code: "unknown", provider_ref: null, accepted_at: null },
    ]);
  } finally {
    send.resolve({ messageId: "" });
    await drain;
  }
  expect((await receipts()).results).toEqual([
    { started_at: instant + 1, result_code: "unknown", provider_ref: "early-mail-id", accepted_at: instant + 1 },
    { started_at: instant + 1, result_code: "unknown", provider_ref: null, accepted_at: now },
  ]);
  expect(await db.prepare("SELECT count(*) FROM effect_outbox WHERE state = 'unknown'").first("count(*)")).toBe(2);
  await runEffectBatch(env, wakes, now);
  expect(provider).toHaveBeenCalledTimes(2);
});

test.each([["restores the same live OTP", false], ["does not restore a replaced OTP", true]] as const)(
  "a late no-send proof %s after the start CAS response crosses the lease", async (_name, supersede) => {
  const { db, env, req, wakes, provider } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const key = wakes[0]!;
  const readIntent = () => db.prepare("SELECT state, resource_ref FROM effect_outbox WHERE id = ?").bind(key).first();
  const original = await readIntent();
  const durable = Promise.withResolvers<void>(), reply = Promise.withResolvers<void>();
  const prepare = db.prepare.bind(db);
  const delayedStart = spyOn(db, "prepare").mockImplementation((sql) => {
    const statement = prepare(sql);
    if (!sql.includes("SET started_at = (SELECT at FROM clock)")) return statement;
    const bind = statement.bind.bind(statement);
    spyOn(statement, "bind").mockImplementation((...args: unknown[]) => {
      const bound = bind(...args);
      const first = bound.first.bind(bound);
      spyOn(bound, "first").mockImplementation(async () => {
        const row = await first();
        durable.resolve();
        await reply.promise;
        return row;
      });
      return bound;
    });
    return statement;
  });
  const drifted = runEffectBatch(env, [key], now);
  try {
    await Promise.race([durable.promise, drifted]);
    expect(await db.prepare("SELECT started_at FROM effect_claims WHERE effect_id = ?").bind(key).first("started_at")).toBe(now);
    now += minute;
    await runEffectBatch(env, [key], now);
    expect(await readIntent()).toMatchObject({ state: "unknown", resource_ref: expect.stringMatching(/^.{87}$/) });
    if (supersede) await data<EmailAttempt>(await req(emailPath(attemptId, "resend"), "POST", resend(1)));
  } finally {
    reply.resolve();
    try { await drifted; } finally { delayedStart.mockRestore(); }
  }
  expect(provider).not.toHaveBeenCalled();
  expect(await db.prepare("SELECT attempt, result_code, accepted_at FROM effect_claims WHERE effect_id = ?").bind(key).first())
    .toEqual({ attempt: 1, result_code: "released", accepted_at: null });
  if (supersede) {
    expect(await readIntent()).toMatchObject({ state: "skipped", resource_ref: expect.stringMatching(/^.{87}$/) });
    await runEffectBatch(env, [key], now);
    expect(provider).not.toHaveBeenCalled();
  } else {
    expect(await readIntent()).toEqual(original);
    await runEffectBatch(env, [key], now);
    expect(provider).toHaveBeenCalledTimes(1);
    expect(await readIntent()).toMatchObject({ state: "delivered" });
  }
});

test("a slow first send leaves unstarted live OTPs pending for the next claim", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  const emails = [person.email, "second@example.test", "third@example.test"];
  for (const email of emails) {
    await data<EmailAttempt>(await req(start, "POST", { ...person, email }));
    now++;
  }
  const started = Promise.withResolvers<void>(), send = Promise.withResolvers<EmailSendResult>();
  provider.mockImplementation(async ({ to }) => {
    if (to !== person.email) return { messageId: `accepted-${to}` };
    started.resolve();
    return send.promise;
  });
  const drain = runEffectBatch(env, wakes, now);
  try {
    await Promise.race([started.promise, drain]);
    now += minute;
  } finally {
    send.resolve({ messageId: "first-mail" });
    await drain;
  }
  expect(provider).toHaveBeenCalledTimes(1);
  expect((await db.prepare("SELECT state FROM effect_outbox ORDER BY due_at").all()).results)
    .toEqual([{ state: "delivered" }, { state: "pending" }, { state: "pending" }]);
  expect(await db.prepare("SELECT count(*) FROM effect_claims WHERE started_at IS NULL AND result_code = 'released'").first("count(*)"))
    .toBe(2);
  await runEffectBatch(env, wakes, now);
  expect(provider.mock.calls.map(([message]) => message.to)).toEqual(emails);
  expect(await db.prepare("SELECT count(*) FROM effect_outbox WHERE state = 'delivered'").first("count(*)")).toBe(3);
});

test("an expiry sweep can reclaim only the same invocation's unstarted reservation", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  await data<EmailAttempt>(await req(start, "POST", person));
  now++;
  await data<EmailAttempt>(await req(start, "POST", { ...person, email: "reserved@example.test" }));
  const started = Promise.withResolvers<void>(), send = Promise.withResolvers<EmailSendResult>();
  provider.mockImplementation(async ({ to }) => {
    if (to !== person.email) return { messageId: "replacement-claim" };
    started.resolve();
    return send.promise;
  });
  const drain = runEffectBatch(env, wakes, now);
  try {
    await Promise.race([started.promise, drain]);
    now += minute;
    await runEffectBatch(env, wakes, now);
  } finally {
    send.resolve({ messageId: "late-first" });
    await drain;
  }
  expect(provider.mock.calls.map(([message]) => message.to)).toEqual([person.email, "reserved@example.test"]);
  expect((await db.prepare(`SELECT attempt, started_at IS NOT NULL AS started, result_code, provider_ref FROM effect_claims
    WHERE effect_id = ? ORDER BY attempt`).bind(wakes[1]!).all()).results).toEqual([
    { attempt: 1, started: 0, result_code: "released", provider_ref: null },
    { attempt: 2, started: 1, result_code: "delivered", provider_ref: "replacement-claim" },
  ]);
});

test("Wrangler exposes mail only in the production environment", async () => {
  const config = Bun.JSONC.parse(await Bun.file(new URL("../wrangler.jsonc", import.meta.url)).text()) as {
    send_email?: unknown; vars: Record<string, unknown>; env: { production: unknown };
  };
  expect(config.send_email).toBeUndefined();
  expect(config.vars).not.toHaveProperty("MAIL_FROM");
  expect(config.vars).not.toHaveProperty("MAIL_OPERATOR_HANDOFF");
  expect(config.env.production).toMatchObject({ name: "plannearby-api", vars: { MAIL_OPERATOR_HANDOFF: "tail" } });
});

test("email start and resend fail closed without the binding or sender configuration", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const binding = env.SEND_EMAIL;
  const { batch, query } = db.calls;
  delete env.SEND_EMAIL;
  for (const sender of [env.MAIL_FROM, undefined, " ", "<MAIL_FROM>"]) {
    env.MAIL_FROM = sender;
    expect((await error(await req(start, "POST", person), 503)).code).toBe("UNAVAILABLE");
    expect((await error(await req(emailPath(attemptId, "resend"), "POST", resend(1)), 503)).code).toBe("UNAVAILABLE");
    env.SEND_EMAIL = binding;
  }
  expect(db.calls).toMatchObject({ batch, query });
  expect(wakes).toHaveLength(1);
  expect(provider).not.toHaveBeenCalled();
});

test("the explicit Bun mail fixture keeps the synthetic OTP path isolated", async () => {
  const { env, wakes, provider } = await fixture();
  const localSend = mock(async () => ({ state: "delivered" as const }));
  delete env.SEND_EMAIL;
  delete env.MAIL_FROM;
  env.OTP_MAIL_DEV = "true";
  env.OTP_DEV_LOG_CODE = "true";
  env.OTP_DEV_TEST_CODE = "123456";
  env[localMailDelivery] = { send: localSend };
  await data<EmailAttempt>(await createApp().request(`http://127.0.0.1:8787/api/v1${start}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(person),
  }, env));
  await runEffectBatch(env, wakes, now);
  expect(localSend).toHaveBeenCalledWith(expect.objectContaining({ to: person.email, syntheticOtp: "123456" }));
  expect(provider).not.toHaveBeenCalled();
});

test("auth JSON routes stop streaming at 16 KiB despite an understated Content-Length", async () => {
  const { db, env, wakes } = await fixture();
  const app = createApp();
  const { batch, query } = db.calls;
  for (const [path, method] of [
    [start, "POST"], [emailPath(randomToken(), "resend"), "POST"], [emailPath(randomToken(), "verify"), "POST"],
    ["/session/context", "POST"], ["/account/settings", "PATCH"],
  ] as const) {
    let cancelled = false, chunks = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (chunks++ === 3) controller.close();
        else controller.enqueue(new Uint8Array(9 * 1024).fill(32));
      },
      cancel() { cancelled = true; },
    });
    await error(await app.fetch(new Request(`${origin}/api/v1${path}`, {
      method, headers: { "Content-Type": "application/json", "Content-Length": "1" }, body: stream,
    }), env), 422);
    expect(cancelled).toBe(true);
  }
  expect(db.calls).toMatchObject({ batch, query });
  expect(wakes).toHaveLength(0);
});

test("Worker mail fails closed with a dev flag even when the binding is configured", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  env.OTP_MAIL_DEV = "true";
  const { batch, query } = db.calls;
  await runEffectBatch(env, wakes, now);
  expect(db.calls.batch - batch).toBe(2);
  expect(db.calls.query - query).toBe(0);
  expect(provider).not.toHaveBeenCalled();
  expect((await data<EmailAttempt>(await req(emailPath(attemptId, "status")))).delivery).toBe("failed");
});

test("operator handoff logs one line per mail and the logged code verifies", async () => {
  const { db, env, req, wakes, provider } = await fixture();
  const log = spyOn(console, "log").mockImplementation(() => {});
  delete env.SEND_EMAIL;
  delete env.MAIL_FROM;
  env.MAIL_OPERATOR_HANDOFF = "tail";
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  await runEffectBatch(env, wakes, now);
  expect(log).toHaveBeenCalledTimes(1);
  const line = JSON.parse(log.mock.calls[0]![0] as string) as { event: string; to: string; text: string };
  expect(line).toMatchObject({ event: "plannearby.mail.operator_handoff", to: person.email });
  const code = /\b\d{6}\b/.exec(line.text)![0];
  expect(await db.prepare("SELECT provider_ref FROM effect_claims WHERE effect_id = ?").bind(wakes[0]!).first<string>("provider_ref"))
    .toBe("operator-handoff");
  await data<Verified>(await req(emailPath(attemptId, "verify"), "POST", verify(code)));
  expect(provider).not.toHaveBeenCalled();
});

test("operator handoff is disabled by a fixture flag", async () => {
  const { env, req } = await fixture();
  delete env.SEND_EMAIL;
  delete env.MAIL_FROM;
  env.MAIL_OPERATOR_HANDOFF = "tail";
  env.OTP_MAIL_DEV = "false";
  expect((await error(await req(start, "POST", person), 503)).code).toBe("UNAVAILABLE");
  env.OTP_MAIL_DEV = undefined;
  env.MAIL_OPERATOR_HANDOFF = "true";
  expect((await error(await req(start, "POST", person), 503)).code).toBe("UNAVAILABLE");
});

test("a configured mail binding wins over operator handoff and nothing is logged", async () => {
  const { env, req, wakes, provider } = await fixture();
  const log = spyOn(console, "log").mockImplementation(() => {});
  env.MAIL_OPERATOR_HANDOFF = "tail";
  await data<EmailAttempt>(await req(start, "POST", person));
  await runEffectBatch(env, wakes, now);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(log).not.toHaveBeenCalled();
});

test("native revocation proof cannot authenticate, expires independently and acknowledges a lost response", async () => {
  const { db, req, code } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const input = verify(await code());
  const { credential, session } = await data<Verified>(await req(emailPath(attemptId, "verify"), "POST", input));
  const proof = session.revocationProof!;
  expect(proof).toStartWith("r1.");
  expect((await data<Verified>(await req(emailPath(attemptId, "verify"), "POST", input))).session.revocationProof).toBe(proof);
  expect((await data<SessionBootstrap>(await req("/session", "GET", undefined, auth(credential!)))).revocationProof).toBeUndefined();
  const beforeRejection = { ...db.calls };
  await error(await req("/session", "GET", undefined, auth(proof)), 401);
  await error(await req("/session", "GET", undefined, auth(proof.slice(3))), 401);
  await error(await req("/session/revoke", "POST", { sessionId: session.sessionId, proof: proof.repeat(90) }), 422);
  await error(await req("/session/revoke", "POST", { sessionId: session.sessionId, proof }, { Origin: origin }), 401);
  expect({ batch: db.calls.batch - beforeRejection.batch, query: db.calls.query - beforeRejection.query })
    .toEqual({ batch: 0, query: 1 }); // Only the structurally valid bearer reaches D1.
  await error(await req("/session/revoke", "POST", { sessionId: "wrong-session", proof }), 401);
  await data(await req("/push/installations/this-installation", "PUT", {
    operationId: "register-before-sign-out", expectedRevision: 0, payload: { token: "ExpoPushToken[this_device]", platform: "ios" },
  }, { ...auth(credential!), "X-Operation-Id": "register-before-sign-out" }));
  now = session.expiresAt + 1;
  const body = { sessionId: session.sessionId, proof };
  const before = db.calls.batch;
  expect(await data(await req("/session/revoke", "POST", body))).toEqual({ ended: true });
  expect(await data(await req("/session/revoke", "POST", body))).toEqual({ ended: true });
  expect(db.calls.batch - before).toBe(2);
  expect(await db.prepare("SELECT id, state, token_epoch FROM push_installations").first()).toEqual({
    id: "this-installation", state: "revoked", token_epoch: 1,
  });
  expect(await db.prepare("SELECT count(*) AS count FROM account_security_events WHERE kind = 'session_revoked'").first()).toEqual({ count: 1 });
});

test.each([false, true])("delayed native revocation preserves replacement push only after fresh opt-in (%s)", async (optIn) => {
  const { db, req, code } = await fixture();
  const { attemptId } = await data<EmailAttempt>(await req(start, "POST", person));
  const { credential, session } = await data<Verified>(await req(emailPath(attemptId, "verify"), "POST", verify(await code())));
  const register = (token: string, operationId: string, expectedRevision: number) => req("/push/installations/installation", "PUT", {
    operationId, expectedRevision, payload: { token: "ExpoPushToken[this_device]", platform: "ios" },
  }, { ...auth(token), "X-Operation-Id": operationId });
  await data(await register(credential!, "original-opt-in", 0));
  now++;
  const replacement = randomToken();
  await db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
    SELECT 'replacement', account_id, ?, active_context_id, device_id, ?, expires_at FROM sessions WHERE id = ?`)
    .bind(await hashSessionCredential(replacement), now, session.sessionId).run();
  expect(await data(await register(replacement, "original-opt-in", 0))).toMatchObject({ status: "replayed", tokenEpoch: 1 });
  if (optIn) expect(await data(await register(replacement, "fresh-opt-in", 1))).toMatchObject({ status: "committed", tokenEpoch: 2 });
  expect(await data(await req("/session/revoke", "POST", { sessionId: session.sessionId, proof: session.revocationProof })))
    .toEqual({ ended: true });
  expect(await db.prepare("SELECT state, session_id, token_epoch FROM push_installations").first())
    .toEqual(optIn ? { state: "active", session_id: "replacement", token_epoch: 2 }
      : { state: "revoked", session_id: session.sessionId, token_epoch: 1 });
  await error(await req("/session", "GET", undefined, auth(credential!)), 401);
});
