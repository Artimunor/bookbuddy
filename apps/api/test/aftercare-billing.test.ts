import { expect, spyOn, test } from "bun:test";
import {
  businessOverviewSchema, createMediaGrantsRoute, createMediaReadGrantsRoute, getJobBillRoute, getJobCompletionRoute, getJobRoute, getProblemCaseRoute, listJobCasesRoute,
  openLinkRoute, operationIdHeader, settleMediaRoute,
} from "@plannearby/api-contract";
import { createApp } from "../src/app";
import type { Bindings } from "../src/bindings";
import { runEffectBatch } from "../src/effects";
import { randomToken } from "../src/modules/auth/crypto";
import { hashSessionCredential } from "../src/modules/auth/session";
import { createTestD1 } from "./d1";

const friday = Date.parse("2026-03-27T10:00:00Z");
const tuesday = Date.parse("2026-03-31T09:00:00Z"); // Monday is a staffed-calendar holiday and DST starts on Sunday.
const wednesday = Date.parse("2026-04-01T09:00:00Z");
const viewers = ["customer", "steward", "reader", "foreman", "billing", "admin"] as const;
type Viewer = (typeof viewers)[number];
const lines = [
  { originalLabel: "Repair", originalLanguage: "en", netMinor: 20_000, taxMinor: 4_000 },
  { originalLabel: "Rail", originalLanguage: "en", netMinor: 3_000, taxMinor: 600 },
];
const instructions = { instructions: { language: "en", text: "Transfer to the provider account" }, reference: "REF-0412" };
const total = 27_600;
const invoice = (id: string, replacesId: string | null = null) => ({ id, replacesId, number: "RR-0412", currency: "EUR",
  providerDocumentRef: `document-${id}`, paymentInstructions: instructions, lines });
const report = { id: "bill-case", reportEventId: "opening-event", category: "bill", billId: "bill-v1",
  affectedItem: { kind: "quote", quoteVersionId: "approved-quote", lineNo: 1 },
  description: { language: "en", text: "Private report about this line from 2024" }, evidence: ["report-photo"], expectedProviderAudience: "provider_billing" };

