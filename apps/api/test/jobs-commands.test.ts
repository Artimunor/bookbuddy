import { expect, spyOn, test } from "bun:test";
import {
  claimRequestRoute, createMediaReadGrantsRoute, expectedContextHeader, expectedSessionHeader, getHandoffRoute, getJobRequestRoute, getJobRoute,
  getJobsRoute, getOpenRequestRoute, offerJobHandoffRoute, openLinkRoute, operationIdHeader, resultSchema, submitRequestRoute, submitSupportRoute,
} from "@plannearby/api-contract";
import { MAX_REQUESTS_PER_REQUESTER_PER_DAY } from "@plannearby/domain";
import { createApp } from "../src/app";
import { sweepMediaRetention } from "../src/modules/media/retention";
import type { Bindings } from "../src/bindings";
import { runEffectBatch, sweepDueWork } from "../src/effects";
import { randomToken } from "../src/modules/auth/crypto";
import { hashSessionCredential } from "../src/modules/auth/session";
import { createTestD1 } from "./d1";

const origin = "https://plannearby.test";
const friday = Date.parse("2026-10-23T15:50:00Z"); // 17:50 in Spain, before the weekend's clock change.
const tuesday = Date.parse("2026-10-27T08:50:00Z");
const hour = 60 * 60_000;
const requestPayload = { placeId: "place", trade: "carpentry", originalText: "  Door needs a repair  ", arrivalArrangement: "requester" };

async function fixture(pairs?: string) {
  const db = await createTestD1();
  const app = createApp();
  const notices: (readonly string[])[] = [];
  const env = { DB: db, OTP_HMAC_KEY: "a-test-only-support-lookup-key-of-32-bytes", EFFECTS_ENCRYPTION_KEY: "A".repeat(43),
    EFFECTS: { async send(wake: { workKeys: readonly string[] }) { notices.push(wake.workKeys); } },
    LIVE: { getByName() { return { async publishInvalidation() {} }; } },
    EVIDENCE: {},
    DOCUMENT_TRANSLATION_PAIRS: pairs,
  } as unknown as Bindings;
  const execution = { waitUntil() {}, passThroughOnException() {} };
  const actors = ["customer", "other", "admin", "peer", "first", "second", "third", "rival"] as const;
  const tokens = await Promise.all(actors.map(async (actor) => {
    const token = randomToken();
    return { actor, token, digest: await hashSessionCredential(token) };
  }));
  await db.batch([
    ...tokens.flatMap(({ actor, digest }) => [
      db.prepare("INSERT INTO accounts (id, email_normalized, display_name, verified_at, setup_at, state) VALUES (?, ?, ?, 1, 1, 'active')")
        .bind(actor, `${actor}@example.test`, actor),
      db.prepare("INSERT INTO account_contexts (id, account_id, role) VALUES (?, ?, 'customer')").bind(`${actor}-customer`, actor),
      db.prepare(`INSERT INTO sessions (id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
        VALUES (?, ?, ?, ?, 'device', 1, ?)`).bind(`${actor}-session`, actor, digest, `${actor}-customer`, friday + 120 * 24 * hour),
    ]),
    db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Fixture', 'Europe/Madrid', '[0]')"),
    ...[1, 2, 3, 4, 5].map((day) => db.prepare(`INSERT INTO staffed_calendar (id, area_id, weekday, opens_minute, closes_minute)
      VALUES (?, 'area', ?, 480, 1080)`).bind(`staffed-${day}`, day)),
    db.prepare("INSERT INTO staffed_calendar (id, area_id, local_date) VALUES ('closed-monday', 'area', '2026-10-26')"),
    db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('business', 'Provider LLC', 'Provider', 'work@example.test', 'area', 'approved')`),
    ...(["admin", "peer", "first", "second", "third"] as const).flatMap((actor) => {
      const role = ["admin", "peer"].includes(actor) ? "provider_admin" : "foreman";
      return [
        db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES (?, 'business', ?, 'active')").bind(`${actor}-member`, actor),
        db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
          VALUES (?, ?, 'business', ?, ?, 1)`).bind(`${actor}-role`, `${actor}-member`, actor, role),
        db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
          VALUES (?, ?, ?, 'business', ?)`).bind(`${actor}-staff`, actor, role, `${actor}-role`),
        db.prepare("UPDATE sessions SET active_context_id = ? WHERE account_id = ?").bind(`${actor}-staff`, actor),
      ];
    }),
    db.prepare(`INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, valid_from) VALUES
      ('handoff', 'business', 'admin-member', 'handoff', 'peer', 1),
      ('peer-handoff', 'business', 'peer-member', 'handoff', 'admin', 1),
      ('membership-admin', 'business', 'admin-member', 'membership_admin', 'peer', 1)`),
    db.prepare("UPDATE businesses SET default_foreman_id = 'first-member' WHERE id = 'business'"),
    db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('rival-area', 'Rival', 'Europe/Lisbon', '[0]')"),
    db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('rival-business', 'Rival LLC', 'Rival', 'rival@example.test', 'rival-area', 'approved')`),
    db.prepare("INSERT INTO memberships (id, business_id, account_id, state) VALUES ('rival-member', 'rival-business', 'rival', 'active')"),
    db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
      VALUES ('rival-role', 'rival-member', 'rival-business', 'rival', 'foreman', 1)`),
    db.prepare(`INSERT INTO account_contexts (id, account_id, role, business_id, role_grant_id)
      VALUES ('rival-staff', 'rival', 'foreman', 'rival-business', 'rival-role')`),
    db.prepare("UPDATE sessions SET active_context_id = 'rival-staff' WHERE account_id = 'rival'"),
    db.prepare("UPDATE businesses SET default_foreman_id = 'rival-member' WHERE id = 'rival-business'"),
    db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, state)
      VALUES ('place', 'customer', 'Home', 'Private address', 'pending_location')`),
    db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'customer', 1, 1)"),
    db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'customer',
      pin = '{"latitude":40.41678,"longitude":-3.70379}' WHERE id = 'place'`),
    db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
      VALUES ('request-grant', 'place', 'customer', 'request', 'customer', 1)`),
  ]);
  const credentials = new Map(tokens.map(({ actor, token }) => [actor, token]));
  type Actor = typeof actors[number];
  type Body = { operationId: string; expectedRevision?: number; payload: unknown };
  async function call(path: string, actor: Actor | null, body?: Body, verifyBatches: 0 | 1 | false = 1, source = "192.0.2.5",
    headers?: Record<string, string>,
  ) {
    const { batch, query } = db.calls;
    const response = await app.request(`${origin}/api/v1${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        ...(actor ? { Authorization: `Bearer ${credentials.get(actor)}` } : { "CF-Connecting-IP": source }),
        ...(body ? { [operationIdHeader]: body.operationId, "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body && JSON.stringify(body),
    }, env, execution);
    if (verifyBatches !== false) {
      expect(db.calls.batch - batch).toBe(verifyBatches);
      expect(db.calls.query - query).toBe(0);
    }
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    return { status: response.status, body: await response.json() };
  }
  async function job(incumbent = "first-member") {
    await db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, accountable_foreman_membership_id, origin, state)
      VALUES ('job', 'BB-JOB', 'business', 'place', 'customer', ?, 'provider', 'open')`).bind(incumbent).run();
  }
  async function submit(operationId: string, payload: Record<string, unknown> = {}) {
    const response = resultSchema(submitRequestRoute.output).parse((await call("/requests", "customer", {
      operationId, expectedRevision: 0, payload: { ...requestPayload, ...payload },
    })).body);
    if (!response.ok) throw new Error(JSON.stringify(response));
    return response.data;
  }
  const stagePhoto = () => db.batch([
    db.prepare(`INSERT INTO media_stages VALUES ('draft', 'customer-customer', 'request', 'place', 1, ?)`).bind(tuesday),
    db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, duration_ms, state, etag, retention_class)
      VALUES ('photo', 'draft', 'private-photo-key', 'image/jpeg', 1024, NULL, 'ready', 'photo-etag', 'unlinked')`),
  ]);
  async function readMedia(actor: Actor, parentScopeId: string) {
    const { batch, query } = db.calls;
    const response = await app.request(`${origin}/api/v1/media/read-grants`, {
      method: "POST", headers: { Authorization: `Bearer ${credentials.get(actor)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ scope: { caller: "request", parentScopeId }, attachmentIds: ["photo"] }),
    }, env, execution);
    expect(db.calls.batch - batch).toBe(1);
    expect(db.calls.query - query).toBe(0);
    const result = resultSchema(createMediaReadGrantsRoute.output).parse(await response.json());
    if (!result.ok) throw new Error(JSON.stringify(result));
    return result.data.grants[0]!.state;
  }
  const reads = (locales: Partial<Record<Actor, string>>) => db.batch(Object.entries(locales).map(([actor, locale]) =>
    db.prepare("INSERT INTO account_preferences (account_id, reading_locale) VALUES (?, ?)").bind(actor, locale)));
  const translate = (request: string, locale: string, text: string) => db.prepare(`INSERT INTO document_translations
    (subject_kind, subject_id, target_locale, source_locale, content, provider, model, produced_at)
    VALUES ('request', ?, ?, 'es', ?, 'google', 'nmt', 1)`).bind(request, locale, JSON.stringify({ text })).run();
  const translationWork = async () => (await db.prepare(`SELECT dedupe_key FROM effect_outbox
    WHERE kind = 'document_translation' ORDER BY dedupe_key`).all<{ dedupe_key: string }>()).results.map(({ dedupe_key }) => dedupe_key);
  return { db, env, call, job, notices, submit, stagePhoto, readMedia, reads, translate, translationWork };
}

const command = (operationId: string) => ({ operationId, payload: {} });

