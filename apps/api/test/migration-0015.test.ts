import { expect, test } from "bun:test";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const pin = '{"latitude":38.79,"longitude":0.2}';
const located = `named_approver_id = 'owner', pin = '${pin}', site_zone = 'Europe/Madrid'`;
// One place per old state; three in-area owners hold different parts of the activation grants.
const legacyPlaces = [
  ["located", `${located}, area_id = 'area', state = 'in_area'`],
  ["shared", `named_approver_id = 'guest', pin = '${pin}', site_zone = 'Europe/Madrid', area_id = 'area', state = 'in_area'`],
  ["granted", `${located}, area_id = 'area', state = 'in_area'`],
  ["outside", `${located}, state = 'out_of_area'`],
  ["unverified", `named_approver_id = 'owner', pin = '${pin}'`],
  ["restricted", "state = 'restricted'"],
  ["archived", "state = 'archived'"],
] as const;
const grants: [place: string, account: string, capabilities: string[]][] = [
  ["located", "owner", ["message", "request", "book", "approve"]],
  ["shared", "owner", ["message", "request", "book"]],
  ["shared", "guest", ["approve"]],
  ["granted", "owner", ["message", "request", "book", "approve", "sign_off", "bill_view"]],
  ["outside", "owner", ["view"]],
];
const at = 1_700_000_000_000;

function legacyRows(): string[] {
  return [
    ...["owner", "guest", "boss"].map((id) =>
      `INSERT INTO accounts (id, email_normalized, verified_at, state) VALUES ('${id}', '${id}@example.test', 1, 'active')`),
    `INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Area', 'Europe/Madrid', '[[[0,38],[1,38],[1,39],[0,38]]]')`,
    `INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('business', 'Business', 'Business', 'boss@example.test', 'area', 'approved')`,
    "INSERT INTO memberships (id, business_id, account_id, state) VALUES ('boss-member', 'business', 'boss', 'active')",
    ...legacyPlaces.flatMap(([id]) => [
      `INSERT INTO places (id, owner_id, alias, normalized_address, state) VALUES ('${id}', 'owner', '${id}', 'Address ${id}', 'pending_verification')`,
      `INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('${id}', 'owner', 1, 1)`,
    ]),
    "INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('shared', 'guest', 1, 1)",
    ...legacyPlaces.map(([id, set]) => `UPDATE places SET ${set} WHERE id = '${id}'`),
    ...grants.flatMap(([place, account, capabilities]) => capabilities.map((capability) =>
      `INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
        VALUES ('${place}-${account}-${capability}', '${place}', '${account}', '${capability}', 'owner', 1)`)),
    `INSERT INTO authority_verifications (id, place_id, address_revision, subject_account_id, kind, verified_by, verified_at)
      VALUES ('verification', 'located', 0, 'owner', 'place_owner', 'guest', ${at})`,
    `INSERT INTO access_audit (id, place_id, actor_id, subject_account_id, verification_id, kind, at)
      VALUES ('audit', 'located', 'owner', 'owner', 'verification', 'place_verified', ${at})`,
    `INSERT INTO invitations (id, token_hash, recipient_key, recipient_email_ciphertext, place_id, address_revision, inviter_id,
      grant_snapshot, issued_at, expires_at, pending_slot, state)
      VALUES ('invitation', 'hash', 'recipient', 'ciphertext', 'outside', 0, 'owner', '{"kind":"place_view"}', ${at}, ${at + 172_800_000}, 1, 'pending')`,
    `INSERT INTO jobs (id, reference, business_id, place_id, requester_id, accountable_foreman_membership_id, origin, state)
      VALUES ('job', 'BB-1', 'business', 'granted', 'owner', 'boss-member', 'plannearby', 'open')`,
    `INSERT INTO requests (job_id, original_text, arrival_arrangement, submitted_at) VALUES ('job', 'Fix the door.', 'requester', ${at})`,
    `INSERT INTO terms_versions (id, business_id, version, provider_legal_snapshot, original_text, contract_locale, consent_text, hash)
      VALUES ('terms', 'business', 1, 'Business', 'Terms.', 'en', 'I agree.', 'terms-hash')`,
    "INSERT INTO quotes (id, job_id) VALUES ('quote', 'job')",
    `INSERT INTO quote_versions (id, quote_id, job_id, business_id, no, author_id, terms_id, original_locale, scope, exclusions,
      net_minor, tax_minor, total_minor, currency, state)
      VALUES ('version', 'quote', 'job', 'business', 1, 'boss', 'terms', 'en', 'Door.', 'None.', 100, 0, 100, 'EUR', 'draft')`,
    `INSERT INTO quote_items (version_id, line_no, original_label, quantity, net_minor, tax_minor, evidence_rule)
      VALUES ('version', 1, 'Labour', 1, 100, 0, 'Photo')`,
    `UPDATE quote_versions SET publisher_id = 'boss', issued_at = ${at + 1}, expires_at = ${at + 100_000}, state = 'issued' WHERE id = 'version'`,
    `INSERT INTO approvals (id, quote_version_id, account_id, grant_id, terms_hash, decision, at)
      VALUES ('approval', 'version', 'owner', 'granted-owner-approve', 'terms-hash', 'approve', ${at + 2})`,
    "UPDATE quote_versions SET state = 'approved' WHERE id = 'version'",
    `INSERT INTO completions (id, job_id, base_quote_version_id, no, submitter_id, finished_at, submitted_at, state)
      VALUES ('completion', 'job', 'version', 1, 'boss', ${at + 3}, ${at + 4}, 'submitted')`,
    `INSERT INTO completion_items (id, completion_id, quote_version_id, line_no, outcome, original_language, result_note)
      VALUES ('item', 'completion', 'version', 1, 'done', 'en', 'Done.')`,
  ];
}

