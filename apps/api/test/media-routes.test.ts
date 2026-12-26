import { expect, spyOn, test } from "bun:test";
import { createMediaGrantsRoute, createMediaReadGrantsRoute, mediaLimits, recoverMediaRoute, resultSchema, settleMediaRoute } from "@plannearby/api-contract";
import type { MediaUploadGrant } from "@plannearby/api-contract";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { hashSessionCredential } from "../src/modules/auth/session";
import { sweepMediaRetention } from "../src/modules/media/retention";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";
import { MemoryR2 } from "./r2";
import { replaceWorkersModule } from "./workers";

replaceWorkersModule();
const { default: worker } = await import("../src/index");

const now = Date.parse("2026-11-24T12:00:00Z");
const expiry = 7 * 86_400_000;
const base = "https://plannearby.test/api/v1/media";
const scope = { caller: "request", parentScopeId: "place" } as const;
const bytes = 1_024;
const largeBytes = 4_500_000;
const attachment = (attachmentId: string, size = bytes) => ({ attachmentId, file: { kind: "photo", mime: "image/jpeg", bytes: size } });
const requested = (attachmentId: string) => ({ attachmentId, uploadGeneration: 1 });
const settling = (attachmentId: string) => ({ ...requested(attachmentId), kind: "single" });

async function seed(db: TestD1, credentials: Record<"owner" | "visitor", string>) {
  const principals = await Promise.all(Object.entries(credentials).map(async ([id, secret]) => [id, await hashSessionCredential(secret)] as const));
  await db.batch([
    ...principals.flatMap(([id, digest]) => [
      db.prepare("INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES (?, ?, 1, 'active')").bind(id, `${id}@example.test`),
      db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES (?, ?, 'customer')").bind(`${id}-context`, id),
      db.prepare("INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at) VALUES (?, ?, ?, ?, 'device', 1, ?)")
        .bind(`${id}-session`, id, digest, `${id}-context`, now + 3 * expiry),
    ]),
    db.prepare("INSERT INTO operating_areas VALUES ('area', 'Fixture', 'Europe/Lisbon', '[0]')"),
    db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('provider', 'Provider LLC', 'Provider', 'work@example.test', 'area', 'approved')`),
    db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, state) VALUES ('place', 'owner', 'Home', 'Address', 'pending_location')`),
    db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'owner', 1, 1)"),
    db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'owner',
      pin = '{"latitude":0,"longitude":0}' WHERE id = 'place'`),
    db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
      VALUES ('request-grant', 'place', 'owner', 'request', 'owner', 1)`),
    db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, origin, state) VALUES
      ('job', 'BB-JOB', 'provider', 'place', 'owner', 'plannearby', 'open'),
      ('other-job', 'BB-OTHER', 'provider', 'place', 'owner', 'plannearby', 'open')`),
    db.prepare(`INSERT INTO requests (job_id, original_text, arrival_arrangement, submitted_at) VALUES
      ('job', 'Work', 'requester', 1), ('other-job', 'Other work', 'requester', 1)`),
  ]);
}

async function fixture() {
  const db = await createTestD1();
  const app = createApp();
  // Expose failure evidence without changing the production envelope.
  app.onError((error) => { throw error; });
  const r2 = new MemoryR2();
  const env = { DB: db, EVIDENCE: r2.binding, OTP_HMAC_KEY: "a-test-only-file-signing-key-of-32-bytes" } as Bindings;
  const credentials = { owner: "A".repeat(43), visitor: `${"B".repeat(42)}A` };
  try { await seed(db, credentials); } catch (error) { db.close(); throw error; }
  const clock = spyOn(Date, "now").mockReturnValue(now);
  const request = async (path: string, body: unknown, as: keyof typeof credentials = "owner") => {
    const response = await app.request(`${base}${path}`, {
      method: "POST", headers: { Authorization: `Bearer ${credentials[as]}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    }, env);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    return { status: response.status, json: await response.json() };
  };
  async function call(path: string, body: unknown, batches: number, operations: string[] = [], as?: keyof typeof credentials) {
    const before = { ...db.calls }, objects = r2.calls.length;
    const response = await request(path, body, as);
    expect(response.status).not.toBe(500);
    expect(db.calls.batch - before.batch).toBe(batches);
    expect(db.calls.query - before.query).toBe(0);
    expect(r2.calls.slice(objects)).toEqual(operations);
    return response;
  }
  const send = async (url: string, init?: RequestInit) => app.request(url, init, env);
  async function upload(grant: MediaUploadGrant, content = new Uint8Array(bytes).fill(7)) {
    return send(grant.url, { method: "PUT", body: content, headers: { ...grant.headers, "Content-Length": String(content.byteLength) } });
  }
  return { app, db, r2, env, clock, request, call, send, upload, close() { db.close(); clock.mockRestore(); } };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function withFixture(run: (f: Fixture) => Promise<void>) {
  const f = await fixture();
  try { await run(f); } finally { f.close(); }
}

const grantResult = resultSchema(createMediaGrantsRoute.output);
const settleResult = resultSchema(settleMediaRoute.output);
const readResult = resultSchema(createMediaReadGrantsRoute.output);
const recoverResult = resultSchema(recoverMediaRoute.output);

async function firstGrant(f: Fixture, id: string, size = bytes) {
  const outcome = grantResult.parse((await f.call("/grants", { stageId: "draft", scope, files: [attachment(id, size)] }, 1)).json);
  if (!outcome.ok || outcome.data.grants[0]?.state !== "uploading") throw new Error("Missing grant");
  return outcome.data.grants[0].grant;
}

async function linkedPhoto(f: Fixture, content: Uint8Array<ArrayBuffer>) {
  expect((await f.upload(await firstGrant(f, "photo", content.byteLength), content)).status).toBe(200);
  await f.call("/settle", { stageId: "draft", files: [settling("photo")] }, 2, ["head"]);
  await f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'photo')").run();
  const read = { scope: { caller: "request", parentScopeId: "job" }, attachmentIds: ["photo"] };
  const result = readResult.parse((await f.call("/read-grants", read, 1)).json);
  if (!result.ok || result.data.grants[0]?.state !== "ready") throw new Error("No read grant");
  return result.data.grants[0];
}

