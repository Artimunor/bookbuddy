import { afterEach, expect, setSystemTime, spyOn, test } from "bun:test";
import type { Bindings } from "../src/bindings";
import type { CommandStatement } from "../src/db/commit";
import { recordEffectIntents } from "../src/db/operations";
import { runEffectBatch } from "../src/effects";
import { documentIntents, documentPairs, termsIntents } from "../src/modules/translation/documents";
import type { DocumentKind } from "../src/modules/translation/documents";
import { knownTerms, protectField, restoreField } from "../src/providers/protect";
import type { TranslationFetch } from "../src/providers/translate";
import { createTestD1 } from "./d1";
import type { TestD1 } from "./d1";

const tokenUrl = "https://oauth2.googleapis.com/token";
const pairs = '[["es","pt-PT"],["es","en-GB"]]';
const day = 24 * 3600_000;

async function serviceAccount(): Promise<string> {
  const { privateKey } = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", privateKey) as ArrayBuffer);
  return JSON.stringify({ client_email: "translator@isolated.example", private_key_id: "test-key",
    private_key: ["BEGIN", "END"].map((edge) => `-----${edge} PRIVATE KEY-----`).join(`\n${btoa(String.fromCharCode(...der))}\n`) });
}

interface Sent { contents: string[]; sourceLanguageCode: string; targetLanguageCode: string; mimeType: string }
const translated = (contents: readonly string[]) => Response.json({ translations: contents.map((text) => ({ translatedText: `Versão ${text}` })) });

