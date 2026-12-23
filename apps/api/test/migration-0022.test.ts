import { afterAll, beforeAll, expect, test } from "bun:test";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const now = 1_700_000_000_000;
const pin = '{"latitude":40.42,"longitude":-3.7}';
const movedPin = '{"latitude":41.65,"longitude":-0.88}';
let db: TestD1;
let translationsBefore: unknown;

const run = (sql: string, ...params: unknown[]) => db.prepare(sql).bind(...params);
const place = (id: string) => [
  run("INSERT INTO places (id, owner_id, alias, normalized_address, state) VALUES (?, 'owner', ?, ?, 'pending_location')", id, `${id} name`, `${id} street 1`),
  run("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES (?, 'owner', 1, 1)", id),
  run("UPDATE places SET state = 'active', named_approver_id = 'owner', pin = ? WHERE id = ?", pin, id),
];
const grant = (id: string, at: string, capability: string, revision = 0, from = 1) => run(`INSERT INTO place_grants
  (id, place_id, account_id, capability, issuer_id, address_revision, valid_from) VALUES (?, ?, 'owner', ?, 'owner', ?, ?)`, id, at, capability, revision, from);
let reference = 0;
const job = (id: string, at: string, submitted: number | null, state = "open", closed: number | null = null) => [
  run(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, origin, state, closed_at)
    VALUES (?, ?, 'business', ?, 'owner', ?, ?, ?)`, id, `BB-${++reference}`, at, submitted === null ? "provider" : "plannearby", state, closed),
  ...submitted === null ? [] : [run(`INSERT INTO requests (job_id, original_text, arrival_arrangement, submitted_at)
    VALUES (?, 'Work', 'requester', ?)`, id, submitted)],
];
const openRequest = (id: string) => run(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id, original_text,
  arrival_arrangement, submitted_at) VALUES (?, ?, 'stayed', 'owner', ?, 'Work', 'requester', 300)`, id, `BB-${++reference}`, id);
const translation = (id: string, kind = "request", locale = "pt-PT") => run(`INSERT INTO document_translations
  (subject_kind, subject_id, target_locale, source_locale, content, provider, model, produced_at)
  VALUES (?, ?, ?, 'es', '{"text":"Obra"}', 'google', 'nmt', 5)`, kind, id, locale);
const translations = async () => (await db.prepare("SELECT subject_kind AS kind, subject_id AS id, target_locale AS locale FROM document_translations ORDER BY 1, 2, 3").all()).results;
const site = (id: string) => db.prepare("SELECT site_alias AS alias, site_address AS address, site_pin AS pin, site_fixed_at AS fixed FROM jobs WHERE id = ?")
  .bind(id).first<{ alias: string; address: string | null; pin: string | null; fixed: number | null }>();
const paid = (id: string, kind: string, prior: string | null, at: number) => run(`INSERT INTO paid_records
  (id, bill_id, actor_id, kind, prior_id, amount_minor, verified_reference, reason, at) VALUES (?, 'bill', 'boss', ?, ?, ?, ?, ?, ?)`,
id, kind, prior, ...kind === "matched" ? [100, "bank", null] : [null, null, "Wrong transfer"], at);

beforeAll(async () => {
  db = await createTestD1(undefined, { before: "0022" });
  await db.batch([
    ...["owner", "boss", "crew"].map((id) => run("INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES (?, ?, 1, 'active')", id, `${id}@example.test`)),
    run("INSERT INTO operating_areas VALUES ('area', 'Area', 'Europe/Madrid', '[0]')"),
    run(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('business', 'Business', 'Business', 'boss@example.test', 'area', 'approved')`),
    run("INSERT INTO memberships VALUES ('boss-member', 'business', 'boss', 'active')"),
    run(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
      VALUES ('boss-role', 'boss-member', 'business', 'boss', 'provider_admin', 1)`),
    run(`INSERT INTO business_grants (id, business_id, membership_id, capability, issuer_id, valid_from)
      VALUES ('paid', 'business', 'boss-member', 'record_paid', 'crew', 1)`),
    ...place("stayed"), ...place("moved"),
    ...["request", "approve", "sign_off"].map((capability) => grant(`old-${capability}`, "moved", capability)),
    ...job("open", "stayed", 10), ...job("closed", "stayed", 10, "closed", 50), ...job("cancelled", "stayed", 10, "cancelled"),
    ...job("before-move", "moved", 10, "closed", 60), ...job("provider", "moved", null, "closed", 60), ...job("reopened", "moved", 10),

    // The job ended at 40, when it was both signed off and paid; the correction below comes after the move.
    run("INSERT INTO terms_versions VALUES ('terms', 'business', 1, 'Business', 'Terms', 'es', 'Consent', 'hash')"),
    run("INSERT INTO quotes VALUES ('quote', 'reopened')"),
    run(`INSERT INTO quote_versions (id, quote_id, job_id, business_id, no, author_id, terms_id, original_locale, scope, exclusions,
      net_minor, tax_minor, total_minor, currency, state) VALUES ('version', 'quote', 'reopened', 'business', 1, 'crew', 'terms', 'es', 'Work', '', 100, 0, 100, 'EUR', 'draft')`),
    run("INSERT INTO quote_items VALUES ('version', 1, 'Work', 1, 100, 0, 'Photo', NULL)"),
    run("UPDATE quote_versions SET state = 'issued', publisher_id = 'boss', issued_at = 11, expires_at = 99"),
    run(`INSERT INTO approvals (id, quote_version_id, account_id, grant_id, terms_hash, decision, at)
      VALUES ('approval', 'version', 'owner', 'old-approve', 'hash', 'approve', 12)`),
    run("UPDATE quote_versions SET state = 'approved'"),
    run(`INSERT INTO completions (id, job_id, base_quote_version_id, no, submitter_id, finished_at, submitted_at, state)
      VALUES ('completion', 'reopened', 'version', 1, 'crew', 20, 21, 'submitted')`),
    run(`INSERT INTO completion_items (id, completion_id, quote_version_id, line_no, outcome, original_language, result_note)
      VALUES ('item', 'completion', 'version', 1, 'done', 'es', 'Done')`),
    run("INSERT INTO sign_offs VALUES ('signed', 'reopened', 'completion', 'owner', 'old-sign_off', 'hash', 30)"),
    run(`INSERT INTO bills (id, job_id, business_id, number, version, net_minor, tax_minor, total_minor, currency, line_items, issued_at, due_at, state)
      VALUES ('bill', 'reopened', 'business', 'N-1', 1, 100, 0, 100, 'EUR', '[1]', 31, 99, 'issued')`),
    paid("matched", "matched", null, 40),
    run("UPDATE jobs SET state = 'closed', closed_at = 40 WHERE id = 'reopened'"),

    run("UPDATE place_grants SET revoked_at = 100 WHERE place_id = 'moved'"),
    run(`UPDATE places SET normalized_address = 'new avenue 2', address_revision = 1, pin = ? WHERE id = 'moved'`, movedPin),
    grant("new-request", "moved", "request", 1, 110),
    ...job("after-move", "moved", 120, "closed", 130), ...job("open-after-move", "moved", 120),
    paid("corrected", "corrected", "matched", 140),
    run("UPDATE jobs SET state = 'open', closed_at = NULL WHERE id = 'reopened'"),

    openRequest("waiting"), openRequest("neighbour"), openRequest("claimed"),
    translation("waiting"), translation("waiting", "request", "en-GB"), translation("waiting", "quote"), translation("neighbour"),
    translation("claimed"), translation("open"), translation("withdrawn-earlier"),
  ]);
  translationsBefore = await translations();
  db.applyHeldMigrations();
});
afterAll(() => db.close());

