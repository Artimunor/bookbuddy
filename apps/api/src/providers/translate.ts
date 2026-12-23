import { looksLikeAccessCode } from "@plannearby/domain";
import { forgetGoogleToken, googleAccessToken, parseServiceAccount } from "./google-token";

export interface TranslationBindings {
  /** JSON array of [source locale, target locale]; absent means originals only. */
  CHAT_TRANSLATION_PAIRS?: string;
  /** Same format, for requests, quotes, changes and terms. Separate because their text needs its own processor approval. */
  DOCUMENT_TRANSLATION_PAIRS?: string;
  GOOGLE_TRANSLATION_PROJECT?: string;
  /** A service account's JSON key. */
  GOOGLE_TRANSLATION_CREDENTIAL?: string;
}

export type LanguagePair = readonly [source: string, target: string];
export type TranslationFetch = typeof fetch;
export const translationProvider = "google";
export const translationModel = "nmt";
export const language = (locale: string) => locale.split("-", 1)[0]!.toLowerCase();
export const languageSql = (value: string) => `lower(substr(${value}, 1, instr(${value} || '-', '-') - 1))`;

export const enabledTranslationPairs = (config: TranslationBindings): LanguagePair[] => translationPairs(config.CHAT_TRANSLATION_PAIRS);

export function translationPairs(value: string | undefined): LanguagePair[] {
  if (!value) return [];
  try {
    const input: unknown = JSON.parse(value);
    if (!Array.isArray(input) || input.length > 32) return [];
    const pairs = new Map<string, LanguagePair>();
    for (const pair of input) {
      if (!Array.isArray(pair) || pair.length !== 2 || pair.some((tag) => typeof tag !== "string" || tag.length > 255)) return [];
      const source = Intl.getCanonicalLocales(pair[0])[0], target = Intl.getCanonicalLocales(pair[1])[0];
      if (!source || !target) return [];
      if (language(source) !== language(target)) pairs.set(`${source}:${target}`, [source, target]);
    }
    return [...pairs.values()];
  } catch {
    return [];
  }
}

// Letters that Unicode does not decompose into a base letter and a mark.
const letters: Record<string, string> = { ł: "l", ø: "o", đ: "d", ð: "d", ß: "ss", æ: "ae", œ: "oe", ı: "i", þ: "th", ħ: "h", ŧ: "t", ŋ: "n",
  ə: "e", ƒ: "f", ĸ: "k", ɨ: "i", ƀ: "b" };
const expansions: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ø: "oe", å: "aa" };
const plainLetters = (word: string) => word.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[łøđðßæœıþħŧŋəƒĸɨƀ]/gu, (letter) => letters[letter]!)
  .replace(/strasse$/, "str");
/**
 * The spellings a word is compared by: "Müller" gives "muller" and "mueller", and two words match when they share one.
 * A plain "oe" or "ue" is never shortened, or the name Noé would match "no".
 */
export function foldings(raw: string): readonly [string, ...string[]] {
  const word = raw.toLowerCase().normalize("NFC");
  const stripped = plainLetters(word), expanded = plainLetters(word.replace(/[äöüøå]/gu, (letter) => expansions[letter]!));
  return stripped === expanded ? [stripped] : [stripped, expanded];
}

// Pair opt-in also requires processor/content-policy approval. This filter
// screens known hazards, not arbitrary prose: it cannot prove text is safe.
const restricted = /(?:https?:|www\.|[@\p{N}\p{Cf}]|\b(?:iban|swift|bank|billing|payment|pay|transfer|card|passport|email|phone|address|telefone|morada|correo|direcci[oó]n|tel[eé]fono|pago|pagar|pagamento|seguridad|seguran[cç]a|safety|emergency|emergencia|ppe|hazard|danger|riesgo|perigo|risco|electric|eletric|gas|asbestos|amianto|password|access|gate|keypad|pin|alarm)\b)/iu;
export const unsupportedMessageControls = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u;
export function translationText(original: string, names: readonly string[] = []): string | null {
  let text = original.normalize("NFKC");
  if (looksLikeAccessCode(text) || restricted.test(text) || unsupportedMessageControls.test(text)) return null;
  if (names.length) {
    const words = new Set(names.flatMap((name) => name.normalize("NFKC").match(/[\p{L}\p{M}]+/gu) ?? []).flatMap(foldings));
    text = text.replace(/[\p{L}\p{M}]+/gu, (word) => foldings(word).some((key) => words.has(key)) ? "…" : word);
  }
  return /\p{L}/u.test(text) ? text.trim() : null;
}