const open: TestD1[] = [];
afterEach(() => { setSystemTime(); for (const db of open.splice(0)) db.close(); });

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function fixture(over: Partial<Bindings> = {}) {
  const db = await createTestD1();
  open.push(db);
  const now = Date.now();
  const credential = await serviceAccount();
  const env = { DB: db, DOCUMENT_TRANSLATION_PAIRS: pairs, GOOGLE_TRANSLATION_PROJECT: "isolated-project",
    GOOGLE_TRANSLATION_CREDENTIAL: credential, ...over } as Bindings;
  const names = { customer: "Claire Martin", foreman: "Mateo de la Ruiz", deputy: "Ana Silva" };
  await db.batch([
    db.prepare("INSERT INTO operating_areas (id, name, site_zone, polygon) VALUES ('area', 'Area', 'Europe/Madrid', '[0]')"),
    db.prepare(`INSERT INTO businesses (id, legal_name, public_name, verified_work_contact, catchment_id, state)
      VALUES ('business', 'Reformas Sol SL', 'Casa Norte', 'office@provider.example', 'area', 'approved')`),
    ...Object.entries(names).map(([id, name]) => db.prepare(`INSERT INTO accounts (id, email_normalized, display_name, verified_at, state)
      VALUES (?, ?, ?, 1, 'active')`).bind(id, `${id}@people.example`, name)),
    db.prepare("INSERT INTO account_preferences (account_id, reading_locale) VALUES ('customer', 'pt-pt'), ('foreman', 'en-GB'), ('deputy', 'pt-PT')"),
    ...["foreman", "deputy"].flatMap((id) => [
      db.prepare("INSERT INTO memberships VALUES (?, 'business', ?, 'active')").bind(`${id}-member`, id),
      db.prepare(`INSERT INTO membership_roles (id, membership_id, business_id, account_id, role, granted_at)
        VALUES (?, ?, 'business', ?, 'foreman', 1)`).bind(`${id}-role`, `${id}-member`, id),
      db.prepare("INSERT INTO account_contexts VALUES (?, ?, 'foreman', 'business', ?)").bind(`${id}-ctx`, id, `${id}-role`),
    ]),
    db.prepare("UPDATE businesses SET default_foreman_id = 'foreman-member'"),
    db.prepare(`INSERT INTO places (id, owner_id, alias, normalized_address, state)
      VALUES ('place', 'customer', 'Quinta Azul', 'Calle Mayor 12, 28013 Madrid', 'pending_location')`),
    db.prepare("INSERT INTO place_people (place_id, account_id, verified_from, history_from) VALUES ('place', 'customer', 1, 1)"),
    db.prepare(`UPDATE places SET state = 'active', named_approver_id = 'customer', pin = '{"latitude":40.42,"longitude":-3.7}'`),
    db.prepare(`INSERT INTO jobs (id, reference, business_id, place_id, requester_id, accountable_foreman_membership_id, origin, state)
      VALUES ('job', 'BB-JOB1', 'business', 'place', 'customer', 'foreman-member', 'plannearby', 'open')`),
    db.prepare("INSERT INTO quotes (id, job_id) VALUES ('quote', 'job')"),
  ]);

  const terms = (id: string, text = "El pago vence en 15 días.", consent = "Acepto las condiciones.") =>
    db.prepare(`INSERT INTO terms_versions VALUES (?, 'business', ?, 'NIF B12345678', ?, 'es-ES', ?, 'hash')`)
      .bind(id, id.length, text, consent).run();
  let versions = 0;
  async function quote(id: string, { scope = "Pintar la cocina", exclusions = "", items = ["Pintura blanca"], termsId = "terms", expiresAt = now + day }:
    { scope?: string; exclusions?: string; items?: string[]; termsId?: string; expiresAt?: number } = {}) {
    await db.batch([
      db.prepare(`INSERT INTO quote_versions (id, quote_id, job_id, business_id, no, author_id, terms_id, original_locale, scope, exclusions,
        net_minor, tax_minor, total_minor, currency, state) VALUES (?, 'quote', 'job', 'business', ?, 'foreman', ?, 'es-ES', ?, ?, 98765, 1, 98766, 'EUR', 'draft')`)
        .bind(id, ++versions, termsId, scope, exclusions),
      ...items.map((label, index) => db.prepare(`INSERT INTO quote_items (version_id, line_no, original_label, quantity, net_minor, tax_minor, evidence_rule)
        VALUES (?, ?, ?, 1, 98765, 1, 'Foto privada de prueba')`).bind(id, index + 1, label)),
      db.prepare("UPDATE quote_versions SET state = 'issued', publisher_id = 'foreman', issued_at = 1, expires_at = ? WHERE id = ?").bind(expiresAt, id),
    ]);
  }
  const request = (id: string, text: string) => db.prepare(`INSERT INTO open_requests (id, reference, place_id, requester_id, request_operation_id,
      original_text, original_language, arrival_arrangement, arrival_contact_name, safe_note, submitted_at)
    VALUES (?, ?, 'place', 'customer', ?, ?, 'es', 'someone_else', 'Lucía Prado', 'Perro en el patio', 1)`)
    .bind(id, `BB-${id.toUpperCase()}`, id, text).run();
  async function record(select: CommandStatement) {
    const intent = recordEffectIntents({ sql: "1" }, select);
    return (await db.prepare(intent.sql).bind(...intent.params!).first<{ id: string }>())?.id;
  }
  const enqueueTerms = (id: string, issue: string) => record(termsIntents({ sql: "?", params: [id] }, { sql: "'es-ES'" },
    { sql: "SELECT 'customer' AS account_id" }, documentPairs({ DOCUMENT_TRANSLATION_PAIRS: pairs }), now, issue));
  const enqueue = async (kind: DocumentKind, id: string, reader = "customer") => (kind === "terms" ? await enqueueTerms(id, "issue")
    : await record(documentIntents(kind, { sql: "?", params: [id] }, { sql: "'es-ES'" },
      { sql: "SELECT ? AS account_id", params: [reader] }, documentPairs({ DOCUMENT_TRANSLATION_PAIRS: pairs }), now)))!;

  const sent: Sent[] = [];
  const calls = { token: 0, translate: 0 };
  const provider = { reply: (contents: string[]): Response | Promise<Response> => translated(contents),
    exchange: () => Response.json({ access_token: `access-${calls.token}`, expires_in: 3600 }) };
  const fetcher = (async (url: string, init: RequestInit) => {
    expect(init.redirect).toBe("manual");
    if (url === tokenUrl) {
      calls.token++;
      return provider.exchange();
    }
    calls.translate++;
    expect(url).toBe("https://translate-eu.googleapis.com/v3/projects/isolated-project/locations/eu:translateText");
    expect(new Headers(init.headers).get("Authorization")).toStartWith("Bearer access-");
    const body = JSON.parse(String(init.body)) as Sent;
    sent.push(body);
    return provider.reply(body.contents);
  }) as unknown as TranslationFetch;
  const run = (keys: string[], at = Date.now()) => runEffectBatch(env, keys, at, undefined, fetcher);
  const state = async (id: string) => (await db.prepare("SELECT state FROM effect_outbox WHERE id = ?").bind(id).first<{ state: string }>())!.state;
  async function stored(kind: DocumentKind, id: string) {
    const row = await db.prepare("SELECT content FROM document_translations WHERE subject_kind = ? AND subject_id = ?").bind(kind, id).first<{ content: string }>();
    return row && JSON.parse(row.content) as Record<string, string>;
  }
  return { db, env, now, credential, terms, quote, request, enqueue, enqueueTerms, run, state, stored, sent, calls, provider };
}

