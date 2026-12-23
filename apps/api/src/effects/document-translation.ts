import { looksLikeAccessCode } from "@plannearby/domain";
import type { Bindings } from "../bindings";
import { at } from "../modules/access/policy";
import { models } from "../modules/commercial/policy";
import type { CommercialKind } from "../modules/commercial/policy";
import { foremanScope } from "../modules/jobs/handoff-policy";
import { claimSeat } from "../modules/jobs/open-requests";
import { documentPairs, documentTranslationEffectKind } from "../modules/translation/documents";
import { assignsSecret, knownTerms, protectField, restoreField } from "../providers/protect";
import type { KnownParts, ProtectedField } from "../providers/protect";
import { language, translationMaxCharacters, translationModel, translationProvider } from "../providers/translate";
import type { LanguagePair, TranslationProvider } from "../providers/translate";
import type { ClaimedEffect } from ".";
import type { EffectOutcome } from "./push";
import { sendByPair, translationLaneMs } from "./translate";

// Other kinds keep plain text in resource_ref, which must never reach the JSON operator.
const reference = (index: number) => `CASE WHEN e.kind = '${documentTranslationEffectKind}' THEN e.resource_ref ->> '$[${index}]' END`;
const subjectKind = reference(0), subjectId = `(${reference(1)})`, target = reference(2);
const reads = (account: string) => `EXISTS (SELECT 1 FROM account_preferences reader WHERE reader.account_id = ${account}
  AND reader.reading_locale = (${target}) COLLATE NOCASE)`;

const approverReads = (kind: CommercialKind, column: "id" | "terms_id") => `EXISTS (SELECT 1 FROM ${models[kind].versions} v
  JOIN jobs j ON j.id = v.job_id JOIN places p ON p.id = j.place_id AND p.state <> 'restricted'
  JOIN accounts a ON a.id = p.named_approver_id AND a.state = 'active'
  WHERE v.${column} = ${subjectId} AND v.state = 'issued' AND v.expires_at > ${at} AND ${reads("a.id")})`;
const requestReaders = `EXISTS (SELECT 1 FROM open_requests o JOIN places p ON p.id = o.place_id AND p.state = 'active' WHERE o.id = ${subjectId})
    AND EXISTS (${claimSeat(reads("m.account_id"))})
  OR EXISTS (${foremanScope(`m.id IN (
    SELECT j.accountable_foreman_membership_id FROM jobs j JOIN requests r ON r.job_id = j.id WHERE j.id = ${subjectId}
    UNION ALL SELECT h.recipient_id FROM job_handoffs h WHERE h.job_id = ${subjectId} AND h.state = 'offered' AND h.expires_at > ${at})
    AND ${reads("m.account_id")}`, "1")})`;

const list = (select: string) => `json((SELECT json_group_array(value) FROM (${select})))`;
// Free text can name anyone at the place, in the businesses that work there, or meeting the crew. Terms belong to the
// business and no request, so they know only its people.
const known = (businesses: string, place: boolean) => `'people', ${list(`SELECT a.display_name AS value FROM accounts a
    WHERE a.display_name IS NOT NULL AND a.id IN (SELECT m.account_id FROM memberships m WHERE m.business_id IN (${businesses})
      ${place ? "UNION SELECT pp.account_id FROM place_people pp WHERE pp.place_id = p.id" : ""})${place ? `
    UNION SELECT met.arrival_contact_name FROM jobs near JOIN requests met ON met.job_id = near.id
      WHERE near.place_id = p.id AND met.arrival_contact_name IS NOT NULL
    UNION SELECT waiting.arrival_contact_name FROM open_requests waiting
      WHERE waiting.place_id = p.id AND waiting.arrival_contact_name IS NOT NULL` : ""}`)},
  'names', ${list(`SELECT b.public_name AS value FROM businesses b WHERE b.id IN (${businesses})
    UNION SELECT b.legal_name FROM businesses b WHERE b.id IN (${businesses})${place ? " UNION SELECT p.alias" : ""}`)},
  'address', ${place ? "p.normalized_address" : "NULL"}`;