test("a request waits unclaimed, is offered to every claim seat in one batch and one wake, and replays safely", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    const safeNote = "Ring at number 24 after 10:30";
    const body = { operationId: "submit", expectedRevision: 0, payload: { ...requestPayload, safeNote } };
    expect(await f.call("/requests", "customer", { ...body, payload: { ...body.payload, safeNote: "Gate code: 4321" } }, 0))
      .toEqual({ status: 422, body: { ok: false, error: { code: "VALIDATION_FAILED" }, meta: { requestId: expect.any(String) } } });
    expect((await f.call("/requests", "other", body)).status).toBe(404);
    expect((await f.call("/requests", "customer", { ...body, expectedRevision: 1 })).body)
      .toMatchObject({ error: { code: "STALE_REVISION", current: { kind: "revision", revision: 0 } } });
    await f.db.prepare("UPDATE places SET state = 'pending_location' WHERE id = 'place'").run();
    expect(await f.call("/requests", "customer", body)).toMatchObject({ status: 409, body: { error: { code: "CONFLICT" } } });
    await f.db.prepare("UPDATE places SET state = 'active' WHERE id = 'place'").run();

    const response = resultSchema(submitRequestRoute.output).parse((await f.call("/requests", "customer", body)).body);
    if (!response.ok) throw new Error(JSON.stringify(response));
    const { jobId } = response.data;
    expect(response.data.journey).toEqual({ step: "requested", cancelled: false, complete: false });
    expect(await f.db.prepare("SELECT count(*) AS count FROM jobs").first("count")).toBe(0);
    expect(await f.db.prepare("SELECT reference, original_text, safe_note FROM open_requests WHERE id = ?").bind(jobId).first())
      .toEqual({ reference: response.data.reference, original_text: requestPayload.originalText, safe_note: safeNote });
    const offers = (await f.db.prepare(`SELECT n.context_id, t.token, t.kind, t.resource_id FROM notifications n
      JOIN link_targets t ON t.token = n.link_token WHERE n.event_key = ? ORDER BY n.context_id`).bind(`job_request_offered:${jobId}`)
      .all<{ context_id: string; token: string; kind: string; resource_id: string }>()).results;
    expect(offers.map(({ context_id, kind, resource_id }) => [context_id, kind, resource_id]))
      .toEqual([["first-staff", "job_request", jobId], ["rival-staff", "job_request", jobId]]);
    expect(f.notices).toHaveLength(1);
    expect(f.notices[0]).toHaveLength(2);

    const token = offers[0]!.token;
    const opened = resultSchema(openLinkRoute.output).parse((await f.call(`/links/${token}`, "first")).body);
    expect(opened).toMatchObject({ data: { kind: "job", record: { audience: "foreman", job: {
      jobId, view: "open", source: "open", siteZone: "Europe/Madrid", submittedAt: friday,
      approximatePin: { latitude: 40.42, longitude: -3.7 },
      request: { submitted: { at: friday, by: null }, originalText: requestPayload.originalText },
    } } } });
    expect((await f.call(`/links/${token}`, "second")).body).toMatchObject({ data: { kind: "unavailable", reason: "unavailable" } });
    expect((await f.call(`/jobs/${jobId}`, "first")).status).toBe(404);

    await f.db.prepare(`INSERT INTO push_installations (id,account_id,device_id,session_id,token,token_epoch,platform,state,updated_at)
      VALUES ('phone','first','device','first-session','ExpoPushToken[phone]',1,'ios','active',?)`).bind(friday).run();
    const sent: unknown[] = [];
    await runEffectBatch({ DB: f.db, PUBLIC_APP_ORIGIN: origin } as Bindings, f.notices[0]!, friday, async (_url, request) => {
      sent.push(JSON.parse(request.body as string));
      return Response.json({ data: [{ status: "ok", id: "offer-delivery" }] });
    });
    expect(sent).toEqual([[{ to: "ExpoPushToken[phone]", title: "Plan Nearby", body: "You have an update.", data: { url: `${origin}/l/${token}` } }]]);

    expect(resultSchema(getJobsRoute.output).parse((await f.call("/jobs", "customer")).body)).toMatchObject({ ok: true, data: {
      audience: "customer", activeCount: 1, items: [{ jobId, providerName: null, siteZone: null, nextStep: { kind: "wait_for_provider" } }],
    } });
    expect((await f.call(`/jobs/${jobId}`, "customer")).body).toMatchObject({ data: { job: { jobId, view: "whole", providerName: null } } });

    await f.db.prepare("UPDATE places SET revision = revision + 1 WHERE id = 'place'").run();
    expect((await f.call("/requests", "customer", body)).body).toMatchObject({ data: response.data });
    const changed = await f.call("/requests", "customer", { ...body, payload: { ...body.payload, originalText: "Changed" } });
    expect(changed.status).toBe(409);
    expect(changed.body).toMatchObject({ error: { code: "OPERATION_ID_REUSED", current: { kind: "operation_id_reused" } } });
    expect((await f.call("/operations/submit?resource=1", "customer")).body).toMatchObject({ data: {
      operationId: "submit", status: "committed", committedAt: friday, resource: { kind: "job", id: jobId },
    } });
    expect((await f.call("/operations/submit", "other")).status).toBe(404);
    expect(f.notices).toHaveLength(1);
    await f.db.prepare("DELETE FROM operation_receipts WHERE operation_id = 'submit'").run();
    expect((await f.call("/requests", "customer", { ...body, expectedRevision: 1 })).status).toBe(409);
    expect(await f.db.prepare("SELECT count(*) AS count FROM open_requests").first("count")).toBe(1);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("before a claim a seat sees the request text, files and a rounded position, never who or where", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.db.batch([
      f.db.prepare(`INSERT INTO media_stages VALUES ('draft', 'customer-customer', 'request', 'place', 1, ?)`).bind(tuesday),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, duration_ms, state, etag, retention_class)
        VALUES ('voice', 'draft', 'private-voice-key', 'audio/mp4', 1024, 1200, 'ready', 'voice-etag', 'unlinked'),
               ('photo', 'draft', 'private-photo-key', 'image/jpeg', 1024, NULL, 'ready', 'photo-etag', 'unlinked')`),
    ]);
    const body = { operationId: "request-with-voice", expectedRevision: 0, payload: {
      ...requestPayload, originalText: " \n\t", originalLanguage: "en", attachmentIds: ["voice", "photo"],
      arrivalArrangement: "someone_else", arrivalContactName: "Neighbour Nadia", safeNote: "Side door by the garage",
    } };
    const response = resultSchema(submitRequestRoute.output).parse((await f.call("/requests", "customer", body)).body);
    if (!response.ok) throw new Error(JSON.stringify(response));
    const { jobId } = response.data;
    expect((await f.db.prepare(`SELECT a.id, a.retention_class FROM open_request_attachments link
      JOIN attachments a ON a.id = link.attachment_id WHERE link.request_id = ? ORDER BY a.id`).bind(jobId).all()).results)
      .toEqual([{ id: "photo", retention_class: "ordinary" }, { id: "voice", retention_class: "ordinary" }]);

    const customer = resultSchema(getJobRoute.output).parse((await f.call(`/jobs/${jobId}`, "customer")).body);
    expect(customer).toMatchObject({ ok: true, data: { job: { attachmentIds: ["photo", "voice"],
      requestMedia: [{ attachmentId: "photo", kind: "photo" }, { attachmentId: "voice", kind: "voice" }] } } });
    const detail = resultSchema(getOpenRequestRoute.output).parse((await f.call(`/requests/${jobId}`, "rival")).body);
    expect(detail).toMatchObject({ ok: true, data: { audience: "foreman", job: {
      view: "open", siteZone: "Europe/Lisbon", approximatePin: { latitude: 40.42, longitude: -3.7 },
      request: { originalText: null, attachmentIds: ["photo", "voice"], photos: [{ attachmentId: "photo", availability: "available" }],
        originalVoice: { attachmentId: "voice", availability: "available", durationMs: 1200, language: "en" } },
    } } });
    const list = resultSchema(getJobsRoute.output).parse((await f.call("/jobs?segment=incoming", "first")).body);
    expect(list).toMatchObject({ ok: true, data: { audience: "foreman", incomingCount: 1, list: { segment: "incoming", items: [{
      jobId, source: "open", submittedAt: friday, approximatePin: { latitude: 40.42, longitude: -3.7 },
    }] } } });
    expect((await f.call("/home", "first")).body).toMatchObject({ data: { needsYouCount: 1,
      needsYou: [{ jobId, action: { kind: "claim_job", recordId: jobId, at: friday } }] } });
    expect(JSON.stringify([detail, list])).not.toMatch(
      /Private address|Home|Neighbour Nadia|Side door|"customer"|customerName|arrival|town|40\.41678|private-(voice|photo)-key|etag/);
    for (const actor of ["second", "admin", "other"] as const) expect((await f.call(`/requests/${jobId}`, actor)).status).toBe(404);
    expect((await f.call("/jobs?segment=incoming", "second")).body).toMatchObject({ data: { incomingCount: 0, list: { items: [] } } });

    // Receipt replay does not depend on the state of the already consumed draft.
    await f.db.prepare("UPDATE media_stages SET expires_at = ? WHERE id = 'draft'").bind(friday).run();
    expect((await f.call("/requests", "customer", body)).body).toMatchObject({ data: response.data });
    expect(await f.db.prepare("SELECT count(*) AS count FROM open_request_attachments").first("count")).toBe(2);
    expect(f.notices).toHaveLength(1);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("before a claim the requester and every claim seat read the request's files; after it the claiming business does; another member of the place never", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.stagePhoto();
    const { jobId } = await f.submit("submit", { attachmentIds: ["photo"] });
    await f.db.batch([
      f.db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'other', 1, 1)"),
      f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
        VALUES ('other-view', 'place', 'other', 'view', 'customer', 1)`),
    ]);
    const listed = async () => {
      const shared = (await f.call(`/jobs/${jobId}`, "other")).body;
      expect(shared).toMatchObject({ data: { job: { jobId, attachmentIds: [], requestText: null } } });
      expect(shared).not.toHaveProperty("data.job.requestMedia");
      expect((await f.call(`/jobs/${jobId}`, "customer")).body)
        .toMatchObject({ data: { job: { attachmentIds: ["photo"], requestMedia: [{ attachmentId: "photo", kind: "photo" }] } } });
    };
    const readers = async () => {
      const states: Record<string, string> = {};
      for (const actor of ["customer", "first", "rival", "second", "admin", "other"] as const) states[actor] = await f.readMedia(actor, jobId);
      return states;
    };
    expect(await readers()).toEqual({
      customer: "ready", first: "ready", rival: "ready", second: "unavailable", admin: "unavailable", other: "unavailable",
    });
    await listed();
    expect((await f.call(`/requests/${jobId}/claim`, "first", command("claim"))).status).toBe(200);
    expect(await readers()).toMatchObject({ customer: "ready", first: "ready", rival: "unavailable", admin: "ready", other: "unavailable" });
    await listed();
  } finally { f.db.close(); clock.mockRestore(); }
});