test("one call carries a quote and its terms, sends only permitted text, and is not repeated on redelivery", async () => {
  const f = await fixture();
  await f.terms("terms");
  await f.quote("q1", { scope: "Pintar 2 puertas por 1.200,50 €\n\nEmpezar el 12/03/2027", items: ["Pintura blanca", "Cinta de 25 mm"] });
  const keys = [await f.enqueue("quote", "q1"), await f.enqueue("terms", "terms")];
  const batches = f.db.calls.batch;
  await Promise.all([f.run(keys), f.run(keys)]);
  await f.run(keys);
  expect(f.db.calls.batch - batches).toBe(4);
  expect(f.calls).toEqual({ token: 1, translate: 1 });
  expect(f.sent[0]).toMatchObject({ sourceLanguageCode: "es", targetLanguageCode: "pt-PT", mimeType: "text/html" });
  expect([...f.sent[0]!.contents].sort()).toEqual([
    "Acepto las condiciones.",
    'Cinta de <span translate="no">25 mm</span>',
    'El pago vence en <span translate="no">15</span> días.',
    'Empezar el <span translate="no">12/03/2027</span>',
    'Pintar <span translate="no">2</span> puertas por <span translate="no">1.200,50 €</span>',
    "Pintura blanca",
  ]);
  expect(await f.stored("quote", "q1")).toEqual({ scope: "Versão Pintar 2 puertas por 1.200,50 €\n\nVersão Empezar el 12/03/2027",
    "item:1": "Versão Pintura blanca", "item:2": "Versão Cinta de 25 mm" });
  expect(await f.stored("terms", "terms")).toEqual({ text: "Versão El pago vence en 15 días.", consent: "Versão Acepto las condiciones." });
  expect(await f.db.prepare("SELECT DISTINCT target_locale, source_locale, provider, model FROM document_translations").first())
    .toEqual({ target_locale: "pt-PT", source_locale: "es-ES", provider: "google", model: "nmt" });
  expect(await Promise.all(keys.map(f.state))).toEqual(["delivered", "delivered"]);
});

test("names, contacts, addresses and references never leave, and return unchanged", async () => {
  const f = await fixture();
  const text = ["Soy Claire, vecina de LUCIA Prado; Mateo ya vino de la oficina.", "Llama al +34 600 123 456 o (91) 234 56 78, claire.m@people.example",
    "Quinta azul, calle mayor 12, ver https://fotos.example/a?b=1.", "Pedido BB-KQTX de Casa Norte, <b>sala</b> & patio, ref. AX-2041"].join("\r\n");
  await f.request("open", text);
  const id = await f.enqueue("request", "open", "foreman");
  await f.run([id]);
  const body = JSON.stringify(f.sent).toLowerCase();
  for (const hidden of ["claire", "lucia", "prado", "mateo", "600", "123", "234", "people.example", "quinta", "mayor", "fotos", "kqtx", "norte", "2041",
    "perro", "<b>"]) expect(body).not.toContain(hidden);
  expect(body).toContain("vino de la oficina");
  expect(f.sent[0]!.contents[3]).toContain("&lt;b&gt;sala&lt;/b&gt; &amp; patio");
  expect(await f.stored("request", "open")).toEqual({ text: text.split("\r\n").map((line) => `Versão ${line}`).join("\n") });
});