async function fixture() {
  const db = await createTestD1();
  const app = createApp();
  app.onError((error) => { throw error; });
  const env = { DB: db, EVIDENCE: {}, CASE_STEWARD_ACCOUNT_ID: "steward", EFFECTS: { async send() {} },
    OTP_HMAC_KEY: "a-test-only-file-signing-key-of-32-bytes",
  } as unknown as Bindings;
  const execution = { waitUntil() {}, passThroughOnException() {} };
  const identities = await Promise.all(viewers.map(async (id) => {
    const credential = randomToken();
    return { id, credential, hash: await hashSessionCredential(credential) };
  }));
  await db.batch([
    ...identities.flatMap(({ id, hash }) => [db.prepare(`INSERT INTO accounts(id, email_normalized, display_name, verified_at, setup_at, state)
      VALUES (?, ?, ?, 1, 1, 'active')`).bind(id, `${id}@example.test`, id),
    db.prepare("INSERT INTO account_contexts(id, account_id, role) VALUES (?, ?, 'customer')").bind(`${id}-customer`, id),
    db.prepare(`INSERT INTO sessions(id, account_id, secret_hash, active_context_id, device_id, issued_at, expires_at)
      VALUES (?, ?, ?, ?, 'device', 1, ?)`).bind(`${id}-session`, id, hash, `${id}-customer`, friday + 30 * 86_400_000)]),
    db.prepare("INSERT INTO steward_grants (account_id, granted_by, granted_at) VALUES ('steward', 'admin', 1)"),
    db.prepare("INSERT INTO operating_areas VALUES ('area', 'Area', 'Europe/Madrid', '[0]')"),
    db.prepare(`INSERT INTO staffed_calendar(id, area_id, local_date) VALUES ('holiday', 'area', '2026-03-30')`),
    db.prepare(`INSERT INTO businesses(id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('business', 'Provider Legal', 'Provider', 'work@example.test', 'area', 'approved')`),
    ...(["foreman", "billing", "admin"] as const).flatMap((id) => {
      const role = id === "foreman" ? "foreman" : "provider_admin";
      return [db.prepare(`INSERT INTO memberships (id, business_id, account_id, state) VALUES (?, 'business', ?, 'active')`).bind(`${id}-member`, id),
        db.prepare(`INSERT INTO membership_roles(id, membership_id, business_id, account_id, role, granted_at)
          VALUES (?, ?, 'business', ?, ?, 1)`).bind(`${id}-role`, `${id}-member`, id, role),
        db.prepare(`INSERT INTO account_contexts(id, account_id, role, business_id, role_grant_id)
          VALUES (?, ?, ?, 'business', ?)`).bind(`${id}-staff`, id, role, `${id}-role`),
        db.prepare("UPDATE sessions SET active_context_id = ? WHERE id = ?").bind(`${id}-staff`, `${id}-session`)];
    }),
    db.prepare(`INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, valid_from) VALUES
      ('issue', 'business', 'billing-member', 'issue_bill', 'admin', 1),
      ('paid', 'business', 'billing-member', 'record_paid', 'admin', 1),
      ('defer', 'business', 'billing-member', 'billing_deferral', 'admin', 1)`),
    db.prepare(`INSERT INTO places(id, owner_id, alias, normalized_address, state)
      VALUES ('place', 'customer', 'Villa', 'Private address', 'pending_location')`),
    db.prepare(`INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'customer', 1, 1), ('place', 'reader', 1, 1)`),
    db.prepare(`UPDATE places SET named_approver_id = 'customer', pin = '{"latitude":1,"longitude":1}',
      state = 'active' WHERE id = 'place'`),
    db.prepare(`INSERT INTO place_grants(id, place_id, account_id, capability, issuer_id, valid_from) VALUES
      ('reader-view', 'place', 'reader', 'view', 'customer', 1),
      ('approve', 'place', 'customer', 'approve', 'customer', 1),
      ('sign-off', 'place', 'customer', 'sign_off', 'customer', 1),
      ('bill-view', 'place', 'customer', 'bill_view', 'customer', 1)`),
    db.prepare(`INSERT INTO jobs(id, reference, business_id, place_id, requester_id, accountable_foreman_membership_id, trade, origin, state)
      VALUES ('job', 'BB-123', 'business', 'place', 'customer', 'foreman-member', 'Door repair', 'plannearby', 'open')`),
    db.prepare(`INSERT INTO requests(job_id, original_text, original_language, arrival_arrangement, submitted_at)
      VALUES ('job', 'Door repair', 'en', 'requester', 2)`),
    db.prepare(`INSERT INTO terms_versions VALUES ('terms', 'business', 1, 'Provider Legal', 'Terms', 'en', 'Consent', 'terms-hash')`),
    db.prepare("INSERT INTO quotes VALUES ('quote', 'job')"),
    db.prepare(`INSERT INTO quote_versions (id, quote_id, job_id, business_id, no, author_id, terms_id, original_locale,
      scope, exclusions, net_minor, tax_minor, total_minor, currency, state)
      VALUES ('approved-quote', 'quote', 'job', 'business', 1, 'foreman', 'terms', 'en', 'Repair', '', 20000, 4000, 24000, 'EUR', 'draft')`),
    db.prepare("INSERT INTO quote_items VALUES ('approved-quote', 1, 'Repair', 1, 20000, 4000, 'Photo', NULL)"),
    db.prepare("UPDATE quote_versions SET state = 'issued', publisher_id = 'admin', issued_at = 3, expires_at = 50"),
    db.prepare(`INSERT INTO approvals (id, quote_version_id, account_id, grant_id, terms_hash, decision, at)
      VALUES ('quote-approval', 'approved-quote', 'customer', 'approve', 'terms-hash', 'approve', 4)`),
    db.prepare("UPDATE quote_versions SET state = 'approved'"),
    db.prepare("INSERT INTO change_proposals VALUES ('proposal', 'job', 'approved-quote')"),
    db.prepare(`INSERT INTO change_versions (id, proposal_id, job_id, business_id, no, author_id, terms_id, original_locale,
      original_text, delta_minor, total_minor, timing, affected_items, created_at, state)
      VALUES ('approved-change', 'proposal', 'job', 'business', 1, 'foreman', 'terms', 'en', 'Rail', 3600, 27600, 'Same visit', 'Door', 4, 'draft')`),
    db.prepare("INSERT INTO change_items VALUES ('approved-change', 1, 'Rail', 1, 3000, 600, 'Photo', NULL)"),
    db.prepare("UPDATE change_versions SET state = 'issued', publisher_id = 'admin', issued_at = 5, expires_at = 50"),
    db.prepare(`INSERT INTO approvals (id, change_version_id, account_id, grant_id, terms_hash, decision, at)
      VALUES ('change-approval', 'approved-change', 'customer', 'approve', 'terms-hash', 'approve', 6)`),
    db.prepare("UPDATE change_versions SET state = 'approved'"),
    db.prepare(`INSERT INTO media_stages(id, context_id, caller, parent_scope_id, created_at, expires_at) VALUES
      ('draft', 'customer-customer', 'case', 'job', 1, ?), ('reader-draft', 'reader-customer', 'case', 'job', 1, ?)`)
      .bind(friday + 86_400_000, friday + 86_400_000),
    db.prepare(`INSERT INTO attachments(id, stage_id, object_key, mime, bytes, state, retention_class, etag) VALUES
      ('report-photo', 'draft', 'fixture/photo', 'image/jpeg', 100, 'ready', 'unlinked', 'etag'),
      ('pending-photo', 'draft', 'fixture/pending', 'image/jpeg', 100, 'reserved', 'unlinked', NULL),
      ('reader-photo', 'reader-draft', 'fixture/reader', 'image/jpeg', 100, 'ready', 'unlinked', 'etag')`),
  ]);

  async function request(path: string, viewer: Viewer, operationId?: string, payload: unknown = {}) {
    const { batch, query } = db.calls;
    const authorization = `Bearer ${identities.find(({ id }) => id === viewer)!.credential}`;
    const media = path.startsWith("/media/");
    const response = await app.request(`https://plannearby.test/api/v1${path}`, {
      method: operationId || media ? "POST" : "GET",
      headers: { Authorization: authorization, ...(operationId && { [operationIdHeader]: operationId }),
        ...((operationId || media) && { "Content-Type": "application/json" }) },
      body: operationId ? JSON.stringify({ operationId, payload }) : media ? JSON.stringify(payload) : undefined,
    }, env, execution);
    expect(db.calls.batch - batch + db.calls.query - query).toBe(1);
    if (operationId || media) expect(db.calls.batch - batch).toBe(1);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    return { status: response.status, body: await response.json() as { ok: boolean; data?: unknown; error?: { code: string } } };
  }
  const submitWrap = () => db.batch([
    db.prepare(`INSERT INTO completions (id, job_id, base_quote_version_id, no, submitter_id, finished_at, submitted_at, state)
      VALUES ('completion', 'job', 'approved-quote', 1, 'foreman', 7, 8, 'submitted')`),
    db.prepare(`INSERT INTO completion_items (id, completion_id, quote_version_id, line_no, outcome, original_language, result_note)
      VALUES ('item-1', 'completion', 'approved-quote', 1, 'done', 'en', 'Repaired')`),
    db.prepare(`INSERT INTO completion_items (id, completion_id, change_version_id, line_no, outcome, original_language, result_note)
      VALUES ('item-2', 'completion', 'approved-change', 1, 'done', 'en', 'Installed')`),
  ]);
  const signOff = async () => {
    await submitWrap();
    await db.prepare("INSERT INTO sign_offs VALUES ('signed', 'job', 'completion', 'customer', 'sign-off', 'terms-hash', 9)").run();
  };
  return { db, env, request, signOff, submitWrap };
}