test("before a claim the customer's list, home and detail show the request waiting for a provider, under the history rule", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    const { jobId, reference } = await f.submit("submit");
    const waiting = { jobId, reference, providerName: null, siteZone: null, nextStep: { kind: "wait_for_provider" } };
    expect((await f.call("/jobs", "customer")).body).toMatchObject({ data: { items: [waiting] } });
    expect((await f.call(`/jobs/${jobId}`, "customer")).body)
      .toMatchObject({ data: { audience: "customer", job: { ...waiting, view: "whole", journey: { step: "requested" },
        requestText: { text: requestPayload.originalText, language: null }, chatThreadId: null, completion: null, bill: null, cases: [], rating: null } } });
    expect((await f.call("/home", "customer")).body).toMatchObject({ data: {
      place: { placeId: "place", alias: "Home" }, recent: [{ jobId, kind: "requested", at: friday }],
    } });

    await f.db.batch([
      f.db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'other', 1, ?)").bind(friday + 1),
      f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
        VALUES ('other-view', 'place', 'other', 'view', 'customer', 1)`),
    ]);
    expect((await f.call("/jobs", "other")).body).toMatchObject({ data: { items: [] } });
    expect((await f.call(`/jobs/${jobId}`, "other")).status).toBe(404);
    await f.db.prepare("UPDATE place_people SET history_from = ? WHERE account_id = 'other'").bind(friday).run();
    expect((await f.call("/jobs", "other")).body).toMatchObject({ data: { items: [waiting] } });
    const shared = await f.call(`/jobs/${jobId}`, "other");
    expect(shared.body).toMatchObject({ data: { job: { ...waiting, requestText: null } } });
    expect(shared.body).not.toHaveProperty("data.job.requestMedia");
    expect(JSON.stringify(shared.body)).not.toContain(requestPayload.originalText.trim());

    expect((await f.call(`/requests/${jobId}/claim`, "rival", command("claim"))).status).toBe(200);
    expect((await f.call(`/jobs/${jobId}`, "customer")).body).toMatchObject({ data: { job: {
      jobId, providerName: "Rival", siteZone: "Europe/Lisbon", nextStep: { kind: expect.not.stringMatching(/^wait_for_provider$/) },
    } } });
  } finally { f.db.close(); clock.mockRestore(); }
});

test("of two seats claiming at once exactly one takes the job; the other writes and sends nothing", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.stagePhoto();
    const receipt = await f.submit("submit", { attachmentIds: ["photo"] });
    const { jobId, reference } = receipt;
    const claimPath = `/requests/${jobId}/claim`;
    for (const actor of ["second", "admin", "customer"] as const) expect((await f.call(claimPath, actor, command("intruder"))).status).toBe(404);
    const { batch, query } = f.db.calls;
    const [first, rival] = await Promise.all([
      f.call(claimPath, "first", command("claim-first"), false), f.call(claimPath, "rival", command("claim-rival"), false),
    ]);
    expect(f.db.calls.batch - batch).toBe(2);
    expect(f.db.calls.query - query).toBe(0);
    const [winner, loser] = first.status === 200 ? ["first", "rival"] as const : ["rival", "first"] as const;
    const won = winner === "first" ? first : rival, lost = winner === "first" ? rival : first;
    expect(resultSchema(claimRequestRoute.output).parse(won.body)).toMatchObject({ ok: true, data: { jobId, reference, revision: 0 } });
    expect(lost).toMatchObject({ status: 409, body: { error: { code: "CONFLICT", current: { kind: "request_taken" } } } });
    expect(await f.db.prepare(`SELECT business_id, accountable_foreman_membership_id AS foreman, request_operation_id, reference
      FROM jobs WHERE id = ?`).bind(jobId).first()).toEqual({
      business_id: winner === "first" ? "business" : "rival-business", foreman: `${winner}-member`, request_operation_id: "submit", reference,
    });
    expect(await f.db.prepare(`SELECT (SELECT count(*) FROM open_requests) AS open, (SELECT count(*) FROM open_request_attachments) AS openFiles,
      (SELECT original_text FROM requests WHERE job_id = ?1) AS text,
      (SELECT group_concat(attachment_id) FROM request_attachments WHERE job_id = ?1) AS files,
      (SELECT count(*) FROM job_handoffs) AS handoffs, (SELECT count(*) FROM operation_receipts WHERE operation_id LIKE 'claim-%') AS receipts,
      (SELECT count(*) FROM notifications WHERE event_key = 'job_request_offered:' || ?1 AND read_at IS NULL) AS unread`).bind(jobId).first())
      .toEqual({ open: 0, openFiles: 0, text: requestPayload.originalText, files: "photo", handoffs: 0, receipts: 1, unread: 0 });
    expect((await f.db.prepare("SELECT context_id FROM notifications WHERE event_key = ? ORDER BY context_id")
      .bind(`job_request_claimed:${jobId}`).all<{ context_id: string }>()).results.map(({ context_id }) => context_id))
      .toEqual(winner === "first" ? ["admin-staff", "customer-customer", "peer-staff"] : ["customer-customer"]);
    expect(f.notices).toHaveLength(2);

    expect((await f.call(claimPath, winner, command(`claim-${winner}`))).body).toMatchObject({ data: won.body.data });
    expect((await f.call(claimPath, winner, command("second-tap"))).body).toMatchObject({ data: won.body.data });
    expect((await f.call(claimPath, loser, command("late"))).body).toMatchObject({ error: { current: { kind: "request_taken" } } });
    expect(f.notices).toHaveLength(2);
    expect((await f.call(`/requests/${jobId}`, loser)).status).toBe(404);
    expect((await f.call("/jobs?segment=incoming", loser)).body).toMatchObject({ data: { incomingCount: 0, list: { items: [] } } });
    const { results: threads } = await f.db.prepare("SELECT id, audience FROM chat_threads WHERE job_id = ? ORDER BY audience").bind(jobId)
      .all<{ id: string; audience: string }>();
    expect(threads.map(({ audience }) => audience)).toEqual(["crew", "job"]);
    expect((await f.call(`/jobs/${jobId}`, "customer")).body).toMatchObject({ data: { job: { chatThreadId: null } } });
    await f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
      VALUES ('message-grant', 'place', 'customer', 'message', 'customer', 1)`).run();
    expect((await f.call(`/jobs/${jobId}`, "customer")).body).toMatchObject({ data: { job: { chatThreadId: threads[1]!.id } } });
    expect((await f.call(`/jobs/${jobId}`, winner)).body)
      .toMatchObject({ data: { audience: "foreman", job: { view: "whole", address: "Private address" } } });
    expect((await f.call("/jobs", "customer")).body).toMatchObject({ data: { items: [{
      jobId, providerName: winner === "first" ? "Provider" : "Rival", siteZone: winner === "first" ? "Europe/Madrid" : "Europe/Lisbon",
    }] } });
    expect((await f.call("/requests", "customer", { operationId: "submit", expectedRevision: 0,
      payload: { ...requestPayload, attachmentIds: ["photo"] } })).body).toMatchObject({ data: receipt });
  } finally { f.db.close(); clock.mockRestore(); }
});