test("a changed quote sends change fields to the approver", async () => {
  const f = await fixture();
  await f.terms("terms");
  await f.quote("base");
  await f.db.batch([
    f.db.prepare(`INSERT INTO place_grants (id, place_id, account_id, capability, issuer_id, valid_from)
      VALUES ('approve', 'place', 'customer', 'approve', 'customer', 1)`),
    f.db.prepare(`INSERT INTO approvals (id, quote_version_id, account_id, grant_id, terms_hash, decision, at)
      VALUES ('approval', 'base', 'customer', 'approve', 'hash', 'approve', ?)`).bind(f.now),
    f.db.prepare("UPDATE quote_versions SET state = 'approved'"),
    f.db.prepare("INSERT INTO change_proposals VALUES ('proposal', 'job', 'base')"),
    f.db.prepare(`INSERT INTO change_versions (id, proposal_id, job_id, business_id, no, author_id, terms_id, original_locale, original_text,
      delta_minor, total_minor, timing, affected_items, created_at, state)
      VALUES ('c1', 'proposal', 'job', 'business', 1, 'foreman', 'terms', 'es', 'Otra pared', 98765, 98765, 'Un día más', 'Sala', 1, 'draft')`),
    f.db.prepare(`INSERT INTO change_items (version_id, line_no, original_label, quantity, net_minor, tax_minor, evidence_rule)
      VALUES ('c1', 1, 'Pintura', 1, 98765, 0, 'Foto privada')`),
    f.db.prepare("UPDATE change_versions SET state = 'issued', publisher_id = 'foreman', issued_at = ?, expires_at = ?").bind(f.now, f.now + 3600_000),
  ]);
  const id = await f.enqueue("change", "c1"), terms = await f.enqueue("terms", "terms");
  await f.run([id, terms]);
  expect(f.calls.translate).toBe(1);
  expect(f.sent[0]!.contents.toSorted()).toEqual(["Acepto las condiciones.", 'El pago vence en <span translate="no">15</span> días.', "Otra pared", "Pintura", "Sala", "Un día más"]);
});

test("work nobody wants any more is skipped without a call", async () => {
  const stale: Record<string, (f: Fixture) => Promise<string | string[]>> = {
    async superseded(f) {
      const ids = [await f.enqueue("quote", "q1"), await f.enqueue("terms", "terms")];
      await f.db.prepare("UPDATE quote_versions SET state = 'superseded' WHERE id = 'q1'").run();
      return ids;
    },
    async expired(f) {
      await f.db.prepare("UPDATE quote_versions SET state = 'withdrawn' WHERE id = 'q1'").run();
      await f.quote("late", { expiresAt: 2 });
      return f.enqueue("quote", "late");
    },
    async withdrawn(f) {
      const id = await f.enqueue("request", "open", "foreman");
      await f.db.prepare("DELETE FROM open_requests").run();
      return id;
    },
    async "reader changed language"(f) {
      const ids = [await f.enqueue("quote", "q1"), await f.enqueue("request", "open", "foreman")];
      await f.db.prepare("UPDATE account_preferences SET reading_locale = 'fr'").run();
      return ids;
    },
    async "seat lost"(f) {
      const id = await f.enqueue("request", "open", "foreman");
      await f.db.prepare("UPDATE businesses SET default_foreman_id = NULL").run();
      return id;
    },
    async "pairs unset"(f) {
      const id = await f.enqueue("quote", "q1");
      f.env.DOCUMENT_TRANSLATION_PAIRS = undefined;
      return id;
    },
  };
  for (const [name, arrange] of Object.entries(stale)) {
    const f = await fixture();
    await f.terms("terms");
    await f.quote("q1");
    await f.request("open", "Gotea el grifo");
    const ids = [await arrange(f)].flat();
    await f.run(ids);
    expect({ name, states: await Promise.all(ids.map(f.state)), calls: f.calls }).toEqual({ name, states: ids.map(() => "skipped"), calls: { token: 0, translate: 0 } });
  }
});

