import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, relative, resolve } from "node:path";

type SharpInstance = {
  resize(width: number, height: number): SharpInstance;
  flatten(options: { background: string }): SharpInstance;
  removeAlpha(): SharpInstance;
  ensureAlpha(): SharpInstance;
  composite(inputs: Array<{ input: Buffer; blend?: string }>): SharpInstance;
  png(options?: { compressionLevel?: number }): SharpInstance;
  toBuffer(): Promise<Buffer>;
};
type SharpFn = (input: Buffer) => SharpInstance;

const root = resolve(import.meta.dir, "..");
const mobileIconsDir = resolve(root, "apps/mobile/assets/icons");
const webPublicDir = resolve(root, "apps/web/public");
const checkOnly = Bun.argv.includes("--check");

function loadSharp(): SharpFn {
  const fromMobile = createRequire(resolve(root, "apps/mobile/package.json"));
  const expoEntry = fromMobile.resolve("expo");
  const fromExpo = createRequire(expoEntry);
  const cliEntry = fromExpo.resolve("@expo/cli");
  const fromCli = createRequire(cliEntry);
  const imageUtilsEntry = fromCli.resolve("@expo/image-utils");
  const fromImageUtils = createRequire(imageUtilsEntry);
  return fromImageUtils("sharp") as SharpFn;
}

const sharp = loadSharp();

// Plan Nearby "Beacon P" geometry on a 1024x1024 master grid (Pine & Volt tokens).
// C1 tangent-continuous geometric P:
//   stem x in [286, 396] (w=110, r=55), bowl center (514, 416), outer R=214, aperture R=112,
//   concave neck fillet r=34 from (430, 630) to (396, 664).
// Bounds: x in [286, 728] (optical center 507), y in [202, 822] (center 512).
const pSilhouettePath = "M341 202 H514 A214 214 0 0 1 514 630 H430 A34 34 0 0 0 396 664 V767 A55 55 0 0 1 286 767 V257 A55 55 0 0 1 341 202 Z";
const bowlCx = 514;
const bowlCy = 416;
const apertureR = 112;
const pulseRingR = 86;
const coreR = 58;

function scaleTransform(scale: number): string {
  if (scale === 1) return "";
  return ` transform="translate(512 512) scale(${scale}) translate(-512 -512)"`;
}

function pineBackdropDefs(prefix: string): string {
  return `
    <linearGradient id="${prefix}Bg" x1="0.15" y1="0" x2="0.85" y2="1">
      <stop offset="0%" stop-color="#198261"/>
      <stop offset="52%" stop-color="#0F5E45"/>
      <stop offset="100%" stop-color="#083628"/>
    </linearGradient>
    <radialGradient id="${prefix}TopGlow" cx="50%" cy="6%" r="72%">
      <stop offset="0%" stop-color="#5EE4B6" stop-opacity="0.32"/>
      <stop offset="65%" stop-color="#187C5C" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#091D17" stop-opacity="0"/>
    </radialGradient>`;
}

function beaconMarkLight(prefix: string, scale: number, withAmbientGlow: boolean): string {
  return `<defs>
    ${withAmbientGlow ? `<radialGradient id="${prefix}LimeAmbient" cx="${bowlCx}" cy="${bowlCy}" r="260" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#D8FA3A" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#D8FA3A" stop-opacity="0"/>
    </radialGradient>` : ""}
    <linearGradient id="${prefix}PFill" x1="286" y1="202" x2="728" y2="822" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="100%" stop-color="#E4F4EC"/>
    </linearGradient>
    <linearGradient id="${prefix}WellFill" x1="${bowlCx}" y1="${bowlCy - apertureR}" x2="${bowlCx}" y2="${bowlCy + apertureR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0E2C22"/>
      <stop offset="100%" stop-color="#071712"/>
    </linearGradient>
    <linearGradient id="${prefix}LimeCore" x1="${bowlCx - coreR}" y1="${bowlCy - coreR}" x2="${bowlCx + coreR}" y2="${bowlCy + coreR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#EAFF75"/>
      <stop offset="55%" stop-color="#D8FA3A"/>
      <stop offset="100%" stop-color="#BFE61B"/>
    </linearGradient>
    <mask id="${prefix}PMask">
      <rect width="1024" height="1024" fill="black"/>
      <path d="${pSilhouettePath}" fill="white"/>
      <circle cx="${bowlCx}" cy="${bowlCy}" r="${apertureR}" fill="black"/>
    </mask>
  </defs>
  <g${scaleTransform(scale)}>
    ${withAmbientGlow ? `<rect width="1024" height="1024" fill="url(#${prefix}LimeAmbient)"/>` : ""}
    <path d="${pSilhouettePath}" fill="#052118" fill-opacity="0.22" transform="translate(0 14)"/>
    <rect width="1024" height="1024" fill="url(#${prefix}PFill)" mask="url(#${prefix}PMask)"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${apertureR}" fill="url(#${prefix}WellFill)"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${pulseRingR}" fill="none" stroke="#D8FA3A" stroke-opacity="0.42" stroke-width="12"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${coreR}" fill="url(#${prefix}LimeCore)"/>
  </g>`;
}

