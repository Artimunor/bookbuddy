import { decodeHtml, unsupportedMessageControls } from "./translate";

export interface KnownParts {
  people: readonly string[];
  /** Business names and the place alias. */
  names: readonly string[];
  address: string | null;
}

interface Word { start: number; end: number; raw: string; key: string }
interface Term {
  keys: readonly string[];
  exact?: string;
  /** Street types, particles and number signs may stand between the keys. */
  loose?: boolean;
  /** Counts only beside a street type, because the words alone may be ordinary. */
  typed?: boolean;
}
export interface KnownTerms {
  readonly phrases: ReadonlyMap<string, readonly Term[]>;
  readonly people: ReadonlySet<string>;
  /** Empty unless the language changes the endings of names. */
  readonly stems: ReadonlySet<string>;
}

// Letters that Unicode does not decompose into a base letter and a mark.
const letters: Record<string, string> = { ł: "l", ø: "o", đ: "d", ð: "d", ß: "ss", æ: "ae", œ: "oe", ı: "i", þ: "th", ħ: "h", ŧ: "t", ŋ: "n",
  ə: "e", ƒ: "f", ĸ: "k", ɨ: "i", ƀ: "b" };
// Both sides lose the same detail, so "Müller", "Mueller" and "Muller" compare equal, as do "Straße" and "Str.".
const fold = (raw: string) => raw.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[łøđðßæœıþħŧŋəƒĸɨƀ]/gu, (letter) => letters[letter]!)
  .replace(/([aou])e/g, "$1").replaceAll("aa", "a").replace(/strasse$/, "str");
const wordsIn = (text: string): Word[] => [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)]
  .map(({ index, 0: raw }) => ({ start: index, end: index + raw.length, raw, key: fold(raw) }));
const foldedSet = (words: string) => new Set(words.split(" ").map(fold));

// Name particles are also everyday words; protecting them alone would leave most sentences untranslated.
const particles = foldedSet("de da do dos das del di du la las le los el e y i van von der den ter bin al and the of my mi");
const streetTypes = foldedSet(`calle c cl carrer avenida avda av avd avinguda plaza pza pl plaça paseo pso ronda rda camino cmno carretera ctra travesia
  rua r praça largo travessa alameda estrada street st road rd lane ln avenue ave square sq court ct drive dr close way place ulica ul aleja al plac
  str platz weg gasse allee ring rue via viale piazza`.replace(/\s+/g, " "));
const numberSigns = foldedSet("n no nº nr num numero nro number");
const inflecting = new Set(["pl", "cs", "sk", "sl", "hr", "sr", "bg", "mk", "ru", "uk", "lt", "lv", "et", "fi", "hu", "el"]);

/** `source` is the primary language of the text the terms are looked for in. */
export function knownTerms({ people, names, address }: KnownParts, source = ""): KnownTerms {
  const phrases = new Map<string, Term[]>(), persons = new Set<string>(), stems = new Set<string>();
  const add = (keys: readonly string[], options: Omit<Term, "keys"> = {}) => {
    const first = keys[0];
    if (first === undefined) return;
    const list = phrases.get(first);
    if (list) list.push({ keys, ...options }); else phrases.set(first, [{ keys, ...options }]);
  };
  for (const name of people) {
    const words = wordsIn(name);
    if (words.length > 1) add(words.map(({ key }) => key));
    for (const { raw, key } of words) {
      if (raw.length > 1 && /\p{L}/u.test(raw) && !particles.has(key)) {
        persons.add(key);
        if (inflecting.has(source)) stems.add(key.length > 3 ? key.replace(/[aeiouy]$/, "") : key);
      } else if (words.length === 1) add([key], { exact: raw });
    }
  }
  // A place is often called just "Casa", so a one-word name counts only as it was written.
  for (const name of names) {
    const words = wordsIn(name);
    add(words.map(({ key }) => key), words.length === 1 ? { exact: words[0]!.raw } : {});
  }
  const words = wordsIn(address ?? "");
  for (let index = 0; index < words.length;) {
    if (/\p{N}/u.test(words[index]!.raw)) { index++; continue; }
    const before = words[index - 1]?.key;
    const core: string[] = [];
    do {
      const { key } = words[index++]!;
      if (!streetTypes.has(key) && !particles.has(key) && !numberSigns.has(key)) core.push(key);
    } while (index < words.length && !/\p{N}/u.test(words[index]!.raw) && !/[,;]/.test(address!.slice(words[index - 1]!.end, words[index]!.start)));
    if (!core.length) continue;
    const after = words[index] && /\p{N}/u.test(words[index]!.raw) ? words[index]!.key : undefined;
    // People often keep only the last word of a street named after someone.
    for (const street of core.length > 1 ? [core, core.slice(-1)] : [core]) {
      for (const door of [after, before]) {
        if (door === undefined) continue;
        add([...street, door], { loose: true });
        add([door, ...street], { loose: true });
      }
      add(street, { loose: true, typed: street.length === 1 });
    }
  }
  for (const list of phrases.values()) list.sort((a, b) => b.keys.length - a.keys.length);
  return { phrases, people: persons, stems };
}