test("one PUT per file, batched settle, ready skip, and current exact-link read grants", () => withFixture(async (f) => {
  const primary = await firstGrant(f, "primary");
  expect(primary.url).toMatch(/^https:\/\/plannearby\.test\/api\/v1\/media\/evidence\/[0-9a-f]{32}\?/);
  expect(primary).toMatchObject({ method: "PUT", expiresAt: now + 600_000,
    headers: { "If-None-Match": "*", "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" } });
  expect((await f.upload(primary)).status).toBe(200);
  const file = { ...attachment("primary"), refresh: { uploadGeneration: 1 } };
  for (const later of [599_000, 600_000]) {
    f.clock.mockReturnValue(now + later);
    expect((await f.call("/grants", { stageId: "draft", scope, files: [file] }, 1)).json)
      .toMatchObject({ data: { grants: [{ grant: { expiresAt: now + later + 600_000 } }] } });
  }

  const second = await firstGrant(f, "second");
  await firstGrant(f, "unready");
  await f.upload(second);
  const files = [settling("primary"), settling("second")];
  const settled = settleResult.parse((await f.call("/settle", { stageId: "draft", files }, 2, ["head", "head"])).json);
  const acknowledgements = ["primary", "second"].map((id) => ({ ...requested(id), state: "ready" }));
  expect(settled).toMatchObject({ ok: true, data: { acknowledgements } });
  expect((await f.call("/settle", { stageId: "draft", files }, 1)).json).toMatchObject({ ok: true, data: { acknowledgements } });
  await f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'primary'), ('job', 'unready')").run();
  const read = { scope: { caller: "request", parentScopeId: "job" }, attachmentIds: ["primary", "second", "unready"] };
  const result = readResult.parse((await f.call("/read-grants", read, 1)).json);
  if (!result.ok || result.data.grants[0]?.state !== "ready") throw new Error("No read grant");
  expect(result.data.grants).toEqual([expect.objectContaining({ state: "ready", method: "GET", attachmentId: "primary" }),
    { state: "unavailable", attachmentId: "second" }, { state: "unavailable", attachmentId: "unready" }]);
  expect((await f.call("/read-grants", read, 1, [], "visitor")).json).toMatchObject({ data: { grants: read.attachmentIds.map((attachmentId) => ({ attachmentId, state: "unavailable" })) } });
  expect((await f.call("/read-grants", { ...read, scope: { caller: "request", parentScopeId: "other-job" } }, 1)).json)
    .toMatchObject({ data: { grants: read.attachmentIds.map((attachmentId) => ({ attachmentId, state: "unavailable" })) } });
  expect((await f.call("/grants", { stageId: "foreign", scope, files: [attachment("foreign-file")] }, 1, [], "visitor")).status).toBe(404);
  expect((await f.call("/settle", { stageId: "draft", files }, 1, [], "visitor")).status).toBe(404);
}));

test("an account reserves at most 300 files and 500 MiB in any 24 hours, in all its contexts and linked files included", () => withFixture(async (f) => {
  const day = 86_400_000;
  // The stage belongs to another context of the account; the files are linked, so they are no longer pending.
  await f.db.batch([
    f.db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES ('member', 'provider', 'owner', 'active')"),
    f.db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
      VALUES ('role', 'member', 'provider', 'owner', 'foreman', 1)`),
    f.db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
      VALUES ('owner-foreman', 'owner', 'foreman', 'provider', 'role')`),
    f.db.prepare("INSERT INTO media_stages VALUES ('used', 'owner-foreman', 'chat', 'thread', ?, ?)").bind(now - 7 * day, now + 1),
  ]);
  const used = (count: number, size: number, at: number) => f.db.batch([
    f.db.prepare("DELETE FROM request_attachments WHERE attachment_id GLOB 'used-*'"),
    f.db.prepare("DELETE FROM attachments WHERE stage_id = 'used'"),
    f.db.prepare(`WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO attachments (id, stage_id, object_key, mime, bytes, retention_class, state, etag, created_at)
      SELECT 'used-' || i, 'used', 'fixture/' || i, 'image/jpeg', ?, 'ordinary', 'ready', 'etag', ? FROM n`).bind(count, size, at),
    f.db.prepare("INSERT INTO request_attachments SELECT 'job', id FROM attachments WHERE stage_id = 'used'"),
  ]);
  const reserve = async (id: string, size = bytes) =>
    (await f.call("/grants", { stageId: "draft", scope, files: [attachment(id, size)] }, 1)).status;
  await used(299, 1, now - day + 1);
  expect(await reserve("last")).toBe(200);
  expect(await reserve("over")).toBe(409);
  expect(await reserve("last")).toBe(200); // A new URL for a reserved file is not a new file.
  expect(await f.db.prepare("SELECT count(*) AS n FROM attachments WHERE id = 'over'").first("n")).toBe(0);
  f.clock.mockReturnValue(now + 1);
  expect(await reserve("over")).toBe(200);
  f.clock.mockReturnValue(now);

  await used(99, mediaLimits.photoBytes, now - 1);
  expect(await reserve("large", mediaLimits.photoBytes)).toBe(409);
  expect(await reserve("fits", mediaLimits.photoBytes - 2 * bytes)).toBe(200);
  expect(await reserve("full", 1)).toBe(409);
}));