test("0022 copies what is known about existing jobs and deletes nothing", async () => {
  expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  expect(await translations()).toEqual(translationsBefore as unknown[]);
  expect(await site("open")).toEqual({ alias: "stayed name", address: "stayed street 1", pin, fixed: null });
  expect(await site("open-after-move")).toEqual({ alias: "moved name", address: "new avenue 2", pin: movedPin, fixed: null });
  expect(await site("closed")).toEqual({ alias: "stayed name", address: "stayed street 1", pin: null, fixed: 50 });
  expect(await site("after-move")).toEqual({ alias: "moved name", address: "new avenue 2", pin: null, fixed: 130 });
  const cancelled = await site("cancelled");
  expect(cancelled).toMatchObject({ address: "stayed street 1", pin: null });
  expect(cancelled!.fixed).toBeGreaterThan(now);
});

test("an address that cannot be proven is left unrecorded, also for a job a payment correction had reopened", async () => {
  expect(await site("before-move")).toEqual({ alias: "moved name", address: null, pin: null, fixed: 60 });
  expect(await site("provider")).toEqual({ alias: "moved name", address: null, pin: null, fixed: 60 });
  expect(await site("reopened")).toEqual({ alias: "moved name", address: null, pin: null, fixed: 40 });
});

test("an unfixed job follows its place until it first ends, and no reopening releases it", async () => {
  await db.batch(job("new", "stayed", 200));
  expect(await site("new")).toEqual({ alias: "stayed name", address: "stayed street 1", pin, fixed: null });
  await db.batch([run("UPDATE places SET alias = 'Renamed' WHERE id = 'stayed'"), run("UPDATE places SET pin = ? WHERE id = 'stayed'", movedPin)]);
  const followed = { alias: "Renamed", address: "stayed street 1", pin: movedPin };
  for (const id of ["new", "open"]) expect(await site(id)).toEqual({ ...followed, fixed: null });
  expect(await site("closed")).toMatchObject({ alias: "stayed name", pin: null });
  expect(await site("open-after-move")).toMatchObject({ alias: "moved name" });

  await run("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'new'", now).run();
  await run("UPDATE jobs SET state = 'cancelled' WHERE id = 'open'").run();
  await run("UPDATE jobs SET state = 'open', closed_at = NULL WHERE id = 'new'").run();
  await run("UPDATE places SET alias = 'Later', pin = ? WHERE id IN ('stayed', 'moved')", pin).run();
  expect(await site("new")).toEqual({ ...followed, fixed: now });
  expect(await site("open")).toMatchObject(followed);
  expect(await site("reopened")).toMatchObject({ alias: "moved name", address: null, pin: null });
  await run("UPDATE jobs SET state = 'closed', closed_at = ? WHERE id = 'new'", now + 1).run();
  expect(await site("new")).toEqual({ ...followed, fixed: now });
  for (const change of ["site_alias = 'x'", "site_address = 'x'", "site_pin = NULL", "site_fixed_at = NULL"]) {
    await expect(run(`UPDATE jobs SET ${change} WHERE id = 'new'`).run()).rejects.toThrow("the site of an ended job is fixed");
  }
});

test("deleting an unclaimed request erases its own translations; a claim keeps them", async () => {
  await run("DELETE FROM open_requests WHERE id = 'waiting'").run();
  await db.batch([...job("claimed", "stayed", 300), run("DELETE FROM open_requests WHERE id = 'claimed'")]);
  expect(await translations()).toEqual([
    { kind: "quote", id: "waiting", locale: "pt-PT" },
    ...["claimed", "neighbour", "open", "withdrawn-earlier"].map((id) => ({ kind: "request", id, locale: "pt-PT" })),
  ]);
});