const mask = "\ue000";
// Whatever short run stands between two groups of digits, they are treated as one number.
const gap = String.raw`[^\p{L}\p{N}\p{Sc}%‰${mask}]{1,4}`;
const number = String.raw`(?:\d{1,3}(?:[.,'’ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d+)?)`;
const range = String.raw`${number}(?:\s?[-–x×]\s?${number}){0,2}`;
const sign = String.raw`(?:[<>≤≥≈~±]\s?|[+\-−])?`;
const start = String.raw`(?<![\p{L}\p{N}])(?<!\p{N}${gap})`;
const end = String.raw`(?![\p{L}\p{N}])`;
const endOfDigits = String.raw`(?![\p{L}\p{N}]|${gap}\p{N})`;
const currency = String.raw`(?:\p{Sc}|EUR|USD|GBP|CHF|BRL|PLN|zł)`;
const unit = String.raw`(?:[%‰]|(?:mm|cm|dm|km|m)[²³23]?|ml|cl|l|L|mg|g|kg|t|m?W|kWh?|k?V|m?A|Ah|Hz|bar|k?Pa|°[CF]?|[ºª]|h|min|s)`;
const day = String.raw`(?:0?[1-9]|[12]\d|3[01])`;
const year = String.raw`(?:19|20)\d{2}`;
const date = String.raw`(?:${day}/${day}(?:/(?:\d{4}|\d{2}))?|${day}[.-]${day}[.-]${year}|${year}[/-]${day}[/-]${day})`;
// The model needs these to phrase a sentence, so it sees them, up to a number of digits no phone or account number has.
const measures = ([
  [String.raw`(?<![\p{L}\p{N}])${sign}${currency}\s?${range}${endOfDigits}`, 8],
  [String.raw`${start}${sign}${range}(?:\s?${currency}${end}|(?=\s?(?:euros?|cents?|c[eéê]ntimos?)${end}))`, 8],
  [String.raw`${start}${sign}${range}\s?${unit}${end}`, 5],
  [String.raw`${start}${date}${endOfDigits}`, 8],
] as const).map(([pattern, most]) => ({ pattern: new RegExp(pattern, "gu"), most }));

// A Spanish DNI or NIE ends in a letter that can read as a unit. A lone lowercase vowel, w, y or z is a word instead,
// and the digits before it are hidden anyway.
const idDigits = String.raw`(?:\p{Nd}(?:${gap})?){6,7}\p{Nd}`;
const idLetter = String.raw`(?:(?:${gap})?[A-Z]|[a-z]|${gap}[b-df-hj-np-tvx])${end}`;
const identities = [
  String.raw`(?<![\p{L}\p{N}])[xyzXYZ](?:${gap})?${idDigits}(?:${gap})?[A-Za-z]${end}`,
  String.raw`${start}(?!${date}(?![\p{L}\p{N}]))${idDigits}${idLetter}`,
  String.raw`(?<![\p{L}\p{N}])[A-Z](?:${gap})?${idDigits}(?:${idLetter}|${endOfDigits})`,
].map((pattern) => new RegExp(pattern, "gu"));