test("the voice reservation caps bytes at a 90-second device recording budget, regardless of declared duration", () => withFixture(async (f) => {
  const voice = (bytes: number) => ({
    stageId: "voice-draft", scope,
    files: [{ attachmentId: "voice", file: { kind: "voice", mime: "audio/mp4", bytes, durationMs: 1_000 } }],
  });
  expect((await f.call("/grants", voice(mediaLimits.voiceBytes + 1), 0)).json)
    .toMatchObject({ ok: false, error: { code: "VALIDATION_FAILED" } });
  const granted = grantResult.parse((await f.call("/grants", voice(mediaLimits.voiceBytes), 1)).json);
  if (!granted.ok || granted.data.grants[0]?.state !== "uploading") {
    throw new Error("Missing voice grant");
  }
  const { grant } = granted.data.grants[0];
  expect((await f.upload(grant, new Uint8Array(mediaLimits.voiceBytes + 1))).status).toBe(403);
  await f.r2.put(new URL(grant.url).pathname.slice("/api/v1/media/".length), new Uint8Array(mediaLimits.voiceBytes + 1),
    { httpMetadata: { contentType: "audio/mp4", cacheControl: "private, no-store" } });
  expect((await f.call("/settle", { stageId: "voice-draft", files: [settling("voice")] }, 2, ["head"])).json)
    .toMatchObject({ data: { acknowledgements: [{ state: "rejected" }] } });
}));

test("request media signatures cannot outlive either the handoff or the recipient's intake grant", () => withFixture(async (f) => {
  const handoffEnds = now + 65_000;
  const grantEnds = now + 23_000;
  await f.upload(await firstGrant(f, "handoff-photo"));
  await f.call("/settle", { stageId: "draft", files: [settling("handoff-photo")] }, 2, ["head"]);
  await f.db.batch([
    f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'handoff-photo')"),
    f.db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES ('member', 'provider', 'visitor', 'active')"),
    f.db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
      VALUES ('foreman-role', 'member', 'provider', 'visitor', 'foreman', 1)`),
    f.db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
      VALUES ('foreman-context', 'visitor', 'foreman', 'provider', 'foreman-role')`),
    f.db.prepare("UPDATE sessions SET active_context_id = 'foreman-context' WHERE id = 'visitor-session'"),
    f.db.prepare(`INSERT INTO job_handoffs (id, job_id, business_id, recipient_id, policy, offered_at, expires_at, state)
      VALUES ('handoff', 'job', 'provider', 'member', 'standard', 1, ?, 'offered')`).bind(handoffEnds),
    f.db.prepare(`INSERT INTO job_grants (job_id, context_id, capability, valid_from, valid_until)
      VALUES ('job', 'foreman-context', 'intake', 1, ?)`).bind(now + 120_000),
  ]);
  const read = () => f.call("/read-grants", { scope: { caller: "request", parentScopeId: "job" }, attachmentIds: ["handoff-photo"] },
    1, [], "visitor");
  for (const expiresAt of [handoffEnds, grantEnds]) {
    if (expiresAt === grantEnds) await f.db.batch([
      f.db.prepare("UPDATE job_grants SET valid_until = ? WHERE job_id = 'job' AND capability = 'intake'").bind(grantEnds),
    ]);
    const body = readResult.parse((await read()).json);
    expect(body).toMatchObject({ data: { grants: [{ state: "ready", expiresAt }] } });
    if (!body.ok || body.data.grants[0]?.state !== "ready") throw new Error("Missing handoff media grant");
    f.clock.mockReturnValue(expiresAt - 1);
    expect((await f.send(body.data.grants[0].url)).status).toBe(200);
    f.clock.mockReturnValue(expiresAt);
    expect((await f.send(body.data.grants[0].url)).status).toBe(403);
    f.clock.mockReturnValue(now);
  }
  f.clock.mockReturnValue(grantEnds);
  expect((await read()).json).toMatchObject({ data: { grants: [{ state: "unavailable" }] } });
}));

test("an altered, expired or misused file URL is refused before D1 and R2", () => withFixture(async (f) => {
  const grant = await firstGrant(f, "waiting");
  const { url: readUrl } = await linkedPhoto(f, new Uint8Array(bytes).fill(7));
  const put = { method: "PUT", headers: { ...grant.headers, "Content-Length": String(bytes) } };
  const refused = async (url: string, init: RequestInit = {}) => {
    const calls = f.r2.calls.length, d1 = { ...f.db.calls };
    const response = await f.send(url, init.method === "PUT" ? { body: new Uint8Array(bytes), ...init } : init);
    expect({ url, init, status: response.status, body: await response.text() }).toEqual({ url, init, status: 403, body: "" });
    expect(f.r2.calls.length).toBe(calls);
    expect(f.db.calls).toEqual(d1);
  };
  for (const [url, init] of [[grant.url, put], [readUrl, {}]] as const) {
    const { pathname, searchParams } = new URL(url);
    const bump = (name: string) => url.replace(`&${name}=${searchParams.get(name)}`, `&${name}=${Number(searchParams.get(name)) + 1}`);
    const name = pathname.slice(-32);
    const signature = searchParams.get("s")!;
    const altered = [url.replace("image/jpeg", "image/png"), url.replace("image/jpeg", "text/html"), url.replace("image/jpeg", "image%2Fjpeg"),
      bump("n"), bump("e"), url.replace(name, (name.startsWith("0") ? "1" : "0") + name.slice(1)), url.replace(name, "x"),
      url.replace(signature, (signature.startsWith("A") ? "B" : "A") + signature.slice(1)), url.replace(signature, ""), url.slice(0, -1),
      `${url}=`, `${url}&t=image/png`, url.replace("?", "?t=image/png&"), url.split("?")[0]!];
    expect(new Set([url, ...altered]).size).toBe(altered.length + 1);
    for (const next of altered) await refused(next, init);
  }
  for (const method of ["GET", "HEAD", "POST", "DELETE", "OPTIONS"]) await refused(grant.url, { method });
  for (const method of ["HEAD", "POST", "DELETE", "OPTIONS"]) await refused(readUrl, { method });
  await refused(readUrl, put);
  const { "Content-Type": type, "Content-Length": length, ...rest } = put.headers;
  for (const headers of [{ ...put.headers, "Content-Type": "text/html" }, { ...rest, "Content-Length": length },
    { ...put.headers, "Content-Length": String(bytes + 1) }, { ...rest, "Content-Type": type }]) await refused(grant.url, { ...put, headers });
  await refused(grant.url, { ...put, body: null });
  f.clock.mockReturnValue(grant.expiresAt);
  await refused(grant.url, put);
  await refused(readUrl);
}));