const children = ["place_people", "authority_verifications", "place_grants", "access_audit", "invitations", "jobs", "requests", "completions"];

async function counts(db: TestD1) {
  const columns = children.map((table) => `(SELECT count(*) FROM ${table}) AS ${table}`).join(", ");
  return (await db.prepare(`SELECT ${columns}`).first<Record<string, number>>())!;
}

test("0015 maps every old place state, keeps place children and backfills owner grants once", async () => {
  const db = await createTestD1(undefined, { before: "0015" });
  try {
    await db.batch(legacyRows().map((sql) => db.prepare(sql)));
    const before = await counts(db);
    db.applyHeldMigrations();

    expect(await db.prepare("PRAGMA foreign_key_check").all().then(({ results }) => results)).toEqual([]);
    const places = await db.prepare("SELECT id, state, pin FROM places ORDER BY id").all<{ id: string; state: string; pin: string | null }>();
    expect(places.results).toEqual([
      { id: "archived", state: "archived", pin: null },
      { id: "granted", state: "active", pin },
      { id: "located", state: "active", pin },
      { id: "outside", state: "pending_location", pin },
      { id: "restricted", state: "restricted", pin: null },
      { id: "shared", state: "active", pin },
      { id: "unverified", state: "pending_location", pin },
    ]);
    expect(await counts(db)).toEqual({ ...before, place_grants: before.place_grants! + 3, access_audit: before.access_audit! + 2 });

    const backfilled = db.prepare(`SELECT place_id AS place, capability, count(*) AS live FROM place_grants
      WHERE account_id = 'owner' AND capability IN ('sign_off', 'bill_view') AND revoked_at IS NULL
      GROUP BY place_id, capability ORDER BY place_id, capability`);
    const expected = [
      { place: "granted", capability: "bill_view", live: 1 },
      { place: "granted", capability: "sign_off", live: 1 },
      { place: "located", capability: "bill_view", live: 1 },
      { place: "located", capability: "sign_off", live: 1 },
      { place: "shared", capability: "bill_view", live: 1 },
    ];
    expect((await backfilled.all()).results).toEqual(expected);
    expect(await db.prepare(`SELECT place_id FROM access_audit WHERE kind = 'grant_issued' ORDER BY place_id`).raw())
      .toEqual([["located"], ["shared"]]);

    await expect(db.prepare("UPDATE places SET state = 'in_area' WHERE id = 'located'").run()).rejects.toThrow(/places_state/i);
    await expect(db.prepare("UPDATE places SET normalized_address = 'Moved' WHERE id = 'outside'").run())
      .rejects.toThrow(/next address revision/i);
    await expect(db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('missing', 'owner', 1, 1)").run())
      .rejects.toThrow(/foreign key/i);
    await expect(db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, address_revision, valid_from)
      VALUES ('stale', 'outside', 'owner', 'book', 'owner', 1, 1)`).run()).rejects.toThrow(/foreign key/i);

    const openRequest = db.prepare(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id,
      arrival_arrangement, submitted_at) VALUES (?, ?, 'located', ?, 'operation', 'requester', ${at})`);
    await openRequest.bind("open", "BB-2", "owner").run();
    await expect(openRequest.bind("stranger", "BB-3", "boss").run()).rejects.toThrow(/foreign key/i);

    const signOff = db.prepare(`INSERT INTO sign_offs (id, job_id, completion_id, approver_id, grant_id, terms_hash, at)
      VALUES ('sign-off', 'job', 'completion', 'owner', 'granted-owner-sign_off', 'terms-hash', ${at + 5})`);
    await db.prepare("UPDATE places SET state = 'pending_location' WHERE id = 'granted'").run();
    await expect(signOff.run()).rejects.toThrow(/sign-off requires/i);
    await db.prepare("UPDATE places SET state = 'active' WHERE id = 'granted'").run();
    await signOff.run();
    expect(await db.prepare("SELECT state FROM completions WHERE id = 'completion'").first("state")).toBe("signed_off");
  } finally {
    db.close();
  }
});