test("the requester withdraws an unclaimed request once: its offers and files are released and its translation is erased; a claimed request keeps its own", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.stagePhoto();
    const open = await f.submit("submit-open", { attachmentIds: ["photo"] });
    const taken = await f.submit("submit-taken");
    for (const { jobId } of [open, taken]) await f.translate(jobId, "pt-PT", "A porta precisa de arranjo");
    const translated = async () => (await f.db.prepare("SELECT subject_id FROM document_translations").all()).results;
    const withdrawPath = `/requests/${open.jobId}/withdraw`;
    expect((await f.call(`/requests/${open.jobId}`, "first")).status).toBe(200);
    for (const actor of ["other", "first"] as const) expect((await f.call(withdrawPath, actor, command("intruder"))).status).toBe(404);
    expect(await translated()).toHaveLength(2);
    const withdrawn = await f.call(withdrawPath, "customer", command("withdraw-open"));
    expect(withdrawn.body).toMatchObject({ data: { jobId: open.jobId, withdrawnAt: friday } });
    expect((await f.call(withdrawPath, "customer", command("withdraw-open"))).body).toMatchObject({ data: withdrawn.body.data });
    expect(await f.db.prepare(`SELECT (SELECT count(*) FROM open_requests WHERE id = ?1) AS open,
      (SELECT count(*) FROM open_request_attachments WHERE request_id = ?1) AS files,
      (SELECT delete_after FROM attachments WHERE id = 'photo') AS deleteAfter,
      (SELECT count(*) FROM notifications WHERE event_key = 'job_request_offered:' || ?1 AND read_at IS NULL) AS unread`)
      .bind(open.jobId).first()).toEqual({ open: 0, files: 0, deleteAfter: friday, unread: 0 });
    const deleted: string[] = [];
    await sweepMediaRetention({ DB: f.db, EVIDENCE: { delete: async (keys: string[]) => { deleted.push(...keys); } } as unknown as R2Bucket }, friday + hour);
    expect(await f.db.prepare("SELECT state FROM attachments WHERE id = 'photo'").first("state")).toBe("expired");
    expect(deleted).toHaveLength(1);
    expect(await translated()).toEqual([{ subject_id: taken.jobId }]);
    expect((await f.call(`/requests/${open.jobId}/claim`, "first", command("claim-open"))).status).toBe(404);
    for (const actor of ["customer", "other", "admin", "peer", "first", "second", "third", "rival"] as const) {
      for (const path of [`/requests/${open.jobId}`, `/jobs/${open.jobId}`, `/jobs/${open.jobId}/request`]) {
        expect({ actor, path, status: (await f.call(path, actor)).status }).toEqual({ actor, path, status: 404 });
      }
    }
    expect(f.notices).toHaveLength(2);

    expect((await f.call(`/requests/${taken.jobId}/claim`, "first", command("claim-taken"))).status).toBe(200);
    expect((await f.call(`/requests/${taken.jobId}/withdraw`, "customer", command("withdraw-taken"))).body)
      .toMatchObject({ error: { code: "CONFLICT", current: { kind: "request_taken" } } });
    expect(await f.db.prepare("SELECT state, site_alias, site_address, site_pin, site_fixed_at FROM jobs WHERE id = ?").bind(taken.jobId).first())
      .toEqual({ state: "open", site_alias: "Home", site_address: "Private address", site_pin: '{"latitude":40.41678,"longitude":-3.70379}', site_fixed_at: null });
    expect(await translated()).toEqual([{ subject_id: taken.jobId }]);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("a photo released by a withdrawal and reused by a submit that began earlier stays linked and unscheduled", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.stagePhoto();
    const first = await f.submit("submit-first", { attachmentIds: ["photo"] });
    expect((await f.call(`/requests/${first.jobId}/withdraw`, "customer", command("withdraw"))).status).toBe(200);
    expect(await f.db.prepare("SELECT delete_after FROM attachments WHERE id = 'photo'").first("delete_after")).toBe(friday);
    // The submit read the photo as ready before the withdrawal's date existed, but commits after it.
    clock.mockReturnValue(friday - hour);
    const second = await f.submit("submit-second", { attachmentIds: ["photo"] });
    expect(await f.db.prepare("SELECT delete_after, retention_class FROM attachments WHERE id = 'photo'").first())
      .toEqual({ delete_after: null, retention_class: "ordinary" });
    const deleted: string[] = [];
    await sweepMediaRetention({ DB: f.db, EVIDENCE: { delete: async (keys: string[]) => { deleted.push(...keys); } } as unknown as R2Bucket }, friday + 365 * 24 * hour);
    expect(deleted).toEqual([]);
    expect(await f.db.prepare("SELECT count(*) AS n FROM open_request_attachments WHERE request_id = ?").bind(second.jobId).first("n")).toBe(1);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("a written request is queued once per language its next readers use, and its translation follows it to the job", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture('[["es","pt-PT"],["es","en-GB"],["es","fr-FR"]]');
  try {
    await f.reads({ customer: "fr-FR", first: "pt-PT", rival: "en-GB", second: "pt-pt", third: "fr-FR" });
    const text = { originalText: "Gotea el grifo", originalLanguage: "es-MX" };
    const { jobId } = await f.submit("submit", text);
    expect((await f.submit("submit", text)).jobId).toBe(jobId);
    const key = (locale: string) => `document-translation:request:${jobId}:${locale}`;
    expect(await f.translationWork()).toEqual([key("en-gb"), key("pt-pt")]);
    expect(f.notices.map((keys) => keys.length)).toEqual([4]); // Two offers and two translations share one wake.

    const open = async (actor: "first" | "rival") => {
      const opened = resultSchema(getOpenRequestRoute.output).parse((await f.call(`/requests/${jobId}`, actor)).body);
      if (!opened.ok) throw new Error(opened.error.code);
      return opened.data.job.request.translation;
    };
    const linked = async (kind: string, resource: string, context: string, actor: "first" | "third") => {
      const token = await f.db.prepare("SELECT token FROM link_targets WHERE kind = ? AND resource_id = ? AND required_scope = ?")
        .bind(kind, resource, context).first<string>("token");
      return (await f.call(`/links/${token}`, actor)).body;
    };
    expect(await open("first")).toEqual({ status: "pending" });
    await f.translate(jobId, "pt-PT", "A torneira pinga");
    const ready = { status: "ready", language: "pt-PT", text: "A torneira pinga" } as const;
    expect(await open("first")).toEqual(ready);
    expect(await open("rival")).toEqual({ status: "pending" });
    expect(await linked("job_request", jobId, "first-staff", "first"))
      .toMatchObject({ data: { record: { job: { view: "open", request: { translation: ready } } } } });

    const requestPath = `/jobs/${jobId}/request`;
    expect((await f.call(requestPath, "first")).status).toBe(404);
    expect((await f.call(`/requests/${jobId}/claim`, "first", command("claim"))).status).toBe(200);
    expect(await f.translationWork()).toHaveLength(2);
    expect(resultSchema(getJobRequestRoute.output).parse((await f.call(requestPath, "first")).body))
      .toMatchObject({ ok: true, data: { siteZone: "Europe/Madrid", request: { originalText: text.originalText, translation: ready } } });
    for (const actor of ["rival", "second", "third"] as const) expect((await f.call(requestPath, actor)).status).toBe(404);

    const offered = resultSchema(offerJobHandoffRoute.output).parse((await f.call(`/jobs/${jobId}/handoffs`, "admin", {
      operationId: "offer", expectedRevision: 0, payload: { recipientMembershipId: "third-member" },
    })).body);
    if (!offered.ok) throw new Error(offered.error.code);
    const { handoffId } = offered.data;
    expect(await f.translationWork()).toEqual([key("en-gb"), key("fr-fr"), key("pt-pt")]);
    const intake = async (actor: "first" | "third") =>
      resultSchema(getHandoffRoute.output).parse((await f.call(`/handoffs/${handoffId}`, actor)).body);
    expect(await intake("third")).toMatchObject({ ok: true, data: { job: { request: { translation: { status: "pending" } } } } });
    expect(await intake("first")).toMatchObject({ ok: true, data: { job: { request: { translation: ready } } } });
    expect(await linked("job_handoff", handoffId, "third-staff", "third"))
      .toMatchObject({ data: { record: { job: { view: "intake", request: { translation: { status: "pending" } } } } } });
    expect((await f.call(`/jobs/${jobId}?view=intake`, "third")).body)
      .toMatchObject({ data: { job: { request: { translation: { status: "pending" } } } } });

    expect((await f.call(`/jobs/${jobId}/handoffs/${handoffId}/accept`, "third",
      { operationId: "accept", expectedRevision: 1, payload: {} })).status).toBe(200);
    expect((await f.call(requestPath, "first")).status).toBe(404);
    expect((await f.call(requestPath, "third")).body).toMatchObject({ data: { request: { translation: { status: "pending" } } } });
  } finally { f.db.close(); clock.mockRestore(); }
});

test("a claim queues the claimant's language when the request was sent before its pair was enabled", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture('[["es","pt-PT"]]');
  try {
    const { jobId } = await f.submit("submit", { originalText: "Gotea el grifo", originalLanguage: "es" });
    expect(await f.translationWork()).toEqual([]);
    await f.reads({ first: "pt-PT" });
    expect((await f.call(`/requests/${jobId}/claim`, "first", command("claim"))).status).toBe(200);
    expect(await f.translationWork()).toEqual([`document-translation:request:${jobId}:pt-pt`]);
  } finally { f.db.close(); clock.mockRestore(); }
});