function projection<T>(schema: { parse(value: unknown): T }, result: { status: number; body: { ok: boolean; data?: unknown } }) {
  expect(result.status).toBe(200);
  expect(result.body.ok).toBe(true);
  return schema.parse(result.body.data);
}

const billingPath = "/jobs/job/bills";
const overviewPath = "/businesses/business/overview";
const billPath = "/jobs/job/bill";
const reportsPath = "/jobs/job/problem-cases";
const casesPath = "/jobs/job/cases";
const casePath = "/cases/bill-case";
const eventsPath = `${casePath}/events`;

test("only live billing grants can issue and reconcile the effective approved invoice", async () => {
  const now = spyOn(Date, "now").mockReturnValue(friday);
  try {
    const f = await fixture();
    expect((await f.request(billingPath, "admin", "admin-issue", invoice("bill-v1"))).status).toBe(404);
    expect((await f.request(billingPath, "billing", "wrong-scope", { ...invoice("bill-v1"), lines: lines.slice(0, 1) })).status).toBe(409);
    const issued = projection(getJobBillRoute.output, await f.request(billingPath, "billing", "issue-v1", invoice("bill-v1")));
    expect(issued.bill).toMatchObject({ version: 1, totalMinor: total, dueAt: Date.parse("2026-04-03T09:00:00Z") });
    expect((await f.request(billingPath, "billing", "duplicate-effective", invoice("bill-v2"))).status).toBe(409);
    expect((await f.request(billingPath, "billing", "unchanged-invoice", { ...invoice("bill-v1", "bill-v1"), id: "other-id" })).status).toBe(409);
    const replacement = projection(getJobBillRoute.output, await f.request(billingPath, "billing", "replace", invoice("bill-v2", "bill-v1")));
    expect(replacement.bill).toMatchObject({ id: "bill-v2", replacesId: "bill-v1", version: 2, state: "issued" });
    expect((await f.request(billPath, "reader")).status).toBe(404);
    const customer = projection(getJobBillRoute.output, await f.request(billPath, "customer"));
    expect(customer).toMatchObject({ audience: "customer", bill: { matchesApprovedScope: true, paymentInstructions: instructions },
      priorBills: [{ id: "bill-v1", state: "replaced" }] });
    const foreman = projection(getJobBillRoute.output, await f.request(billPath, "foreman"));
    expect(foreman).toMatchObject({ audience: "foreman", bill: { totalMinor: total } });
    expect(foreman.bill).not.toHaveProperty("paymentInstructions");
    expect(projection(businessOverviewSchema, await f.request(overviewPath, "admin")).bills).toEqual({ openCount: 1, totalMinor: total, currency: "EUR" });

    const paidPath = "/bills/bill-v2/record-paid";
    const paid = { id: "matched-payment", expectedPriorId: "transfer-check", amountMinor: total, verifiedReference: "provider-bank-reference" };
    expect((await f.request(paidPath, "admin", "forbidden-match", paid)).status).toBe(404);
    await f.signOff();
    projection(getJobBillRoute.output, await f.request("/bills/bill-v2/record-checking", "billing", "check", {
      id: "transfer-check", expectedPriorId: null, reason: "Match still pending",
    }));
    expect((await f.request(paidPath, "billing", "stale-head", { ...paid, expectedPriorId: null })).status).toBe(409);
    const checking = projection(getJobBillRoute.output, await f.request(billPath, "customer"));
    expect(checking.bill).toMatchObject({ paymentInstructions: null, outcome: { status: "checking", record: { id: "transfer-check" } } });
    const matched = projection(getJobBillRoute.output, await f.request(paidPath, "billing", "match", paid));
    expect(matched.bill).toMatchObject({ outcome: { status: "paid", record: { id: "matched-payment", priorId: "transfer-check" } } });
    expect(await f.db.prepare("SELECT state FROM jobs WHERE id = 'job'").first("state")).toBe("closed");
    expect((await f.request(paidPath, "billing", "match", paid)).status).toBe(200);
    expect(projection(businessOverviewSchema, await f.request(overviewPath, "admin")).bills.openCount).toBe(0);
    const token = await f.db.prepare("SELECT link_token FROM notifications WHERE kind = 'bill_paid'").first<string>("link_token");
    expect(projection(openLinkRoute.output, await f.request(`/links/${token}`, "customer"))).toMatchObject({ kind: "bill", bill: { bill: { id: "bill-v2" } } });
    expect((await f.request(`/links/${token}`, "reader")).body.data).toMatchObject({ kind: "unavailable" });
    const corrected = projection(getJobBillRoute.output, await f.request("/bills/bill-v2/correct-payment", "billing", "correct", {
      id: "corrected-payment", expectedPriorId: "matched-payment", reason: "Wrong transfer reference",
    }));
    expect(corrected.bill).toMatchObject({ outcome: { status: "checking", record: { id: "corrected-payment" } } });
    expect(await f.db.prepare("SELECT state FROM jobs WHERE id = 'job'").first("state")).toBe("open");
    await f.request("/bills/bill-v2/confirm-no-funds", "billing", "no-funds", {
      id: "no-funds", expectedPriorId: "corrected-payment", reason: "No funds received",
    });
    const due = projection(getJobBillRoute.output, await f.request(billPath, "customer"));
    expect(due.bill).toMatchObject({ paymentInstructions: instructions, outcome: { status: "due", record: { id: "no-funds" } },
      history: [{ id: "transfer-check" }, { id: "matched-payment", corrected: true }, { id: "corrected-payment" }, { id: "no-funds" }] });
    expect(JSON.stringify(due)).not.toContain(paid.verifiedReference);
  } finally { now.mockRestore(); }
});

