import { decodeHtml, unsupportedMessageControls } from "./translate";

export interface KnownParts {
  people: readonly string[];
  /** Business names and the place alias. */
  names: readonly string[];
  address: string | null;
}

interface Word { start: number; end: number; raw: string; key: string }
interface Term { keys: readonly string[]; exact?: string }
export type KnownTerms = ReadonlyMap<string, readonly Term[]>;

const wordsIn = (text: string): Word[] => [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)]
  .map(({ index, 0: raw }) => ({ start: index, end: index + raw.length, raw,
    key: raw.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase() }));
// Name particles are also everyday words; protecting them alone would leave most sentences untranslated.
const particles = new Set(["de", "da", "do", "dos", "das", "del", "di", "du", "la", "las", "le", "los", "el", "e", "y", "i",
  "van", "von", "der", "den", "ter", "bin", "al", "and"]);

export function knownTerms({ people, names, address }: KnownParts): KnownTerms {
  const terms = new Map<string, Term[]>();
  const add = (words: readonly Word[], exact = false) => {
    const first = words[0];
    if (!first) return;
    const term: Term = { keys: words.map(({ key }) => key), ...(exact ? { exact: first.raw } : {}) };
    const list = terms.get(first.key);
    if (list) list.push(term); else terms.set(first.key, [term]);
  };
  for (const name of people) {
    const words = wordsIn(name);
    if (words.length > 1) add(words);
    for (const word of words) {
      if (word.raw.length > 1 && /\p{L}/u.test(word.raw) && !particles.has(word.key)) add([word]);
      else if (words.length === 1) add(words, true);
    }
  }
  // A place is often called just "Casa", so a one-word name counts only as it was written.
  for (const name of names) {
    const words = wordsIn(name);
    add(words, words.length === 1);
  }
  for (const segment of address?.split(/[,;\n]/) ?? []) {
    const words = wordsIn(segment);
    if (words.length > 1) add(words);
    // People write the street without its number. A lone word here may be the city.
    let street: Word[] = [];
    for (const word of [...words, null]) {
      if (word && !/\p{N}/u.test(word.raw)) { street.push(word); continue; }
      if (street.length > 1 && street.length < words.length) add(street);
      street = [];
    }
  }
  for (const list of terms.values()) list.sort((a, b) => b.keys.length - a.keys.length);
  return terms;
}

const number = String.raw`(?:\d{1,3}(?:[.,'’ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d+)?)`;
const range = String.raw`${number}(?:\s?[-–x×]\s?${number}){0,2}`;
const start = String.raw`(?<![\p{L}\p{N}])(?<!\p{N}[.,:/'’\-–\s])(?:[<>≤≥≈~±]\s?|[+\-−])?`;
const end = String.raw`(?![\p{L}\p{N}])`;
const endOfDigits = String.raw`(?![\p{L}\p{N}]|[.,:/\-–\s]\p{N})`;
const currency = String.raw`(?:\p{Sc}|EUR|USD|GBP|CHF|BRL)`;
const unit = String.raw`(?:[%‰]|(?:mm|cm|dm|km|m)[²³23]?|ml|cl|l|L|mg|g|kg|t|m?W|kWh?|k?V|m?A|Ah|Hz|bar|k?Pa|°[CF]?|[ºª]|h|min|s)`;
const day = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const year = String.raw`(?:19|20)\d{2}`;
// The model needs these to phrase a sentence, so it sees them.
const measures = [
  String.raw`${start}${currency}\s?${range}${endOfDigits}`,
  String.raw`${start}${range}(?:\s?(?:${currency}|${unit})${end}|(?=\s?(?:euros?|cents?|c[eéê]ntimos?)${end}))`,
  String.raw`${start}(?:${day}/${day}(?:/(?:\d{4}|\d{2}))?|${day}[.-]${day}[.-]${year}|${year}[/-]${day}[/-]${day})${endOfDigits}`,
].map((pattern) => new RegExp(pattern, "gu"));
// More digits than any plausible measure: a phone or account number standing before a unit.
const maxMeasureDigits = 8;