// 1. Primary icon (iOS Light, legacy Android, Play Store, apple-touch-icon, PWA)
function primaryIconSvg(scale = 1, squircleClip = false): string {
  const clipDef = squircleClip
    ? `<clipPath id="sq"><rect width="1024" height="1024" rx="229" ry="229"/></clipPath>`
    : "";
  const body = `<rect width="1024" height="1024" fill="url(#mainBg)"/>
    <rect width="1024" height="1024" fill="url(#mainTopGlow)"/>
    ${beaconMarkLight("main", scale, true)}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>${pineBackdropDefs("main")}${clipDef}</defs>
  ${squircleClip ? `<g clip-path="url(#sq)">${body}</g>` : body}
</svg>`;
}

// 2. iOS Dark Mode icon (transparent background per Apple HIG so iOS applies native dark backing)
const iosDarkSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="darkPFill" x1="286" y1="202" x2="728" y2="822" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#7AF3CA"/>
      <stop offset="55%" stop-color="#5EE4B6"/>
      <stop offset="100%" stop-color="#35BA8D"/>
    </linearGradient>
    <linearGradient id="darkLimeCore" x1="${bowlCx - coreR}" y1="${bowlCy - coreR}" x2="${bowlCx + coreR}" y2="${bowlCy + coreR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#ECFF7A"/>
      <stop offset="55%" stop-color="#D8FA3A"/>
      <stop offset="100%" stop-color="#C2EA1D"/>
    </linearGradient>
    <mask id="darkPMask">
      <rect width="1024" height="1024" fill="black"/>
      <path d="${pSilhouettePath}" fill="white"/>
      <circle cx="${bowlCx}" cy="${bowlCy}" r="${apertureR}" fill="black"/>
    </mask>
  </defs>
  <rect width="1024" height="1024" fill="url(#darkPFill)" mask="url(#darkPMask)"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${pulseRingR}" fill="none" stroke="#D8FA3A" stroke-opacity="0.46" stroke-width="12"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${coreR}" fill="url(#darkLimeCore)"/>
</svg>`;

// 3. iOS Tinted Mode icon (opaque grayscale on solid black; Expo strips alpha on tinted icons)
const iosTintedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="tintedPFill" x1="286" y1="202" x2="728" y2="822" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#E0E0E0"/>
      <stop offset="100%" stop-color="#ACACAC"/>
    </linearGradient>
    <mask id="tintedPMask">
      <rect width="1024" height="1024" fill="black"/>
      <path d="${pSilhouettePath}" fill="white"/>
      <circle cx="${bowlCx}" cy="${bowlCy}" r="${apertureR}" fill="black"/>
    </mask>
  </defs>
  <rect width="1024" height="1024" fill="#000000"/>
  <rect width="1024" height="1024" fill="url(#tintedPFill)" mask="url(#tintedPMask)"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${pulseRingR}" fill="none" stroke="#858585" stroke-width="12"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${coreR}" fill="#FFFFFF"/>
</svg>`;

// 4. Android Adaptive Icon layers (65% foreground scale keeps all geometry safely inside the 66dp/108dp safe circle)
const androidBackgroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>${pineBackdropDefs("ab")}</defs>
  <rect width="1024" height="1024" fill="url(#abBg)"/>
  <rect width="1024" height="1024" fill="url(#abTopGlow)"/>
</svg>`;

const androidForegroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  ${beaconMarkLight("af", 0.65, false)}
</svg>`;