test("a claimed request is still wanted by its foreman and by an offered recipient", async () => {
  const f = await fixture();
  await f.db.batch([
    f.db.prepare(`INSERT INTO requests (job_id, original_text, original_language, arrival_arrangement, submitted_at)
      VALUES ('job', 'Gotea el grifo', 'es', 'requester', 1)`),
    f.db.prepare("UPDATE businesses SET default_foreman_id = NULL"),
    f.db.prepare(`INSERT INTO job_handoffs (id, job_id, business_id, incumbent_id, recipient_id, issuer_id, policy, offered_at, expires_at, state)
      VALUES ('handoff', 'job', 'business', 'foreman-member', 'deputy-member', 'foreman', 'standard', 1, ?, 'offered')`).bind(f.now + day),
  ]);
  const ids = [await f.enqueue("request", "job", "foreman"), await f.enqueue("request", "job", "deputy")];
  await f.run(ids);
  expect(await Promise.all(ids.map(f.state))).toEqual(["delivered", "delivered"]);
  expect(f.sent.map(({ targetLanguageCode }) => targetLanguageCode).sort()).toEqual(["en-GB", "pt-PT"]);
  expect(f.calls.token).toBe(1);
});

test("a request withdrawn while the provider answers stays deleted", async () => {
  const f = await fixture();
  await f.request("open", "Gotea el grifo");
  const id = await f.enqueue("request", "open", "foreman");
  f.provider.reply = async (contents) => {
    await f.db.prepare("DELETE FROM open_requests").run();
    return translated(contents);
  };
  await f.run([id]);
  expect(f.calls.translate).toBe(1);
  expect(await f.stored("request", "open")).toBeNull();
});

const nobody = knownTerms({ people: [], names: [], address: null });
test("a field survives only with every amount, date and reference intact and in order", () => {
  const field = protectField("Pagar 1.200 € el 12/03/2027, ref. AX-2041, en 2 plazos", nobody)!;
  const [html] = field.html;
  expect(html).toBe('Pagar <span translate="no">1.200 €</span> el <span translate="no">12/03/2027</span>, ref. <span translate="no">{3}</span>, en <span translate="no">2</span> plazos');
  const good = html!.replace("Pagar", "Pay").replace("plazos", "parts");
  expect(restoreField(field, [good])).toBe("Pay 1.200 € el 12/03/2027, ref. AX-2041, en 2 parts");
  const bad: Record<string, string> = {
    "altered amount": good.replace("1.200", "1.300"),
    "altered date": good.replace("12/03", "03/12"),
    "altered reference": good.replace("{3}", "{4}"),
    "dropped token": good.replace('<span translate="no">2</span>', ""),
    "number moved outside": good.replace('<span translate="no">2</span>', "2"),
    "added number": `${good} 7`,
    "added token": `${good} <span translate="no">2</span>`,
    "added currency": `${good} €`,
    reordered: good.replace("1.200 €", "#").replace("12/03/2027", "1.200 €").replace("#", "12/03/2027"),
    "added tag": `<i>${good}</i>`,
    "unclosed token": good.replace("</span>", ""),
    "control character": `${good}\u0007`,
    "line break": `${good}\nextra`,
    empty: "",
    "tokens only": good.replace(/(^|<\/span>)[^<]*/g, "$1 "),
    unchanged: html!,
  };
  for (const [name, output] of Object.entries(bad)) expect({ name, text: restoreField(field, [output]) }).toEqual({ name, text: null });
});

test("what is hidden and what the model may see", () => {
  const shown = (text: string) => [...protectField(`Nota ${text} fin`, nobody)!.html[0]!.matchAll(/<span translate="no">([^<]*)<\/span>/g)].map(([, value]) => value!);
  for (const literal of ["€1,200.50", "200-300 €", "15%", "2,5 m²", "120 x 60 cm", "12/03/2027", "2027-03-12", "7", "-5 °C"]) {
    expect({ literal, shown: shown(literal) }).toEqual({ literal, shown: [literal] });
  }
  for (const secret of ["600123456", "600 123 456", "60  01  23  45", "+351 912-345-678", "2027", "28013", "1204", "RAL9010", "ES91 2100 0418 4502", "ana@x.pt",
    "ana @ x.pt", "www.x.pt/a1", "www.x.pt", "600123456 m", "٠١٢٣"]) {
    const values = shown(secret);
    expect(values.length).toBeGreaterThan(0);
    for (const value of values) expect({ secret, value }).toEqual({ secret, value: expect.stringMatching(/^\{\d\}$/) });
  }
  expect(protectField("12 x 3\n\n600", nobody)).toBeNull();
  const place = knownTerms({ people: ["José Peña"], names: ["Casa"], address: null });
  expect(protectField("Jo\u200bse deja la casa; Casa cerrada", place)!.html)
    .toEqual(['<span translate="no">{1}</span> deja la casa; <span translate="no">{2}</span> cerrada']);
});

