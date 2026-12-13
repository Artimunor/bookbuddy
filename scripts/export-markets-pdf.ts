import type { Subprocess } from 'bun';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// No dependencies or network: Bun plus existing local Chromium.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  args: Bun.argv.slice(2),
  strict: true,
  allowPositionals: false,
  options: {
    source: { type: 'string', default: 'research/markets' },
    out: { type: 'string', default: 'exports/plannearby-markets-europe.pdf' },
    title: { type: 'string', default: 'Plan Nearby — Pan-European Market Research' },
  },
});

const marketsDir = resolve(root, values.source);
const europeDir = join(marketsDir, 'europe');
const outputPdf = resolve(root, values.out);
const bookTitle = values.title;
const home = homedir();
const temp = await mkdtemp(join(tmpdir(), 'plannearby-markets-'));
const running = new Set<Subprocess<'ignore', 'pipe', 'pipe'>>();
const sources = new Map<string, string>();

const escapeHtml = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

type RegionScores = {
  F_property_demand: number;
  L_language_mismatch: number;
  R_renovation_base: number;
  C_crew_coordination: number;
  X_adjacent_demand: number;
  E_delivery_practicality: number;
  S_scale_ceiling: number;
  P_beachhead_compactness: number;
  owner_score_100: number;
  beachhead_score_100: number;
  scale_score_100: number;
  foreman_saas_100: number;
};

type RegionFrontmatter = {
  country: string;
  country_slug: string;
  region: string;
  region_slug: string;
  nuts_code: string;
  app_locales: string[];
  research_date: string;
  data_years: string;
  seasonality: string;
  primary_model_fit: string;
  scores: RegionScores;
};

type RegionDoc = {
  relPath: string;
  id: string;
  meta: RegionFrontmatter;
  bodyMd: string;
};

type CountryEntry = {
  rank: number;
  name: string;
  slug: string;
  iso2: string;
  bloc: string;
  localesRaw: string;
  regionCount: number;
  bestOwner: number;
  bestBeachhead: number;
  bestScale: number;
  bestForeman: number;
  indexRelPath: string;
  id: string;
  indexMd: string;
  regions: RegionDoc[];
};

async function existing(candidates: string[], label: string): Promise<string> {
  for (const candidate of candidates) {
    if (candidate && (await Bun.file(candidate).exists())) return candidate;
  }
  throw new Error(`No installed ${label}. Set PLANNEARBY_${label.toUpperCase()} to an existing local file. Nothing is downloaded.`);
}

async function runCommand(args: string[], seconds = 300): Promise<string> {
  const child = Bun.spawn(args, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe', cwd: root });
  running.add(child);
  const timer = setTimeout(() => child.kill('SIGTERM'), seconds * 1000);
  try {
    const [stdout, stderr, exit] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (exit !== 0) throw new Error(`${args[0]} exited ${exit}: ${stderr.slice(-5000)}`);
    return stdout;
  } finally {
    clearTimeout(timer);
    running.delete(child);
  }
}

async function readSnapshot(relFromMarkets: string): Promise<string> {
  const fullPath = join(marketsDir, relFromMarkets);
  const text = await Bun.file(fullPath).text();
  sources.set(relFromMarkets, text);
  return text;
}

function stripQuoted(raw: string): string {
  const trimmed = raw.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseFrontmatter(text: string, relPath: string): { meta: RegionFrontmatter; body: string } {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n*/);
  if (!match) throw new Error(`Missing YAML frontmatter in ${relPath}`);
  const yaml = match[1]!;
  const body = text.slice(match[0].length);

  const fields = new Map<string, string>();
  const scoreFields = new Map<string, number>();
  let inScores = false;

  for (const rawLine of yaml.split(/\r?\n/)) {
    if (!rawLine.trim()) continue;
    if (/^scores:\s*$/.test(rawLine)) {
      inScores = true;
      continue;
    }
    if (inScores && /^\s{2,}/.test(rawLine)) {
      const m = rawLine.match(/^\s+([A-Za-z0-9_]+):\s*(-?\d+(?:\.\d+)?)\s*$/);
      if (!m) throw new Error(`Invalid score line in ${relPath}: ${rawLine}`);
      scoreFields.set(m[1]!, Number(m[2]!));
      continue;
    }
    inScores = false;
    const m = rawLine.match(/^([a-z0-9_]+):\s*(.+)$/);
    if (!m) throw new Error(`Invalid frontmatter line in ${relPath}: ${rawLine}`);
    fields.set(m[1]!, m[2]!.trim());
  }

  const reqStr = (key: string): string => {
    const val = fields.get(key);
    if (val === undefined) throw new Error(`Missing frontmatter key "${key}" in ${relPath}`);
    return stripQuoted(val);
  };
  const reqNum = (key: keyof RegionScores): number => {
    const val = scoreFields.get(key);
    if (val === undefined || Number.isNaN(val)) throw new Error(`Missing score key "${key}" in ${relPath}`);
    return val;
  };

  const localesRaw = fields.get('app_locales') ?? '[]';
  const app_locales = [...localesRaw.matchAll(/"([^"]+)"|'([^']+)'/g)].map((m) => m[1] ?? m[2] ?? '').filter(Boolean);

  const meta: RegionFrontmatter = {
    country: reqStr('country'),
    country_slug: reqStr('country_slug'),
    region: reqStr('region'),
    region_slug: reqStr('region_slug'),
    nuts_code: reqStr('nuts_code'),
    app_locales,
    research_date: reqStr('research_date'),
    data_years: reqStr('data_years'),
    seasonality: reqStr('seasonality'),
    primary_model_fit: reqStr('primary_model_fit'),
    scores: {
      F_property_demand: reqNum('F_property_demand'),
      L_language_mismatch: reqNum('L_language_mismatch'),
      R_renovation_base: reqNum('R_renovation_base'),
      C_crew_coordination: reqNum('C_crew_coordination'),
      X_adjacent_demand: reqNum('X_adjacent_demand'),
      E_delivery_practicality: reqNum('E_delivery_practicality'),
      S_scale_ceiling: reqNum('S_scale_ceiling'),
      P_beachhead_compactness: reqNum('P_beachhead_compactness'),
      owner_score_100: reqNum('owner_score_100'),
      beachhead_score_100: reqNum('beachhead_score_100'),
      scale_score_100: reqNum('scale_score_100'),
      foreman_saas_100: reqNum('foreman_saas_100'),
    },
  };

  return { meta, body };
}

function stripLeadingBreadcrumb(md: string): string {
  return md.replace(/^\s*\[← [^\n]+\r?\n+/, '');
}

function parseRankedCountries(europeIndexMd: string): Array<Omit<CountryEntry, 'indexMd' | 'regions'>> {
  const afterDir = europeIndexMd.split('## 32-Country Directory')[1];
  if (!afterDir) throw new Error('Could not find "## 32-Country Directory" in europe/index.md');
  const dirSection = afterDir.split('## Pan-European Top-25')[0] ?? afterDir;

  const countries: Array<Omit<CountryEntry, 'indexMd' | 'regions'>> = [];
  for (const line of dirSection.split(/\r?\n/)) {
    const m = line.match(
      /^\|\s*\[([^\]]+)\]\(([a-z-]+)\/index\.md\)\s*\|\s*`([^`]+)`\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*(\d+)\s*\|\s*[^|]+\|\s*\*\*(\d+)\*\*\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|/,
    );
    if (!m) continue;
    const slug = m[2]!.trim();
    countries.push({
      rank: countries.length + 1,
      name: m[1]!.trim(),
      slug,
      iso2: m[3]!.trim(),
      bloc: m[4]!.trim(),
      localesRaw: m[5]!.replaceAll('`', '').trim(),
      regionCount: Number(m[6]),
      bestOwner: Number(m[7]),
      bestBeachhead: Number(m[8]),
      bestScale: Number(m[9]),
      bestForeman: Number(m[10]),
      indexRelPath: `europe/${slug}/index.md`,
      id: `country-${slug}`,
    });
  }
  return countries;
}