const enabled = '[["es","pt-PT"]]';
test.each([
  ["no language pair", undefined, { originalLanguage: "es" }],
  ["the reader's own language", enabled, { originalLanguage: "pt-BR" }],
  ["an unknown source language", enabled, {}],
  ["voice without text", enabled, { originalText: "", originalLanguage: "es", attachmentIds: ["voice"] }],
])("nothing is queued for %s, at submit or at the claim", async (_case, pairs, payload) => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture(pairs);
  try {
    await f.reads({ first: "pt-PT" });
    await f.db.batch([
      f.db.prepare("INSERT INTO media_stages VALUES ('draft', 'customer-customer', 'request', 'place', 1, ?)").bind(tuesday),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, duration_ms, state, etag, retention_class)
        VALUES ('voice', 'draft', 'private-voice-key', 'audio/mp4', 1024, 1200, 'ready', 'voice-etag', 'unlinked')`),
    ]);
    const { jobId } = await f.submit("submit", payload);
    expect((await f.call(`/requests/${jobId}`, "first")).body).toMatchObject({ data: { job: { request: { translation: null } } } });
    expect((await f.call(`/requests/${jobId}/claim`, "first", command("claim"))).status).toBe(200);
    expect((await f.call(`/jobs/${jobId}/request`, "first")).body).toMatchObject({ data: { request: { translation: null } } });
    expect(await f.translationWork()).toEqual([]);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("a requester holds a capped number of unclaimed requests; a withdrawal frees a slot", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    const first = await f.submit("one");
    for (const operationId of ["two", "three"]) await f.submit(operationId);
    const capped = await f.call("/requests", "customer", { operationId: "four", expectedRevision: 0, payload: requestPayload });
    expect(capped.status).toBe(429);
    expect(capped.body.error).toEqual({ code: "RATE_LIMITED" });
    expect(await f.db.prepare("SELECT count(*) AS count FROM open_requests").first("count")).toBe(3);
    expect((await f.call(`/requests/${first.jobId}/withdraw`, "customer", command("withdraw-one"))).status).toBe(200);
    expect((await f.call("/requests", "customer", { operationId: "four", expectedRevision: 0, payload: requestPayload })).status).toBe(200);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("submit and withdraw cycling stops at the rolling daily limit, which tells when to retry; a replay still returns its receipt", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    const last = `cycle-${MAX_REQUESTS_PER_REQUESTER_PER_DAY - 1}`;
    let kept;
    for (let n = 0; n < MAX_REQUESTS_PER_REQUESTER_PER_DAY; n++) {
      clock.mockReturnValue(friday + n * 60_000);
      kept = await f.submit(`cycle-${n}`);
      if (`cycle-${n}` !== last) expect((await f.call(`/requests/${kept.jobId}/withdraw`, "customer", command(`withdraw-${n}`))).status).toBe(200);
    }
    const wakes = f.notices.length;
    const over = { operationId: "over", expectedRevision: 0, payload: requestPayload };
    expect(await f.call("/requests", "customer", over))
      .toMatchObject({ status: 429, body: { error: { code: "RATE_LIMITED", retryAt: friday + 24 * hour } } });
    expect((await f.call("/requests", "customer", { operationId: last, expectedRevision: 0, payload: requestPayload })).body)
      .toMatchObject({ data: kept });
    expect(await f.db.prepare("SELECT count(*) AS count FROM open_requests").first("count")).toBe(1);
    expect(f.notices).toHaveLength(wakes);

    clock.mockReturnValue(friday + 24 * hour);
    expect((await f.call("/requests", "customer", over)).status).toBe(200);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("a claim never confirms a job that is not the caller's own claimed request", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.job();
    await f.db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, request_operation_id,
      accountable_foreman_membership_id, origin, state)
      VALUES ('requested', 'BB-REQ', 'business', 'place', 'customer', 'earlier', 'second-member', 'plannearby', 'open')`).run();
    for (const [id, actor] of [["job", "first"], ["requested", "first"], ["requested", "rival"], [crypto.randomUUID(), "first"]] as const) {
      expect(await f.call(`/requests/${id}/claim`, actor, command(`probe-${id}-${actor}`)))
        .toMatchObject({ status: 404, body: { error: { code: "NOT_FOUND" } } });
    }
    expect(await f.db.prepare("SELECT count(*) AS count FROM operation_receipts WHERE command = 'jobs.claim_request'").first("count")).toBe(0);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("invalid request evidence rejects the entire command in one D1 batch", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.db.batch([
      f.db.prepare(`INSERT INTO media_stages VALUES
        ('draft', 'customer-customer', 'request', 'place', 1, ?),
        ('foreign-draft', 'other-customer', 'request', 'place', 1, ?),
        ('other-place-draft', 'customer-customer', 'request', 'other-place', 1, ?),
        ('wrong-caller-draft', 'customer-customer', 'chat', 'place', 1, ?),
        ('second-draft', 'customer-customer', 'request', 'place', 1, ?),
        ('expired-draft', 'customer-customer', 'request', 'place', 1, ?)`).bind(tuesday, tuesday, tuesday, tuesday, tuesday, friday),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, duration_ms, state, etag, retention_class)
        VALUES ('photo', 'draft', 'key-photo', 'image/jpeg', 1024, NULL, 'ready', 'etag', 'unlinked'),
               ('unready', 'draft', 'key-unready', 'audio/mp4', 1024, 1200, 'uploading', NULL, 'unlinked'),
               ('foreign', 'foreign-draft', 'key-foreign', 'image/jpeg', 1024, NULL, 'ready', 'etag', 'unlinked'),
               ('other-place', 'other-place-draft', 'key-other', 'image/jpeg', 1024, NULL, 'ready', 'etag', 'unlinked'),
               ('wrong-caller', 'wrong-caller-draft', 'key-caller', 'image/jpeg', 1024, NULL, 'ready', 'etag', 'unlinked'),
               ('expired', 'expired-draft', 'key-expired', 'image/jpeg', 1024, NULL, 'ready', 'etag', 'unlinked'),
               ('first-voice', 'draft', 'key-first-voice', 'audio/mp4', 1024, 1200, 'ready', 'etag', 'unlinked'),
               ('second-voice', 'second-draft', 'key-second-voice', 'audio/mp4', 1024, 1200, 'ready', 'etag', 'unlinked')`),
      f.db.prepare(`INSERT INTO attachments (id, stage_id, object_key, mime, bytes, state, etag, retention_class)
        SELECT value, 'second-draft', 'key-' || value, 'image/jpeg', 1024, 'ready', 'etag', 'unlinked'
        FROM json_each('["extra-1","extra-2","extra-3","extra-4","extra-5"]')`),
    ]);
    for (const id of ["foreign", "unready", "other-place", "wrong-caller", "expired", "missing"]) {
      expect(await f.call("/requests", "customer", { operationId: `with-${id}`, expectedRevision: 0,
        payload: { ...requestPayload, attachmentIds: ["photo", id] } })).toMatchObject({
        status: 409, body: { error: { code: "CONFLICT" } },
      });
    }
    expect(await f.call("/requests", "customer", { operationId: "photo-only", expectedRevision: 0,
      payload: { ...requestPayload, originalText: "", attachmentIds: ["photo"] } })).toMatchObject({
      status: 409, body: { error: { code: "CONFLICT" } },
    });
    for (const [operationId, attachmentIds] of [
      ["too-many-photos", ["photo", "extra-1", "extra-2", "extra-3", "extra-4", "extra-5"]],
      ["too-many-voices", ["first-voice", "second-voice"]],
    ] as const) {
      expect(await f.call("/requests", "customer", { operationId, expectedRevision: 0,
        payload: { ...requestPayload, attachmentIds } })).toMatchObject({ status: 409, body: { error: { code: "CONFLICT" } } });
    }
    expect(await f.db.prepare(`SELECT (SELECT count(*) FROM open_requests) AS requests,
      (SELECT count(*) FROM open_request_attachments) AS links, (SELECT count(*) FROM operation_receipts) AS receipts,
      (SELECT count(*) FROM notifications) AS notices, (SELECT count(*) FROM sync_changes) AS changes,
      (SELECT count(*) FROM effect_outbox) AS effects, (SELECT retention_class FROM attachments WHERE id = 'photo') AS photo`).first())
      .toEqual({ requests: 0, links: 0, receipts: 0, notices: 0, changes: 0, effects: 0, photo: "unlinked" });
    expect(f.notices).toHaveLength(0);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("only the intended foreman takes an open job; a non-default incumbent cannot be revoked before handoff", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(tuesday);
  const f = await fixture();
  try {
    await f.job("third-member");
    const revoke = { operationId: "revoke", payload: { roleGrantId: "third-role" } };
    expect((await f.call("/members/third-member/revoke", "admin", revoke)).status).toBe(409);
    const body = { operationId: "offer", expectedRevision: 0, payload: { recipientMembershipId: "second-member", urgentCallConfirmed: true } };
    for (const unconfirmed of [{ policy: "urgent" }, { urgentCallConfirmed: false }]) {
      expect(await f.call("/jobs/job/handoffs", "admin", {
        ...body, payload: { recipientMembershipId: "second-member", ...unconfirmed },
      }, 0)).toMatchObject({ status: 422, body: { error: { code: "VALIDATION_FAILED" } } });
    }
    expect((await f.call("/jobs/job/handoffs", "first", body)).status).toBe(404);
    const opened = resultSchema(offerJobHandoffRoute.output).parse((await f.call("/jobs/job/handoffs", "admin", body)).body);
    if (!opened.ok) throw new Error(JSON.stringify(opened));
    expect(opened.data).toMatchObject({ expiresAt: tuesday + hour / 2, revision: 1, state: "offered" });
    expect(await f.db.prepare("SELECT accountable_foreman_membership_id FROM jobs WHERE id = 'job'").first("accountable_foreman_membership_id"))
      .toBe("third-member");
    const token = await f.db.prepare(`SELECT token FROM link_targets
      WHERE kind='job_handoff' AND resource_id=? AND required_scope='second-staff'`).bind(opened.data.handoffId).first<string>("token");
    expect(token).toBeTruthy();
    expect((await f.call(`/links/${token}`, "second")).body).toMatchObject({ data: { kind: "job", record: {
      audience: "foreman", job: { jobId: "job", view: "intake", request: null, handoff: { handoffId: opened.data.handoffId } },
    } } });
    const path = `/jobs/job/handoffs/${opened.data.handoffId}`;
    const decide = { operationId: "accept", expectedRevision: 1, payload: {} };
    expect((await f.call(`${path}/withdraw`, "peer", decide)).status).toBe(404);
    expect((await f.call(`${path}/accept`, "first", decide)).status).toBe(404);
    const accepted = await f.call(`${path}/accept`, "second", decide);
    expect(accepted.body).toMatchObject({ data: { state: "accepted", revision: 2, endedAt: tuesday } });
    expect(await f.db.prepare("SELECT accountable_foreman_membership_id FROM jobs WHERE id = 'job'").first("accountable_foreman_membership_id"))
      .toBe("second-member");
    expect(await f.db.prepare("SELECT revoked_at FROM job_grants WHERE context_id = 'second-staff'").first("revoked_at")).toBe(tuesday);
    expect(await f.db.prepare("SELECT visibility_epoch FROM sync_scope_state WHERE context_id = 'third-staff'").first("visibility_epoch")).toBe(1);
    expect((await f.call(`/links/${token}`, "second")).body).toMatchObject({ data: { kind: "unavailable", reason: "removed" } });
    expect((await f.call(`${path}/accept`, "second", decide)).body).toMatchObject({ data: accepted.body.data });
    expect((await f.call("/jobs/job/handoffs", "admin", body)).body).toMatchObject({ data: opened.data });
    expect(f.notices).toHaveLength(2);
    expect((await f.call("/members/third-member/revoke", "admin", revoke)).status).toBe(200);
    await f.db.prepare("UPDATE sessions SET active_context_id = 'second-customer' WHERE account_id = 'second'").run();
    expect((await f.call("/operations/accept", "second")).status).toBe(404);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("accept and withdraw race to one committed outcome and no losing effects", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(tuesday);
  const f = await fixture();
  try {
    await f.job();
    const opened = resultSchema(offerJobHandoffRoute.output).parse((await f.call("/jobs/job/handoffs", "admin", {
      operationId: "offer", expectedRevision: 0, payload: { recipientMembershipId: "second-member" },
    })).body);
    if (!opened.ok) throw new Error(JSON.stringify(opened));
    const path = `/jobs/job/handoffs/${opened.data.handoffId}`;
    const { batch, query } = f.db.calls;
    const [accept, withdraw] = await Promise.all([
      f.call(`${path}/accept`, "second", { operationId: "race-accept", expectedRevision: 1, payload: {} }, false),
      f.call(`${path}/withdraw`, "admin", { operationId: "race-withdraw", expectedRevision: 1, payload: {} }, false),
    ]);
    expect(f.db.calls.batch - batch).toBe(2);
    expect(f.db.calls.query - query).toBe(0);
    expect([accept.status, withdraw.status].sort()).toEqual([200, 409]);
    expect(await f.db.prepare("SELECT state FROM job_handoffs WHERE id = ?").bind(opened.data.handoffId).first("state"))
      .toBe(accept.status === 200 ? "accepted" : "withdrawn");
    expect(await f.db.prepare("SELECT accountable_foreman_membership_id, revision FROM jobs WHERE id = 'job'").first())
      .toMatchObject({ accountable_foreman_membership_id: accept.status === 200 ? "second-member" : "first-member", revision: 2 });
    expect(await f.db.prepare("SELECT count(*) AS count FROM operation_receipts WHERE operation_id LIKE 'race-%'").first("count")).toBe(1);
    expect(f.notices).toHaveLength(2);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("provider details and linked openings preview only candidates the offer command can use", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.job();
    await f.db.batch([
      f.db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
        VALUES ('outside', 'Outside LLC', 'Outside', 'other@example.test', 'area', 'approved')`),
      f.db.prepare(`INSERT INTO memberships VALUES ('outside-member', 'outside', 'other', 'active'),
        ('not-yet-member', 'business', 'customer', 'active')`),
      f.db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at) VALUES
        ('outside-role', 'outside-member', 'outside', 'other', 'foreman', 1),
        ('peer-foreman-role', 'peer-member', 'business', 'peer', 'foreman', 1),
        ('not-yet-role', 'not-yet-member', 'business', 'customer', 'foreman', ?)`).bind(tuesday + hour),
      f.db.prepare(`INSERT INTO account_contexts VALUES ('outside-foreman', 'other', 'foreman', 'outside', 'outside-role'),
        ('peer-foreman', 'peer', 'foreman', 'business', 'peer-foreman-role'),
        ('not-yet-foreman', 'customer', 'foreman', 'business', 'not-yet-role')`),
      f.db.prepare(`INSERT INTO job_grants (job_id, context_id, capability, valid_from, valid_until, revoked_at) VALUES
        ('job', 'third-staff', 'intake', ?, ?, ?), ('job', 'peer-foreman', 'intake', 1, 2, NULL)`)
        .bind(friday, friday + hour, friday),
      f.db.prepare(`INSERT INTO link_targets VALUES ('provider-job-link', 'job_update', 'job', 'admin-staff', ?)`).bind(tuesday + hour),
    ]);
    const detail = async (actor: "admin" | "peer" = "admin") => {
      const response = await f.call("/jobs/job", actor);
      const result = resultSchema(getJobRoute.output).parse(response.body);
      if (!result.ok || result.data.audience !== "provider_admin" || result.data.job.view !== "whole") throw new Error("Expected provider detail");
      return result.data.job;
    };
    const initial = await detail();
    expect(initial.handoffPreview).toEqual({
      deadlines: { standard: tuesday, urgent: tuesday - 1.5 * hour }, reofferOfId: null,
      eligibleForemen: [{ membershipId: "second-member", displayName: "second" }],
    });
    const blocked = await f.call("/jobs/job/handoffs", "admin", {
      operationId: "offer-intake-collision", expectedRevision: initial.revision, payload: { recipientMembershipId: "peer-member" },
    });
    expect(blocked).toMatchObject({ status: 409, body: { error: { code: "CONFLICT" } } });
    expect((await f.call("/links/provider-job-link", "admin")).body).toMatchObject({ data: {
      kind: "job", record: { job: { handoffPreview: initial.handoffPreview } },
    } });
    expect((await f.call("/jobs/job", "first")).body).not.toHaveProperty("data.job.handoffPreview");
    const firstOffer = resultSchema(offerJobHandoffRoute.output).parse((await f.call("/jobs/job/handoffs", "admin", {
      operationId: "preview-offer", expectedRevision: initial.revision, payload: { recipientMembershipId: "second-member" },
    })).body);
    if (!firstOffer.ok) throw new Error(firstOffer.error.code);
    expect(firstOffer.data.expiresAt).toBe(initial.handoffPreview?.deadlines.standard);
    expect(await detail()).toMatchObject({ canWithdrawHandoff: true, handoffPreview: null });
    expect(await detail("peer")).toMatchObject({ canWithdrawHandoff: false, handoffPreview: null });

    clock.mockReturnValue(tuesday);
    await f.db.prepare("UPDATE business_grants SET valid_until = ? WHERE id = 'peer-handoff'").bind(tuesday).run();
    expect((await detail("peer")).handoffPreview).toBeNull();
    const expired = await detail();
    expect(expired.handoffPreview).toEqual({
      deadlines: { standard: tuesday + 2 * hour, urgent: tuesday + hour / 2 }, reofferOfId: firstOffer.data.handoffId,
      eligibleForemen: [{ membershipId: "third-member", displayName: "third" }],
    });
    const secondOffer = resultSchema(offerJobHandoffRoute.output).parse((await f.call("/jobs/job/handoffs", "admin", {
      operationId: "preview-reoffer", expectedRevision: expired.revision,
      payload: { recipientMembershipId: "third-member", reofferOfId: firstOffer.data.handoffId, urgentCallConfirmed: true },
    })).body);
    if (!secondOffer.ok) throw new Error(secondOffer.error.code);
    expect(secondOffer.data.expiresAt).toBe(expired.handoffPreview?.deadlines.urgent);
    clock.mockReturnValue(secondOffer.data.expiresAt);
    expect((await detail()).handoffPreview).toBeNull();
  } finally { f.db.close(); clock.mockRestore(); }
});

test("an urgent-only handoff preview remains available and the receipt uses send time", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(tuesday);
  const f = await fixture();
  try {
    await f.job();
    await f.db.batch([
      f.db.prepare("DELETE FROM staffed_calendar WHERE weekday IS NOT NULL"),
      f.db.prepare(`INSERT INTO staffed_calendar (id, area_id, local_date, opens_minute, closes_minute)
        VALUES ('last-window', 'area', '2026-10-27', 590, 635)`), // 45 staffed minutes from preview.
      f.db.prepare(`INSERT INTO link_targets VALUES ('provider-job-link', 'job_update', 'job', 'admin-staff', ?)`).bind(tuesday + hour),
    ]);
    const detail = resultSchema(getJobRoute.output).parse((await f.call("/jobs/job", "admin")).body);
    if (!detail.ok || detail.data.audience !== "provider_admin" || detail.data.job.view !== "whole") throw new Error("Expected provider detail");
    const { handoffPreview, revision } = detail.data.job;
    expect(handoffPreview?.deadlines).toEqual({ standard: null, urgent: tuesday + hour / 2 });
    const opening = resultSchema(openLinkRoute.output).parse((await f.call("/links/provider-job-link", "admin")).body);
    expect(opening).toMatchObject({ ok: true, data: { kind: "job", record: { job: { handoffPreview } } } });

    clock.mockReturnValue(tuesday + 10 * 60_000);
    const payload = { recipientMembershipId: "second-member" };
    expect(await f.call("/jobs/job/handoffs", "admin", { operationId: "standard", expectedRevision: revision, payload }))
      .toMatchObject({ status: 409 });
    const issued = resultSchema(offerJobHandoffRoute.output).parse((await f.call("/jobs/job/handoffs", "admin", {
      operationId: "urgent", expectedRevision: revision, payload: { ...payload, urgentCallConfirmed: true },
    })).body);
    expect(issued).toMatchObject({ ok: true, data: { expiresAt: tuesday + 40 * 60_000 } });
  } finally { f.db.close(); clock.mockRestore(); }
});

test("the deadline is exclusive; an expired offer may be reoffered only once to an alternate", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    await f.job();
    const offer = { operationId: "offer", expectedRevision: 0, payload: { recipientMembershipId: "second-member" } };
    const opened = resultSchema(offerJobHandoffRoute.output).parse((await f.call("/jobs/job/handoffs", "admin", offer)).body);
    if (!opened.ok) throw new Error(JSON.stringify(opened));
    expect(opened.data.expiresAt).toBe(tuesday);
    clock.mockReturnValue(tuesday);
    const id = opened.data.handoffId, decline = { operationId: "decline", expectedRevision: 2, payload: { reason: "Not available" } };
    expect((await f.call(`/jobs/job/handoffs/${id}/accept`, "second", { ...decline, expectedRevision: 1, payload: {} })).status).toBe(409);
    const reoffer = { operationId: "reoffer", expectedRevision: 1, payload: { recipientMembershipId: "third-member", reofferOfId: id } };
    expect((await f.call("/jobs/job/handoffs", "admin", { ...reoffer, payload: { ...reoffer.payload, recipientMembershipId: "second-member" } })).status).toBe(409);
    const reopened = resultSchema(offerJobHandoffRoute.output).parse((await f.call("/jobs/job/handoffs", "admin", reoffer)).body);
    if (!reopened.ok) throw new Error(JSON.stringify(reopened));
    expect(await f.db.prepare("SELECT state FROM job_handoffs WHERE id = ?").bind(id).first("state")).toBe("expired");
    expect((await f.call(`/jobs/job/handoffs/${reopened.data.handoffId}/decline`, "third", decline)).body)
      .toMatchObject({ data: { state: "declined", revision: 3 } });
    expect((await f.call("/jobs/job/handoffs", "admin", { ...offer, operationId: "reset", expectedRevision: 3 })).status).toBe(409);
    expect((await f.call("/jobs/job/handoffs", "admin", { ...reoffer, operationId: "chained", expectedRevision: 3, payload: {
      recipientMembershipId: "second-member", reofferOfId: reopened.data.handoffId,
    } })).status).toBe(409);
    expect(await f.db.prepare("SELECT accountable_foreman_membership_id FROM jobs WHERE id = 'job'").first("accountable_foreman_membership_id"))
      .toBe("first-member");
  } finally { f.db.close(); clock.mockRestore(); }
});

test("support rejects either expected-identity header without credentials but accepts anonymous intake", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(tuesday);
  const f = await fixture();
  try {
    const contact = { operationId: "lost-cookie", payload: { kind: "access", message: "Help with my account" } };
    for (const headers of [
      { [expectedSessionHeader]: "customer-session" },
      { [expectedContextHeader]: "customer-customer" },
      { [expectedSessionHeader]: "customer-session", [expectedContextHeader]: "customer-customer" },
    ]) {
      const result = await f.call("/support", null, contact, 0, undefined, { ...headers, Origin: origin });
      expect(result.status).toBe(409);
      expect(result.body).toMatchObject({ error: { code: "CONFLICT", current: { kind: "session_changed" } } });
    }
    expect(f.notices).toHaveLength(0);
    expect(await f.db.prepare("SELECT count(*) AS count FROM support_cases").first("count")).toBe(0);
    const signedOut = await f.call("/support", null, contact, 1, undefined, { Origin: origin });
    expect(signedOut.status).toBe(200);
    expect(await f.db.prepare("SELECT reporter_id FROM support_cases").first()).toEqual({ reporter_id: null });
  } finally { f.db.close(); clock.mockRestore(); }
});

test("support takes opaque contact intake with independent anonymous limits and scoped receipts", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(tuesday);
  const f = await fixture();
  try {
    const contact = { operationId: "need-help", payload: { kind: "access", reference: "unknown-record", message: "Cannot open my link", replyEmail: "person@example.test" } };
    const anonymous = resultSchema(submitSupportRoute.output).parse((await f.call("/support", null, contact)).body);
    if (!anonymous.ok) throw new Error(JSON.stringify(anonymous));
    expect(anonymous.data.reference).not.toBe(contact.payload.reference);
    expect(await f.db.prepare("SELECT reporter_id, reply_email_ciphertext FROM support_cases WHERE id = ?").bind(anonymous.data.reference).first())
      .toMatchObject({ reporter_id: null, reply_email_ciphertext: expect.any(String) });
    expect(await f.db.prepare("SELECT reply_email_ciphertext FROM support_cases WHERE id = ?").bind(anonymous.data.reference).first("reply_email_ciphertext"))
      .not.toBe(contact.payload.replyEmail);
    const secondSource = "198.51.100.5";
    expect(await f.call("/support", null, contact, 1, secondSource))
      .toMatchObject({ status: 200, body: { data: anonymous.data } });
    expect(await f.call("/support", null, { ...contact, payload: { ...contact.payload, message: "Different" } }, 1, secondSource))
      .toMatchObject({ status: 409, body: { error: { code: "OPERATION_ID_REUSED" } } });
    expect(await f.db.prepare("SELECT count(*) AS count FROM support_cases").first("count")).toBe(1);
    for (const operationId of ["another", "third"]) expect((await f.call("/support", null, { ...contact, operationId })).status).toBe(200);
    expect((await f.call("/support", null, { ...contact, operationId: "limited" })).body)
      .toMatchObject({ error: { code: "RATE_LIMITED", retryAt: tuesday + hour } });
    expect((await f.call("/support", null, contact)).body).toMatchObject({ data: anonymous.data });
    expect((await f.call("/support", null, { ...contact, payload: { ...contact.payload, message: "Different" } })).body)
      .toMatchObject({ error: { code: "OPERATION_ID_REUSED" } });
    expect((await f.call("/support", "customer", contact)).status).toBe(200);
    expect((await f.call("/operations/need-help", "customer")).status).toBe(200);
    expect((await f.call("/operations/need-help", "other")).status).toBe(404);
    expect(f.notices).toHaveLength(0);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("signed-in support caps new cases per account in a rolling day but replays for free", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(tuesday);
  const f = await fixture();
  const contact = { operationId: "first-help", payload: { kind: "access", message: "Cannot open my link" } };
  try {
    const original = await f.call("/support", "admin", contact);
    expect(original.status).toBe(200);
    clock.mockReturnValue(tuesday + hour);
    for (let i = 0; i < 8; i++) {
      expect((await f.call("/support", "admin", { ...contact, operationId: `help-${i}` })).status).toBe(200);
    }
    await f.db.prepare("UPDATE sessions SET active_context_id = 'admin-customer' WHERE account_id = 'admin'").run();
    const { batch, query } = f.db.calls;
    const competing = await Promise.all(["race-a", "race-b"].map((operationId) =>
      f.call("/support", "admin", { ...contact, operationId }, false)));
    expect(f.db.calls.batch - batch).toBe(2);
    expect(f.db.calls.query - query).toBe(0);
    expect(competing.map(({ status }) => status).sort()).toEqual([200, 429]);
    expect(competing.find(({ status }) => status === 429)?.body)
      .toMatchObject({ error: { code: "RATE_LIMITED", retryAt: tuesday + 24 * hour } });
    expect((await f.call("/support", "admin", contact)).body).toMatchObject({ data: original.body.data });
    expect((await f.call("/support", "admin", { ...contact, payload: { ...contact.payload, message: "Different" } })).body)
      .toMatchObject({ error: { code: "OPERATION_ID_REUSED" } });
    expect((await f.call("/support", "other", contact)).status).toBe(200);
    clock.mockReturnValue(tuesday + 24 * hour);
    expect((await f.call("/support", "admin", { ...contact, operationId: "after-window" })).status).toBe(200);
    expect((await f.call("/support", "admin", { ...contact, operationId: "next-window" })).body)
      .toMatchObject({ error: { code: "RATE_LIMITED", retryAt: tuesday + 25 * hour } });
  } finally { f.db.close(); clock.mockRestore(); }
});

type SentMail = { from: string; to: string[]; reply_to?: string; subject: string; text: string };
async function supportMail(reply: () => Response | Promise<Response> = () => Response.json({ id: "mail-id" })) {
  const clock = spyOn(Date, "now").mockReturnValue(tuesday);
  const f = await fixture();
  const sent: { key: string; body: SentMail }[] = [];
  const fetcher = spyOn(globalThis, "fetch").mockImplementation((async (_url: string, init: RequestInit) => {
    sent.push({ key: new Headers(init.headers).get("Idempotency-Key")!, body: JSON.parse(init.body as string) });
    return reply();
  }) as unknown as typeof fetch);
  const env = Object.assign(f.env, { MAIL_TRANSPORT: "resend", MAIL_FROM: "mail@example.test", RESEND_API_KEY: "re_test",
    SUPPORT_EMAIL: "support@example.test" });
  async function submit(actor: "customer" | null, payload: { message: string; replyEmail?: string }, operationId = "help") {
    const result = resultSchema(submitSupportRoute.output).parse((await f.call("/support", actor, { operationId, payload: { kind: "access", ...payload } })).body);
    if (!result.ok) throw new Error(JSON.stringify(result));
    return result.data.reference;
  }
  // Stored directly, because intake limits how many one person sends.
  const stack = (count: number, at = tuesday) => f.db.batch(Array.from({ length: count }, (_, i) => String(i + 1).padStart(3, "0")).flatMap((n) => [
    f.db.prepare("INSERT INTO support_cases (id, kind, state, message, received_at) VALUES (?, 'access', 'open', 'Help', ?)").bind(`case-${n}`, at),
    f.db.prepare(`INSERT INTO effect_outbox (id, kind, dedupe_key, resource_ref, due_at, state, expires_at)
      VALUES (?, 'support_intake', ?, ?, ?, 'pending', ?)`).bind(crypto.randomUUID(), `support_intake:case-${n}`, `case-${n}`, at, at + 7 * 24 * hour),
  ]));
  const run = () => sweepDueWork({} as ScheduledController, env);
  return {
    db: f.db, env, sent, submit, stack, call: f.call, run,
    later() { clock.mockReturnValue(Date.now() + 60_000); },
    // Runs the minute sweeps until the time is up, without the ones that can send nothing.
    async sweepFor(minutes: number) {
      let spent = false;
      for (const until = Date.now() + minutes * 60_000; ;) {
        const now = Date.now();
        const due = await f.db.prepare("SELECT min(due_at) AS due FROM effect_outbox WHERE state IN ('pending', 'claimed')").first<number>("due");
        const next = due === null ? until : spent ? now - now % (24 * hour) + 24 * hour
          : Math.max(now, tuesday + Math.ceil((due - tuesday) / 60_000) * 60_000);
        clock.mockReturnValue(Math.min(next, until));
        if (next >= until) return;
        const before = sent.length;
        await run();
        spent = sent.length === before;
      }
    },
    outcome: async () => ({
      state: await f.db.prepare("SELECT state FROM effect_outbox WHERE kind = 'support_intake'").first("state"),
      attempts: (await f.db.prepare("SELECT result_code FROM effect_claims ORDER BY attempt").all<{ result_code: string }>()).results.map((row) => row.result_code),
    }),
    close() { f.db.close(); fetcher.mockRestore(); clock.mockRestore(); },
  };
}

test("a support message is mailed once with its sender, and answers go only to an address the sender gave", async () => {
  const f = await supportMail();
  try {
    let { batch, query } = f.db.calls;
    await f.run();
    const idle = { batch: f.db.calls.batch - batch, query: f.db.calls.query - query };
    const withReply = await f.submit("customer", { message: "Cannot open my link", replyEmail: "reply@example.test" }, "with");
    const withoutReply = await f.submit("customer", { message: "Cannot open my link" }, "without");
    const anonymous = await f.submit(null, { message: "Cannot sign in", replyEmail: "guest@example.test" }, "anonymous");
    ({ batch, query } = f.db.calls);
    await f.run();
    expect({ batch: f.db.calls.batch - batch, query: f.db.calls.query - query }).toEqual({ ...idle, batch: idle.batch + 2 });
    await f.run();
    expect(f.sent).toHaveLength(3);
    expect(new Set(f.sent.map(({ key }) => key)).size).toBe(3);
    const mail = (reference: string) => f.sent.find(({ body }) => body.subject.includes(reference))!.body;
    const common = { from: "Plan Nearby <mail@example.test>", to: ["support@example.test"] };
    const head = (reference: string) => `Topic: Access\nReceived: 2026-10-27 08:50 UTC\nReference: ${reference}\n`;
    expect(mail(withReply)).toEqual({ ...common, reply_to: "reply@example.test", subject: `Plan Nearby support ${withReply}: Access`,
      text: `${head(withReply)}Account: customer@example.test\nReply address: reply@example.test\n\nMessage:\n\nCannot open my link` });
    expect(mail(withoutReply)).toEqual({ ...common, subject: `Plan Nearby support ${withoutReply}: Access`,
      text: `${head(withoutReply)}Account: customer@example.test\nReply address: none given. An answer to this email does not reach the sender.\n\nMessage:\n\nCannot open my link` });
    expect(mail(anonymous)).toEqual({ ...common, reply_to: "guest@example.test", subject: `Plan Nearby support ${anonymous}: Access`,
      text: `${head(anonymous)}Account: not signed in\nReply address: guest@example.test\n\nMessage:\n\nCannot sign in` });
    expect((await f.db.prepare("SELECT DISTINCT state FROM effect_outbox").all()).results).toEqual([{ state: "delivered" }]);
  } finally { f.close(); }
});

test("a support message arrives as written, and nothing in it can pose as our own lines or headers", async () => {
  const f = await supportMail();
  try {
    await f.db.prepare("UPDATE accounts SET display_name = 'Eve Example' WHERE id = 'customer'").run();
    const message = "<b>Hi</b> <img src=x onerror=alert(1)>\r\nBcc: evil@example.test\n\n  R&D \"quoted\"";
    const reference = await f.submit("customer", { message });
    await f.run();
    const { body } = f.sent[0]!;
    expect(Object.keys(body).sort()).toEqual(["from", "subject", "text", "to"]);
    expect(body.subject).toBe(`Plan Nearby support ${reference}: Access`);
    const [ours, theirs] = body.text.split("\n\nMessage:\n\n");
    expect(theirs).toBe(message);
    expect(body.text).not.toContain("Eve Example");
    expect(ours!.split("\n").filter((line) => line.startsWith("Reply address:"))).toEqual([
      "Reply address: none given. An answer to this email does not reach the sender."]);
  } finally { f.close(); }
});

test("a changed account email after an unanswered send ends the tries as unknown instead of sending a second mail", async () => {
  const accepted = new Map<string, string>();
  const f = await supportMail(() => {
    const { key, body } = f.sent.at(-1)!;
    const first = accepted.get(key);
    accepted.set(key, first ?? JSON.stringify(body));
    if (first === undefined) return unanswered();
    return first === JSON.stringify(body) ? Response.json({ id: "mail-id" }) : Response.json({ name: "invalid_idempotent_request" }, { status: 409 });
  });
  try {
    await f.submit("customer", { message: "Cannot open my link" });
    await f.run();
    await f.db.prepare("UPDATE accounts SET email_normalized = 'new@example.test' WHERE id = 'customer'").run();
    await f.sweepFor(3 * dayMinutes);
    expect(f.sent).toHaveLength(2);
    expect(await f.outcome()).toEqual({ state: "unknown", attempts: ["unknown", "unknown"] });
  } finally { f.close(); }
});

const dayMinutes = 24 * 60;
const quota = () => Response.json({ name: "daily_quota_exceeded" }, { status: 429 });
const unanswered = () => new Response(null, { status: 503 });

test("a support message refused for a day because of the quota is sent once when the quota is back", async () => {
  let refusing = true;
  const f = await supportMail(() => refusing ? quota() : Response.json({ id: "mail-id" }));
  try {
    await f.submit(null, { message: "Cannot sign in" });
    await f.run();
    await f.run(); // The gap has not passed.
    expect(f.sent).toHaveLength(1);
    await f.sweepFor(dayMinutes);
    const refused = f.sent.length;
    expect(refused).toBe(9);
    refusing = false;
    await f.sweepFor(6 * dayMinutes);
    expect(f.sent).toHaveLength(refused + 1);
    expect(new Set(f.sent.map((mail) => JSON.stringify(mail))).size).toBe(1);
    expect(await f.outcome()).toEqual({ state: "delivered", attempts: [...Array(refused).fill("failed"), "delivered"] });
  } finally { f.close(); }
});

test("a support message that is refused all week is tried 33 times and ends as failed", async () => {
  const f = await supportMail(quota);
  try {
    await f.submit(null, { message: "Cannot sign in" });
    await f.sweepFor(8 * dayMinutes);
    expect(f.sent).toHaveLength(33);
    expect(await f.outcome()).toEqual({ state: "failed", attempts: Array(33).fill("failed") });
  } finally { f.close(); }
});

test("a support message that the provider will never take fails at once", async () => {
  const f = await supportMail(() => Response.json({ name: "validation_error" }, { status: 422 }));
  try {
    await f.submit(null, { message: "Cannot sign in" });
    await f.sweepFor(dayMinutes);
    expect(f.sent).toHaveLength(1);
    expect(await f.outcome()).toEqual({ state: "failed", attempts: ["failed"] });
  } finally { f.close(); }
});

test("an unanswered support send is repeated under the same key well within the day the provider remembers it", async () => {
  let down = true;
  const f = await supportMail(() => down ? unanswered() : Response.json({ id: "mail-id" }));
  try {
    await f.submit(null, { message: "Cannot sign in" });
    await f.sweepFor(60);
    down = false;
    await f.sweepFor(3 * 60);
    expect(f.sent).toHaveLength(5);
    expect(new Set(f.sent.map((mail) => JSON.stringify(mail))).size).toBe(1);
    expect(await f.outcome()).toEqual({ state: "delivered", attempts: [...Array(4).fill("unknown"), "delivered"] });
  } finally { f.close(); }
});

test("a support send whose result was never stored is repeated under the same key", async () => {
  const f = await supportMail();
  try {
    await f.submit(null, { message: "Cannot sign in" });
    const batch = f.db.batch.bind(f.db);
    const broken = spyOn(f.db, "batch").mockImplementation(((statements: D1PreparedStatement[]) => {
      if (f.sent.length) throw new Error("D1 is unavailable");
      return batch(statements);
    }) as typeof f.db.batch);
    await expect(f.run()).rejects.toThrow("D1 is unavailable");
    broken.mockRestore();
    f.later();
    await f.run();
    expect(f.sent).toHaveLength(2);
    expect(f.sent[1]).toEqual(f.sent[0]!);
    expect(await f.outcome()).toEqual({ state: "delivered", attempts: ["unknown", "delivered"] });
  } finally { f.close(); }
});

test("an unanswered support send is not repeated through a transport that cannot refuse a duplicate", async () => {
  const f = await supportMail();
  try {
    let sends = 0;
    Object.assign(f.env, { MAIL_TRANSPORT: "cloudflare", SEND_EMAIL: { async send() { sends++; throw new Error("No answer"); } } });
    await f.submit(null, { message: "Cannot sign in" });
    for (let i = 0; i < 3; i++) { await f.run(); f.later(); }
    expect(sends).toBe(1);
    expect(await f.outcome()).toEqual({ state: "unknown", attempts: ["unknown"] });
  } finally { f.close(); }
});

test("without a usable SUPPORT_EMAIL a support message fails in the ledger and nothing is sent", async () => {
  for (const address of [undefined, " ", "one@example.test, two@example.test"]) {
    const f = await supportMail();
    try {
      f.env.SUPPORT_EMAIL = address;
      await f.submit(null, { message: "Cannot sign in" });
      await f.run();
      expect(f.sent).toHaveLength(0);
      expect(await f.outcome()).toEqual({ state: "failed", attempts: ["failed"] });
    } finally { f.close(); }
  }
});

test("a sweep sends everything else first and then at most four support messages", async () => {
  const f = await supportMail();
  try {
    await f.stack(20);
    f.later();
    for (const email of ["first@example.test", "second@example.test"]) {
      const start = { email, deviceId: "device", transport: "native" } as unknown as Parameters<typeof f.call>[2];
      expect((await f.call("/auth/email/start", null, start, false)).status).toBe(200);
    }
    await f.run();
    expect(f.sent).toHaveLength(6);
    expect(f.sent.slice(0, 2).map(({ body }) => body.to[0]).sort()).toEqual(["first@example.test", "second@example.test"]);
    expect(f.sent.slice(2).every(({ body }) => body.to[0] === "support@example.test")).toBe(true);
  } finally { f.close(); }
});

test("at most 20 support sends reach the provider in a UTC day and the rest goes out on later days, oldest first", async () => {
  const f = await supportMail();
  try {
    const untilMidnight = (24 * hour - tuesday % (24 * hour)) / 60_000 - 1;
    await f.stack(150);
    await f.sweepFor(untilMidnight);
    expect(f.sent).toHaveLength(20);
    // A message that arrives after the budget is spent waits too, and a code does not.
    await f.submit(null, { message: "Cannot sign in" });
    const start = { email: "code@example.test", deviceId: "device", transport: "native" } as unknown as Parameters<typeof f.call>[2];
    expect((await f.call("/auth/email/start", null, start, false)).status).toBe(200);
    await f.run();
    expect(f.sent.splice(20).map(({ body }) => body.to)).toEqual([["code@example.test"]]);
    for (let day = 2; day <= 7; day++) {
      await f.sweepFor(dayMinutes);
      expect(f.sent).toHaveLength(day * 20);
    }
    await f.sweepFor(2 * dayMinutes);
    expect(f.sent).toHaveLength(151);
    for (let day = 0; day < 7; day++) {
      expect(f.sent.slice(day * 20, day * 20 + 20).map(({ body }) => body.subject).sort()).toEqual(Array.from({ length: 20 }, (_, i) =>
        `Plan Nearby support case-${String(day * 20 + i + 1).padStart(3, "0")}: Access`));
    }
    expect((await f.db.prepare("SELECT DISTINCT state FROM effect_outbox WHERE kind = 'support_intake'").all()).results).toEqual([{ state: "delivered" }]);
  } finally { f.close(); }
});

test("refused support sends count against the day's budget", async () => {
  const f = await supportMail(quota);
  try {
    const untilMidnight = (24 * hour - tuesday % (24 * hour)) / 60_000 - 1;
    await f.stack(15);
    await f.sweepFor(untilMidnight);
    expect(f.sent).toHaveLength(20);
    await f.sweepFor(dayMinutes);
    expect(f.sent).toHaveLength(40);
  } finally { f.close(); }
});

test("a delivery confirmed after its lease ends the support message while the next try is under way", async () => {
  const replies = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
  const started = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let sends = 0;
  const f = await supportMail(() => {
    const send = sends++;
    started[send]?.resolve();
    return replies[send]?.promise ?? Response.json({ id: "duplicate" });
  });
  try {
    await f.submit(null, { message: "Cannot sign in" });
    const slow = f.run();
    await started[0]!.promise;
    f.later();
    const retry = f.run();
    await started[1]!.promise;
    replies[0]!.resolve(Response.json({ id: "first-mail" }));
    await slow;
    replies[1]!.resolve(unanswered());
    await retry;
    await f.sweepFor(3 * dayMinutes);
    expect(sends).toBe(2);
    expect(await f.outcome()).toEqual({ state: "delivered", attempts: ["delivered", "unknown"] });
    expect(await f.db.prepare("SELECT provider_ref, accepted_at IS NOT NULL AS accepted FROM effect_claims WHERE attempt = 1").first())
      .toEqual({ provider_ref: "first-mail", accepted: 1 });
  } finally { f.close(); }
});