test("replaying an upload URL keeps the first bytes, and a loop on it is stopped before R2", () => withFixture(async (f) => {
  const grant = await firstGrant(f, "once");
  const d1 = { ...f.db.calls };
  expect((await f.upload(grant)).status).toBe(200);
  expect(f.db.calls).toEqual(d1);
  expect((await f.upload(grant, new Uint8Array(bytes).fill(9))).status).toBe(412);
  expect([...f.r2.objects.values()].map((stored) => stored.bytes)).toEqual([new Uint8Array(bytes).fill(7)]);
  f.r2.put = async () => { throw new Error("R2 is down"); };
  expect((await f.upload(grant)).status).toBe(503);

  const config = Bun.JSONC.parse(await Bun.file(new URL("../wrangler.jsonc", import.meta.url)).text()) as
    Record<"r2_buckets", unknown> & { env: { production: Record<"r2_buckets", unknown> } };
  expect(config.env.production.r2_buckets).toEqual(config.r2_buckets); // Wrangler does not inherit it.
  const keys: string[] = [];
  f.env.MEDIA_UPLOAD_LIMIT = { async limit({ key }) { keys.push(key); return { success: false }; } };
  expect((await f.upload(grant)).status).toBe(429);
  expect(keys).toEqual([...f.r2.objects.keys()]);
}));

test("an upload overtaken by another to the same URL does not replace its file", () => withFixture(async (f) => {
  const grant = await firstGrant(f, "twice");
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const body = new ReadableStream({
    async pull(controller) {
      started.resolve();
      await release.promise;
      controller.enqueue(new Uint8Array(bytes).fill(9));
      controller.close();
    },
  }, { highWaterMark: 0 });
  const overtaken = f.send(grant.url, { method: "PUT", body, headers: { ...grant.headers, "Content-Length": String(bytes) } });
  await started.promise;
  try { expect((await f.upload(grant)).status).toBe(200); } finally { release.resolve(); }
  expect((await overtaken).status).toBe(412);
  expect([...f.r2.objects.values()].map((stored) => stored.bytes)).toEqual([new Uint8Array(bytes).fill(7)]);
}));

test("a file is served whole or by range, only as its own type and never as a document", () => withFixture(async (f) => {
  const content = Uint8Array.from({ length: bytes }, (_, i) => i % 251);
  const { url } = await linkedPhoto(f, content);
  const get = async (range?: string) => {
    const calls = f.r2.calls.length, d1 = { ...f.db.calls };
    const response = await f.send(url, range === undefined ? {} : { headers: { Range: range } });
    expect(f.db.calls).toEqual(d1);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "referrer-policy": "no-referrer",
      "cross-origin-resource-policy": "same-origin", "cache-control": "private, no-store", "accept-ranges": "bytes",
    });
    return { response, reads: f.r2.calls.length - calls, body: new Uint8Array(await response.arrayBuffer()) };
  };
  for (const range of [undefined, "bytes=5-2", "bytes=-", "bytes=0-1,4-5", "items=0-1"]) {
    const { response, body } = await get(range);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("Content-Length")).toBe(String(bytes));
    expect(body).toEqual(content);
  }
  for (const [range, first, last] of [["bytes=0-1", 0, 1], ["bytes=1000-", 1_000, 1_023], ["bytes=-24", 1_000, 1_023],
    ["bytes=1000-9999", 1_000, 1_023], ["bytes=-9999", 0, 1_023], ["bytes=1023-1023", 1_023, 1_023]] as const) {
    const { response, body } = await get(range);
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe(`bytes ${first}-${last}/${bytes}`);
    expect(response.headers.get("Content-Length")).toBe(String(last - first + 1));
    expect(body).toEqual(content.slice(first, last + 1));
  }
  for (const range of ["bytes=1024-", "bytes=1024-2000", "bytes=-0"]) {
    const { response, reads } = await get(range);
    expect([response.status, response.headers.get("Content-Range"), reads]).toEqual([416, `bytes */${bytes}`, 0]);
  }
  f.r2.objects.clear();
  expect((await get()).response.status).toBe(404);
}));

test("a photo over 4 MiB takes one PUT and recovers whatever the installed app says is unknown", () => withFixture(async (f) => {
  const grant = await firstGrant(f, "large", largeBytes);
  const { head } = f.r2;
  f.r2.head = async () => { throw new Error("R2 is down"); };
  expect((await f.upload(grant, new Uint8Array(largeBytes))).status).toBe(200);
  expect((await f.call("/settle", { stageId: "draft", files: [settling("large")] }, 1)).json)
    .toMatchObject({ data: { acknowledgements: [{ state: "verifying" }] } });
  f.r2.head = head;
  f.clock.mockReturnValue(now + 125_000);
  const recover = async (unknown: string, batches: number, operations: string[] = []) => recoverResult.parse((await f.call("/recover",
    { stageId: "draft", files: [{ ...requested("large"), unknown }] }, batches, operations)).json);
  expect(await recover("completion", 2, ["head"])).toMatchObject({ data: { files: [{ state: "ready" }] } });
  for (const unknown of ["put", "parts", "completion"]) {
    expect(await recover(unknown, 1)).toMatchObject({ data: { files: [{ state: "ready" }] } });
  }
}));

test("settle claims once even when two requests share the same clock", () => withFixture(async (f) => {
  await f.upload(await firstGrant(f, "pending"));
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const { head } = f.r2;
  f.r2.head = async (key) => {
    entered.resolve();
    await release.promise;
    return head.call(f.r2, key);
  };
  const body = { stageId: "draft", files: [settling("pending")] };
  const first = f.request("/settle", body);
  await Promise.race([entered.promise, first.then(() => { throw new Error("No claim"); })]);
  try {
    expect((await f.call("/settle", body, 1)).json).toMatchObject({ data: { acknowledgements: [{ state: "verifying" }] } });
  } finally { release.resolve(); }
  expect((await first).json).toMatchObject({ data: { acknowledgements: [{ state: "ready" }] } });
  expect(f.r2.calls).toEqual(["put", "head"]);
}));