const contacts = [
  /(?<![^\s<>()"'`,;:])[^\s<>()"'`,;:@]{1,64}\s?@\s?[\p{L}\p{N}._-]*[\p{L}\p{N}]/gu,
  /@[\p{L}\p{N}._-]*[\p{L}\p{N}]/gu,
  /(?:(?<![a-z\d])[a-z][a-z\d+.-]{1,15}:\/\/|(?<![\p{L}\p{N}])www\.)[^\s<>"]*[\p{L}\p{N}/#=]/giu,
  /(?<![\p{L}\p{N}.-])(?:[\p{L}\p{N}-]{1,63}\.){1,4}(?:com|net|org|info|biz|eu|es|pt|uk|ie|fr|de|it|br|io|co|me|app|link|ly)(?![\p{L}\p{N}])(?:\/[^\s<>"]*)?/giu,
  /(?<![\p{L}\p{N}])BB-[A-Z0-9]+/gu,
];
const symbols = /(?<!\p{L})\p{L}{0,3}[\p{No}\p{Nl}]+/gu;
const chains = /[\p{L}\p{M}\p{N}]+(?:[-_/][\p{L}\p{M}\p{N}]+)*/gu;
const digitRuns = /(?:(?<![\p{L}\p{N}])[+\-−]|[<>≤≥≈~±]\s?)?\p{Nd}+(?:(?:\s{1,3}|[.,:/'’\-–]|\)[ -]?|\s\(|\s[-–/]\s|\s?[x×]\s?)\p{Nd}+)*/gu;
const bareSymbols = /[\p{Sc}%‰]/gu;
const digits = (text: string) => text.match(/\p{Nd}/gu)?.length ?? 0;

interface Part { start: number; end: number; opaque: boolean }

// Anything not recognized as a measure is hidden, so a wrong guess costs phrasing and never privacy.
function protectedParts(line: string, terms: KnownTerms): { parts: Part[]; open: string } {
  const parts: Part[] = [];
  let open = line;
  const take = (from: number, to: number, opaque: boolean) => {
    parts.push({ start: from, end: to, opaque });
    open = open.slice(0, from) + "\ue000".repeat(to - from) + open.slice(to);
  };
  const scan = (pattern: RegExp, classify: (text: string) => boolean | null) => {
    for (const { index, 0: text } of open.matchAll(pattern)) {
      const opaque = classify(text);
      if (opaque !== null) take(index, index + text.length, opaque);
    }
  };
  for (const pattern of contacts) scan(pattern, () => true);
  const words = wordsIn(open);
  for (let index = 0; index < words.length;) {
    const found = terms.get(words[index]!.key)?.find(({ keys, exact }) => exact === undefined
      ? keys.every((key, offset) => {
        const word = words[index + offset];
        return word?.key === key && (offset === 0 || word.start - words[index + offset - 1]!.end <= 3);
      }) : words[index]!.raw === exact);
    if (found) take(words[index]!.start, words[index + found.keys.length - 1]!.end, true);
    index += found?.keys.length ?? 1;
  }
  for (const pattern of measures) scan(pattern, (text) => digits(text) <= maxMeasureDigits ? false : null);
  scan(symbols, () => false);
  scan(chains, (text) => /\p{L}/u.test(text) && /\p{N}/u.test(text) ? true : null);
  scan(digitRuns, (text) => digits(text) > 2);
  scan(bareSymbols, () => false);
  return { parts: parts.sort((a, b) => a.start - b.start), open };
}

interface Token { sent: string; value: string }
interface Line { lead: string; html: string; tokens: readonly Token[]; trail: string }
/** A string is a line with nothing to translate. */
export interface ProtectedField { original: string; lines: readonly (Line | string)[]; html: readonly string[] }

const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Null when there is nothing to translate or the text cannot be sent faithfully. */
export function protectField(text: string, terms: KnownTerms): ProtectedField | null {
  // Invisible format characters could split a name or number so that it no longer matches.
  const source = text.normalize("NFC").replace(/\p{Cf}/gu, "").split(/\r\n?|[\n\u2028\u2029]/);
  const original = source.join("\n");
  if (unsupportedMessageControls.test(original)) return null;
  const html: string[] = [];
  const lines = source.map((line): Line | string => {
    const body = line.trim();
    const { parts, open } = protectedParts(body, terms);
    if (!/\p{L}/u.test(open)) return line;
    const tokens: Token[] = [];
    let markup = "", from = 0;
    for (const part of parts) {
      const value = body.slice(part.start, part.end);
      const sent = part.opaque ? `{${tokens.length + 1}}` : value;
      tokens.push({ sent, value });
      markup += `${escapeHtml(body.slice(from, part.start))}<span translate="no">${escapeHtml(sent)}</span>`;
      from = part.end;
    }
    markup += escapeHtml(body.slice(from));
    html.push(markup);
    const lead = line.length - line.trimStart().length;
    return { lead: line.slice(0, lead), html: markup, tokens, trail: line.slice(lead + body.length) };
  });
  return html.length ? { original, lines, html } : null;
}

const span = /<span\s+translate\s*=\s*["']?no["']?\s*>([^<]*)<\/span\s*>/giu;
const squash = (text: string) => text.replace(/\s+/gu, " ").trim();
const forbidden = /[\p{N}\p{Sc}%‰\n\r\u2028\u2029]/u;

function restoreLine({ lead, tokens, trail }: Line, translated: string): string | null {
  let text = "", outside = "", from = 0, index = 0;
  const pass = (raw: string) => {
    // The sent text was escaped, so a raw bracket can only be markup the provider added or broke.
    if (raw.includes("<")) return false;
    const plain = decodeHtml(raw).replace(/\p{Cf}/gu, "");
    text += plain;
    outside += plain;
    return true;
  };
  for (const match of translated.matchAll(span)) {
    const token = tokens[index++];
    if (!token || squash(decodeHtml(match[1]!)) !== squash(token.sent) || !pass(translated.slice(from, match.index))) return null;
    text += token.value;
    from = match.index + match[0].length;
  }
  if (index !== tokens.length || !pass(translated.slice(from))) return null;
  if (forbidden.test(outside) || unsupportedMessageControls.test(outside) || !/\p{L}/u.test(outside)) return null;
  return lead + text.trim() + trail;
}

/** `translated` answers `field.html` in order. Null rejects the whole field: a partly checked field is never shown. */
export function restoreField(field: ProtectedField, translated: readonly string[]): string | null {
  const lines: string[] = [];
  let index = 0;
  for (const line of field.lines) {
    const restored = typeof line === "string" ? line : restoreLine(line, translated[index++] ?? "");
    if (restored === null) return null;
    lines.push(restored);
  }
  const text = lines.join("\n");
  return text === field.original ? null : text;
}
