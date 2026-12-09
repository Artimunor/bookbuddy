import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dir, "..");
const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    screensDir: { type: "string", required: true },
    compareDir: { type: "string", required: true },
    afterDir: { type: "string", required: true },
    out: { type: "string", default: "exports/plannearby-design.neon.pdf" },
  },
});

const screensDir = resolve(values.screensDir);
const compareDir = resolve(values.compareDir);
const afterDir = resolve(values.afterDir);
const outPdf = resolve(root, values.out);
await mkdir(resolve(outPdf, ".."), { recursive: true });

// Safety guardrail: never overwrite an existing non-.neon.pdf export.
if (!basename(outPdf).endsWith(".neon.pdf")) {
  throw new Error(`Refusing to write non-.neon.pdf path: ${outPdf}`);
}

const bin = "/Users/arti/Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell";

// Parse screen names & purposes from design-fable/screens/inventory.md
const inventoryMd = await readFile(join(root, "design-fable/screens/inventory.md"), "utf8");
const meta = new Map<string, { name: string; purpose: string }>();
for (const line of inventoryMd.split("\n")) {
  const m = line.match(/^\|\s*(?:\*\*)?([CFWSPL]-\d{2})(?:\*\*)?(?:\s*★)?\s*\|\s*([^|]+)\|\s*([^|]+)\|\s*([^|]+)\|/);
  if (m) {
    meta.set(m[1]!, { name: m[2]!.trim(), purpose: m[4]!.trim() });
  }
}

const manifest = JSON.parse(await readFile(join(screensDir, "manifest.json"), "utf8")) as Array<{
  name: string;
  file: string;
  bytes: number;
}>;

type ScreenEntry = { id: string; state: string; name: string; purpose: string; file: string; darkField: boolean };
const screens: ScreenEntry[] = manifest
  .map((item) => {
    const parts = item.name.split("__");
    const id = parts[0]!;
    const state = parts[1] ?? "default";
    const info = meta.get(id) ?? { name: id, purpose: "" };
    const darkField = id === "W-01" || id === "W-04" || id === "W-06";
    return { id, state, name: info.name, purpose: info.purpose, file: item.file, darkField };
  })
  .sort((a, b) => {
    const order = "CFWSPL";
    const oa = order.indexOf(a.id[0]!);
    const ob = order.indexOf(b.id[0]!);
    if (oa !== ob) return oa - ob;
    return a.id.localeCompare(b.id);
  });

const chapters = [
  { prefix: "C", code: "01", title: "Customer Experience", subtitle: "Home, requests, quotes, live visit tracking, completion sign-off, billing, and bookings" },
  { prefix: "F", code: "02", title: "Foreman Operations", subtitle: "Live dispatch, job control, crew roster, own-crew cover search, site logs, and wrap-up" },
  { prefix: "W", code: "03", title: "Worker Field Mode", subtitle: "Glove-ready high-contrast field ergonomics, Dark+Field polarity, cover offers, and location-free attendance" },
  { prefix: "S", code: "04", title: "Shared Foundations", subtitle: "Auth, invitations, multi-role identity, multilingual twin-pane chat, notifications, media, and privacy" },
  { prefix: "P", code: "05", title: "Provider Admin", subtitle: "Business overview, foreman handoffs, commercial review, billing reconciliation, and eligibility" },
  { prefix: "L", code: "06", title: "Later Sessions", subtitle: "Browseable local classes, appointments, slot holds, and session host rosters" },
] as const;