test("retention expires unattached uploads and a withdrawn request's released files, never a record's media or a held file", () => withFixture(async (f) => {
  const ids = ["unlinked", "kept", "scheduled", "released", "held"];
  for (const id of ids) await f.upload(await firstGrant(f, id));
  await f.call("/settle", { stageId: "draft", files: ids.map(settling) }, 2, ids.map(() => "head"));
  await f.db.batch([
    f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'kept'), ('job', 'scheduled')"),
    // A date on a linked row cannot come from any code now; the sweep must still leave the row alone.
    f.db.prepare("UPDATE attachments SET delete_after = ? WHERE id IN ('scheduled', 'released', 'held')").bind(now + expiry),
    f.db.prepare("INSERT INTO retention_holds (id, record_kind, record_id, reason, review_at) VALUES ('hold', 'attachment', 'held', 'case', ?)").bind(now + expiry),
  ]);
  const before = { ...f.db.calls };
  await sweepMediaRetention(f.env, now + expiry + 30 * 60_000);
  expect(f.db.calls.batch - before.batch).toBe(2);
  expect(f.db.calls.query - before.query).toBe(0);
  expect(f.r2.deletions).toHaveLength(1);
  expect(f.r2.deletions[0]).toHaveLength(2);
  expect(f.r2.objects.size).toBe(3);
  const result = await f.db.prepare("SELECT id, state FROM attachments ORDER BY id").all();
  expect(result.results).toEqual([{ id: "held", state: "ready" }, { id: "kept", state: "ready" },
    { id: "released", state: "expired" }, { id: "scheduled", state: "ready" }, { id: "unlinked", state: "expired" }]);
  const passes = f.db.calls.batch;
  await sweepMediaRetention(f.env, now + expiry + 30 * 60_000);
  expect(f.db.calls.batch - passes).toBe(1);
  expect(f.r2.deletions).toHaveLength(1);
}));

test("the hourly run deletes an abandoned upload and one a withdrawal released, and a linked photo stays readable", () => withFixture(async (f) => {
  for (const id of ["abandoned", "withdrawn", "linked"]) await f.upload(await firstGrant(f, id));
  await f.call("/settle", { stageId: "draft", files: ["withdrawn", "linked"].map(settling) }, 2, ["head", "head"]);
  await f.db.batch([
    f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'linked')"),
    f.db.prepare("UPDATE attachments SET delete_after = ? WHERE id = 'withdrawn'").bind(now),
  ]);
  const states = async () => Object.fromEntries((await f.db.prepare("SELECT id, state FROM attachments").all<{ id: string; state: string }>())
    .results.map(({ id, state }) => [id, state]));
  const run = async (time: number) => {
    f.clock.mockReturnValue(time);
    await worker.scheduled({ scheduledTime: time, cron: "* * * * *", noRetry() {} }, f.env);
  };
  await run(now + 59 * 60_000);
  expect(f.r2.deletions).toEqual([]);
  await run(now + 60 * 60_000);
  expect(await states()).toEqual({ abandoned: "uploading", withdrawn: "expired", linked: "ready" });
  await run(now + expiry);
  expect(await states()).toEqual({ abandoned: "uploading", withdrawn: "expired", linked: "ready" });
  await run(now + expiry + 60 * 60_000);
  expect(await states()).toEqual({ abandoned: "expired", withdrawn: "expired", linked: "ready" });
  expect(f.r2.deletions.map((keys) => keys.length)).toEqual([1, 1]);
  const read = readResult.parse((await f.call("/read-grants", { scope: { caller: "request", parentScopeId: "job" }, attachmentIds: ["linked"] }, 1)).json);
  if (!read.ok || read.data.grants[0]?.state !== "ready") throw new Error("No read grant");
  expect((await f.send(read.data.grants[0].url)).status).toBe(200);
}));

test("a withdrawn file goes for good only once no upload URL for it can still store anything", () => withFixture(async (f) => {
  const grant = await firstGrant(f, "withdrawn");
  expect((await f.upload(grant)).status).toBe(200);
  await f.call("/settle", { stageId: "draft", files: [settling("withdrawn")] }, 2, ["head"]);
  await f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'withdrawn')").run();
  await f.db.batch([
    f.db.prepare("DELETE FROM request_attachments"),
    f.db.prepare("UPDATE attachments SET delete_after = ? WHERE id = 'withdrawn'").bind(now),
  ]);
  const read = { scope: { caller: "request", parentScopeId: "job" }, attachmentIds: ["withdrawn"] };
  expect((await f.call("/read-grants", read, 1)).json).toMatchObject({ data: { grants: [{ state: "unavailable" }] } });
  expect((await f.call("/grants", { stageId: "draft", scope, files: [attachment("withdrawn")] }, 1)).json)
    .toMatchObject({ data: { grants: [{ state: "expired" }] } });

  for (const wait of [0, 10, 29]) {
    await sweepMediaRetention(f.env, now + wait * minute);
    expect(f.r2.objects.size).toBe(1);
  }
  f.clock.mockReturnValue(grant.expiresAt - 1);
  expect((await f.upload(grant)).status).toBe(412);
  await sweepMediaRetention(f.env, now + 30 * minute);
  expect(f.r2.objects.size).toBe(0);
  f.clock.mockReturnValue(now + 30 * minute);
  expect((await f.upload(grant)).status).toBe(403);
}));

const minute = 60_000;
async function uploadInProgress(f: Fixture, id: string, onStored = async () => {}) {
  const grant = await firstGrant(f, id);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const tasks: Promise<unknown>[] = [];
  const body = new ReadableStream({
    async pull(controller) {
      started.resolve();
      await release.promise;
      controller.enqueue(new Uint8Array(bytes));
      controller.close();
    },
  }, { highWaterMark: 0 });
  const { put } = f.r2;
  f.r2.put = async (...args) => {
    const stored = await put.apply(f.r2, args);
    await onStored();
    return stored;
  };
  const response = f.app.request(grant.url, { method: "PUT", body, headers: { ...grant.headers, "Content-Length": String(bytes) } }, f.env,
    { props: {}, waitUntil(task: Promise<unknown>) { tasks.push(task); }, passThroughOnException() {} } as unknown as ExecutionContext);
  await started.promise;
  f.r2.put = put;
  return { grant, response, tasks, end(time: number) { f.clock.mockReturnValue(time); release.resolve(); } };
}
const row = (f: Fixture, id: string) => f.db.prepare("SELECT state, delete_after FROM attachments WHERE id = ?").bind(id).first();