test("a rejected field is omitted, and nothing is stored when every field is rejected", async () => {
  const f = await fixture();
  await f.terms("terms");
  await f.quote("q1", { scope: "Pintar 2 puertas", items: ["Pintura"] });
  const partial = await f.enqueue("quote", "q1");
  f.provider.reply = (contents) => translated(contents.map((text) => text.replace(">2<", ">3<")));
  await f.run([partial]);
  expect(await f.stored("quote", "q1")).toEqual({ "item:1": "Versão Pintura" });
  expect(await f.state(partial)).toBe("delivered");

  await f.request("open", "Pintar 2 puertas");
  const none = await f.enqueue("request", "open", "foreman");
  await f.run([none]);
  expect(await f.stored("request", "open")).toBeNull();
  expect(await f.state(none)).toBe("failed");
});

test("an access code in one line stops the whole quote", async () => {
  const f = await fixture();
  await f.terms("terms");
  await f.quote("q1", { items: ["Pintura", "Código de la puerta: 4821"] });
  const id = await f.enqueue("quote", "q1");
  await f.run([id]);
  expect(await f.state(id)).toBe("skipped");
  expect(f.calls).toEqual({ token: 0, translate: 0 });
});

test("only a refusal that translated nothing is tried again, at most three times", async () => {
  const retried: Record<string, (f: Fixture) => void> = {
    429: (f) => { f.provider.reply = () => new Response(null, { status: 429 }); },
    403: (f) => { f.provider.reply = () => new Response(null, { status: 403 }); },
    401: (f) => { f.provider.reply = () => new Response(null, { status: 401 }); },
    exchange: (f) => { f.provider.exchange = () => new Response("denied", { status: 400 }); },
  };
  for (const [name, arrange] of Object.entries(retried)) {
    const f = await fixture();
    arrange(f);
    await f.request("open", "Gotea el grifo");
    const id = await f.enqueue("request", "open", "foreman");
    const states: string[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      await f.run([id], Date.now() + attempt * 70_000);
      states.push(await f.state(id));
    }
    expect({ name, states }).toEqual({ name, states: ["pending", "pending", "failed", "failed", "failed"] });
    // A rejected token is not reused; a throttled or forbidden one still is.
    expect({ name, ...f.calls }).toEqual({ name, token: name === "401" || name === "exchange" ? 3 : 1, translate: name === "exchange" ? 0 : 3 });
  }
  const ambiguous: Record<string, () => Response | Promise<Response>> = {
    503: () => new Response(null, { status: 503 }),
    timeout: async () => { throw new DOMException("timed out", "TimeoutError"); },
    malformed: () => new Response("<html>"),
    "wrong count": () => translated(["a", "b"]),
  };
  for (const [name, reply] of Object.entries(ambiguous)) {
    const f = await fixture();
    f.provider.reply = reply;
    await f.request("open", "Gotea el grifo");
    const id = await f.enqueue("request", "open", "foreman");
    for (let attempt = 0; attempt < 3; attempt++) await f.run([id], Date.now() + attempt * 70_000);
    expect({ name, state: await f.state(id), calls: f.calls.translate }).toEqual({ name, state: "unknown", calls: 1 });
    expect(await f.stored("request", "open")).toBeNull();
  }
});

test("a later quote retries terms after a timeout, but not while an attempt is open or once they are stored", async () => {
  const f = await fixture();
  await f.terms("terms");
  await f.quote("q1");
  const first = (await f.enqueueTerms("terms", "q1"))!;
  f.provider.reply = async () => { throw new DOMException("timed out", "TimeoutError"); };
  await f.run([first]);
  await f.run([first], Date.now() + 70_000);
  expect([await f.state(first), f.calls.translate]).toEqual(["unknown", 1]);

  const second = (await f.enqueueTerms("terms", "q2"))!;
  expect(await f.enqueueTerms("terms", "q3")).toBeUndefined();
  f.provider.reply = translated;
  await f.run([second]);
  expect([await f.state(first), await f.state(second), f.calls.translate]).toEqual(["unknown", "delivered", 2]);
  expect(await f.stored("terms", "terms")).toHaveProperty("consent");
  expect(await f.enqueueTerms("terms", "q4")).toBeUndefined();
});