const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function chunk<T>(arr: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

const swatches = [
  { name: "Botanical Alabaster", hex: "#F3F8F5", role: "Light canvas · airy crisp contrast with Pine", darkText: true },
  { name: "Botanical Pine", hex: "#0F5E45", role: "Primary brand, gradient CTAs, tabs & rails · 7.9:1 AAA", darkText: false },
  { name: "Deep Evergreen", hex: "#091D17", role: "Radial-lit LiveCapsule surface & hero contrast · 17.5:1", darkText: false },
  { name: "Electric Volt Lime", hex: "#D8FA3A", role: "Live beacons, Field CTAs & overhead studio glow · 16.3:1", darkText: true },
  { name: "Evergreen Obsidian", hex: "#07110E", role: "Dark mode canvas · glare-free studio obsidian", darkText: false },
  { name: "Luminous Mint-Pine", hex: "#5EE4B6", role: "Dark mode primary brand, glass rings & rails · 12.6:1", darkText: true },
];

const comparePages = [
  { file: "compare-7-live-map.png", title: "New Feature — Uber-Style 2-Way Live Arrival Map & Privacy" },
  { file: "compare-1-customer-welcome.png", title: "Before vs. After — Customer, Welcome & Tab Chrome" },
  { file: "compare-2-foreman-crew.png", title: "Before vs. After — Foreman Operations & Crew Roster" },
  { file: "compare-3-worker-field.png", title: "Before vs. After — Worker Field Mode & Cover Offer" },
  { file: "compare-4-admin-account.png", title: "Before vs. After — Provider Admin & Account Settings" },
  { file: "compare-5-comms-sessions.png", title: "Before vs. After — Notifications, Chat & Sessions" },
  { file: "compare-6-ui-systems.png", title: "Before vs. After — Mobile UI Kit & Web Portal Gallery" },
];

// Calculate page numbers dynamically for TOC
let pageCursor = 1;
const tocEntries: Array<{ code: string; title: string; count: string; page: number }> = [];
pageCursor += 1; // Cover = 1
pageCursor += 1; // TOC = 2
tocEntries.push({ code: "DS", title: "Pine & Volt Design System & Studio Lighting", count: "Pine · Evergreen · Volt", page: pageCursor });
pageCursor += 1; // Design system = 3
tocEntries.push({ code: "Δ", title: "2-Way Live Arrival Map & Visual Comparisons", count: "7 comparison plates", page: pageCursor });
pageCursor += comparePages.length;

const chapterPagesHtml: string[] = [];
for (const ch of chapters) {
  const list = screens.filter((s) => s.id.startsWith(ch.prefix));
  const groups = chunk(list, 4);
  tocEntries.push({ code: ch.code, title: ch.title, count: `${list.length} screens`, page: pageCursor });
  groups.forEach((group, groupIndex) => {
    const pNum = pageCursor++;
    chapterPagesHtml.push(`
      <section class="page light-page">
        <div class="page-head">
          <div>
            <div class="kicker-dark">Chapter ${ch.code} · ${esc(ch.title)}</div>
            <h2>${groupIndex === 0 ? esc(ch.title) : `${esc(ch.title)} (cont.)`}</h2>
            <p class="head-sub">${esc(ch.subtitle)}</p>
          </div>
          <div class="page-meta">${esc(group[0]!.id)} – ${esc(group[group.length - 1]!.id)}</div>
        </div>
        <div class="phones-row">
          ${group.map((s) => `
            <div class="screen-card">
              <div class="screen-head">
                <span class="id-pill">${esc(s.id)}</span>
                <span class="state-pill ${s.darkField ? "dark-field" : ""}">${esc(s.state)}${s.darkField ? " · dark+field" : ""}</span>
              </div>
              <div class="bezel ${s.darkField ? "bezel-neon" : ""}">
                <div class="notch"></div>
                <img src="file://${s.file}" alt="${esc(s.id)}">
              </div>
              <div class="screen-foot">
                <div class="screen-name">${esc(s.name)}</div>
                <div class="screen-purpose">${esc(s.purpose)}</div>
              </div>
            </div>
          `).join("")}
        </div>
        <div class="page-foot">
          <span>Plan Nearby · Beacon Neon Edition</span>
          <span>Live rendered screens · ${screens.length} surfaces</span>
          <span>Page ${pNum}</span>
        </div>
      </section>
    `);
  });
}

// Appendix: Web Portal UI Gallery page
tocEntries.push({ code: "WEB", title: "Web Customer Portal — Beacon UI Gallery", count: "Specimen & code-split build", page: pageCursor });
const webPageNum = pageCursor++;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Plan Nearby — Beacon Neon Edition</title>
<style>
  @page { size: A4 landscape; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif;
    background: #07110E;
    color: #091813;
  }
  .page {
    width: 297mm;
    height: 210mm;
    position: relative;
    overflow: hidden;
    page-break-after: always;
    break-after: page;
    display: flex;
    flex-direction: column;
  }
  .page:last-child { page-break-after: auto; break-after: auto; }

  /* Cover Page */
  .cover {
    background: radial-gradient(circle at 76% 14%, rgba(216, 250, 58, 0.20), transparent 46%),
                radial-gradient(circle at 14% 88%, rgba(15, 94, 69, 0.34), transparent 52%),
                #07110E;
    color: #F1F8F5;
    padding: 16mm 18mm;
    justify-content: space-between;
  }
  .cover-top { display: flex; justify-content: space-between; align-items: center; }
  .brand-mark { display: flex; align-items: center; gap: 12px; }
  .beacon-dot {
    width: 38px; height: 38px; border-radius: 999px; background: #0F1E19;
    border: 1.5px solid rgba(216, 250, 58, 0.52);
    display: grid; place-items: center;
  }
  .brand-name { font-size: 16pt; font-weight: 800; letter-spacing: -0.02em; }
  .edition-pill {
    font-size: 8.5pt; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase;
    padding: 6px 14px; border-radius: 999px; background: #D8FA3A; color: #07110E;
  }
  .cover-main { display: grid; grid-template-columns: 1.18fr 1fr; gap: 11mm; align-items: center; }
  .cover h1 { font-size: 36pt; font-weight: 800; line-height: 1.04; letter-spacing: -0.035em; margin-bottom: 5mm; }
  .cover h1 span { color: #D8FA3A; }
  .cover-lead { font-size: 11.5pt; line-height: 1.55; color: #ACC6BC; max-width: 128mm; margin-bottom: 7mm; }
  .stats-row { display: grid; grid-template-columns: 0.85fr 1.4fr 1.05fr 0.9fr; gap: 3.5mm; }
  .stat { background: #0E1F19; border: 1px solid rgba(94, 228, 182, 0.2); border-radius: 12px; padding: 3.2mm; }
  .stat-val { font-size: 14pt; font-weight: 800; color: #D8FA3A; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .stat-lbl { font-size: 7.5pt; color: #ACC6BC; margin-top: 3px; line-height: 1.3; }
  .cover-phones { display: flex; gap: 5mm; justify-content: flex-end; align-items: center; }
  .hero-bezel {
    width: 49mm; height: 105mm; border-radius: 26px; padding: 3px;
    background: #0B1B15;
    border: 2px solid #D8FA3A;
    overflow: hidden;
    position: relative;
    z-index: 2;
  }
  .hero-bezel.secondary {
    width: 44mm; height: 95mm;
    background: #0B1B15;
    border: 1.5px solid rgba(94, 228, 182, 0.35);
    margin-top: 10mm;
    z-index: 1;
  }
  .hero-bezel img { width: 100%; height: 100%; object-fit: cover; object-position: top; border-radius: 22px; display: block; }
  .cover-foot {
    display: flex; justify-content: space-between; border-top: 1px solid #1E3B31;
    padding-top: 4mm; font-size: 8.5pt; color: #7DA396;
  }

  /* Light Pages (TOC, Design System, Chapters, Web) */
  .light-page {
    background: radial-gradient(ellipse 75% 28% at 50% -6%, rgba(15, 94, 69, 0.08), transparent 65%), #F3F8F5;
    color: #091813;
    padding: 10mm 13mm 8mm;
    justify-content: space-between;
  }
  .page-head {
    display: flex; justify-content: space-between; align-items: flex-end;
    border-bottom: 1.5px solid #D2E2DA; padding-bottom: 3.5mm; margin-bottom: 4mm;
  }
  .kicker-dark {
    font-size: 7.5pt; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase;
    color: #0F5E45; margin-bottom: 1.5mm;
  }
  .page-head h2 { font-size: 18pt; font-weight: 800; letter-spacing: -0.025em; line-height: 1.1; }
  .head-sub { font-size: 8.5pt; color: #3F594F; margin-top: 1.2mm; }
  .page-meta {
    font-size: 8.5pt; font-weight: 700; padding: 4px 11px; border-radius: 999px;
    background: #091D17; color: #D8FA3A; font-variant-numeric: tabular-nums;
  }
  .page-foot {
    display: flex; justify-content: space-between; align-items: center;
    border-top: 1px solid #D2E2DA; padding-top: 2.5mm; margin-top: 3mm;
    font-size: 7.5pt; color: #3F594F; font-variant-numeric: tabular-nums;
  }

  /* TOC Page */
  .toc-grid { display: grid; grid-template-columns: 1.15fr 1fr; gap: 10mm; flex: 1; align-items: start; }
  .toc-list { display: flex; flex-direction: column; gap: 2.8mm; }
  .toc-row {
    display: grid; grid-template-columns: 13mm 1fr auto auto; align-items: center; gap: 3mm;
    background: #FFFFFF; border: 1px solid #D2E2DA; border-radius: 10px; padding: 2.8mm 3.5mm;
  }
  .toc-code {
    font-size: 8pt; font-weight: 800; text-align: center; padding: 3px 0; border-radius: 6px;
    background: #091D17; color: #D8FA3A;
  }
  .toc-title { font-size: 9.5pt; font-weight: 700; }
  .toc-count { font-size: 8pt; color: #3F594F; }
  .toc-page { font-size: 9pt; font-weight: 800; color: #0F5E45; min-width: 10mm; text-align: right; font-variant-numeric: tabular-nums; }
  .summary-box {
    background: radial-gradient(ellipse 85% 45% at 50% -10%, rgba(216, 250, 58, 0.14), transparent 65%), #091D17;
    color: #F1F8F5; border-radius: 14px; padding: 5.5mm; border: 1px solid rgba(216, 250, 58, 0.18);
    display: flex; flex-direction: column; gap: 3.5mm;
  }
  .summary-box h3 { font-size: 11.5pt; font-weight: 800; color: #D8FA3A; }
  .summary-item { border-top: 1px solid #1E3D33; padding-top: 2.8mm; }
  .summary-item strong { display: block; font-size: 8.8pt; color: #FFFFFF; margin-bottom: 1mm; }
  .summary-item p { font-size: 7.8pt; line-height: 1.4; color: #A5C4B8; }

  /* Design System Page */
  .ds-grid { display: grid; grid-template-columns: 1fr 1.35fr; gap: 7mm; flex: 1; min-height: 0; }
  .swatch-list { display: grid; grid-template-columns: 1fr 1fr; gap: 3mm; align-content: start; }
  .swatch {
    border-radius: 11px; padding: 3.5mm; border: 1px solid rgba(9, 24, 19, 0.14);
    display: flex; flex-direction: column; justify-content: space-between; min-height: 27mm;
  }
  .swatch-name { font-size: 8.5pt; font-weight: 800; }
  .swatch-hex { font-size: 8pt; font-family: ui-monospace, SFMono-Regular, monospace; font-weight: 700; opacity: 0.85; }
  .swatch-role { font-size: 7pt; line-height: 1.3; opacity: 0.84; margin-top: 1.5mm; }
  .wcag-card {
    grid-column: 1 / -1; background: #FFFFFF; border: 1px solid #D2E2DA; border-radius: 11px; padding: 3.5mm;
  }
  .wcag-card h4 { font-size: 8.5pt; font-weight: 800; margin-bottom: 1.5mm; }
  .wcag-card p { font-size: 7.6pt; line-height: 1.45; color: #3F594F; }
  .kit-frame {
    background: #FFFFFF; border: 1px solid #D2E2DA; border-radius: 12px; overflow: hidden;
    display: flex; align-items: center; justify-content: center; height: 100%;
  }
  .kit-frame img { width: 100%; height: 100%; object-fit: contain; display: block; }

  /* Comparison Full-Bleed Dark Page */
  .compare-page {
    background: #07110E;
    padding: 5mm 7mm 4mm;
    justify-content: space-between;
  }
  .compare-img-wrap { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 0; }
  .compare-img-wrap img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 8px; }
  .compare-foot {
    display: flex; justify-content: space-between; font-size: 7.5pt; color: #7DA396;
    padding-top: 2mm; border-top: 1px solid #1E3B31;
  }

  /* 4-up Screen Gallery Row */
  .phones-row {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 5mm; flex: 1; align-items: stretch;
  }
  .screen-card {
    background: #FFFFFF; border: 1px solid #D2E2DA; border-radius: 13px; padding: 3.2mm;
    display: flex; flex-direction: column; align-items: center; justify-content: space-between; gap: 2.2mm;
  }
  .screen-head { width: 100%; display: flex; justify-content: space-between; align-items: center; gap: 2mm; }
  .id-pill {
    font-size: 7.5pt; font-weight: 800; padding: 2px 7px; border-radius: 6px;
    background: #091D17; color: #D8FA3A;
  }
  .state-pill {
    font-size: 6.8pt; font-weight: 700; padding: 2px 7px; border-radius: 999px;
    background: #E6F0EB; color: #0A4C37; max-width: 42mm; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .state-pill.dark-field { background: #091D17; color: #D8FA3A; }
  .bezel {
    width: 55.5mm; height: 120mm; border-radius: 20px; padding: 3px; position: relative;
    background: #0B1B15;
    border: 1.5px solid #2B4A3F;
    overflow: hidden;
  }
  .bezel-neon {
    border: 2px solid #D8FA3A;
  }
  .bezel img {
    width: 100%; height: 100%; object-fit: cover; object-position: top;
    border-radius: 17px; display: block; background: #F3F8F5;
  }
  .screen-foot { width: 100%; text-align: left; }
  .screen-name { font-size: 8.5pt; font-weight: 800; color: #091813; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .screen-purpose {
    font-size: 6.9pt; line-height: 1.3; color: #3F594F; margin-top: 1px;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    min-height: 18px;
  }

  /* Web Gallery Appendix */
  .web-wrap {
    flex: 1; background: #FFFFFF; border: 1px solid #D2E2DA; border-radius: 13px; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
  }
  .web-wrap img { width: 100%; height: 100%; object-fit: contain; display: block; }
</style>
</head>
<body>

  <!-- PAGE 1: COVER -->
  <section class="page cover">
    <div class="cover-top">
      <div class="brand-mark">
        <div class="beacon-dot">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#D7F53A" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5M19.1 4.9c3.9 3.9 3.9 10.2 0 14.1M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5"/>
            <circle cx="12" cy="12" r="2" fill="#D7F53A"/>
          </svg>
        </div>
        <span class="brand-name">Plan Nearby</span>
      </div>
      <span class="edition-pill">Pine &amp; Volt · Neon Edition</span>
    </div>

    <div class="cover-main">
      <div>
        <h1>Service industry,<br><span>rendered live.</span></h1>
        <p class="cover-lead">
          Pine &amp; Volt design system (Botanical Pine, Deep Evergreen &amp; Electric Volt Lime) with Optimus smooth studio lighting, Uber-style 2-Way Live Arrival Map, and complete Before/After engineering catalog across Customer, Foreman, Worker Field, Provider Admin, and Web Portal surfaces.
        </p>
        <div class="stats-row">
          <div class="stat"><div class="stat-val">${screens.length}</div><div class="stat-lbl">Live rendered mobile screens</div></div>
          <div class="stat"><div class="stat-val">439/439</div><div class="stat-lbl">Automated tests passing</div></div>
          <div class="stat"><div class="stat-val">2-Way</div><div class="stat-lbl">Opt-in live arrival map</div></div>
          <div class="stat"><div class="stat-val">AAA</div><div class="stat-lbl">WCAG contrast verified</div></div>
        </div>
      </div>
      <div class="cover-phones">
        <div class="hero-bezel secondary"><img src="file://${join(afterDir, "F-05__live.png")}" alt="F-05"></div>
        <div class="hero-bezel"><img src="file://${join(afterDir, "C-09__on-the-way.png")}" alt="C-09"></div>
        <div class="hero-bezel secondary"><img src="file://${join(afterDir, "L-01__results.png")}" alt="L-01"></div>
      </div>
    </div>

    <div class="cover-foot">
      <span>Generated from live Expo &amp; Vite builds · ${esc(basename(outPdf))}</span>
      <span>Original reference PDFs preserved untouched</span>
    </div>
  </section>

  <!-- PAGE 2: TOC & ENGINEERING SUMMARY -->
  <section class="page light-page">
    <div class="page-head">
      <div>
        <div class="kicker-dark">Contents &amp; Release Notes</div>
        <h2>Table of Contents</h2>
        <p class="head-sub">All 75 live screens from the improved Expo app alongside design tokens, Before/After plates, and the Web UI Gallery</p>
      </div>
      <div class="page-meta">${webPageNum} Pages</div>
    </div>
    <div class="toc-grid">
      <div class="toc-list">
        ${tocEntries.map((e) => `
          <div class="toc-row">
            <span class="toc-code">${esc(e.code)}</span>
            <span class="toc-title">${esc(e.title)}</span>
            <span class="toc-count">${esc(e.count)}</span>
            <span class="toc-page">p. ${e.page}</span>
          </div>
        `).join("")}
      </div>
      <div class="summary-box">
        <h3>Key Improvements in Pine &amp; Volt Edition</h3>
        <div class="summary-item">
          <strong>Pine, Evergreen &amp; Volt + Optimus Studio Lighting</strong>
          <p>Unified the entire app on Botanical Alabaster (#F3F8F5), Botanical Pine (#0F5E45), Deep Evergreen (#091D17), and Electric Volt Lime (#D8FA3A) with overhead radial spotlights, vertical glass card sheens, hairline-divided KPI strips, translucent ringed pills, and glowing gradient CTAs.</p>
        </div>
        <div class="summary-item">
          <strong>Uber-Style 2-Way Live Arrival Map</strong>
          <p>Added opt-in live geolocation sharing (PUT/DELETE /visits/:id/live-location) with Web Mercator real-street tiles + botanical vector fallback, foreman-represents-crew privacy, 15m TTL, and auto-purge SQLite triggers on check-in.</p>
        </div>
        <div class="summary-item">
          <strong>Critical Functional &amp; Security Bug Fixes</strong>
          <p>Fixed web live WebSocket 5-min lease silent disconnect, single-part media recovery 404, Provider Jobs 401 receipt discard, dark-mode Field wipeout, OfferClock ring bug, broken routes, and unified 40+ SVG icons.</p>
        </div>
        <div class="summary-item">
          <strong>Performance &amp; Bundle Optimization</strong>
          <p>Code-split all 22 web portal routes (791 kB → 232 kB initial JS), memoized API WebCrypto HMAC/AES key imports, cached Intl formatters, and added shared Web Mercator math &amp; parallel workspace typecheck.</p>
        </div>
      </div>
    </div>
    <div class="page-foot">
      <span>Plan Nearby · Beacon Neon Edition</span>
      <span>Contents</span>
      <span>Page 2</span>
    </div>
  </section>

  <!-- PAGE 3: DESIGN SYSTEM -->
  <section class="page light-page">
    <div class="page-head">
      <div>
        <div class="kicker-dark">Design System · Pine &amp; Volt Tokens</div>
        <h2>Pine, Evergreen &amp; Volt Multi-Mode UI Kit</h2>
        <p class="head-sub">Botanical Alabaster daylight glow, Pine gradient primary actions, radial-lit Deep Evergreen live capsules, and Electric Volt Lime beacons verified across Light, Dark, and Field modes</p>
      </div>
      <div class="page-meta">WCAG 2.2 AA/AAA</div>
    </div>
    <div class="ds-grid">
      <div class="swatch-list">
        ${swatches.map((s) => `
          <div class="swatch" style="background:${s.hex}; color:${s.darkText ? "#091813" : "#F1F8F5"};">
            <div>
              <div class="swatch-name">${esc(s.name)}</div>
              <div class="swatch-hex">${esc(s.hex)}</div>
            </div>
            <div class="swatch-role">${esc(s.role)}</div>
          </div>
        `).join("")}
        <div class="wcag-card">
          <h4>Verified Accessibility Guardrails</h4>
          <p>Every token pair passes automated WCAG 2.2 contrast validation (<code>bun run tokens:check</code>), including the newly enforced dark-mode <code>jobLine.neutral.currentRing</code> boundary check (15.2:1). Reduced-motion preferences suppress stamp enter, rail spring, and live pulse animations across web and native.</p>
        </div>
      </div>
      <div class="kit-frame">
        <img src="file://${join(afterDir, "ui-kit-live.png")}" alt="Mobile UI Kit">
      </div>
    </div>
    <div class="page-foot">
      <span>Plan Nearby · Beacon Neon Edition</span>
      <span>Design System</span>
      <span>Page 3</span>
    </div>
  </section>

  <!-- PAGES 4-9: BEFORE VS AFTER COMPARISONS -->
  ${comparePages.map((c, idx) => `
    <section class="page compare-page">
      <div class="compare-img-wrap">
        <img src="file://${join(compareDir, c.file)}" alt="${esc(c.title)}">
      </div>
      <div class="compare-foot">
        <span>Plan Nearby · Beacon Neon Edition</span>
        <span>${esc(c.title)}</span>
        <span>Page ${4 + idx}</span>
      </div>
    </section>
  `).join("")}

  <!-- CHAPTERS 1-6: ALL 75 LIVE SCREENS -->
  ${chapterPagesHtml.join("")}

  <!-- APPENDIX: WEB PORTAL UI GALLERY -->
  <section class="page light-page">
    <div class="page-head">
      <div>
        <div class="kicker-dark">Appendix · Web Customer Portal</div>
        <h2>Pine &amp; Volt Web UI Gallery &amp; Live Arrival Map</h2>
        <p class="head-sub">Interactive 2-way Web Mercator arrival map specimen, Botanical Pine active nav &amp; ringed badges, radial-lit live capsules, and 70.7% smaller initial JS bundle</p>
      </div>
      <div class="page-meta">Web Specimen</div>
    </div>
    <div class="web-wrap">
      <img src="file://${join(afterDir, "web-gallery.png")}" alt="Web Portal UI Gallery">
    </div>
    <div class="page-foot">
      <span>Plan Nearby · Beacon Neon Edition</span>
      <span>Web Customer Portal</span>
      <span>Page ${webPageNum}</span>
    </div>
  </section>

</body>
</html>`;

const htmlPath = "/tmp/bb-neon-book.html";
await writeFile(htmlPath, html);

const proc = Bun.spawn([
  bin,
  "--headless",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--no-pdf-header-footer",
  "--virtual-time-budget=8000",
  `--print-to-pdf=${outPdf}`,
  `file://${htmlPath}`,
], { stdout: "pipe", stderr: "pipe" });

const stderr = await new Response(proc.stderr).text();
const code = await proc.exited;
if (code !== 0) {
  console.error(stderr);
  process.exit(code);
}

const bytes = Bun.file(outPdf).size;
console.log(JSON.stringify({
  outPdf,
  pages: webPageNum,
  screens: screens.length,
  sizeMB: Number((bytes / 1024 / 1024).toFixed(2)),
}, null, 2));