// Only the listed texts leave the database for the provider; prices, evidence rules and arrival details are not selected.
const version = (kind: CommercialKind, fields: string) => `SELECT json_object('source', v.original_locale, 'fields', json_array(${fields}),
    'items', json((SELECT json_group_array(json_array('item:' || line_no, original_label)) FROM (
      SELECT line_no, original_label FROM ${models[kind].items} WHERE version_id = v.id ORDER BY line_no))),
    ${known("v.business_id", true)})
  FROM ${models[kind].versions} v JOIN jobs j ON j.id = v.job_id JOIN places p ON p.id = j.place_id WHERE v.id = ${subjectId}`;

export const documentTranslationEffect = {
  kind: documentTranslationEffectKind,
  eligible: `CASE (${subjectKind}) WHEN 'request' THEN (${requestReaders})
    WHEN 'quote' THEN (${approverReads("quote", "id")}) WHEN 'change' THEN (${approverReads("change", "id")})
    WHEN 'terms' THEN (${approverReads("quote", "terms_id")} OR ${approverReads("change", "terms_id")}) ELSE 0 END`,
  scrub: "resource_ref", // The reference holds only the kind, ID and target, never the text.
  claimResource: `json_set(CASE (${subjectKind})
    WHEN 'request' THEN (SELECT json_object('source', o.original_language, 'fields', json_array(json_array('text', o.original_text)),
        ${known("SELECT near.business_id FROM jobs near WHERE near.place_id = p.id", true)})
      FROM (SELECT original_text, original_language, place_id FROM open_requests WHERE id = ${subjectId}
        UNION ALL SELECT r.original_text, r.original_language, j.place_id
        FROM requests r JOIN jobs j ON j.id = r.job_id WHERE r.job_id = ${subjectId}) o JOIN places p ON p.id = o.place_id)
    WHEN 'quote' THEN (${version("quote", "json_array('scope', v.scope), json_array('exclusions', v.exclusions)")})
    WHEN 'change' THEN (${version("change", `json_array('text', v.original_text), json_array('timing', v.timing),
      json_array('affectedItems', v.affected_items)`)})
    WHEN 'terms' THEN (SELECT json_object('source', t.contract_locale,
        'fields', json_array(json_array('text', t.original_text), json_array('consent', t.consent_text)), ${known("t.business_id", false)})
      FROM terms_versions t WHERE t.id = ${subjectId}) END, '$.target', (${target}))`,
};

type TextField = [name: string, text: string | null];
interface DocumentInput extends KnownParts { target: string; source: string | null; fields: TextField[]; items?: TextField[] }
interface Subject { id: string; source: string; fields: (readonly [name: string, field: ProtectedField])[]; html: string[]; texts: number; characters: number; bytes: number }
export interface DocumentOutcome { id: string; state: EffectOutcome["state"] | "retryable" }

// v3 accepts 1,024 strings per request: https://docs.cloud.google.com/translate/docs/reference/rest/v3/projects/translateText
const maxTexts = 1_024;
// D1 refuses a bound value over 2 MB; UTF-8 can take three bytes per character.
const maxStoredCharacters = 600_000;

