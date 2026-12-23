import { afterAll, beforeAll, expect, test } from "bun:test";
import { customerChangeVersionSchema, customerQuoteVersionSchema, getOpenRequestRoute, staffQuoteVersionSchema } from "@plannearby/api-contract";
import { recordEffectIntents } from "../src/db/operations";
import { documentIntents, documentPairs, documentTranslation, termsIntents } from "../src/modules/translation/documents";
import type { DocumentKind } from "../src/modules/translation/documents";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const now = 1_000;
let db: TestD1;

beforeAll(async () => {
  db = await createTestD1(undefined, { before: "0020" });
  const reader = (id: string, locale: string | null) => [
    db.prepare("INSERT INTO accounts (id, email_normalized, display_name, verified_at, setup_at, state) VALUES (?, ?, ?, 1, 1, 'active')")
      .bind(id, `${id}@example.test`, id),
    db.prepare("INSERT INTO account_preferences (account_id, reading_locale) VALUES (?, ?)").bind(id, locale),
  ];
  await db.batch([
    ...reader("owner", "es-MX"), ...reader("lisbon", "pt-PT"), ...reader("porto", "pt-pt"), ...reader("brazil", "pt-BR"),
    ...reader("london", "en-GB"), ...reader("unset", null),
    db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, state)
      VALUES ('place', 'owner', 'Home', 'Private street', 'pending_location')`),
    db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'owner', 1, 1)"),
    db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'owner', pin = '{"latitude":40.42,"longitude":-3.7}'`),
    db.prepare(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id, original_text, original_language,
      arrival_arrangement, submitted_at) VALUES ('old', 'BB-1', 'place', 'owner', 'submit', 'Gotea el grifo', 'es-MX', 'requester', 2)`),
    db.prepare(`INSERT INTO effect_outbox (id, kind, dedupe_key, resource_ref, due_at, state, expires_at)
      VALUES ('old-push', 'notification_push', 'notification_push:old', 'old', 1, 'pending', 9)`),
  ]);
  db.applyHeldMigrations();
});
afterAll(() => db.close());

const insert = (over: Record<string, unknown> = {}) => {
  const row = { subject_kind: "request", subject_id: "fresh", target_locale: "pt-PT", source_locale: "es-MX",
    content: '{"text":"A torneira pinga"}', provider: "google", model: "nmt", produced_at: 5, ...over };
  return db.prepare(`INSERT INTO document_translations (${Object.keys(row).join(", ")}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(...Object.values(row)).run();
};
async function read(kind: DocumentKind, id: string, account: string, clock = now): Promise<unknown> {
  const row = await db.prepare(`WITH clock AS (SELECT ? AS at), scope(id, account_id) AS (VALUES (?, ?))
    SELECT json_object('translation', ${documentTranslation(kind, "scope.id", "scope.account_id")}) AS value FROM scope`)
    .bind(clock, id, account).first<{ value: string }>();
  return JSON.parse(row!.value).translation;
}
const pairs = documentPairs({ DOCUMENT_TRANSLATION_PAIRS: '[["es","pt-PT"],["es-ES","pt-PT"],["es","en-GB"]]' });
async function enqueue(kind: Exclude<DocumentKind, "terms">, id: string, source: string | null, readers: string[], allowed = pairs) {
  const intent = recordEffectIntents({ sql: "1" }, documentIntents(kind, { sql: "?", params: [id] }, { sql: "?", params: [source] },
    { sql: "SELECT value AS account_id FROM json_each(?)", params: [JSON.stringify(readers)] }, allowed, now));
  await db.prepare(intent.sql).bind(...intent.params!).run();
  return (await db.prepare(`SELECT dedupe_key, resource_ref, state, due_at, expires_at > due_at AS lives FROM effect_outbox
    WHERE kind = 'document_translation' AND dedupe_key LIKE ? ORDER BY dedupe_key`).bind(`document-translation:${kind}:${id}:%`).all()).results;
}

test("0020 keeps existing rows and translates none of them", async () => {
  expect((await db.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  expect(await db.prepare(`SELECT (SELECT original_text FROM open_requests WHERE id = 'old') AS request,
    (SELECT state FROM effect_outbox WHERE id = 'old-push') AS push,
    (SELECT count(*) FROM document_translations) AS translations`).first())
    .toEqual({ request: "Gotea el grifo", push: "pending", translations: 0 });
  expect(await read("request", "old", "lisbon")).toBeNull();
});

test("a stored translation can be deleted but never changed or replaced", async () => {
  await insert({ subject_id: "kept" });
  const values = "VALUES ('request', 'kept', 'pt-PT', 'es', '{\"text\":\"outro\"}', 'google', 'nmt', 6)";
  for (const sql of ["UPDATE document_translations SET content = '{\"text\":\"outro\"}' WHERE subject_id = 'kept'",
    `INSERT INTO document_translations ${values}`, `INSERT OR REPLACE INTO document_translations ${values}`,
    `INSERT INTO document_translations ${values} ON CONFLICT DO NOTHING`]) {
    await expect(db.prepare(sql).run()).rejects.toThrow("translations are immutable");
  }
  expect(await read("request", "kept", "lisbon")).toMatchObject({ text: "A torneira pinga" });
  await insert({ subject_id: "kept", target_locale: "en-GB" });
  await db.prepare("DELETE FROM document_translations WHERE subject_id = 'kept'").run();
  expect(await read("request", "kept", "lisbon")).toBeNull();
});

test("the table refuses invalid content, equal locales, unknown kinds and missing provenance", async () => {
  for (const content of ["not json", "[]", '"text"', "{}"]) {
    await expect(insert({ content })).rejects.toThrow(/document_translations_content/);
  }
  await expect(insert({ target_locale: "es-MX" })).rejects.toThrow(/document_translations_locales/);
  await expect(insert({ source_locale: "" })).rejects.toThrow(/document_translations_locales/);
  await expect(insert({ subject_kind: "chat" })).rejects.toThrow(/document_translations_kind/);
  await expect(insert({ provider: "" })).rejects.toThrow(/document_translations_provider/);
  await expect(insert({ model: "" })).rejects.toThrow(/document_translations_model/);
  await expect(insert({ produced_at: "soon" })).rejects.toThrow(/document_translations_produced_at/);
});

test("the reader's state is derived from the stored row, then from the work", async () => {
  expect(await read("request", "states", "lisbon")).toBeNull();
  await enqueue("request", "states", "es", ["lisbon"]);
  const work = (state: string) => db.prepare("UPDATE effect_outbox SET state = ? WHERE dedupe_key = 'document-translation:request:states:pt-pt'")
    .bind(state).run();
  expect(await read("request", "states", "lisbon")).toEqual({ status: "pending" });
  expect(await read("request", "states", "london")).toBeNull();
  expect(await read("request", "states", "unset")).toBeNull();
  expect(await read("request", "states", "lisbon", now + 24 * 60 * 60_000)).toEqual({ status: "unavailable" });
  await work("claimed");
  expect(await read("request", "states", "lisbon")).toEqual({ status: "pending" });
  expect(await read("request", "states", "lisbon", now + 24 * 60 * 60_000)).toEqual({ status: "unavailable" });
  for (const state of ["failed", "unknown", "skipped", "delivered"]) {
    await work(state);
    expect(await read("request", "states", "lisbon")).toEqual({ status: "unavailable" });
  }
  await insert({ subject_id: "states" });
  const ready = await read("request", "states", "porto");
  expect(ready).toEqual({ status: "ready", language: "pt-PT", text: "A torneira pinga" });
  const request = getOpenRequestRoute.output.shape.job.shape.request.shape.translation;
  expect(request.parse(ready)).toEqual(ready as ReturnType<typeof request.parse>);
});

test("quotes, changes and terms project partial content that customers can parse and staff never see", async () => {
  const store = (kind: DocumentKind, content: object) => insert({ subject_kind: kind, subject_id: "paper", content: JSON.stringify(content) });
  await store("quote", { scope: "Pintar", "item:10": "Tinta", "item:2": "Fita" });
  await store("change", { text: "Mais uma parede", affectedItems: "Sala" });
  await store("terms", { consent: "Aceito" });
  const base = { status: "ready", language: "pt-PT" } as const;
  const quote = await read("quote", "paper", "lisbon");
  const change = await read("change", "paper", "lisbon");
  const terms = await read("terms", "paper", "lisbon");
  expect(quote).toEqual({ ...base, scope: "Pintar", exclusions: null, items: [{ lineNo: 2, label: "Fita" }, { lineNo: 10, label: "Tinta" }] });
  expect(change).toEqual({ ...base, text: "Mais uma parede", timing: null, affectedItems: "Sala", items: [] });
  expect(terms).toEqual({ ...base, text: null, consent: "Aceito" });

  const quoteFields = customerQuoteVersionSchema.pick({ translation: true, termsTranslation: true });
  const changeFields = customerChangeVersionSchema.pick({ translation: true, termsTranslation: true });
  expect(quoteFields.parse({ translation: quote, termsTranslation: terms }) as unknown).toEqual({ translation: quote, termsTranslation: terms });
  expect(changeFields.parse({ translation: change, termsTranslation: { status: "pending" } }) as unknown)
    .toEqual({ translation: change, termsTranslation: { status: "pending" } });
  expect(quoteFields.parse({})).toEqual({});
  expect(changeFields.parse({ translation: null, termsTranslation: null })).toEqual({ translation: null, termsTranslation: null });
  expect(staffQuoteVersionSchema.shape).not.toHaveProperty("translation");
});

test("pairs match the source by primary language and the target by full tag", async () => {
  const work = { state: "pending", due_at: now, lives: 1 };
  expect(await enqueue("quote", "match", "es-MX", ["lisbon", "brazil", "unset"])).toEqual([
    { ...work, dedupe_key: "document-translation:quote:match:pt-pt", resource_ref: '["quote","match","pt-PT"]' },
  ]);
  expect(await enqueue("quote", "two", "ES", ["lisbon", "london"])).toMatchObject([
    { dedupe_key: "document-translation:quote:two:en-gb" }, { dedupe_key: "document-translation:quote:two:pt-pt" },
  ]);
  expect(await enqueue("quote", "same", "pt-BR", ["lisbon"])).toEqual([]);
  expect(await enqueue("quote", "other", "fr", ["lisbon"])).toEqual([]);
  expect(await enqueue("quote", "unknown", null, ["lisbon"])).toEqual([]);
  expect(await enqueue("quote", "nobody", "es", [])).toEqual([]);
  expect(await enqueue("quote", "disabled", "es", ["lisbon"], [])).toEqual([]);
});

test("one key covers every reader, overlapping pair and later event for a subject and target", async () => {
  await enqueue("request", "once", "es-ES", ["lisbon", "porto"]);
  await db.prepare("UPDATE effect_outbox SET state = 'failed' WHERE dedupe_key = 'document-translation:request:once:pt-pt'").run();
  expect(await enqueue("request", "once", "es-ES", ["porto"])).toMatchObject([{ state: "failed" }]);
  expect(await enqueue("quote", "once", "es-ES", ["porto"])).toHaveLength(1);
});

test("each issued version may retry its terms once, and the reader sees the newest attempt", async () => {
  const issue = async (version: string, terms = "general") => {
    const intent = recordEffectIntents({ sql: "1" }, termsIntents({ sql: "?", params: [terms] }, { sql: "'es-ES'" },
      { sql: "SELECT 'lisbon' AS account_id" }, pairs, now, version));
    return (await db.prepare(intent.sql).bind(...intent.params!).all()).results.length;
  };
  const settle = (version: string, state: string) => db.prepare("UPDATE effect_outbox SET state = ? WHERE dedupe_key = ?")
    .bind(state, `document-translation:terms:general:pt-pt:${version}`).run();
  expect(await issue("z1")).toBe(1);
  expect(await issue("a2")).toBe(0);
  await settle("z1", "claimed");
  expect(await issue("a2")).toBe(0);
  await settle("z1", "unknown");
  expect(await read("terms", "general", "lisbon")).toEqual({ status: "unavailable" });
  expect(await issue("z1")).toBe(0);
  expect(await issue("a2")).toBe(1);
  expect(await read("terms", "general", "lisbon")).toEqual({ status: "pending" });
  await settle("a2", "failed");
  expect(await issue("neighbour", "general-2")).toBe(1);
  expect(await read("terms", "general", "lisbon")).toEqual({ status: "unavailable" });
  await insert({ subject_kind: "terms", subject_id: "general" });
  expect(await issue("a3")).toBe(0);
});

test("document pairs have their own setting and drop equal languages and malformed input", () => {
  expect(documentPairs({ DOCUMENT_TRANSLATION_PAIRS: '[["ES","pt-pt"],["pt-BR","pt-PT"]]' })).toEqual([["es", "pt-PT"]]);
  // Hiding and refusal rules exist only for four source languages; any target is allowed.
  expect(documentPairs({ DOCUMENT_TRANSLATION_PAIRS: '[["pl","es"],["nl","en"],["ro","de"],["es-MX","pl"],["en","ro"],["pt-BR","nl"],["de-AT","es"],["est","es"]]' }))
    .toEqual([["es-MX", "pl"], ["en", "ro"], ["pt-BR", "nl"], ["de-AT", "es"]]);
  const chatOnly = { CHAT_TRANSLATION_PAIRS: '[["es","pt-PT"]]' };
  expect(documentPairs(chatOnly as Parameters<typeof documentPairs>[0])).toEqual([]);
  for (const value of ["", "nope", "{}", '[["es"]]', '[["es","not a tag"]]']) expect(documentPairs({ DOCUMENT_TRANSLATION_PAIRS: value })).toEqual([]);
});