test("a late upload keeps its file when a settle finds it at the same moment", () => withFixture(async (f) => {
  const late = await uploadInProgress(f, "late", async () => {
    expect((await f.request("/settle", { stageId: "draft", files: [settling("late")] })).json)
      .toMatchObject({ data: { acknowledgements: [{ state: "ready" }] } });
  });
  late.end(late.grant.expiresAt + 21 * minute);
  expect((await late.response).status).toBe(200);
  await f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'late')").run();
  expect(await row(f, "late")).toEqual({ state: "ready", delete_after: null });
  await sweepMediaRetention(f.env, now + 2 * expiry);
  expect(f.r2.objects.size).toBe(1);
}));

for (const outcome of ["stored", "unknown", "cut off"] as const) {
  test(`a file that a late upload brings back after its deletion goes again, and a failed removal is retried: ${outcome}`, () => withFixture(async (f) => {
    const late = await uploadInProgress(f, "withdrawn", async () => { if (outcome === "unknown") throw new Error("No answer from R2"); });
    expect((await f.upload(late.grant)).status).toBe(200);
    await f.call("/settle", { stageId: "draft", files: [settling("withdrawn")] }, 2, ["head"]);
    await f.db.prepare("UPDATE attachments SET delete_after = ? WHERE id = 'withdrawn'").bind(now).run();
    await sweepMediaRetention(f.env, now + 60 * minute);
    expect(f.r2.objects.size).toBe(0);
    const queries = f.db.calls.query, end = now + 61 * minute;
    late.end(end);
    // The platform drops the response of a sender who hung up and keeps only what waitUntil holds.
    if (outcome === "cut off") await Promise.all(late.tasks);
    else expect((await late.response).status).toBe(outcome === "unknown" ? 503 : 200);
    expect(f.db.calls.query - queries).toBe(1);
    expect(f.r2.objects.size).toBe(1);
    expect(await row(f, "withdrawn")).toEqual({ state: "expired", delete_after: end });

    const { delete: remove } = f.r2;
    f.r2.delete = async () => { throw new Error("R2 is down"); };
    await expect(sweepMediaRetention(f.env, now + 120 * minute)).rejects.toThrow("R2 is down");
    f.r2.delete = remove;
    await sweepMediaRetention(f.env, now + 180 * minute);
    expect(f.r2.objects.size).toBe(0);
    expect(await row(f, "withdrawn")).toEqual({ state: "expired", delete_after: null });
  }));
}

test("a settle or recover that began before a deletion cannot make the deleted upload ready", () => withFixture(async (f) => {
  const { head } = f.r2;
  for (const [path, clock] of [["/settle", now], ["/recover", now + 3 * minute]] as const) {
    const id = path.slice(1);
    f.clock.mockReturnValue(clock);
    await f.upload(await firstGrant(f, id));
    f.r2.head = async (key) => {
      await f.db.prepare("UPDATE attachments SET delete_after = ? WHERE id = ?").bind(clock + 1, id).run();
      return head.call(f.r2, key);
    };
    const file = path === "/settle" ? settling(id) : { ...requested(id), unknown: "put" };
    await f.request(path, { stageId: "draft", files: [file] });
    expect(await row(f, id)).toEqual({ state: "verifying", delete_after: clock + 1 });
    f.clock.mockReturnValue(clock + 1);
    expect((await f.request("/recover", { stageId: "draft", files: [{ ...requested(id), unknown: "put" }] })).json)
      .toMatchObject({ data: { files: [{ state: "expired" }] } });
  }
}));

test("a full sweep goes on to one more batch and takes a person's own deletion before any older abandoned upload", () => withFixture(async (f) => {
  const later = now + 2 * expiry;
  await f.db.batch([
    f.db.prepare("INSERT INTO media_stages VALUES ('old', 'owner-context', 'request', 'place', ?, ?)").bind(now, now + expiry),
    f.db.prepare(`WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < 1200)
      INSERT INTO attachments (id, stage_id, object_key, mime, bytes, retention_class, state, delete_after)
      SELECT 'old-' || i, 'old', 'fixture/' || i, 'image/jpeg', 1, 'unlinked', 'uploading', iif(i = 1200, ?, NULL) FROM n`).bind(later - 3_600_000),
  ]);
  const sweep = async () => {
    const batches = f.db.calls.batch, deletions = f.r2.deletions.length;
    await sweepMediaRetention(f.env, later);
    return { batches: f.db.calls.batch - batches, deleted: f.r2.deletions.slice(deletions).map((keys) => keys.length) };
  };
  expect(await sweep()).toEqual({ batches: 4, deleted: [500, 500] });
  expect(f.r2.deletions[0]).toContain("fixture/1200");
  expect(await sweep()).toEqual({ batches: 2, deleted: [200] });
  expect(await sweep()).toEqual({ batches: 1, deleted: [] });
  expect(new Set(f.r2.deletions.flat()).size).toBe(1_200);
}));

test("without a bucket binding, every media route and the sweep answer without spending a D1 call", () => withFixture(async (f) => {
  delete f.env.EVIDENCE;
  const settle = { stageId: "draft", files: [settling("absent")] };
  const recover = { stageId: "draft", files: [{ ...requested("absent"), unknown: "put" }] };
  for (const [path, body] of [["/grants", { stageId: "draft", scope, files: [attachment("absent")] }],
    ["/settle", settle], ["/recover", recover],
    ["/read-grants", { scope, attachmentIds: ["absent"] }]] as const) {
    expect((await f.call(path, body, 0)).status).toBe(503);
  }
  const before = { ...f.db.calls };
  await sweepMediaRetention(f.env, now + expiry);
  expect(f.db.calls).toEqual(before);
}));