function compareRegions(a: RegionDoc, b: RegionDoc): number {
  return (
    b.meta.scores.owner_score_100 - a.meta.scores.owner_score_100 ||
    b.meta.scores.beachhead_score_100 - a.meta.scores.beachhead_score_100 ||
    b.meta.scores.scale_score_100 - a.meta.scores.scale_score_100 ||
    b.meta.scores.foreman_saas_100 - a.meta.scores.foreman_saas_100 ||
    a.meta.region.localeCompare(b.meta.region, 'en')
  );
}

function scoreTone(score: number): string {
  if (score >= 80) return 'tier-elite';
  if (score >= 70) return 'tier-strong';
  if (score >= 55) return 'tier-mid';
  return 'tier-low';
}

function formatFitLabel(fit: string): string {
  const labels: Record<string, string> = {
    'owner-managed-beachhead': 'Owner-Managed Beachhead',
    'owner-managed-niche': 'Owner-Managed Niche',
    'foreman-saas': 'Foreman / Crew SaaS',
    'adjacent-tourism-first': 'Adjacent Tourism-First',
    'low-priority': 'Low Priority',
  };
  return labels[fit] ?? fit;
}

function formatSeasonalityLabel(seasonality: string): string {
  const labels: Record<string, string> = {
    'year-round': 'Year-Round',
    moderate: 'Moderate Seasonality',
    'summer-peak': 'Summer Peak',
    'winter-summer-dual': 'Winter + Summer Dual',
  };
  return labels[seasonality] ?? seasonality;
}

function shiftHeadingLevels(html: string, delta: number): string {
  if (delta === 0) return html;
  return html.replace(/<(\/?)h([1-6])(\b[^>]*)>/gi, (_, slash: string, levelStr: string, attrs: string) => {
    const next = Math.min(6, Math.max(1, Number(levelStr) + delta));
    return `<${slash}h${next}${attrs}>`;
  });
}

function decorateTables(html: string): string {
  return html.replace(/<table>([\s\S]*?)<\/table>/g, (full, inner: string) => {
    const firstRow = inner.match(/<tr>([\s\S]*?)<\/tr>/)?.[1] ?? '';
    const colCount = (firstRow.match(/<t[hd]\b/g) ?? []).length;
    let cls = 'md-table';
    if (colCount === 18) cls += ' table-18';
    else if (colCount === 16) cls += ' table-16';
    else if (colCount === 11) cls += ' table-11';
    else if (colCount >= 8) cls += ' table-8';
    else if (colCount === 7) cls += ' table-7';
    else if (colCount === 6) cls += ' table-6';
    else if (colCount === 3 && /Criterion/i.test(firstRow) && /Score/i.test(firstRow)) cls += ' table-scorecard';
    else if (colCount === 2 && /Field/i.test(firstRow) && /Details/i.test(firstRow)) cls += ' table-profile';
    return `<table class="${cls}">${inner}</table>`;
  });
}

function decorateCalloutsAndBadges(html: string): string {
  // Style GitHub-style > [!NOTE] callouts cleanly.
  let out = html.replace(
    /<blockquote>\s*<p>\[!(NOTE|IMPORTANT|WARNING|TIP)\]\s*(?:<br\s*\/?>|\n)?([\s\S]*?)<\/blockquote>/gi,
    (_, kind: string, rest: string) =>
      `<blockquote class="callout callout-${kind.toLowerCase()}"><div class="callout-label">${escapeHtml(kind.toUpperCase())}</div><p>${rest}</blockquote>`,
  );
  // Highlight `[unverified]` markers subtly so epistemic caveats stand out cleanly.
  out = out.replace(/<code>\[unverified\]<\/code>/gi, '<span class="unverified-tag">unverified</span>');
  out = out.replace(/(?<!">)\[unverified\]/gi, '<span class="unverified-tag">unverified</span>');
  return out;
}

function createMarkdownRenderer(fileIdMap: Map<string, string>) {
  return function renderMarkdown(
    md: string,
    currentRelFromMarkets: string,
    options: { headingShift?: number; headingIds?: Record<string, string> } = {},
  ): string {
    const rawHtml = Bun.markdown.html(md, { autolinks: true, tables: true, strikethrough: false });
    const currentFullDir = dirname(resolve(marketsDir, currentRelFromMarkets));

    let html = rawHtml.replace(/<a href="([^"]+)">([\s\S]*?)<\/a>/g, (_full, href: string, inner: string) => {
      if (/^https?:\/\//i.test(href)) {
        return `<a class="ext-link" href="${escapeHtml(href)}">${inner}</a>`;
      }
      if (href.startsWith('#')) {
        return `<a class="int-link" href="${escapeHtml(href)}">${inner}</a>`;
      }
      const [rawPath = '', rawHash = ''] = href.split('#');
      const resolvedPath = resolve(currentFullDir, rawPath);
      const relKey = relative(marketsDir, resolvedPath);

      if (relKey === 'europe/index.md' && rawHash === 'scope--methodology') {
        return `<a class="int-link" href="#europe-scope-methodology">${inner}</a>`;
      }

      const targetId = fileIdMap.get(relKey);
      if (targetId) {
        return `<a class="int-link" href="#${targetId}">${inner}</a>`;
      }

      // Non-included repo files (archived 12-market study files or locales.json): render as clean styled repo reference instead of a broken link.
      return `<span class="repo-ref">${inner}</span>`;
    });

    if (options.headingIds) {
      for (const [headingText, id] of Object.entries(options.headingIds)) {
        const escaped = headingText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        html = html.replace(
          new RegExp(`<h([1-6])>(${escaped})</h\\1>`),
          `<h$1 id="${id}">$2</h$1>`,
        );
      }
    }

    html = shiftHeadingLevels(html, options.headingShift ?? 0);
    html = decorateTables(html);
    html = decorateCalloutsAndBadges(html);
    return html;
  };
}

function renderRegionHeader(region: RegionDoc, country: CountryEntry): string {
  const { meta } = region;
  const s = meta.scores;
  const criteria: Array<[string, string, number]> = [
    ['F', 'Property', s.F_property_demand],
    ['L', 'Language', s.L_language_mismatch],
    ['R', 'Renovation', s.R_renovation_base],
    ['C', 'Crew', s.C_crew_coordination],
    ['X', 'Adjacent', s.X_adjacent_demand],
    ['E', 'Entry', s.E_delivery_practicality],
    ['S', 'Scale', s.S_scale_ceiling],
    ['P', 'Compact', s.P_beachhead_compactness],
  ];
  const composites: Array<{ label: string; score: number }> = [
    { label: 'Owner-Managed', score: s.owner_score_100 },
    { label: 'Beachhead Fit', score: s.beachhead_score_100 },
    { label: 'Scale Ceiling', score: s.scale_score_100 },
    { label: 'Foreman SaaS', score: s.foreman_saas_100 },
  ];

  return `
  <header class="region-header">
    <div class="region-topbar">
      <div class="region-crumb">
        <a class="int-link crumb-country" href="#${country.id}">${escapeHtml(country.name)}</a>
        <span class="sep">·</span>
        <span>NUTS <code>${escapeHtml(meta.nuts_code)}</code></span>
        <span class="sep">·</span>
        <span>Locales ${meta.app_locales.map((l) => `<code>${escapeHtml(l)}</code>`).join(' ')}</span>
        <span class="sep">·</span>
        <span>Data ${escapeHtml(meta.data_years)}</span>
      </div>
      <div class="region-nav-links">
        <a class="int-link" href="#${country.id}">↑ ${escapeHtml(country.name)}</a>
        <span class="sep">·</span>
        <a class="int-link" href="#doc-europe-index">↑ Europe</a>
        <span class="sep">·</span>
        <a class="int-link" href="#toc">↑ TOC</a>
      </div>
    </div>
    <h2 class="region-title">${escapeHtml(meta.region)} <span class="region-country-tag">(${escapeHtml(meta.country)})</span></h2>
    <div class="region-meta-strip">
      <span class="meta-pill fit-pill fit-${escapeHtml(meta.primary_model_fit)}">${escapeHtml(formatFitLabel(meta.primary_model_fit))}</span>
      <span class="meta-pill season-pill">${escapeHtml(formatSeasonalityLabel(meta.seasonality))}</span>
      <div class="criteria-row">
        ${criteria
          .map(
            ([code, _lbl, val]) =>
              `<span class="crit-chip crit-${val}"><b>${code}</b> ${val}</span>`,
          )
          .join('')}
      </div>
    </div>
    <div class="scorecard-strip">
      ${composites
        .map(
          (c) => `
        <div class="score-card ${scoreTone(c.score)}">
          <div class="score-card-top">
            <span class="score-label">${escapeHtml(c.label)}</span>
            <span class="score-val">${c.score}<small>/100</small></span>
          </div>
          <div class="score-bar"><div class="score-bar-fill" style="width:${Math.min(100, Math.max(0, c.score))}%"></div></div>
        </div>`,
        )
        .join('')}
    </div>
  </header>`;
}