test("an ended job keeps its site on every commercial and aftercare page, also after a payment correction reopens it", async () => {
  const now = spyOn(Date, "now").mockReturnValue(friday);
  try {
    const f = await fixture();
    const seen = async () => {
      const aliases: Record<string, string> = {};
      for (const page of ["bill", "completion", "quotes/approved-quote", "changes/approved-change"]) {
        const { status, body } = await f.request(`/jobs/job/${page}`, "customer");
        expect({ page, status }).toEqual({ page, status: 200 });
        aliases[page] = (body.data as { job: { placeAlias: string } }).job.placeAlias;
      }
      return aliases;
    };
    const everywhere = (alias: string) => ({ bill: alias, completion: alias, "quotes/approved-quote": alias, "changes/approved-change": alias });
    const rename = (alias: string) => f.db.prepare("UPDATE places SET alias = ? WHERE id = 'place'").bind(alias).run();
    await f.signOff();
    projection(getJobBillRoute.output, await f.request(billingPath, "billing", "issue", invoice("bill-v1")));
    await rename("Villa Sol");
    expect(await seen()).toEqual(everywhere("Villa Sol"));

    const state = () => f.db.prepare("SELECT state, site_alias, site_address, site_fixed_at FROM jobs WHERE id = 'job'").first();
    const site = { site_alias: "Villa Sol", site_address: "Private address", site_fixed_at: friday };
    const pay = (id: string, expectedPriorId: string | null) => f.request("/bills/bill-v1/record-paid", "billing", id,
      { id, expectedPriorId, amountMinor: total, verifiedReference: "bank-reference" });
    expect((await pay("first-payment", null)).status).toBe(200);
    expect(await state()).toEqual({ state: "closed", ...site });
    await rename("Someone else's villa");
    now.mockReturnValue(tuesday);
    expect((await f.request("/bills/bill-v1/correct-payment", "billing", "correct",
      { id: "correction", expectedPriorId: "first-payment", reason: "Wrong transfer" })).status).toBe(200);
    expect(await state()).toEqual({ state: "open", ...site });
    await rename("Third name");
    expect(await seen()).toEqual(everywhere("Villa Sol"));
    expect((await pay("second-payment", "correction")).status).toBe(200);
    expect(await state()).toEqual({ state: "closed", ...site });
  } finally { now.mockRestore(); }
});