test("closing a job schedules no deletion: the media stays readable and the sweep leaves it", () => withFixture(async (f) => {
  const far = now + 400 * 86_400_000;
  await f.upload(await firstGrant(f, "linked"));
  await f.call("/settle", { stageId: "draft", files: [settling("linked")] }, 2, ["head"]);
  await f.db.batch([
    f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'linked')"),
    f.db.prepare("UPDATE attachments SET retention_class = 'ordinary' WHERE id = 'linked'"),
    f.db.prepare("UPDATE sessions SET expires_at = ? WHERE id = 'owner-session'").bind(far + expiry),
    f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(now),
  ]);
  expect(await f.db.prepare("SELECT delete_after FROM attachments WHERE id = 'linked'").first("delete_after")).toBeNull();
  const read = () => f.call("/read-grants", { scope: { caller: "request", parentScopeId: "job" }, attachmentIds: ["linked"] }, 1);
  f.clock.mockReturnValue(far);
  expect((await read()).json).toMatchObject({ data: { grants: [{ state: "ready" }] } });
  await f.db.batch([f.db.prepare("UPDATE jobs SET state = 'open', closed_at = NULL WHERE id = 'job'")]);
  await f.db.batch([f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(far)]);
  expect(await f.db.prepare("SELECT delete_after FROM attachments WHERE id = 'linked'").first("delete_after")).toBeNull();
  await sweepMediaRetention(f.env, far + 10 * 365 * 86_400_000);
  expect(f.r2.deletions).toEqual([]);
  expect(f.r2.objects.size).toBe(1);
  expect(await f.db.prepare("SELECT state FROM attachments WHERE id = 'linked'").first("state")).toBe("ready");
}));

test("an attachment shared by two jobs keeps every link when both close", () => withFixture(async (f) => {
  const far = now + 400 * 86_400_000;
  await f.upload(await firstGrant(f, "reused"));
  await f.call("/settle", { stageId: "draft", files: [settling("reused")] }, 2, ["head"]);
  await f.db.batch([
    f.db.prepare("INSERT INTO request_attachments VALUES ('job', 'reused')"),
    f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(now),
    f.db.prepare("INSERT INTO request_attachments VALUES ('other-job', 'reused')"),
    f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'other-job'").bind(now + 60_000),
    f.db.prepare("UPDATE sessions SET expires_at = ? WHERE id = 'owner-session'").bind(far + expiry),
  ]);
  expect(await f.db.prepare("SELECT delete_after FROM attachments WHERE id = 'reused'").first("delete_after")).toBeNull();
  f.clock.mockReturnValue(far);
  for (const parentScopeId of ["job", "other-job"]) {
    expect((await f.call("/read-grants", { scope: { caller: "request", parentScopeId }, attachmentIds: ["reused"] }, 1)).json)
      .toMatchObject({ data: { grants: [{ state: "ready" }] } });
  }
}));