test("a missing or unusable credential, and the non-EU mode, fail without a call", async () => {
  for (const over of [{ GOOGLE_TRANSLATION_CREDENTIAL: undefined }, { GOOGLE_TRANSLATION_CREDENTIAL: "not-json" },
    { GOOGLE_TRANSLATION_PROJECT: undefined }, { GOOGLE_TRANSLATION_MODE: "v2" as const }]) {
    const f = await fixture(over);
    await f.request("open", "Gotea el grifo");
    const id = await f.enqueue("request", "open", "foreman");
    await f.run([id]);
    expect({ over, state: await f.state(id), calls: f.calls }).toEqual({ over, state: "failed", calls: { token: 0, translate: 0 } });
  }
});

test("a subject over the provider's limits is skipped, and two that do not fit together use two calls", async () => {
  const f = await fixture();
  await f.terms("a", "x ".repeat(15_001));
  await f.terms("bb", "línea\n".repeat(1_025));
  await f.terms("ccc", "palabra ".repeat(2_500));
  await f.quote("q1", { scope: "palabra ".repeat(1_900), termsId: "ccc" });
  await f.db.prepare("UPDATE quote_versions SET state = 'superseded'").run();
  await f.quote("q2", { termsId: "a" });
  const long = await f.enqueue("terms", "a");
  await f.run([long]);
  await f.db.prepare("UPDATE quote_versions SET state = 'superseded'").run();
  await f.quote("q3", { termsId: "bb" });
  const many = await f.enqueue("terms", "bb");
  await f.run([many]);
  expect([await f.state(long), await f.state(many), f.calls.translate]).toEqual(["skipped", "skipped", 0]);
  await f.db.prepare("UPDATE quote_versions SET state = 'superseded'").run();
  await f.quote("q4", { scope: "palabra ".repeat(1_900), termsId: "ccc" });
  const both = [await f.enqueue("quote", "q4"), await f.enqueue("terms", "ccc")];
  await f.run(both);
  expect(await Promise.all(both.map(f.state))).toEqual(["delivered", "delivered"]);
  expect(f.calls.translate).toBe(2);
});

test("a token is reused until it is about to expire", async () => {
  const f = await fixture();
  for (const [index, minutes] of [0, 58, 59].entries()) {
    await f.request(`r${index}`, "Gotea el grifo");
    const id = await f.enqueue("request", `r${index}`, "foreman");
    setSystemTime(f.now + minutes * 60_000 + 5_000);
    await f.run([id]);
    expect(await f.state(id)).toBe("delivered");
  }
  expect(f.calls).toEqual({ token: 2, translate: 3 });
});

test("the credential, token and text stay out of logs, errors and the ledger", async () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => spyOn(console, method).mockImplementation(() => {}));
  try {
    const f = await fixture();
    const key = JSON.parse(f.credential) as { private_key: string };
    f.provider.exchange = () => { throw new Error(f.credential); };
    await f.request("open", "Gotea el grifo");
    const id = await f.enqueue("request", "open", "foreman");
    await f.run([id]);
    f.env.GOOGLE_TRANSLATION_CREDENTIAL = JSON.stringify({ ...key, client_email: "x@isolated.example", private_key: "broken key" });
    await f.run([id], Date.now() + 70_000);
    f.env.GOOGLE_TRANSLATION_CREDENTIAL = f.credential;
    f.provider.exchange = () => Response.json({ access_token: "access-secret", expires_in: 3600 });
    f.provider.reply = () => { throw new Error("access-secret"); };
    await f.run([id], Date.now() + 140_000);
    expect(await f.state(id)).toBe("unknown");
    const ledger = JSON.stringify([(await f.db.prepare("SELECT * FROM effect_outbox").all()).results, (await f.db.prepare("SELECT * FROM effect_claims").all()).results]);
    for (const secret of ["access-secret", "PRIVATE KEY", "broken key", "Gotea"]) expect(ledger).not.toContain(secret);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  } finally { for (const spy of spies) spy.mockRestore(); }
});