test("case evidence, due reminders and minimum provider packet obey the live audience", async () => {
  const now = spyOn(Date, "now").mockReturnValue(friday);
  try {
    const f = await fixture();
    await f.request(billingPath, "billing", "issue", invoice("bill-v1"));
    expect(projection(listJobCasesRoute.output, await f.request(`${casesPath}?category=bill`, "customer"))).toMatchObject({
      cases: [], newCaseAudience: { businessId: "business", providerName: "Provider" },
    });
    expect(projection(listJobCasesRoute.output, await f.request(`${casesPath}?category=quality`, "customer")).newCaseAudience).toBeNull();
    expect((await f.request(reportsPath, "reader", "reader-report", report)).status).toBe(404);
    expect((await f.request(reportsPath, "customer", "foreign-attachment", { ...report, evidence: ["reader-photo"] })).status).toBe(409);
    expect((await f.request(reportsPath, "customer", "not-ready", { ...report, evidence: ["pending-photo"] })).status).toBe(409);
    await f.db.prepare("UPDATE attachments SET delete_after = ? WHERE id = 'report-photo'").bind(Number.MAX_SAFE_INTEGER).run();
    expect((await f.request(reportsPath, "customer", "dated", report)).status).toBe(409);
    await f.db.prepare("UPDATE attachments SET delete_after = NULL").run();
    const opened = projection(getProblemCaseRoute.output, await f.request(reportsPath, "customer", "open", report));
    expect(opened).toMatchObject({ audience: "reporter", signOff: null, receipt: { state: "open", acknowledgeBy: tuesday, firstUpdateBy: wednesday, nextUpdateAt: tuesday },
      report: { evidence: [{ attachmentId: "report-photo", availability: "available" }] }, affectedItem: { ref: report.affectedItem } });
    expect(await f.db.prepare("SELECT attachment_id, case_event_id FROM case_attachments").first()).toEqual({
      attachment_id: "report-photo", case_event_id: "opening-event",
    });
    expect((await f.request(casePath, "reader")).status).toBe(404);
    expect((await f.request(casePath, "admin")).status).toBe(404);
    expect((await f.request(casePath, "foreman")).status).toBe(404);
    expect((await f.request(casesPath, "admin")).status).toBe(404);
    expect(projection(getProblemCaseRoute.output, await f.request(casePath, "steward"))).toMatchObject({ audience: "case_owner" });
    const beforePacket = projection(getProblemCaseRoute.output, await f.request(casePath, "billing"));
    expect(beforePacket).toMatchObject({ audience: "provider_billing", packets: [], replies: [], canRespond: false });
    expect(JSON.stringify(beforePacket)).not.toContain(report.description.text);
    const reply = { id: "reply", kind: "substantive_update", content: { language: "en", text: "Provider reply about the 2024 invoice" }, evidence: [] };
    expect((await f.request(eventsPath, "billing", "premature", reply)).status).toBe(409);
    const packet = { id: "packet", kind: "provider_packet", content: { language: "en", text: "Review invoice line one" }, evidence: [] };
    await f.request(eventsPath, "steward", "share", packet);
    const provider = projection(getProblemCaseRoute.output, await f.request(eventsPath, "billing", "reply", reply));
    expect(provider).toMatchObject({ packets: [{ id: "packet", content: { original: packet.content } }], replies: [{ id: "reply" }] });
    expect(JSON.stringify(provider)).not.toContain("Villa");
    expect(JSON.stringify(provider)).not.toContain(report.description.text);

    const defer = "/bills/bill-v1/defer-collection";
    const release = "/bills/bill-v1/release-deferral";
    const deferred = { id: "deferral", caseId: "bill-case", expectedPriorId: null, amountMinor: 24_000, basis: "Disputed invoice line",
      affectedLineNos: [1], reviewAt: tuesday };
    expect((await f.request(defer, "admin", "forbidden-deferral", deferred)).status).toBe(404);
    expect((await f.request(defer, "billing", "unrelated-line", { ...deferred, affectedLineNos: [2], amountMinor: 1 })).status).toBe(409);
    expect((await f.request(defer, "billing", "unrelated-extra", { ...deferred, affectedLineNos: [1, 2], amountMinor: total })).status).toBe(409);
    expect((await f.request(defer, "billing", "over-line-total", { ...deferred, amountMinor: 24_001 })).status).toBe(409);
    projection(getJobBillRoute.output, await f.request(defer, "billing", "defer", deferred));
    expect(projection(getJobBillRoute.output, await f.request(billPath, "customer")).bill).toMatchObject({
      activeDeferral: { id: "deferral", amountMinor: 24_000 }, outcome: { status: "due" }, paymentInstructions: instructions,
    });
    await f.request(release, "billing", "release", { deferralId: "deferral", disposition: "resume_collection" });

    const { affectedItem: _, billId: __, ...unscoped } = report;
    expect((await f.request(reportsPath, "customer", "open-unscoped", { ...unscoped, id: "no-invoice-scope", reportEventId: "no-scope", evidence: [] })).status).toBe(200);
    expect((await f.request("/cases/no-invoice-scope/events", "steward", "unscoped-packet", { ...packet, id: "unscoped-packet" })).status).toBe(200);
    expect((await f.request(defer, "billing", "unscoped-deferral", { ...deferred, id: "unscoped-deferral", caseId: "no-invoice-scope" })).status).toBe(409);
    expect((await f.request(reportsPath, "customer", "open-whole-bill", { ...unscoped, billId: "bill-v1", id: "whole-bill", reportEventId: "whole-scope", evidence: [] })).status).toBe(200);
    expect((await f.request("/cases/whole-bill/events", "steward", "whole-packet", { ...packet, id: "whole-packet" })).status).toBe(200);
    expect((await f.request(defer, "billing", "whole-deferral", { ...deferred, id: "whole-deferral", caseId: "whole-bill",
      affectedLineNos: [1, 2], amountMinor: total })).status).toBe(200);
    expect(projection(getJobBillRoute.output, await f.request(billPath, "customer")).bill).toMatchObject({
      activeDeferral: { id: "whole-deferral", amountMinor: total }, outcome: { status: "due" }, paymentInstructions: null,
    });
    await f.request(release, "billing", "release-whole", { deferralId: "whole-deferral", disposition: "resume_collection" });

    now.mockReturnValue(tuesday);
    await runEffectBatch(f.env, null, tuesday);
    const reminder = await f.db.prepare(`SELECT n.link_token FROM notifications n JOIN link_targets l ON l.token = n.link_token
      WHERE n.kind = 'case_acknowledgement_due' AND l.resource_id = 'bill-case'`).first<string>("link_token");
    expect(projection(openLinkRoute.output, await f.request(`/links/${reminder}`, "steward"))).toMatchObject({ kind: "problem_case", case: { audience: "case_owner" } });
    expect(projection(getProblemCaseRoute.output, await f.request(eventsPath, "steward", "ack", { id: "ack", kind: "acknowledged" }))).toMatchObject({
      receipt: { state: "open", nextUpdateAt: wednesday },
    });
    const progress = projection(getProblemCaseRoute.output, await f.request(eventsPath, "steward", "progress", {
      ...reply, id: "owner-progress", content: { language: "en", text: "Awaiting the plan" },
    }));
    expect(progress.receipt).toMatchObject({ state: "awaiting_plan", nextUpdateAt: Date.parse("2026-04-02T09:00:00Z") });
    await f.signOff();
    const privateCase = projection(getProblemCaseRoute.output, await f.request(reportsPath, "customer", "private", {
      ...report, id: "private-case", reportEventId: "private-event", evidence: [], expectedProviderAudience: null,
    }));
    expect(privateCase).toMatchObject({ disclosedProviderAudience: null, signOff: { id: "signed" } });
    expect((await f.request("/cases/private-case", "billing")).status).toBe(404);
    expect((await f.request(eventsPath, "steward", "undo-signoff", { id: "undo", kind: "correction_requested", completionId: "completion",
      content: { language: "en", text: "Review completion" } })).status).toBe(409);
    await f.request(eventsPath, "steward", "resolve", { ...reply, id: "resolved", kind: "resolved" });
    const closed = projection(getProblemCaseRoute.output, await f.request(eventsPath, "steward", "close", { id: "closed", kind: "closed" }));
    expect(closed.receipt).toMatchObject({ state: "closed", nextUpdateAt: null });
    expect(projection(getJobBillRoute.output, await f.request(billPath, "customer"))).toMatchObject({
      bill: { totalMinor: total, outcome: { status: "due" }, paymentInstructions: instructions }, signOff: { id: "signed" },
    });
    expect(await f.db.prepare("SELECT count(*) AS n FROM effect_outbox WHERE resource_ref = 'bill-case' AND state = 'pending'").first("n")).toBe(0);
    await f.db.prepare("UPDATE case_grants SET revoked_at = ? WHERE case_id = 'bill-case'").bind(tuesday).run();
    expect((await f.request(casePath, "billing")).status).toBe(404);
  } finally { now.mockRestore(); }
});