function splitEuropeIndex(md: string): {
  introAndMethod: string;
  countryDirectory: string;
  top25Intro: string;
  top25Tables: string[];
  allRegionsDirectory: string;
} {
  const dirMarker = '\n## 32-Country Directory';
  const top25Marker = '\n## Pan-European Top-25 Rankings';
  const all251Marker = '\n## Complete 251-Region Pan-European Directory';

  const dirIdx = md.indexOf(dirMarker);
  const top25Idx = md.indexOf(top25Marker);
  const all251Idx = md.indexOf(all251Marker);
  if (dirIdx === -1 || top25Idx === -1 || all251Idx === -1) {
    throw new Error('Unexpected section structure in research/markets/europe/index.md');
  }

  const introAndMethod = md.slice(0, dirIdx).trim();
  const countryDirectory = md.slice(dirIdx + 1, top25Idx).trim();
  const top25Block = md.slice(top25Idx + 1, all251Idx).trim();
  const allRegionsDirectory = md.slice(all251Idx + 1).trim();

  const top25Parts = top25Block.split(/(?=^### Top 25 )/m);
  const top25Intro = (top25Parts[0] ?? '').trim();
  const top25Tables = top25Parts.slice(1).map((s) => s.trim());
  if (top25Tables.length !== 4) {
    throw new Error(`Expected 4 Top-25 ranking tables in europe/index.md, found ${top25Tables.length}`);
  }

  return { introAndMethod, countryDirectory, top25Intro, top25Tables, allRegionsDirectory };
}

function splitCountryIndex(md: string, relPath: string): {
  headerAndProfile: string;
  scorecardSection: string;
  synthesisSection: string;
} {
  const scorecardIdx = md.indexOf('\n## Regional Scorecard');
  const synthesisIdx = md.indexOf('\n## National Baseline Synthesis');
  if (scorecardIdx === -1 || synthesisIdx === -1) {
    throw new Error(`Unexpected section structure in ${relPath}`);
  }
  return {
    headerAndProfile: md.slice(0, scorecardIdx).trim(),
    scorecardSection: md.slice(scorecardIdx + 1, synthesisIdx).trim(),
    synthesisSection: md.slice(synthesisIdx + 1).trim(),
  };
}

const css = `
@page {
  size: A4 portrait;
  margin: 13mm 11.5mm 13mm 11.5mm;
  @top-left {
    content: "Plan Nearby — Pan-European Market Research";
    font-family: Arial, Helvetica, sans-serif;
    font-size: 6.8pt;
    color: #4A635B;
    border-bottom: 0.4pt solid #D4E1DB;
    padding-bottom: 1.8mm;
    margin-bottom: 1.5mm;
    vertical-align: bottom;
  }
  @top-right {
    content: "32 Countries · 251 Regions · December 2026";
    font-family: Arial, Helvetica, sans-serif;
    font-size: 6.8pt;
    color: #4A635B;
    border-bottom: 0.4pt solid #D4E1DB;
    padding-bottom: 1.8mm;
    margin-bottom: 1.5mm;
    vertical-align: bottom;
  }
  @bottom-left {
    content: "EU-27 · EFTA-4 · United Kingdom · 27 App Locales";
    font-family: Arial, Helvetica, sans-serif;
    font-size: 6.8pt;
    color: #5E776E;
    border-top: 0.4pt solid #D4E1DB;
    padding-top: 1.8mm;
    vertical-align: top;
  }
  @bottom-right {
    content: "Page " counter(page) " of " counter(pages);
    font-family: Arial, Helvetica, sans-serif;
    font-size: 7pt;
    font-weight: 700;
    color: #0F5E45;
    border-top: 0.4pt solid #D4E1DB;
    padding-top: 1.8mm;
    vertical-align: top;
  }
}

@page cover {
  size: A4 portrait;
  margin: 0;
  @top-left { content: none; }
  @top-right { content: none; }
  @bottom-left { content: none; }
  @bottom-right { content: none; }
}

@page wide {
  size: A4 landscape;
  margin: 11.5mm 8.5mm 12mm 8.5mm;
}

* {
  box-sizing: border-box;
  print-color-adjust: exact;
  -webkit-print-color-adjust: exact;
}

html {
  font-family: Arial, Helvetica, sans-serif;
  font-size: 8.1pt;
  line-height: 1.37;
  color: #132822;
}

body {
  margin: 0;
  background: #FFFFFF;
}

/* ==================== COVER PAGE ==================== */
.cover-page {
  page: cover;
  width: 210mm;
  height: 297mm;
  padding: 18mm 17mm 15mm 17mm;
  background:
    radial-gradient(circle at 86% 12%, rgba(216, 250, 58, 0.16), transparent 40%),
    radial-gradient(circle at 12% 88%, rgba(15, 94, 69, 0.36), transparent 48%),
    #091D17;
  color: #F2F8F5;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  break-after: page;
}

.cover-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 0.6pt solid rgba(94, 228, 182, 0.22);
  padding-bottom: 5mm;
}

.cover-brand {
  display: flex;
  align-items: center;
  gap: 3.5mm;
}

.cover-beacon {
  width: 10mm;
  height: 10mm;
  border-radius: 999px;
  background: #0F261F;
  border: 1pt solid rgba(216, 250, 58, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
}

.cover-brand-name {
  font-size: 13pt;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #FFFFFF;
}

.cover-pill {
  font-size: 7.2pt;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  padding: 1.8mm 4mm;
  border-radius: 999px;
  background: #D8FA3A;
  color: #091D17;
}

.cover-hero {
  margin-top: 6mm;
}

.cover-kicker {
  font-size: 8.5pt;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: #5EE4B6;
  margin-bottom: 3.5mm;
}

.cover-title {
  font-size: 31pt;
  font-weight: 700;
  line-height: 1.09;
  color: #FFFFFF;
  margin: 0 0 4.5mm 0;
}

.cover-title span {
  color: #D8FA3A;
}

.cover-subtitle {
  font-size: 12pt;
  font-weight: 700;
  color: #CBE0D8;
  margin: 0 0 5mm 0;
}

.cover-lead {
  font-size: 9.2pt;
  line-height: 1.52;
  color: #9CBAB0;
  max-width: 168mm;
  margin: 0 0 8mm 0;
}

.cover-lead code {
  background: rgba(94, 228, 182, 0.14);
  color: #D8FA3A;
  border: 0.4pt solid rgba(216, 250, 58, 0.32);
  padding: 0.25mm 1.2mm;
}

.cover-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 3.5mm;
  margin-bottom: 8mm;
}

.cover-stat {
  background: rgba(15, 38, 31, 0.9);
  border: 0.7pt solid rgba(94, 228, 182, 0.24);
  border-radius: 3mm;
  padding: 4mm 3.5mm;
}

.cover-stat-val {
  font-size: 20pt;
  font-weight: 800;
  color: #D8FA3A;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.cover-stat-lbl {
  font-size: 7.5pt;
  color: #BDD3CA;
  margin-top: 1.5mm;
  line-height: 1.3;
}

.cover-highlights {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4.5mm;
}

.cover-box {
  background: rgba(13, 33, 27, 0.92);
  border: 0.7pt solid rgba(94, 228, 182, 0.22);
  border-radius: 3mm;
  padding: 4.5mm 5mm;
}

.cover-box-title {
  font-size: 8.2pt;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #5EE4B6;
  margin: 0 0 3mm 0;
}

.cover-rank-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 2mm;
  padding: 1.6mm 0;
  border-top: 0.4pt solid rgba(94, 228, 182, 0.14);
  font-size: 8.4pt;
}

.cover-rank-row a {
  color: #F2F8F5;
  text-decoration: none;
  font-weight: 600;
}

.cover-rank-row .rank-country {
  color: #93B3A7;
  font-weight: 400;
  font-size: 7.8pt;
}

.cover-rank-score {
  font-weight: 800;
  color: #D8FA3A;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.cover-foot {
  border-top: 0.6pt solid rgba(94, 228, 182, 0.22);
  padding-top: 4mm;
  display: flex;
  justify-content: space-between;
  font-size: 7.8pt;
  color: #88ABA0;
}

/* ==================== TOC PAGE ==================== */
.toc-page {
  break-before: page;
  break-after: page;
}

.toc-header {
  border-bottom: 1.5pt solid #0F5E45;
  padding-bottom: 3mm;
  margin-bottom: 4.5mm;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
}

.toc-header h1 {
  margin: 0;
  font-size: 18pt;
  color: #091D17;
  border: none;
  padding: 0;
}

.toc-header .toc-badge {
  font-size: 7.5pt;
  font-weight: 700;
  color: #0F5E45;
  background: #E7F3EE;
  padding: 1.2mm 3mm;
  border-radius: 999px;
}

.toc-group-title {
  font-size: 8pt;
  font-weight: 800;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: #0F5E45;
  margin: 3.5mm 0 2mm 0;
}

.toc-front-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.8mm 5mm;
  margin-bottom: 4mm;
}

.toc-front-link {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1.6mm 2.5mm;
  background: #F4F8F6;
  border: 0.5pt solid #D4E1DB;
  border-radius: 1.8mm;
  text-decoration: none;
  color: #132822;
  font-size: 8.2pt;
  font-weight: 600;
}

.toc-front-link small {
  font-weight: 500;
  color: #4A635B;
  font-size: 7pt;
}

.toc-countries-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1.3mm 5mm;
}

.toc-country-row {
  display: grid;
  grid-template-columns: 6.5mm 1fr auto auto;
  align-items: center;
  gap: 2mm;
  padding: 1.35mm 2mm;
  border-bottom: 0.4pt solid #DCE7E2;
  text-decoration: none;
  color: #132822;
  font-size: 8pt;
}

.toc-rank {
  font-size: 7pt;
  font-weight: 700;
  color: #5E776E;
  font-variant-numeric: tabular-nums;
}

.toc-cname {
  font-weight: 600;
  color: #0B4E39;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.toc-iso {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 6.5pt;
  color: #4A635B;
  background: #EDF4F1;
  padding: 0.3mm 1.3mm;
  border-radius: 1mm;
}

.toc-meta {
  font-size: 7.1pt;
  color: #4A635B;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.toc-score {
  font-size: 7.4pt;
  font-weight: 800;
  color: #0F5E45;
  background: #E2F2EB;
  padding: 0.4mm 1.8mm;
  border-radius: 1mm;
  min-width: 7mm;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

/* ==================== GENERAL DOCUMENT TYPOGRAPHY ==================== */
.doc-section {
  break-before: page;
}

.wide-section {
  page: wide;
  break-before: page;
}

.wide-subpage {
  break-before: page;
}

.section-kicker {
  font-size: 7.2pt;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #0F5E45;
  margin-bottom: 1.5mm;
}

h1 {
  font-size: 16.5pt;
  font-weight: 700;
  line-height: 1.18;
  color: #091D17;
  margin: 0 0 3mm 0;
  padding-bottom: 1.8mm;
  border-bottom: 1.4pt solid #0F5E45;
  break-after: avoid;
}

h2 {
  font-size: 11.5pt;
  font-weight: 700;
  line-height: 1.24;
  color: #0B533D;
  margin: 4mm 0 1.6mm 0;
  break-after: avoid;
}

h3 {
  font-size: 9.5pt;
  font-weight: 700;
  line-height: 1.26;
  color: #133B2E;
  margin: 3.2mm 0 1.2mm 0;
  break-after: avoid;
}

h4 {
  font-size: 8.5pt;
  font-weight: 700;
  line-height: 1.28;
  color: #214B3D;
  margin: 2.4mm 0 0.9mm 0;
  break-after: avoid;
}

p {
  margin: 0 0 1.8mm 0;
  orphans: 3;
  widows: 3;
}

ul, ol {
  margin: 1mm 0 2.1mm 0;
  padding-left: 4.6mm;
}

li {
  margin: 0 0 0.95mm 0;
}

li > ul, li > ol {
  margin: 0.7mm 0 0.7mm 0;
}

hr {
  border: 0;
  border-top: 0.5pt solid #D4E1DB;
  margin: 2.2mm 0;
}

code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.86em;
  background: #EEF4F1;
  color: #0C4735;
  padding: 0.25mm 1mm;
  border-radius: 0.9mm;
  overflow-wrap: anywhere;
}

a.int-link {
  color: #0B5E45;
  text-decoration: none;
  border-bottom: 0.35pt solid rgba(11, 94, 69, 0.38);
}

a.ext-link {
  color: #145369;
  text-decoration: none;
  border-bottom: 0.35pt solid rgba(20, 83, 105, 0.35);
  overflow-wrap: anywhere;
}

.repo-ref {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.86em;
  color: #3B554C;
  background: #F0F5F3;
  padding: 0.2mm 1mm;
  border-radius: 0.8mm;
}

.unverified-tag {
  display: inline-block;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 7pt;
  font-weight: 700;
  color: #7A4B00;
  background: #FDF3DC;
  border: 0.4pt solid #E7C983;
  padding: 0 1.2mm;
  border-radius: 0.9mm;
  vertical-align: baseline;
}

blockquote {
  margin: 2.5mm 0 3mm 0;
  padding: 2.4mm 3.5mm;
  background: #F4F8F6;
  border-left: 2.5pt solid #0F5E45;
  border-radius: 0 1.5mm 1.5mm 0;
  font-size: 8.4pt;
  color: #203D34;
  break-inside: avoid;
}

blockquote p:last-child {
  margin-bottom: 0;
}

.callout-label {
  font-size: 7pt;
  font-weight: 800;
  letter-spacing: 0.08em;
  color: #0F5E45;
  margin-bottom: 0.8mm;
}

/* ==================== COUNTRY OPENER (LANDSCAPE) ==================== */
.country-banner {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 5mm;
  border-bottom: 1.5pt solid #0F5E45;
  padding-bottom: 2.5mm;
  margin-bottom: 3mm;
}

.country-banner-left {
  min-width: 0;
}

.country-banner h1 {
  margin: 0;
  padding: 0;
  border: none;
  font-size: 17pt;
}

.country-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 1.5mm;
  align-items: center;
}

.country-pill {
  font-size: 7.2pt;
  font-weight: 700;
  padding: 0.9mm 2.4mm;
  border-radius: 999px;
  background: #E8F3EE;
  color: #0B4E39;
  white-space: nowrap;
}

.country-pill.dark {
  background: #091D17;
  color: #D8FA3A;
}

.country-opener h2 {
  font-size: 10.5pt;
  margin: 3mm 0 1.5mm 0;
}

.country-opener p {
  font-size: 8pt;
  margin: 0 0 2mm 0;
}

.country-synthesis {
  break-before: page;
}

.synthesis-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 7.4pt;
  color: #4A635B;
  border-bottom: 0.5pt solid #D4E1DB;
  padding-bottom: 1.5mm;
  margin-bottom: 3mm;
}

/* ==================== REGION DOSSIER HEADER & SCORECARD ==================== */
.region-doc {
  break-before: page;
}

.region-header {
  background: #F4F8F6;
  border: 0.6pt solid #CFE0D8;
  border-radius: 2.2mm;
  padding: 2.6mm 3.4mm 2.8mm 3.4mm;
  margin-bottom: 3mm;
  break-inside: avoid;
}

.region-topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 3mm;
  font-size: 7pt;
  color: #435D54;
  margin-bottom: 1.2mm;
}

.region-crumb .crumb-country {
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.region-topbar .sep {
  margin: 0 1mm;
  color: #93ABA2;
}

.region-nav-links {
  white-space: nowrap;
}

h2.region-title {
  font-size: 14.5pt;
  font-weight: 700;
  color: #091D17;
  margin: 0 0 1.8mm 0;
  line-height: 1.18;
}

.region-country-tag {
  font-weight: 400;
  color: #4A635B;
  font-size: 11pt;
}

.region-meta-strip {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 2mm;
  margin-bottom: 2.6mm;
}

.meta-pill {
  font-size: 7.2pt;
  font-weight: 700;
  padding: 0.7mm 2.2mm;
  border-radius: 999px;
  white-space: nowrap;
}

.fit-owner-managed-beachhead { background: #0F5E45; color: #FFFFFF; }
.fit-owner-managed-niche { background: #1D6E59; color: #FFFFFF; }
.fit-foreman-saas { background: #154965; color: #FFFFFF; }
.fit-adjacent-tourism-first { background: #7D5313; color: #FFFFFF; }
.fit-low-priority { background: #DCE5E1; color: #354D45; }

.season-pill {
  background: #FFFFFF;
  color: #21453A;
  border: 0.5pt solid #C5D8D0;
}

.criteria-row {
  display: flex;
  gap: 1.2mm;
  margin-left: auto;
}

.crit-chip {
  font-size: 7pt;
  padding: 0.45mm 1.5mm;
  border-radius: 1mm;
  background: #FFFFFF;
  border: 0.5pt solid #C8D9D1;
  color: #26433A;
  font-variant-numeric: tabular-nums;
}

.crit-chip b {
  color: #0F5E45;
  margin-right: 0.4mm;
}

.crit-5 { background: #DCF2EA; border-color: #82C4AC; }
.crit-4 { background: #ECF7F2; border-color: #B4D9CB; }

.scorecard-strip {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 2.4mm;
}

.score-card {
  background: #FFFFFF;
  border: 0.6pt solid #D0DFD8;
  border-radius: 1.8mm;
  padding: 1.8mm 2.4mm;
}

.score-card-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 1.2mm;
}

.score-label {
  font-size: 7pt;
  font-weight: 700;
  color: #466057;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.score-val {
  font-size: 11.5pt;
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  color: #091D17;
}

.score-val small {
  font-size: 7pt;
  font-weight: 600;
  color: #6B847B;
}

.score-bar {
  height: 1.5mm;
  background: #E6EFEA;
  border-radius: 999px;
  overflow: hidden;
}

.score-bar-fill {
  height: 100%;
  border-radius: 999px;
  background: #0F5E45;
}

.tier-elite .score-val { color: #0B5E45; }
.tier-elite .score-bar-fill { background: #0F5E45; }
.tier-strong .score-val { color: #165B6B; }
.tier-strong .score-bar-fill { background: #1D7588; }
.tier-mid .score-val { color: #546A62; }
.tier-mid .score-bar-fill { background: #6A877D; }
.tier-low .score-val { color: #6F7F7A; }
.tier-low .score-bar-fill { background: #9BB0A8; }

.region-body h3 {
  font-size: 9.8pt;
  color: #0B533D;
  border-bottom: 0.5pt solid #DCE7E2;
  padding-bottom: 0.8mm;
  margin: 3.2mm 0 1.5mm 0;
}

.region-body h4 {
  font-size: 8.5pt;
  color: #184235;
  margin: 2.2mm 0 1mm 0;
}

/* ==================== TABLES (ZERO CLIPPING) ==================== */
table.md-table {
  width: 100%;
  border-collapse: collapse;
  margin: 1.8mm 0 2.6mm 0;
  font-size: 7.3pt;
  line-height: 1.28;
  table-layout: fixed;
}

table.md-table thead {
  display: table-header-group;
}

table.md-table tr {
  break-inside: avoid;
}

table.md-table th,
table.md-table td {
  padding: 1.1mm 1.5mm;
  border-bottom: 0.45pt solid #D4E1DB;
  text-align: left;
  vertical-align: top;
  overflow-wrap: break-word;
  word-break: normal;
}

table.md-table th[align="right"],
table.md-table td[align="right"] {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

table.md-table th {
  background: #E2F1EA;
  color: #0A4936;
  font-weight: 700;
  border-bottom: 0.9pt solid #9AC4B3;
}

table.md-table tbody tr:nth-child(even) td {
  background: #F6FAF8;
}

table.md-table td code {
  font-size: 0.84em;
  padding: 0.1mm 0.7mm;
}

/* Country Profile 2-column table */
table.table-profile {
  font-size: 7.4pt;
  line-height: 1.3;
  margin: 1.5mm 0 2.5mm 0;
}
table.table-profile th,
table.table-profile td {
  padding: 1mm 1.8mm;
}
table.table-profile th:nth-child(1),
table.table-profile td:nth-child(1) {
  width: 20%;
}
table.table-profile th:nth-child(2),
table.table-profile td:nth-child(2) {
  width: 80%;
}

/* Regional 3-column Scorecard table */
table.table-scorecard th:nth-child(1),
table.table-scorecard td:nth-child(1) { width: 25%; }
table.table-scorecard th:nth-child(2),
table.table-scorecard td:nth-child(2) { width: 8%; text-align: right; font-weight: 700; }
table.table-scorecard th:nth-child(3),
table.table-scorecard td:nth-child(3) { width: 67%; }

/* Regional wide sub-cluster tables (6, 7, 8 cols on Portrait A4) */
table.table-6 { font-size: 7.1pt; line-height: 1.28; }
table.table-6 th, table.table-6 td { padding: 1.1mm 1.3mm; }

table.table-7 { font-size: 6.7pt; line-height: 1.25; }
table.table-7 th, table.table-7 td { padding: 1mm 1.1mm; }

table.table-8 { font-size: 6.3pt; line-height: 1.22; }
table.table-8 th, table.table-8 td { padding: 0.9mm 1mm; }

/* 11-Column 32-Country Directory (Landscape A4, 280mm usable — fits all 32 countries on 1 spread) */
table.table-11 {
  font-size: 6.7pt;
  line-height: 1.22;
}
table.table-11 th, table.table-11 td { padding: 0.65mm 1.1mm; }
table.table-11 th:nth-child(1),  table.table-11 td:nth-child(1)  { width: 11.5%; }
table.table-11 th:nth-child(2),  table.table-11 td:nth-child(2)  { width: 4.0%; }
table.table-11 th:nth-child(3),  table.table-11 td:nth-child(3)  { width: 7.2%; }
table.table-11 th:nth-child(4),  table.table-11 td:nth-child(4)  { width: 9.8%; }
table.table-11 th:nth-child(5),  table.table-11 td:nth-child(5)  { width: 5.0%; }
table.table-11 th:nth-child(6),  table.table-11 td:nth-child(6)  { width: 17.5%; }
table.table-11 th:nth-child(7),  table.table-11 td:nth-child(7)  { width: 5.4%; }
table.table-11 th:nth-child(8),  table.table-11 td:nth-child(8)  { width: 6.4%; }
table.table-11 th:nth-child(9),  table.table-11 td:nth-child(9)  { width: 5.2%; }
table.table-11 th:nth-child(10), table.table-11 td:nth-child(10) { width: 6.0%; }
table.table-11 th:nth-child(11), table.table-11 td:nth-child(11) { width: 22.0%; }

/* 16-Column Country Regional Scorecard (Landscape A4, 280mm usable) */
table.table-16 {
  font-size: 6.8pt;
  line-height: 1.22;
}
table.table-16 th, table.table-16 td { padding: 0.85mm 1mm; }
table.table-16 th { font-size: 6.2pt; }
table.table-16 th:nth-child(1),  table.table-16 td:nth-child(1)  { width: 20.0%; }
table.table-16 th:nth-child(2),  table.table-16 td:nth-child(2)  { width: 7.8%; }
table.table-16 th:nth-child(3),  table.table-16 td:nth-child(3)  { width: 2.5%; }
table.table-16 th:nth-child(4),  table.table-16 td:nth-child(4)  { width: 2.5%; }
table.table-16 th:nth-child(5),  table.table-16 td:nth-child(5)  { width: 2.5%; }
table.table-16 th:nth-child(6),  table.table-16 td:nth-child(6)  { width: 2.5%; }
table.table-16 th:nth-child(7),  table.table-16 td:nth-child(7)  { width: 2.5%; }
table.table-16 th:nth-child(8),  table.table-16 td:nth-child(8)  { width: 2.5%; }
table.table-16 th:nth-child(9),  table.table-16 td:nth-child(9)  { width: 2.5%; }
table.table-16 th:nth-child(10), table.table-16 td:nth-child(10) { width: 2.5%; }
table.table-16 th:nth-child(11), table.table-16 td:nth-child(11) { width: 5.8%; }
table.table-16 th:nth-child(12), table.table-16 td:nth-child(12) { width: 6.5%; }
table.table-16 th:nth-child(13), table.table-16 td:nth-child(13) { width: 5.6%; }
table.table-16 th:nth-child(14), table.table-16 td:nth-child(14) { width: 6.3%; }
table.table-16 th:nth-child(15), table.table-16 td:nth-child(15) { width: 11.2%; }
table.table-16 th:nth-child(16), table.table-16 td:nth-child(16) { width: 16.8%; }

/* 18-Column Pan-European Top-25 & 251-Region Directory (Landscape A4, 280mm usable) */
table.table-18 {
  font-size: 6.5pt;
  line-height: 1.2;
}
table.table-18 th, table.table-18 td { padding: 0.72mm 0.85mm; }
table.table-18 th { font-size: 6pt; }
table.table-18 th:nth-child(1),  table.table-18 td:nth-child(1)  { width: 3.1%; }
table.table-18 th:nth-child(2),  table.table-18 td:nth-child(2)  { width: 15.6%; }
table.table-18 th:nth-child(3),  table.table-18 td:nth-child(3)  { width: 8.6%; }
table.table-18 th:nth-child(4),  table.table-18 td:nth-child(4)  { width: 6.8%; }
table.table-18 th:nth-child(5),  table.table-18 td:nth-child(5)  { width: 2.2%; }
table.table-18 th:nth-child(6),  table.table-18 td:nth-child(6)  { width: 2.2%; }
table.table-18 th:nth-child(7),  table.table-18 td:nth-child(7)  { width: 2.2%; }
table.table-18 th:nth-child(8),  table.table-18 td:nth-child(8)  { width: 2.2%; }
table.table-18 th:nth-child(9),  table.table-18 td:nth-child(9)  { width: 2.2%; }
table.table-18 th:nth-child(10), table.table-18 td:nth-child(10) { width: 2.2%; }
table.table-18 th:nth-child(11), table.table-18 td:nth-child(11) { width: 2.2%; }
table.table-18 th:nth-child(12), table.table-18 td:nth-child(12) { width: 2.2%; }
table.table-18 th:nth-child(13), table.table-18 td:nth-child(13) { width: 5.3%; }
table.table-18 th:nth-child(14), table.table-18 td:nth-child(14) { width: 6.0%; }
table.table-18 th:nth-child(15), table.table-18 td:nth-child(15) { width: 5.1%; }
table.table-18 th:nth-child(16), table.table-18 td:nth-child(16) { width: 5.7%; }
table.table-18 th:nth-child(17), table.table-18 td:nth-child(17) { width: 10.2%; }
table.table-18 th:nth-child(18), table.table-18 td:nth-child(18) { width: 16.0%; }
`;

try {
  if (typeof Bun.markdown?.html !== 'function') {
    throw new Error('Bun.markdown.html is unavailable.');
  }

  // 1. Snapshot root overview and Pan-European Master Index.
  const marketsIndexMd = await readSnapshot('index.md');
  const europeIndexMd = await readSnapshot('europe/index.md');

  // 2. Parse exact ranked 32-country order from europe/index.md and verify 1-to-1 parity with disk.
  const rankedCountriesMeta = parseRankedCountries(europeIndexMd);
  if (rankedCountriesMeta.length !== 32) {
    throw new Error(`Expected 32 countries in europe/index.md, found ${rankedCountriesMeta.length}`);
  }

  const diskCountryIndices = (await Array.fromAsync(new Bun.Glob('*/index.md').scan(europeDir))).sort();
  const diskCountrySlugs = new Set(diskCountryIndices.map((p) => p.split('/')[0]!));
  const rankedSlugs = new Set(rankedCountriesMeta.map((c) => c.slug));
  for (const slug of diskCountrySlugs) {
    if (!rankedSlugs.has(slug)) throw new Error(`Country on disk missing from europe/index.md: ${slug}`);
  }
  for (const slug of rankedSlugs) {
    if (!diskCountrySlugs.has(slug)) throw new Error(`Country in europe/index.md missing on disk: ${slug}`);
  }

  // 3. Load all 32 country indices and all 251 regional dossiers.
  const countries: CountryEntry[] = [];
  const allRegions: RegionDoc[] = [];
  const fileIdMap = new Map<string, string>([
    ['index.md', 'doc-markets-index'],
    ['europe/index.md', 'doc-europe-index'],
  ]);

  for (const meta of rankedCountriesMeta) {
    const indexMd = await readSnapshot(meta.indexRelPath);
    fileIdMap.set(meta.indexRelPath, meta.id);

    const regionFiles = (await Array.fromAsync(new Bun.Glob('*.md').scan(join(europeDir, meta.slug))))
      .filter((name) => name !== 'index.md')
      .sort();

    if (regionFiles.length !== meta.regionCount) {
      throw new Error(`Region count mismatch for ${meta.slug}: index says ${meta.regionCount}, disk has ${regionFiles.length}`);
    }

    const regions: RegionDoc[] = [];
    for (const fileName of regionFiles) {
      const relPath = `europe/${meta.slug}/${fileName}`;
      const raw = await readSnapshot(relPath);
      const { meta: fm, body } = parseFrontmatter(raw, relPath);
      const id = `region-${fm.country_slug}--${fm.region_slug}`;
      fileIdMap.set(relPath, id);
      const doc: RegionDoc = {
        relPath,
        id,
        meta: fm,
        bodyMd: stripLeadingBreadcrumb(body).replace(/^#\s+[^\n]+\r?\n+/, ''),
      };
      regions.push(doc);
      allRegions.push(doc);
    }

    regions.sort(compareRegions);
    countries.push({ ...meta, indexMd, regions });
  }

  if (allRegions.length !== 251) {
    throw new Error(`Expected 251 regional dossiers, loaded ${allRegions.length}`);
  }

  const totalSourceFiles = sources.size;
  if (totalSourceFiles !== 285) {
    throw new Error(`Expected 285 total source markdown files, loaded ${totalSourceFiles}`);
  }

  // 4. Compute top-5 highlights dynamically from parsed dossiers for cover page.
  const top5Owner = [...allRegions].sort(compareRegions).slice(0, 5);
  const top5Foreman = [...allRegions]
    .sort(
      (a, b) =>
        b.meta.scores.foreman_saas_100 - a.meta.scores.foreman_saas_100 ||
        b.meta.scores.scale_score_100 - a.meta.scores.scale_score_100 ||
        b.meta.scores.owner_score_100 - a.meta.scores.owner_score_100 ||
        a.meta.region.localeCompare(b.meta.region, 'en'),
    )
    .slice(0, 5);

  const renderMarkdown = createMarkdownRenderer(fileIdMap);

  // 5. Assemble complete ordered HTML body.
  const parts: string[] = [];

  // 5a. Cover Page
  parts.push(`
  <section class="cover-page">
    <div class="cover-top">
      <div class="cover-brand">
        <div class="cover-beacon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#D8FA3A" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5M19.1 4.9c3.9 3.9 3.9 10.2 0 14.1M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/>
            <circle cx="12" cy="12" r="2.2" fill="#D8FA3A"/>
          </svg>
        </div>
        <span class="cover-brand-name">Plan Nearby</span>
      </div>
      <span class="cover-pill">Pan-European Market Research</span>
    </div>

    <div class="cover-hero">
      <div class="cover-kicker">Complete Authoritative Edition · EU-27 · EFTA-4 · United Kingdom</div>
      <div class="cover-title">Plan Nearby —<br><span>Pan-European</span><br>Market Research</div>
      <div class="cover-subtitle">32 Countries · 251 Regions · 27 App Locales · December 2026</div>
      <p class="cover-lead">
        Complete NUTS-2 and statistical-region market evaluation across all 32 sovereign European markets aligned with Plan Nearby’s 27 enabled application locales. Combines 32 national statistical baselines, 251 dedicated regional dossiers with strict <code>[unverified]</code> evidence discipline, and four deterministic /100 strategic composite rankings.
      </p>

      <div class="cover-stats">
        <div class="cover-stat">
          <div class="cover-stat-val">${countries.length}</div>
          <div class="cover-stat-lbl">Sovereign European countries<br>(EU-27, EFTA-4 &amp; UK)</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-val">${allRegions.length}</div>
          <div class="cover-stat-lbl">Dedicated NUTS-2 &amp; statistical regional dossiers</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-val">27</div>
          <div class="cover-stat-lbl">Enabled app locales covered at 100% parity</div>
        </div>
        <div class="cover-stat">
          <div class="cover-stat-val">${totalSourceFiles}</div>
          <div class="cover-stat-lbl">Source dossiers compiled with internal cross-links</div>
        </div>
      </div>

      <div class="cover-highlights">
        <div class="cover-box">
          <div class="cover-box-title">Top 5 — Owner-Managed Baseline</div>
          ${top5Owner
            .map(
              (r, i) => `
            <div class="cover-rank-row">
              <a href="#${r.id}">${i + 1}. ${escapeHtml(r.meta.region)} <span class="rank-country">(${escapeHtml(r.meta.country)})</span></a>
              <span class="cover-rank-score">${r.meta.scores.owner_score_100}/100</span>
            </div>`,
            )
            .join('')}
        </div>
        <div class="cover-box">
          <div class="cover-box-title">Top 5 — Foreman / Crew SaaS Fit</div>
          ${top5Foreman
            .map(
              (r, i) => `
            <div class="cover-rank-row">
              <a href="#${r.id}">${i + 1}. ${escapeHtml(r.meta.region)} <span class="rank-country">(${escapeHtml(r.meta.country)})</span></a>
              <span class="cover-rank-score">${r.meta.scores.foreman_saas_100}/100</span>
            </div>`,
            )
            .join('')}
        </div>
      </div>
    </div>

    <div class="cover-foot">
      <span>Prepared from research/markets/ · Zero omissions · Working internal PDF links &amp; outline</span>
      <span>December 2026</span>
    </div>
  </section>`);

  // 5b. Table of Contents Page
  parts.push(`
  <section class="toc-page" id="toc">
    <div class="toc-header">
      <h1>Table of Contents</h1>
      <span class="toc-badge">32 Countries · 251 Regions · Interactive Internal Links</span>
    </div>

    <div class="toc-group-title">Part I — Overview &amp; Pan-European Master Index</div>
    <div class="toc-front-grid">
      <a class="toc-front-link" href="#doc-markets-index"><span>Markets Overview</span><small>Executive entry point</small></a>
      <a class="toc-front-link" href="#doc-europe-index"><span>Pan-European Master Index</span><small>Scope &amp; summary</small></a>
      <a class="toc-front-link" href="#europe-scope-methodology"><span>Methodology &amp; Score Formulas</span><small>8 criteria · 4 composites</small></a>
      <a class="toc-front-link" href="#europe-locale-matrix"><span>App-Locale Coverage Matrix</span><small>All 27 enabled locales</small></a>
      <a class="toc-front-link" href="#europe-country-directory"><span>32-Country Directory</span><small>Ranked landscape table</small></a>
      <a class="toc-front-link" href="#europe-top25"><span>Pan-European Top-25 Rankings</span><small>4 strategic lenses</small></a>
      <a class="toc-front-link" href="#europe-all-251"><span>Complete 251-Region Directory</span><small>Full Pan-European matrix</small></a>
    </div>

    <div class="toc-group-title">Part II — Country Baselines &amp; Regional Dossiers (Ranked by Best Owner /100)</div>
    <div class="toc-countries-grid">
      ${countries
        .map(
          (c) => `
        <a class="toc-country-row" href="#${c.id}">
          <span class="toc-rank">${String(c.rank).padStart(2, '0')}</span>
          <span class="toc-cname">${escapeHtml(c.name)} <span class="toc-iso">${escapeHtml(c.iso2)}</span></span>
          <span class="toc-meta">${c.regionCount} ${c.regionCount === 1 ? 'region' : 'regions'}</span>
          <span class="toc-score">${c.bestOwner}</span>
        </a>`,
        )
        .join('')}
    </div>
  </section>`);

  // 5c. Markets Overview (research/markets/index.md)
  parts.push(`
  <section class="doc-section" id="doc-markets-index">
    <div class="section-kicker">Part I · Markets Overview</div>
    ${renderMarkdown(stripLeadingBreadcrumb(marketsIndexMd), 'index.md')}
  </section>`);

  // 5d. Pan-European Master Index (research/markets/europe/index.md)
  const europeParts = splitEuropeIndex(stripLeadingBreadcrumb(europeIndexMd));

  parts.push(`
  <section class="doc-section" id="doc-europe-index">
    <div class="section-kicker">Part I · Pan-European Master Index</div>
    ${renderMarkdown(europeParts.introAndMethod, 'europe/index.md', {
      headingIds: {
        'Scope &amp; Methodology': 'europe-scope-methodology',
        'App-Locale Coverage Matrix (All 27 Enabled Locales)': 'europe-locale-matrix',
      },
    })}
  </section>`);

  parts.push(`
  <section class="wide-section" id="europe-country-directory">
    <div class="section-kicker">Pan-European Master Index · 32 Sovereign Markets</div>
    ${renderMarkdown(europeParts.countryDirectory, 'europe/index.md')}
  </section>`);

  parts.push(`
  <section class="wide-section" id="europe-top25">
    <div class="section-kicker">Pan-European Master Index · Strategic Top-25 Rankings</div>
    ${renderMarkdown(`${europeParts.top25Intro}\n\n${europeParts.top25Tables[0]!}`, 'europe/index.md')}
    ${europeParts.top25Tables
      .slice(1)
      .map(
        (tbl) => `
    <div class="wide-subpage">
      <div class="section-kicker">Pan-European Master Index · Strategic Top-25 Rankings</div>
      ${renderMarkdown(tbl, 'europe/index.md')}
    </div>`,
      )
      .join('')}
  </section>`);

  parts.push(`
  <section class="wide-section" id="europe-all-251">
    <div class="section-kicker">Pan-European Master Index · Full 251-Region Matrix</div>
    ${renderMarkdown(europeParts.allRegionsDirectory, 'europe/index.md')}
  </section>`);

  // 5e. All 32 Countries in exact ranked order + their regional dossiers sorted by owner_score_100 desc
  for (const country of countries) {
    const cleanCountryMd = stripLeadingBreadcrumb(country.indexMd);
    const { headerAndProfile, scorecardSection, synthesisSection } = splitCountryIndex(cleanCountryMd, country.indexRelPath);
    const countryHeadingMatch = headerAndProfile.match(/^#\s+(.+)$/m);
    const countryTitle = countryHeadingMatch?.[1]?.trim() ?? `${country.name} — Regional Market Research Index`;
    const headerWithoutH1 = headerAndProfile.replace(/^#\s+[^\n]+\r?\n+/, '');

    parts.push(`
    <section class="wide-section country-opener" id="${country.id}">
      <div class="country-banner">
        <div class="country-banner-left">
          <div class="section-kicker">Country ${String(country.rank).padStart(2, '0')} of ${countries.length} · ${escapeHtml(country.bloc)} · ${escapeHtml(country.iso2)}</div>
          <h1>${escapeHtml(countryTitle)}</h1>
        </div>
        <div class="country-pills">
          <span class="country-pill dark">Best Owner ${country.bestOwner}/100</span>
          <span class="country-pill">${country.regionCount} Regions</span>
          <span class="country-pill">Locales: ${escapeHtml(country.localesRaw)}</span>
          <a class="int-link country-pill" href="#europe-country-directory">↑ Directory</a>
          <a class="int-link country-pill" href="#toc">↑ TOC</a>
        </div>
      </div>
      ${renderMarkdown(headerWithoutH1, country.indexRelPath)}
      ${renderMarkdown(scorecardSection, country.indexRelPath)}
    </section>`);

    parts.push(`
    <section class="doc-section country-synthesis">
      <div class="synthesis-topbar">
        <span><strong>${escapeHtml(country.name)}</strong> (${escapeHtml(country.iso2)}) · National Baseline Synthesis</span>
        <span><a class="int-link" href="#${country.id}">↑ ${escapeHtml(country.name)} Scorecard</a> · <a class="int-link" href="#toc">↑ TOC</a></span>
      </div>
      ${renderMarkdown(synthesisSection, country.indexRelPath)}
    </section>`);

    for (const region of country.regions) {
      parts.push(`
      <article class="region-doc" id="${region.id}">
        ${renderRegionHeader(region, country)}
        <div class="region-body">
          ${renderMarkdown(region.bodyMd, region.relPath, { headingShift: 1 })}
        </div>
      </article>`);
    }
  }

  const fullHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:;">
  <title>${escapeHtml(bookTitle)}</title>
  <style>${css}</style>
</head>
<body>
${parts.join('\n')}
</body>
</html>`;

  // 6. Verify ZERO unresolved relative .md links and 100% valid internal #anchor targets!
  const allIds = new Set<string>();
  for (const m of fullHtml.matchAll(/\bid="([^"]+)"/g)) {
    allIds.add(m[1]!);
  }
  const brokenAnchors: string[] = [];
  const unresolvedMdLinks: string[] = [];
  let internalLinkCount = 0;
  let externalLinkCount = 0;

  for (const m of fullHtml.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
    const href = m[1]!;
    if (href.startsWith('#')) {
      internalLinkCount++;
      const id = href.slice(1);
      if (!allIds.has(id)) brokenAnchors.push(href);
    } else if (/^https?:\/\//i.test(href)) {
      externalLinkCount++;
    } else {
      unresolvedMdLinks.push(href);
    }
  }

  if (brokenAnchors.length > 0) {
    throw new Error(`Broken internal anchor links (${brokenAnchors.length}): ${brokenAnchors.slice(0, 10).join(', ')}`);
  }
  if (unresolvedMdLinks.length > 0) {
    throw new Error(`Unresolved non-HTTP links (${unresolvedMdLinks.length}): ${unresolvedMdLinks.slice(0, 10).join(', ')}`);
  }
  if (/<del\b/i.test(fullHtml)) {
    throw new Error('Unexpected <del> tag in rendered HTML (check strikethrough handling).');
  }
  const textOnly = fullHtml.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ');
  if (/\*\*[^*\n]+\*\*/.test(textOnly)) {
    throw new Error('Leaked raw **bold** markdown syntax detected in rendered HTML.');
  }

  // 7. Locate existing local Chromium and render PDF with document outline bookmarks.
  const candidates = [
    process.env.PLANNEARBY_CHROMIUM ?? '',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  const playwrightCache = join(home, 'Library/Caches/ms-playwright');
  try {
    for await (const name of new Bun.Glob('chromium_headless_shell-*/chrome-headless-shell-mac-arm64/chrome-headless-shell').scan(playwrightCache)) {
      candidates.push(join(playwrightCache, name));
    }
  } catch {
    // Playwright cache directory may not exist; fall through to other candidates.
  }
  const chromium = await existing(candidates, 'Chromium');

  const htmlPath = join(temp, 'markets-europe.html');
  const tempPdfPath = join(temp, 'markets-europe.pdf');
  await Bun.write(htmlPath, fullHtml);

  const flags = [
    '--headless',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-background-networking',
    '--disable-component-update',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${join(temp, 'profile')}`,
    '--no-pdf-header-footer',
    '--generate-pdf-document-outline',
    '--virtual-time-budget=15000',
    `--print-to-pdf=${tempPdfPath}`,
    pathToFileURL(htmlPath).href,
  ];

  await runCommand([chromium, ...flags], 300);

  const pdfFile = Bun.file(tempPdfPath);
  if (pdfFile.size < 500_000 || !(await pdfFile.slice(0, 5).text()).startsWith('%PDF-')) {
    throw new Error(`Chromium produced an invalid or unexpectedly small PDF (${pdfFile.size} bytes).`);
  }

  // 8. Verify no source files changed during export before writing final PDF.
  for (const [relPath, original] of sources) {
    const current = await Bun.file(join(marketsDir, relPath)).text();
    if (sha256(current) !== sha256(original)) {
      throw new Error(`Source file changed during export: ${relPath}. Re-run export.`);
    }
  }

  await mkdir(dirname(outputPdf), { recursive: true });
  await Bun.write(outputPdf, pdfFile);

  const finalSize = Bun.file(outputPdf).size;
  console.log(
    JSON.stringify(
      {
        title: bookTitle,
        source: relative(root, marketsDir) || '.',
        output: relative(root, outputPdf),
        bytes: finalSize,
        sizeMB: Number((finalSize / 1024 / 1024).toFixed(2)),
        sourceFiles: totalSourceFiles,
        countries: countries.length,
        regions: allRegions.length,
        internalLinks: internalLinkCount,
        externalLinks: externalLinkCount,
        htmlBytes: Buffer.byteLength(fullHtml, 'utf8'),
      },
      null,
      2,
    ),
  );
} finally {
  for (const child of running) child.kill('SIGTERM');
  await Promise.all([...running].map((child) => child.exited));
  await rm(temp, { recursive: true, force: true });
}