// 5. Android 13+ Monochrome Themed Icon (pure white silhouette on transparent inside 66dp safe circle)
function monochromeSvg(scale: number, cutoutR: number, dotR: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <mask id="monoMask">
      <rect width="1024" height="1024" fill="black"/>
      <path d="${pSilhouettePath}" fill="white"/>
      <circle cx="${bowlCx}" cy="${bowlCy}" r="${cutoutR}" fill="black"/>
    </mask>
  </defs>
  <g${scaleTransform(scale)}>
    <rect width="1024" height="1024" fill="#FFFFFF" mask="url(#monoMask)"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${dotR}" fill="#FFFFFF"/>
  </g>
</svg>`;
}

const androidMonochromeSvg = monochromeSvg(0.65, 118, 56);
// Notification small icon scales down to 24px mdpi; larger mark and cleaner separation keep it sharp at 24dp.
const notificationIconSvg = monochromeSvg(1.22, 126, 58);

// Compact vector favicon for modern browsers (clean SVG with rounded squircle silhouette)
const webFaviconSvg = primaryIconSvg(1, true)
  .replace('width="1024" height="1024" ', "");

const webManifest = `${JSON.stringify({
  name: "Plan Nearby",
  short_name: "Plan Nearby",
  description: "Repairs and local crew visits you can follow live.",
  start_url: "/",
  display: "standalone",
  background_color: "#F3F8F5",
  theme_color: "#0F5E45",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
}, null, 2)}\n`;

interface OutputSpec {
  path: string;
  render: () => Promise<Buffer>;
}

async function renderPng(svg: string, size: number, opaqueBackground?: string): Promise<Buffer> {
  let pipeline = sharp(Buffer.from(svg)).resize(size, size);
  if (opaqueBackground) {
    pipeline = pipeline.flatten({ background: opaqueBackground }).removeAlpha();
  } else {
    pipeline = pipeline.ensureAlpha();
  }
  return pipeline.png({ compressionLevel: 9 }).toBuffer();
}

const outputs: OutputSpec[] = [
  // Mobile app icons (apps/mobile/assets/icons)
  { path: resolve(mobileIconsDir, "icon.png"), render: () => renderPng(primaryIconSvg(1, false), 1024, "#091D17") },
  { path: resolve(mobileIconsDir, "ios-dark.png"), render: () => renderPng(iosDarkSvg, 1024) },
  { path: resolve(mobileIconsDir, "ios-tinted.png"), render: () => renderPng(iosTintedSvg, 1024, "#000000") },
  { path: resolve(mobileIconsDir, "android-foreground.png"), render: () => renderPng(androidForegroundSvg, 1024) },
  { path: resolve(mobileIconsDir, "android-background.png"), render: () => renderPng(androidBackgroundSvg, 1024, "#091D17") },
  { path: resolve(mobileIconsDir, "android-monochrome.png"), render: () => renderPng(androidMonochromeSvg, 1024) },
  { path: resolve(mobileIconsDir, "notification-icon.png"), render: () => renderPng(notificationIconSvg, 96) },
  { path: resolve(mobileIconsDir, "favicon.png"), render: () => renderPng(primaryIconSvg(1, true), 48) },

  // Web & mobile browser / PWA icons (apps/web/public)
  { path: resolve(webPublicDir, "favicon.svg"), render: async () => Buffer.from(`${webFaviconSvg}\n`, "utf8") },
  { path: resolve(webPublicDir, "favicon-32x32.png"), render: () => renderPng(primaryIconSvg(1, true), 32) },
  { path: resolve(webPublicDir, "apple-touch-icon.png"), render: () => renderPng(primaryIconSvg(1, false), 180, "#091D17") },
  { path: resolve(webPublicDir, "icon-192.png"), render: () => renderPng(primaryIconSvg(1, false), 192, "#091D17") },
  { path: resolve(webPublicDir, "icon-512.png"), render: () => renderPng(primaryIconSvg(1, false), 512, "#091D17") },
  { path: resolve(webPublicDir, "icon-maskable-512.png"), render: () => renderPng(primaryIconSvg(0.8, false), 512, "#091D17") },
  { path: resolve(webPublicDir, "site.webmanifest"), render: async () => Buffer.from(webManifest, "utf8") },
];

let outOfDate = false;
for (const output of outputs) {
  const bytes = await output.render();
  const rel = relative(root, output.path);
  if (checkOnly) {
    let existing: Buffer | null = null;
    try {
      existing = readFileSync(output.path);
    } catch {
      existing = null;
    }
    if (!existing || !existing.equals(bytes)) {
      console.error(`Out of date: ${rel}`);
      outOfDate = true;
    }
  } else {
    mkdirSync(dirname(output.path), { recursive: true });
    writeFileSync(output.path, bytes);
    console.log(`Generated ${rel} (${bytes.length} bytes)`);
  }
}

if (checkOnly && outOfDate) {
  console.error("\nRun `bun run icons:build` to regenerate icon assets.");
  process.exit(1);
}
if (checkOnly) {
  console.log(`All ${outputs.length} icon assets are up to date.`);
}