test("the configured steward must also retain live assigned stewardship on detail, evidence, links and case mutations", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  const f = await fixture();
  try {
    expect((await f.request(billingPath, "billing", "issue", invoice("bill-v1"))).status).toBe(200);
    expect((await f.request(reportsPath, "customer", "private-report", report)).status).toBe(200);
    const token = await f.db.prepare("SELECT link_token FROM notifications WHERE kind = 'case_opened'").first<string>("link_token");
    const evidence = { scope: { caller: "case", parentScopeId: report.reportEventId }, attachmentIds: ["report-photo"] };
    const packet = { id: "packet", kind: "provider_packet", content: { language: "en", text: "A minimal provider packet" }, evidence: [] };
    const media = () => f.request(createMediaReadGrantsRoute.path, "steward", undefined, evidence);
    expect(projection(createMediaReadGrantsRoute.output, await media()).grants).toMatchObject([{ attachmentId: "report-photo", state: "ready" }]);
    expect(projection(openLinkRoute.output, await f.request(`/links/${token}`, "steward"))).toMatchObject({ kind: "problem_case" });

    delete f.env.CASE_STEWARD_ACCOUNT_ID;
    expect((await f.request(casePath, "steward")).status).toBe(404);
    expect((await f.request(eventsPath, "steward", "disabled-packet", packet)).status).toBe(404);
    expect(projection(createMediaReadGrantsRoute.output, await media()).grants).toMatchObject([{ attachmentId: "report-photo", state: "unavailable" }]);
    expect(projection(openLinkRoute.output, await f.request(`/links/${token}`, "steward"))).toMatchObject({ kind: "unavailable" });

    f.env.CASE_STEWARD_ACCOUNT_ID = "steward";
    expect((await f.request(casePath, "steward")).status).toBe(200);
    expect((await f.request(eventsPath, "steward", "resolve", { ...packet, id: "resolved", kind: "resolved" })).status).toBe(200);
    expect((await f.request(reportsPath, "customer", "open-unresolved", { ...report, id: "unresolved", reportEventId: "unresolved-event", evidence: [] })).status).toBe(200);
    await f.db.prepare("UPDATE steward_grants SET revoked_at = ? WHERE account_id = 'steward'").bind(friday).run();
    expect((await f.request(casePath, "steward")).status).toBe(404);
    expect((await f.request(casesPath, "steward")).status).toBe(404);
    expect((await f.request(eventsPath, "steward", "revoked-close", { id: "close", kind: "closed" })).status).toBe(404);
    expect(projection(createMediaReadGrantsRoute.output, await media()).grants).toMatchObject([{ attachmentId: "report-photo", state: "unavailable" }]);
    expect(projection(openLinkRoute.output, await f.request(`/links/${token}`, "steward"))).toMatchObject({ kind: "unavailable" });
    expect((await f.request(reportsPath, "customer", "report-without-live-steward", { ...report, id: "new-case", reportEventId: "new-event", evidence: [] })).status).toBe(409);
    expect(projection(getProblemCaseRoute.output, await f.request(casePath, "customer"))).toMatchObject({
      audience: "reporter", receipt: { state: "resolved" }, report: { content: { original: report.description } },
    });
    expect(await f.db.prepare("SELECT count(*) AS n FROM case_events WHERE kind IN ('provider_packet', 'closed')").first("n")).toBe(0);
    clock.mockReturnValue(tuesday);
    await runEffectBatch(f.env, null, tuesday);
    expect(await f.db.prepare("SELECT count(*) AS n FROM notifications WHERE kind IN ('case_acknowledgement_due', 'case_update_due')").first("n")).toBe(0);
  } finally { f.db.close(); clock.mockRestore(); }
});

