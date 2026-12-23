import type { CommandStatement } from "../../db/commit";
import { languageSql, translationPairs } from "../../providers/translate";
import type { LanguagePair, TranslationBindings } from "../../providers/translate";
import { at } from "../access/policy";
import { translationWorkLifetime } from "../chat/translation";

export type DocumentKind = "request" | "quote" | "change" | "terms";
export const documentTranslationEffectKind = "document_translation";

export const documentPairs = (env: Pick<TranslationBindings, "DOCUMENT_TRANSLATION_PAIRS">): LanguagePair[] =>
  translationPairs(env.DOCUMENT_TRANSLATION_PAIRS);

const workKey = (kind: DocumentKind, id: string, locale: string) => `'document-translation:${kind}:' || ${id} || ':' || lower(${locale})`;

// `id` and `source` are scalar expressions; `readers` selects account_id. A pair never joins two forms of one
// language, so matching its source by primary language also excludes readers of the original's own language.
// The key carries no attempt suffix: one version is sent at most once per target, however many events name it.
export function documentIntents(kind: DocumentKind, id: CommandStatement, source: CommandStatement, readers: CommandStatement,
  pairs: readonly LanguagePair[], now: number): CommandStatement {
  return { sql: `SELECT lower(hex(randomblob(16))) AS id, '${documentTranslationEffectKind}' AS kind,
      ${workKey(kind, "wanted.subject_id", "wanted.target")} AS dedupe_key,
      json_array('${kind}', wanted.subject_id, wanted.target) AS resource_ref, ? AS due_at, ? AS expires_at
    FROM (SELECT DISTINCT subject.id AS subject_id, pair.value ->> '$[1]' AS target
      FROM (SELECT (${id.sql}) AS id, (${source.sql}) AS source) subject
      JOIN json_each(?) pair ON ${languageSql("(pair.value ->> '$[0]')")} = ${languageSql("subject.source")}
      JOIN account_preferences preference ON lower(preference.reading_locale) = lower(pair.value ->> '$[1]')
      WHERE preference.account_id IN (SELECT account_id FROM (${readers.sql}))) wanted`,
    params: [now, now + translationWorkLifetime, ...id.params ?? [], ...source.params ?? [], JSON.stringify(pairs), ...readers.params ?? []] };
}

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

// JSON for the contract's `translation` field, or SQL NULL when nothing was requested in the reader's language.
// `id` and `account` must be table-qualified, or they resolve to this fragment's own columns. Needs the `clock` CTE.
export function documentTranslation(kind: DocumentKind, id: string, account: string): string {
  const locale = `(SELECT reader_language.reading_locale FROM account_preferences reader_language WHERE reader_language.account_id = ${account})`;
  return `json(coalesce((SELECT json_object('status', 'ready', 'language', machine_text.target_locale, ${fields[kind]})
      FROM document_translations machine_text WHERE machine_text.subject_kind = '${kind}' AND machine_text.subject_id = ${id}
        AND machine_text.target_locale = ${locale} COLLATE NOCASE),
    (SELECT json_object('status', CASE WHEN machine_work.state IN ('pending', 'claimed') AND machine_work.expires_at > ${at}
        THEN 'pending' ELSE 'unavailable' END)
      FROM effect_outbox machine_work WHERE machine_work.dedupe_key = ${workKey(kind, id, locale)})))`;
}