export async function dispatchDocuments(env: Bindings, jobs: readonly ClaimedEffect[], claim: string,
  provider: TranslationProvider | null): Promise<{ outcomes: DocumentOutcome[]; statements: D1PreparedStatement[] }> {
  const outcomes: DocumentOutcome[] = [];
  if (jobs.length === 0) return { outcomes, statements: [] };
  const pairs = documentPairs(env);
  const groups = new Map<LanguagePair, Subject[]>();
  for (const { id, resource_ref } of jobs) {
    const input = JSON.parse(resource_ref) as DocumentInput;
    const { source } = input;
    const pair = source && pairs.find(([from, to]) => language(from) === language(source) && to.toLowerCase() === input.target.toLowerCase());
    if (!pair) { outcomes.push({ id, state: "skipped" }); continue; }
    const written = [...input.fields, ...input.items ?? []].filter((field): field is [string, string] => Boolean(field[1]));
    if (written.some(([, text]) => looksLikeAccessCode(text, "label-only") || assignsSecret(text))) { outcomes.push({ id, state: "skipped" }); continue; }
    const terms = knownTerms(input, language(source));
    const fields = written.flatMap(([name, text]) => {
      const field = protectField(text, terms);
      return field ? [[name, field] as const] : [];
    });
    const html = fields.flatMap(([, field]) => field.html);
    const characters = html.reduce((sum, text) => sum + text.length, 0);
    if (!html.length || html.length > maxTexts || characters > translationMaxCharacters) { outcomes.push({ id, state: "skipped" }); continue; }
    if (!provider) { outcomes.push({ id, state: "failed" }); continue; }
    const subject = { id, source, fields, html, texts: html.length, characters, bytes: 0 };
    const group = groups.get(pair);
    if (group) group.push(subject); else groups.set(pair, [subject]);
  }
  const stored: string[] = [];
  if (provider && groups.size) {
    const signal = AbortSignal.timeout(translationLaneMs);
    const limit = { texts: maxTexts, characters: translationMaxCharacters, bytes: Infinity };
    outcomes.push(...await sendByPair(groups, limit, async (pair, subjects) => {
      const result = await provider.translate(pair, subjects.flatMap(({ html }) => html), signal, "html");
      if (result.state !== "ready") return subjects.map(({ id }): DocumentOutcome => ({ id, state: result.state === "unknown" ? "unknown" : "retryable" }));
      let offset = 0;
      return subjects.map(({ id, source, fields }): DocumentOutcome => {
        const content: Record<string, string> = {};
        for (const [name, field] of fields) {
          const text = restoreField(field, result.texts.slice(offset, offset += field.html.length));
          if (text !== null) content[name] = text;
        }
        if (Object.keys(content).length === 0) return { id, state: "failed" };
        stored.push(JSON.stringify({ id, source, content }));
        return { id, state: "delivered" };
      });
    }));
  }
  const statements: D1PreparedStatement[] = [];
  for (let from = 0; from < stored.length;) {
    let to = from, characters = 0;
    do characters += stored[to++]!.length; while (to < stored.length && characters + stored[to]!.length <= maxStoredCharacters);
    // ON CONFLICT would still reach the table's own abort trigger. A request withdrawn meanwhile must stay deleted.
    statements.push(env.DB.prepare(`INSERT INTO document_translations
        (subject_kind, subject_id, target_locale, source_locale, content, provider, model, produced_at)
      SELECT work.kind, work.id, work.target, work.source, work.content, ?, ?, ? FROM (
        SELECT ${subjectKind} AS kind, ${subjectId} AS id, ${target} AS target, item.value ->> 'source' AS source, item.value -> 'content' AS content
        FROM json_each(?) item JOIN effect_claims c ON c.effect_id = item.value ->> 'id' AND c.claim_id = ? AND c.result_code IS NULL
        JOIN effect_outbox e ON e.id = c.effect_id AND e.state = 'claimed' AND e.kind = '${documentTranslationEffectKind}') work
      WHERE (work.kind <> 'request' OR EXISTS (SELECT 1 FROM open_requests o WHERE o.id = work.id)
          OR EXISTS (SELECT 1 FROM requests r WHERE r.job_id = work.id))
        AND NOT EXISTS (SELECT 1 FROM document_translations kept WHERE kept.subject_kind = work.kind AND kept.subject_id = work.id
          AND kept.target_locale = work.target)`)
      .bind(translationProvider, translationModel, Date.now(), `[${stored.slice(from, to).join(",")}]`, claim));
    from = to;
  }
  return { outcomes, statements };
}