test("foreman sees only returned until a packet about that completion is shared with their live grant", async () => {
  const clock = spyOn(Date, "now").mockReturnValue(friday);
  try {
    for (const audience of [null, "provider_rectification"]) {
      const f = await fixture();
      try {
        await f.submitWrap();
        await f.db.prepare(`INSERT INTO job_grants (job_id, context_id, capability, valid_from, valid_until)
          VALUES ('job', 'foreman-staff', 'rectification', 1, ?)`).bind(friday + 86_400_000).run();
        const { billId: _, ...qualityReport } = report;
        const privateText = "Private customer and steward correction";
        const packet = { id: "packet", kind: "provider_packet", content: { language: "en", text: "Provider-safe rectification plan" }, evidence: [] };
        const completion = async () => projection(getJobCompletionRoute.output, await f.request("/jobs/job/completion", "foreman"));
        expect((await f.request(reportsPath, "customer", "quality", { ...qualityReport, category: "quality", expectedProviderAudience: audience })).status).toBe(200);
        expect((await f.request(eventsPath, "steward", "correction", { id: "correction", kind: "correction_requested",
          completionId: "completion", content: { language: "en", text: privateText },
        })).status).toBe(200);
        const returned = await completion();
        expect(returned).toMatchObject({ submission: { state: "returned" }, correction: null, openCases: [] });
        expect(JSON.stringify(returned)).not.toMatch(/Private customer and steward correction|bill-case|steward/);
        expect(projection(getProblemCaseRoute.output, await f.request(casePath, "customer"))).toMatchObject({
          history: [{ kind: "correction_requested", content: { original: { text: privateText } } }],
        });
        if (audience !== null) {
          expect((await f.request(eventsPath, "steward", "generic-share", packet)).status).toBe(200);
          expect(await completion()).toMatchObject({ correction: null });
          expect((await f.request(eventsPath, "steward", "share-correction", { ...packet, id: "correction-packet", completionId: "completion" })).status).toBe(200);
          const shared = await completion();
          expect(shared).toMatchObject({ correction: { caseId: "bill-case", reason: { original: packet.content } } });
          expect(JSON.stringify(shared)).not.toContain(privateText);
          await f.db.prepare("UPDATE case_grants SET revoked_at = ? WHERE case_id = 'bill-case'").bind(friday).run();
          expect(await completion()).toMatchObject({ correction: null, openCases: [] });
        }
      } finally { f.db.close(); }
    }
  } finally { clock.mockRestore(); }
});