// Google asks for at most 30,000 code points per request. The JSON bound accounts for escaping.
export const translationMaxCharacters = 30_000;
export const translationMaxBytes = 90_000;
export const translationMaxTexts = 128;
const encoder = new TextEncoder();
export const translationTextBytes = (text: string) => encoder.encode(JSON.stringify(text)).byteLength + 1;

// "uncharged" and "throttled" translated nothing. "unknown" may have been billed, so it is never repeated.
export type TranslationOutcome = { state: "ready"; texts: string[] } | { state: "uncharged" | "throttled" | "unknown" };
export interface TranslationProvider {
  /** `ready` promises one string per text, in order; callers check the content. */
  translate(pair: LanguagePair, texts: readonly string[], signal: AbortSignal, format?: "text" | "html"): Promise<TranslationOutcome>;
}

/** Null when the credential or project is missing or malformed. */
export function createGoogleTranslation(config: TranslationBindings, fetcher: TranslationFetch = fetch): TranslationProvider | null {
  const credential = config.GOOGLE_TRANSLATION_CREDENTIAL?.trim();
  if (!credential) return null;
  const project = config.GOOGLE_TRANSLATION_PROJECT;
  if (!project || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(project)) return null;
  const account = parseServiceAccount(credential);
  if (!account) return null;
  // The privacy page promises the EU, so no other endpoint may be added.
  const endpoint = `https://translate-eu.googleapis.com/v3/projects/${project}/locations/eu:translateText`;
  // Parallel calls share one exchange, and a failed one is not repeated within the invocation.
  let token: Promise<string | null> | undefined;
  return { async translate([source, target], texts, signal, format = "text") {
    const bearer = await (token ??= googleAccessToken(account, fetcher, signal));
    if (signal.aborted || !bearer) return { state: "uncharged" };
    const body = { contents: texts, sourceLanguageCode: source, targetLanguageCode: target, mimeType: `text/${format === "text" ? "plain" : "html"}` };
    try {
      const response = await fetcher(endpoint, {
        // workerd rejects redirect: "error"; manual also keeps the credential from another host.
        method: "POST", redirect: "manual", signal,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` },
        body: JSON.stringify(body),
      });
      // Only these rejections are known not to have translated any characters.
      // Treat server/transport/shape errors as unknown.
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status === 401) forgetGoogleToken(bearer);
        return { state: response.status === 401 || response.status === 403 ? "uncharged" : response.status === 429 ? "throttled" : "unknown" };
      }
      const results = (await response.json() as { translations?: unknown } | null)?.translations;
      if (!Array.isArray(results) || results.length !== texts.length) return { state: "unknown" };
      const translated = results.map((result: { translatedText?: unknown } | null) => result?.translatedText);
      if (!translated.every((text): text is string => typeof text === "string")) return { state: "unknown" };
      return { state: "ready", texts: translated };
    } catch {
      return { state: "unknown" };
    }
  } };
}

/** Decodes one layer of the entities Google writes. */
export function decodeHtml(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi, (entity, content: string) => {
    const path = content.toLowerCase();
    if (path[0] !== "#") return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" } as Record<string, string>)[path] ?? entity;
    const code = path[1] === "x" ? Number.parseInt(path.slice(2), 16) : Number(path.slice(1));
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : entity;
  });
}
