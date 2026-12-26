import type { CommandStatement } from "../../db/commit";
import { language, languageSql, translationPairs } from "../../providers/translate";
import type { LanguagePair, TranslationBindings } from "../../providers/translate";
import { at } from "../access/policy";
import { translationWorkLifetime } from "../chat/translation";

export type DocumentKind = "request" | "quote" | "change" | "terms";
export const documentTranslationEffectKind = "document_translation";

// The rules that hide names and refuse passwords before text is sent (providers/protect.ts) are built for these
// languages: other password labels go unrecognized, and other languages change the endings of names.
const documentSources = new Set(["es", "en", "pt", "de"]);
export const documentPairs = (env: Pick<TranslationBindings, "DOCUMENT_TRANSLATION_PAIRS">): LanguagePair[] =>
  translationPairs(env.DOCUMENT_TRANSLATION_PAIRS).filter(([source]) => documentSources.has(language(source)));

const workKey = (kind: DocumentKind, id: string, locale: string) => `'document-translation:${kind}:' || ${id} || ':' || lower(${locale})`;
// Every attempt at one subject and target; ';' is the character after ':'.
const attemptsOf = (work: string, kind: DocumentKind, id: string, locale: string) =>
  `${work}.dedupe_key > ${workKey(kind, id, locale)} || ':' AND ${work}.dedupe_key < ${workKey(kind, id, locale)} || ';'`;

// `id` and `source` are scalar expressions; `readers` selects account_id. A pair never joins two forms of one
// language, so matching its source by primary language also excludes readers of the original's own language.
function intents(kind: DocumentKind, id: CommandStatement, source: CommandStatement, readers: CommandStatement,
  pairs: readonly LanguagePair[], now: number, issue?: string): CommandStatement {
  return { sql: `SELECT lower(hex(randomblob(16))) AS id, '${documentTranslationEffectKind}' AS kind,
      ${workKey(kind, "wanted.subject_id", "wanted.target")}${issue === undefined ? "" : " || ':' || ?"} AS dedupe_key,
      json_array('${kind}', wanted.subject_id, wanted.target) AS resource_ref, ? AS due_at, ? AS expires_at
    FROM (SELECT DISTINCT subject.id AS subject_id, pair.value ->> '$[1]' AS target
      FROM (SELECT (${id.sql}) AS id, (${source.sql}) AS source) subject
      JOIN json_each(?) pair ON ${languageSql("(pair.value ->> '$[0]')")} = ${languageSql("subject.source")}
      JOIN account_preferences preference ON lower(preference.reading_locale) = lower(pair.value ->> '$[1]')
      WHERE preference.account_id IN (SELECT account_id FROM (${readers.sql}))) wanted${issue === undefined ? "" : `
    WHERE NOT EXISTS (SELECT 1 FROM document_translations done WHERE done.subject_kind = '${kind}' AND done.subject_id = wanted.subject_id
        AND done.target_locale = wanted.target)
      AND NOT EXISTS (SELECT 1 FROM effect_outbox live WHERE ${attemptsOf("live", kind, "wanted.subject_id", "wanted.target")}
        AND +live.state IN ('pending', 'claimed'))`}`,
    params: [...issue === undefined ? [] : [issue], now, now + translationWorkLifetime, ...id.params ?? [], ...source.params ?? [], JSON.stringify(pairs), ...readers.params ?? []] };
}

// The key carries no attempt suffix: one version is sent at most once per target, however many events name it.
export const documentIntents = (kind: Exclude<DocumentKind, "terms">, id: CommandStatement, source: CommandStatement,
  readers: CommandStatement, pairs: readonly LanguagePair[], now: number) => intents(kind, id, source, readers, pairs, now);

// Terms outlive the quote or change that first needed them, so a failed attempt must not be the last. Each issued
// version, named by `issue`, may start one more while none is stored or under way.
export const termsIntents = (id: CommandStatement, source: CommandStatement, readers: CommandStatement,
  pairs: readonly LanguagePair[], now: number, issue: string) => intents("terms", id, source, readers, pairs, now, issue);

const field = (name: string) => `machine_text.content ->> '$.${name}'`;
const items = `'items', (SELECT json_group_array(json_object('lineNo', line_no, 'label', label)) FROM (
  SELECT CAST(substr(line.key, 6) AS INTEGER) AS line_no, line.value AS label
  FROM json_each(machine_text.content) line WHERE line.key GLOB 'item:*' ORDER BY line_no))`;
const fields: Record<DocumentKind, string> = {
  request: `'text', ${field("text")}`,
  quote: `'scope', ${field("scope")}, 'exclusions', ${field("exclusions")}, ${items}`,
  change: `'text', ${field("text")}, 'timing', ${field("timing")}, 'affectedItems', ${field("affectedItems")}, ${items}`,
  terms: `'text', ${field("text")}, 'consent', ${field("consent")}`,
};

const readerLocale = (account: string) =>
  `(SELECT reader_language.reading_locale FROM account_preferences reader_language WHERE reader_language.account_id = ${account})`;

// JSON for the contract's `translation` field, or SQL NULL when nothing was requested in the reader's language.
// `id` and `account` must be table-qualified, or they resolve to this fragment's own columns. Needs the `clock` CTE.
export function documentTranslation(kind: DocumentKind, id: string, account: string): string {
  const locale = readerLocale(account);
  return `json(coalesce((SELECT json_object('status', 'ready', 'language', machine_text.target_locale, ${fields[kind]})
      FROM document_translations machine_text WHERE machine_text.subject_kind = '${kind}' AND machine_text.subject_id = ${id}
        AND machine_text.target_locale = ${locale} COLLATE NOCASE),
    (SELECT json_object('status', CASE WHEN machine_work.state IN ('pending', 'claimed') AND machine_work.expires_at > ${at}
        THEN 'pending' ELSE 'unavailable' END)
      FROM effect_outbox machine_work WHERE ${kind === "terms"
    ? `${attemptsOf("machine_work", kind, id, locale)} ORDER BY machine_work.rowid DESC LIMIT 1`
    : `machine_work.dedupe_key = ${workKey(kind, id, locale)}`})))`;
}

// One text of a stored translation as a `reading`, or SQL NULL. `kind`, `id` and `name` are scalar expressions, with the same
// qualification rule. It never says 'pending': work on a version stops when that version is approved.
export const storedReading = (kind: string, id: string, name: string, account: string) => `(SELECT json_object('status', 'ready',
    'language', stored.target_locale, 'text', stored.text) FROM (
    SELECT machine_text.target_locale, machine_text.content ->> ('$."' || ${name} || '"') AS text
    FROM document_translations machine_text WHERE machine_text.subject_kind = ${kind} AND machine_text.subject_id = ${id}
      AND machine_text.target_locale = ${readerLocale(account)} COLLATE NOCASE) stored WHERE stored.text IS NOT NULL)`;