test("the hub offers a report, and evidence uploads, exactly when the server would accept the report", async () => {
  const now = spyOn(Date, "now").mockReturnValue(friday);
  try {
    const f = await fixture();
    let attempt = 0;
    async function expectReport(viewer: Viewer, status: 200 | 404 | 409) {
      const opened = projection(getJobRoute.output, await f.request("/jobs/job", viewer));
      expect(opened).toMatchObject({ audience: "customer", job: { canReport: status === 200 } });
      const id = `report-${++attempt}`;
      const upload = await f.request(createMediaGrantsRoute.path, viewer, undefined, { stageId: `${id}-stage`, scope: { caller: "case", parentScopeId: "job" },
        files: [{ attachmentId: `${id}-photo`, file: { kind: "photo", mime: "image/jpeg", bytes: 100 } }] });
      expect(upload.status).toBe(status === 200 ? 200 : 404);
      const [stageId, attachmentId] = viewer === "customer" ? ["draft", "report-photo"] : ["reader-draft", "reader-photo"];
      const settled = await f.request(settleMediaRoute.path, viewer, undefined, { stageId, files: [{ attachmentId, uploadGeneration: 1, kind: "single" }] });
      expect(settled.status).toBe(status === 200 ? 200 : 404);
      expect((await f.request(reportsPath, viewer, id, { id, reportEventId: `${id}-event`, category: "other",
        description: { language: "en", text: "The door sticks" }, evidence: [], expectedProviderAudience: null })).status).toBe(status);
    }
    const grant = (capability: string) => f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
      VALUES ('reader-' || ?1, 'place', 'reader', ?1, 'customer', 1)`).bind(capability);
    const revoke = (id: string) => f.db.prepare("UPDATE place_grants SET revoked_at = ? WHERE id = ?").bind(friday, id);

    await expectReport("customer", 200); // Owner and requester.
    await f.db.prepare(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id, original_text, original_language,
      arrival_arrangement, submitted_at) VALUES ('waiting', 'BB-WAIT', 'place', 'customer', 'waiting', 'Shelf', 'en', 'requester', 2)`).run();
    expect(projection(getJobRoute.output, await f.request("/jobs/waiting", "customer"))).toMatchObject({ job: { canReport: false } });
    await expectReport("reader", 404); // View only.
    await grant("book").run();
    await expectReport("reader", 200);
    await f.db.batch([revoke("reader-book"), revoke("approve")]);
    await expectReport("reader", 404);
    await grant("approve").run();
    await expectReport("reader", 200);
    await revoke("reader-approve").run();
    await expectReport("reader", 404);

    await f.db.prepare("UPDATE jobs SET state = 'cancelled' WHERE id = 'job'").run();
    await expectReport("customer", 200);
    await expectReport("reader", 404); // View only.
    await f.db.prepare("UPDATE jobs SET requester_id = 'reader' WHERE id = 'job'").run();
    await expectReport("reader", 200);

    // The steward cannot own their own report, and without a live steward nobody can report.
    await f.db.prepare("INSERT INTO steward_grants (account_id, granted_by, granted_at) VALUES ('reader', 'admin', 1)").run();
    f.env.CASE_STEWARD_ACCOUNT_ID = "reader";
    await expectReport("reader", 409);
    await expectReport("customer", 200);
    delete f.env.CASE_STEWARD_ACCOUNT_ID;
    await expectReport("customer", 409);
    f.env.CASE_STEWARD_ACCOUNT_ID = "steward";
    await f.db.prepare("UPDATE steward_grants SET revoked_at = ? WHERE account_id = 'steward'").bind(friday).run();
    await expectReport("reader", 409);
    expect(JSON.stringify((await f.request("/jobs/job", "foreman")).body)).not.toContain("canReport");
  } finally { now.mockRestore(); }
});