test("closing a job keeps progress media and the update photo that shares it", () => withFixture(async (f) => {
  const far = now + 400 * 86_400_000;
  await f.db.batch([
    f.db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES ('foreman', 'provider', 'visitor', 'active')"),
    f.db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
      VALUES ('role', 'foreman', 'provider', 'visitor', 'foreman', 1)`),
    f.db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
      VALUES ('foreman-context', 'visitor', 'foreman', 'provider', 'role')`),
    f.db.prepare("UPDATE sessions SET active_context_id = 'foreman-context' WHERE id = 'visitor-session'"),
    f.db.prepare("UPDATE sessions SET expires_at = ?").bind(far + expiry),
    f.db.prepare("UPDATE jobs SET accountable_foreman_membership_id = 'foreman' WHERE id = 'job'"),
    f.db.prepare("INSERT INTO visits (id, job_id, kind, state) VALUES ('visit', 'job', 'work', 'booked')"),
    f.db.prepare(`INSERT INTO visit_windows (id, visit_id, starts_at, ends_at, expires_at, provider_authorized, proposed_at,
      proposed_by, confirmed_at, confirmed_by, state) VALUES ('window', 'visit', 10, 20, 9, 1, 1, 'visitor', 2, 'owner', 'confirmed')`),
    f.db.prepare(`INSERT INTO shifts (id, visit_id, starts_at, ends_at, skill, briefing_language, state)
      VALUES ('shift', 'visit', 10, 20, 'work', 'en', 'active')`),
    f.db.prepare("INSERT INTO shift_slots (id, shift_id, number, is_lead) VALUES ('slot', 'shift', 1, 1)"),
    f.db.prepare(`INSERT INTO assignments (id, slot_id, worker_membership_id, source, state, confirmed_by, confirmed_at, starts_at, ends_at)
      VALUES ('assignment', 'slot', 'foreman', 'ordinary', 'confirmed', 'visitor', 3, 10, 20)`),
    f.db.prepare("INSERT INTO media_stages VALUES ('progress-stage', 'foreman-context', 'progress', 'assignment', 10, 40)"),
    f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, retention_class, state, etag) VALUES
      ('solo', 'progress-stage', 'fixture/solo', 'image/jpeg', 123, 'progress', 'ready', 'etag'),
      ('shared', 'progress-stage', 'fixture/shared', 'image/jpeg', 123, 'progress', 'ready', 'etag')`),
    f.db.prepare(`INSERT INTO visit_activity_events (id, visit_id, assignment_id, actor_id, kind, at, captured_at) VALUES
      ('take-solo', 'visit', 'assignment', 'visitor', 'progress_photo', 11, 11),
      ('take-shared', 'visit', 'assignment', 'visitor', 'progress_photo', 12, 12)`),
    f.db.prepare("INSERT INTO shift_evidence VALUES ('shift', 'solo', 'take-solo'), ('shift', 'shared', 'take-shared')"),
    f.db.prepare(`INSERT INTO customer_updates (id, visit_id, actor_id, kind, recorded_at, caption, caption_language)
      VALUES ('update', 'visit', 'visitor', 'photo', 13, 'Visible progress', 'en')`),
    f.db.prepare("INSERT INTO update_attachments VALUES ('update', 'shared')"),
    f.db.prepare("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'job'").bind(now),
  ]);
  expect((await f.db.prepare("SELECT id, delete_after FROM attachments ORDER BY id").all()).results)
    .toEqual([{ id: "shared", delete_after: null }, { id: "solo", delete_after: null }]);
  const readProgress = () => f.call("/read-grants", { scope: { caller: "progress", parentScopeId: "shift" }, attachmentIds: ["shared", "solo"] },
    1, [], "visitor");
  f.clock.mockReturnValue(far);
  expect((await readProgress()).json).toMatchObject({ data: { grants: [{ state: "ready" }, { state: "ready" }] } });
  expect((await f.call("/read-grants", { scope: { caller: "update", parentScopeId: "update" }, attachmentIds: ["shared"] }, 1)).json)
    .toMatchObject({ data: { grants: [{ state: "ready", attachmentId: "shared" }] } });
}));

test("chat grants require current send authority and do not bypass entry history boundaries", () => withFixture(async (f) => {
  await f.db.batch([
    f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
      VALUES ('message-grant', 'place', 'owner', 'message', 'owner', 1)`),
    f.db.prepare(`INSERT INTO chat_threads (id, job_id, audience, write_state, last_position)
      VALUES ('thread', 'job', 'job', 'open', 2)`),
    f.db.prepare("INSERT INTO chat_members (thread_id, context_id, can_send, visible_from) VALUES ('thread', 'owner-context', 1, 2)"),
    f.db.prepare(`INSERT INTO chat_messages (id, thread_id, author_context_id)
      VALUES ('old-entry', 'thread', 'owner-context'), ('new-entry', 'thread', 'owner-context')`),
    f.db.prepare(`INSERT INTO chat_entries (id, root_id, thread_id, revision, position, source_language, original_text, received_at) VALUES
      ('old-entry', 'old-entry', 'thread', 1, 1, 'en', 'Old', 1), ('new-entry', 'new-entry', 'thread', 1, 2, 'en', 'New', 2)`),
  ]);
  const body = { stageId: "chat-draft", scope: { caller: "chat", parentScopeId: "thread" }, files: [attachment("entry-photo")] };
  expect((await f.call("/grants", body, 1, [], "visitor")).status).toBe(404);
  const upload = grantResult.parse((await f.call("/grants", body, 1)).json);
  if (!upload.ok || upload.data.grants[0]?.state !== "uploading") throw new Error("Missing chat grant");
  await f.upload(upload.data.grants[0].grant);
  await f.call("/settle", { stageId: "chat-draft", files: [settling("entry-photo")] }, 2, ["head"]);
  await f.db.prepare("INSERT INTO entry_attachments VALUES ('old-entry', 'entry-photo'), ('new-entry', 'entry-photo')").run();
  const read = (entry: string) => f.call("/read-grants", { scope: { caller: "chat", parentScopeId: entry }, attachmentIds: ["entry-photo"] }, 1);
  expect((await read("old-entry")).json).toMatchObject({ data: { grants: [{ state: "unavailable" }] } });
  expect((await read("new-entry")).json).toMatchObject({ data: { grants: [{ state: "ready" }] } });
  await f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = 'message-grant'").bind(now).run();
  expect((await read("new-entry")).json).toMatchObject({ data: { grants: [{ state: "unavailable" }] } });
  expect((await f.call("/grants", body, 1)).status).toBe(404);
}));

test("a missing PUT spends no result batch on settle and can be recovered only for the correct generation", () => withFixture(async (f) => {
  const grant = await firstGrant(f, "missing");
  const files = [settling("missing")];
  expect((await f.call("/settle", { stageId: "draft", files }, 1, ["head"])).json)
    .toMatchObject({ data: { acknowledgements: [{ state: "verifying" }] } });
  f.clock.mockReturnValue(now + 125_000);
  const body = { stageId: "draft", files: [{ ...requested("missing"), unknown: "put" }] };
  expect((await f.call("/recover", { ...body, files: [{ ...body.files[0], uploadGeneration: 2 }] }, 1)).status).toBe(404);
  expect((await f.call("/recover", body, 2, ["head"])).json).toMatchObject({
    data: { files: [{ state: "uploading", transfer: { kind: "single", object: "missing" } }] },
  });
  await f.upload(grant);
  expect((await f.call("/recover", body, 2, ["head"])).json).toMatchObject({ data: { files: [{ state: "ready" }] } });
}));

test("commercial evidence can be staged and settled against the accountable job before a version exists", () => withFixture(async (f) => {
  await f.db.batch([
    f.db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES ('member', 'provider', 'visitor', 'active')"),
    f.db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
      VALUES ('foreman-role', 'member', 'provider', 'visitor', 'foreman', 1)`),
    f.db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
      VALUES ('foreman-context', 'visitor', 'foreman', 'provider', 'foreman-role')`),
    f.db.prepare("UPDATE sessions SET active_context_id = 'foreman-context' WHERE id = 'visitor-session'"),
    f.db.prepare("UPDATE jobs SET accountable_foreman_membership_id = 'member' WHERE id = 'job'"),
  ]);
  for (const caller of ["quote", "change"] as const) {
    const id = `${caller}-photo`;
    const body = { stageId: `${caller}-draft`, scope: { caller, parentScopeId: "job" }, files: [attachment(id)] };
    expect((await f.call("/grants", body, 1)).status).toBe(404);
    expect((await f.call("/grants", { ...body, scope: { caller, parentScopeId: "other-job" } }, 1, [], "visitor")).status).toBe(404);
    const result = grantResult.parse((await f.call("/grants", body, 1, [], "visitor")).json);
    if (!result.ok || result.data.grants[0]?.state !== "uploading") throw new Error("Missing commercial grant");
    await f.upload(result.data.grants[0].grant);
    const settled = await f.call("/settle", { stageId: body.stageId, files: [settling(id)] }, 2, ["head"], "visitor");
    expect(settled.json).toMatchObject({ data: { acknowledgements: [{ attachmentId: id, state: "ready" }] } });
  }
}));