const contacts = [
  /(?<![^\s<>()"'`,;:])[^\s<>()"'`,;:@]{1,64}\s?@\s?[\p{L}\p{N}._-]*[\p{L}\p{N}]/gu,
  /@[\p{L}\p{N}._-]*[\p{L}\p{N}]/gu,
  /(?:(?<![a-z\d])[a-z][a-z\d+.-]{1,15}:\/\/|(?<![\p{L}\p{N}])www\.)[^\s<>"]*[\p{L}\p{N}/#=]/giu,
  /(?<![\p{L}\p{N}.-])(?:[\p{L}\p{N}-]{1,63}\.){1,4}(?:com|net|org|info|biz|eu|es|pt|uk|ie|fr|de|it|pl|br|io|co|me|app|link|ly)(?![\p{L}\p{N}])(?:\/[^\s<>"]*)?/giu,
  /(?<![\p{L}\p{N}])BB-[A-Z0-9]+/gu,
];
const areas = /(?<![\p{L}\p{N}])[cdkm]?m[²³]/gu;
const chains = /[\p{L}\p{M}\p{N}]+(?:[-_/][\p{L}\p{M}\p{N}]+)*/gu;
const digitRuns = new RegExp(String.raw`(?:(?<![\p{L}\p{N}])[+\-−]|[<>≤≥≈~±]\s?)?\p{N}+(?:(?:${gap}|\s?x\s?)\p{N}+)*`, "gu");
const bareSymbols = /[\p{Sc}%‰]/gu;
const digits = (text: string) => text.match(/\p{N}/gu)?.length ?? 0;

interface Part { start: number; end: number; opaque: boolean }

/** The index after the last word of a known name or address that starts at `index`, or `index` itself. */
function knownEnd(open: string, words: readonly Word[], index: number, { phrases, people, stems }: KnownTerms): number {
  const { key, raw } = words[index]!;
  const joined = (at: number) => at > 0 && at < words.length && words[at]!.start - words[at - 1]!.end <= 4
    && !open.slice(words[at - 1]!.end, words[at]!.start).includes(mask);
  for (const { keys, exact, loose, typed } of phrases.get(key) ?? []) {
    if (exact !== undefined && exact !== raw) continue;
    let at = index;
    const complete = keys.every((wanted, offset) => {
      if (offset === 0) return true;
      at++;
      while (loose && joined(at) && words[at]!.key !== wanted
        && (streetTypes.has(words[at]!.key) || particles.has(words[at]!.key) || numberSigns.has(words[at]!.key))) at++;
      return joined(at) && words[at]!.key === wanted;
    });
    if (!complete) continue;
    if (typed) {
      let previous = index - 1;
      while (previous >= 0 && joined(previous + 1) && particles.has(words[previous]!.key)) previous--;
      const beside = (joined(previous + 1) && streetTypes.has(words[previous]!.key)) || (joined(at + 1) && streetTypes.has(words[at + 1]!.key));
      if (!beside) continue;
    }
    return at + 1;
  }
  const inflected = people.has(key) || (key.endsWith("s") && people.has(key.slice(0, -1)))
    || [1, 2, 3].some((ending) => key.length - ending >= 3 && stems.has(key.slice(0, -ending)));
  return inflected ? index + 1 : index;
}

// Anything not recognized as a measure is hidden, so a wrong guess costs phrasing and never privacy.
function protectedParts(text: string, terms: KnownTerms): { parts: Part[]; open: string } {
  const parts: Part[] = [];
  let open = text;
  const take = (from: number, to: number, opaque: boolean) => {
    parts.push({ start: from, end: to, opaque });
    open = open.slice(0, from) + mask.repeat(to - from) + open.slice(to);
  };
  const scan = (pattern: RegExp, classify: (found: string) => boolean | null) => {
    for (const { index, 0: found } of open.matchAll(pattern)) {
      const opaque = classify(found);
      if (opaque !== null) take(index, index + found.length, opaque);
    }
  };
  for (const pattern of contacts) scan(pattern, () => true);
  const words = wordsIn(open);
  for (let index = 0; index < words.length;) {
    const next = knownEnd(open, words, index, terms);
    if (next > index) take(words[index]!.start, words[next - 1]!.end, true);
    index = Math.max(next, index + 1);
  }
  for (const pattern of identities) scan(pattern, () => true);
  for (const { pattern, most } of measures) scan(pattern, (found) => digits(found) <= most ? false : null);
  scan(areas, () => false);
  scan(chains, (found) => /\p{L}/u.test(found) && /\p{N}/u.test(found) ? true : null);
  scan(digitRuns, (found) => digits(found) > 2);
  scan(bareSymbols, () => false);
  return { parts: parts.sort((a, b) => a.start - b.start), open };
}

const labels = foldedSet("clave claves codigo codigos code codes codice kod kodem kodu kody");
const strongLabels = foldedSet("contraseña contraseñas password passwords passcode passphrase pin pincode passwort kennwort senha hasło hasła passe");
// A code of one of these kinds is not a secret: postal, building, colour, product and fault codes.
const ordinaryKinds = foldedSet(`postal postales pocztowy pocztowe post zip area barras bar kreskowy qr color colores colour farb koloru
  producto product products produkt produktu artikel articulo item pedido order referencia reference serie part parts modelo model
  tecnico technical edificacion construccion building bau budowlany budowlane fire electrical electric plumbing safety hinge dowel
  fiscal civil penal pais country source error errores averia fallo fault fehler bledu usterki dress conduct conducta descuento discount`.replace(/\s+/g, " "));
const accessWords = foldedSet(`puerta portal garaje alarma wifi entrada acceso verja caja porton trastero casa vivienda piso gate door garage alarm entry
  access safe lockbox box keypad house tür tor haustür garagen alarmanlage drzwi bramy alarmu domofonu furtki garażu wejścia`.replace(/\s+/g, " "));
const verbsOfBeing = foldedSet("es is ist jest será son are lautet");
const conjunctions = foldedSet("y e o u and or und oder i oraz lub");
const callsForValue = foldedSet("usa use usar utiliza utilizar introduce introducir marca marcar pulsa teclea enter type con mit benutze eingeben podaj wpisz");
// Words that start a description, not a value.
const descriptions = foldedSet(`una un la el los las lo le al del de da do que qué para por en muy no sin con y e o esta este esto esa ese eso
  cual the a an that this it what to not very for of in on with and or eine ein einer der die das den dem nicht sehr für von und mit
  nie bardzo w z na do od to dla i jak`.replace(/\s+/g, " "));
const assignment = /[:=→⇒#*]|->|\s[-–—]\s|\s["“„«'‘]/u;
const valueLike = (raw: string) => digits(raw) > 1 || (/\p{L}/u.test(raw) && /\p{N}/u.test(raw)) || /\p{Ll}\p{Lu}/u.test(raw) || /^\p{Lu}{4,}$/u.test(raw);

/** Whether prose hands over a code or password, even one made only of letters, rather than mentioning one. */
export function assignsSecret(text: string): boolean {
  const plain = text.normalize("NFKC").replace(/\p{Cf}/gu, "");
  const words = wordsIn(plain);
  const between = (at: number) => plain.slice(words[at - 1]?.end ?? 0, words[at]?.start);
  const endsClause = (at: number) => at >= words.length || /[.!?;,)\n]/.test(between(at));
  const startsClause = (at: number) => {
    let first = at;
    while (first > 0 && !endsClause(first) && descriptions.has(words[first - 1]!.key)) first--;
    return first === 0 || endsClause(first) || /:/.test(between(first));
  };
  const calledFor = (at: number) => {
    for (let before = at - 1; before >= 0; before--) {
      if (callsForValue.has(words[before]!.key)) return true;
      if (!descriptions.has(words[before]!.key)) return false;
    }
    return false;
  };
  // One or two words up to the end of the clause read as a value; more read as a description.
  const bareValue = (at: number) => at < words.length && !descriptions.has(words[at]!.key) && (endsClause(at + 1) || endsClause(at + 2));
  return words.some(({ key }, index) => {
    const strong = strongLabels.has(key);
    const compound = /^(.+)code$/.exec(key)?.[1];
    if (!strong && !labels.has(key) && (!compound || ordinaryKinds.has(compound))) return false;
    if (index > 0 && !endsClause(index) && ordinaryKinds.has(words[index - 1]!.key)) return false;
    let kind = index + 1;
    while (!endsClause(kind) && descriptions.has(words[kind]!.key)) kind++;
    if (!endsClause(kind) && ordinaryKinds.has(words[kind]!.key)) return false;

    let guarded = strong || accessWords.has(compound ?? "") || (index > 0 && accessWords.has(words[index - 1]!.key));
    for (let at = index + 1; at <= index + 6; at++) {
      const separator = between(at);
      if (assignment.test(separator)) return at < words.length || /[:=→⇒#*>]\s*\S/u.test(separator);
      if (at >= words.length || /[.!?;,()]/.test(separator)) break;
      const word = words[at]!;
      if (verbsOfBeing.has(word.key) || word.raw === "é" || (word.key === "to" && /^(?:kod|has[lł])/.test(key))) {
        const value = words[at + 1];
        if (value && !endsClause(at + 1) && (guarded || valueLike(value.raw) || bareValue(at + 1))) return true;
        break;
      }
      if (valueLike(word.raw)) return true;
      if (conjunctions.has(word.key)) break;
      guarded ||= accessWords.has(word.key);
    }
    const next = index + 1;
    if (next < words.length && !/[.!?;,()]/.test(between(next)) && bareValue(next)
      && (strong || startsClause(index) || calledFor(index))) return true;
    // "lunaNueva es la clave"
    let being = index - 1;
    while (being > 0 && descriptions.has(words[being]!.key)) being--;
    const value = words[being - 1];
    return Boolean(value && verbsOfBeing.has(words[being]!.key)
      && (valueLike(value.raw) || (!descriptions.has(value.key) && startsClause(being - 1))));
  });
}

interface Token { sent: string; value: string; mark: string | null }
interface Line { lead: string; html: string; tokens: readonly Token[]; trail: string }
/** A string is a line with nothing to translate. */
export interface ProtectedField { original: string; lines: readonly (Line | string)[]; html: readonly string[] }

// What stands before a number can change it: a sign, a decimal or grouping mark, or bare punctuation that joins it to
// the number before. Null for a value that is not numeric.
function markBefore(before: string, value: string, previous: string | undefined): string | null {
  if (digits(value) === 0) return null;
  const text = before.replace(/[\p{Pd}−]/gu, "-");
  if (previous !== undefined && digits(previous) > 0 && !/\p{L}/u.test(text)) return text.replace(/\s/gu, "");
  return /[-+±<>≤≥~≈]\s?$|[.,'’·٫٬]$/u.exec(text)?.[0].trim() ?? "";
}

const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Null when there is nothing to translate or the text cannot be sent faithfully. */
export function protectField(text: string, terms: KnownTerms): ProtectedField | null {
  // Invisible format characters could split a name or number so that it no longer matches; private-use ones could pose as the mask.
  const source = text.normalize("NFC").replace(/[\p{Cf}\p{Co}]/gu, "").split(/\r\n?|[\n\u2028\u2029]/);
  const original = source.join("\n");
  if (unsupportedMessageControls.test(original)) return null;
  // The whole text at once: an address or phone number can continue on the next line.
  const { parts, open } = protectedParts(original, terms);
  const html: string[] = [];
  let offset = 0;
  const lines = source.map((line): Line | string => {
    const lineStart = offset;
    offset += line.length + 1;
    if (!/\p{L}/u.test(open.slice(lineStart, lineStart + line.length))) return line;
    const lead = line.slice(0, line.length - line.trimStart().length), trail = line.slice(line.trimEnd().length);
    const bodyEnd = lineStart + line.length - trail.length;
    const tokens: Token[] = [];
    let markup = "", from = lineStart + lead.length;
    for (const part of parts) {
      const partStart = Math.max(part.start, from), partEnd = Math.min(part.end, bodyEnd);
      if (partStart >= partEnd) continue;
      const value = original.slice(partStart, partEnd), before = original.slice(from, partStart);
      // A number cut by a line break is no longer the measure it was taken for.
      const sent = part.opaque || part.end - part.start > value.length ? `{${tokens.length + 1}}` : value;
      markup += `${escapeHtml(before)}<span translate="no">${escapeHtml(sent)}</span>`;
      tokens.push({ sent, value, mark: markBefore(before, value, tokens.at(-1)?.value) });
      from = partEnd;
    }
    markup += escapeHtml(original.slice(from, bodyEnd));
    html.push(markup);
    return { lead, html: markup, tokens, trail };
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
    if (raw.includes("<")) return null;
    const plain = decodeHtml(raw).replace(/\p{Cf}/gu, "");
    text += plain;
    outside += plain;
    return plain;
  };
  for (const match of translated.matchAll(span)) {
    const token = tokens[index];
    if (!token || squash(decodeHtml(match[1]!)) !== squash(token.sent)) return null;
    const before = pass(translated.slice(from, match.index));
    if (before === null || markBefore(before, token.value, tokens[index - 1]?.value) !== token.mark) return null;
    text += token.value;
    from = match.index + match[0].length;
    index++;
  }
  if (index !== tokens.length || pass(translated.slice(from)) === null) return null;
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
