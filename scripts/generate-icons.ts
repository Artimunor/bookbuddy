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

// Plan Nearby "Teardrop-Cheek Beacon P" (B2) on a 1024x1024 master grid (Pine & Volt tokens).
// Dead-centered P silhouette: x in [292, 732] (exact optical center x = 512).
// Straight upright vertical stem x in [292, 374] (w = 82, center x = 333) tapering at the foot
// into a plumb-line waypoint tip (333, 814) directly above the grounded arrival ripple (333, 852).
// Exact C1 tangent diagonal right cheek (52.2 deg) aims straight at the pin tip across the open
// Volt terminal conduit cap (472, 663.2). Full 360-degree concentric rings around (514, 408):
//   core r=75, pulse r=104, well r=132, full 360deg Mint collar r=168,
//   inner orbital radar r=210 (outer edge 217 < P outer R=218), mid radar r=262, outer radar r=308.
const bowlCx = 514;
const bowlCy = 408;
const stemX = 333;
const tipY = 814;
const ripY = 852;
const collarR = 168;
const wellR = 132;
const pulseRingR = 104;
const coreR = 75;
const innerOrbitR = 210;
const midOrbitR = 262;
const outerOrbitR = 308;

const cheekAngle = (52.2 * Math.PI) / 180;
const cheekCos = Math.cos(cheekAngle);
const cheekSin = Math.sin(cheekAngle);
const outerTanX = +(bowlCx + 218 * cheekCos).toFixed(1);
const outerTanY = +(bowlCy + 218 * cheekSin).toFixed(1);
const innerTanX = +(bowlCx + 140 * cheekCos).toFixed(1);
const innerTanY = +(bowlCy + 140 * cheekSin).toFixed(1);
const capOuterX = +(outerTanX - 192 * cheekSin).toFixed(1);
const capOuterY = +(outerTanY + 192 * cheekCos).toFixed(1);
const capInnerX = +(innerTanX - 192 * cheekSin).toFixed(1);
const capInnerY = +(innerTanY + 192 * cheekCos).toFixed(1);
const capCx = +((capOuterX + capInnerX) / 2).toFixed(1);
const capCy = +((capOuterY + capInnerY) / 2).toFixed(1);

const pinPPath =
  `M 364 ${bowlCy - 218} H ${bowlCx} A 218 218 0 0 1 ${outerTanX} ${outerTanY} L ${capOuterX} ${capOuterY} A 39 39 0 0 1 ${capInnerX} ${capInnerY} L ${innerTanX} ${innerTanY} A 140 140 0 1 0 374 ${bowlCy} V ${tipY - 96} C 374 ${tipY - 52} 355 ${tipY - 14} ${stemX} ${tipY} C 311 ${tipY - 14} 292 ${tipY - 52} 292 ${tipY - 96} V ${bowlCy - 146} A 72 72 0 0 1 364 ${bowlCy - 218} Z`;

const northDiamondPath = `M ${bowlCx} ${bowlCy - 164} L ${bowlCx + 10} ${bowlCy - 154} L ${bowlCx} ${bowlCy - 144} L ${bowlCx - 10} ${bowlCy - 154} Z`;

function polarPoint(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [+(cx + r * Math.cos(rad)).toFixed(2), +(cy + r * Math.sin(rad)).toFixed(2)];
}

function compassTicks(stroke: string, strokeOpacity: number): string {
  return [0, 90, 180, 270]
    .map((deg) => {
      const [x1, y1] = polarPoint(bowlCx, bowlCy, 92, deg);
      const [x2, y2] = polarPoint(bowlCx, bowlCy, 112, deg);
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-opacity="${strokeOpacity}" stroke-width="9" stroke-linecap="round"/>`;
    })
    .join("\n    ");
}

function scaleTransform(scale: number): string {
  if (scale === 1) return "";
  return ` transform="translate(512 512) scale(${scale}) translate(-512 -512)"`;
}

function pineBackdropDefs(prefix: string): string {
  return `
    <linearGradient id="${prefix}Bg" x1="0.12" y1="0" x2="0.88" y2="1">
      <stop offset="0%" stop-color="#198261"/>
      <stop offset="52%" stop-color="#0F5E45"/>
      <stop offset="100%" stop-color="#073325"/>
    </linearGradient>
    <radialGradient id="${prefix}TopGlow" cx="50%" cy="4%" r="74%">
      <stop offset="0%" stop-color="#5EE4B6" stop-opacity="0.34"/>
      <stop offset="65%" stop-color="#187C5C" stop-opacity="0.06"/>
      <stop offset="100%" stop-color="#091D17" stop-opacity="0"/>
    </radialGradient>`;
}

function beaconPinMark(
  prefix: string,
  scale: number,
  options: { dark: boolean; withAmbientGlow: boolean; withDropShadow: boolean },
): string {
  const { dark, withAmbientGlow, withDropShadow } = options;
  return `<defs>
    ${
      withAmbientGlow
        ? `<radialGradient id="${prefix}LimeAmbient" cx="${bowlCx}" cy="${bowlCy}" r="360" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#D8FA3A" stop-opacity="${dark ? "0.24" : "0.30"}"/>
      <stop offset="55%" stop-color="#5EE4B6" stop-opacity="0.09"/>
      <stop offset="100%" stop-color="#D8FA3A" stop-opacity="0"/>
    </radialGradient>`
        : ""
    }
    <linearGradient id="${prefix}PFill" x1="296" y1="${bowlCy - 218}" x2="566" y2="${tipY}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${dark ? "#9AFAD9" : "#FFFFFF"}"/>
      <stop offset="38%" stop-color="${dark ? "#6BEAC0" : "#F3FBF7"}"/>
      <stop offset="74%" stop-color="${dark ? "#3EC396" : "#D3ECE1"}"/>
      <stop offset="100%" stop-color="${dark ? "#238F6A" : "#A9D9C6"}"/>
    </linearGradient>
    <linearGradient id="${prefix}Arch" x1="356" y1="${bowlCy - 218}" x2="732" y2="${bowlCy + 218}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${dark ? "#A6FCE0" : "#FFFFFF"}" stop-opacity="0.72"/>
      <stop offset="55%" stop-color="${dark ? "#6FECC2" : "#F2FAF6"}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${dark ? "#279973" : "#B3DFCD"}" stop-opacity="0.18"/>
    </linearGradient>
    <linearGradient id="${prefix}CrownFacet" x1="292" y1="${bowlCy - 218}" x2="410" y2="${bowlCy - 66}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="${dark ? "0.34" : "0.86"}"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="${prefix}StemShade" x1="292" y1="${bowlCy + 110}" x2="406" y2="${tipY + 10}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#083829" stop-opacity="0"/>
      <stop offset="55%" stop-color="#083829" stop-opacity="${dark ? "0.14" : "0.09"}"/>
      <stop offset="100%" stop-color="#062B1F" stop-opacity="${dark ? "0.28" : "0.20"}"/>
    </linearGradient>
    <linearGradient id="${prefix}OrbitInner" x1="${bowlCx - innerOrbitR}" y1="${bowlCy + innerOrbitR}" x2="${bowlCx + innerOrbitR}" y2="${bowlCy - innerOrbitR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#D8FA3A" stop-opacity="0.82"/>
      <stop offset="55%" stop-color="#5EE4B6" stop-opacity="0.56"/>
      <stop offset="100%" stop-color="#D8FA3A" stop-opacity="0.45"/>
    </linearGradient>
    <linearGradient id="${prefix}OrbitMid" x1="${bowlCx - midOrbitR}" y1="${bowlCy - midOrbitR}" x2="${bowlCx + midOrbitR}" y2="${bowlCy + midOrbitR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#5EE4B6" stop-opacity="0.34"/>
      <stop offset="45%" stop-color="#D8FA3A" stop-opacity="0.90"/>
      <stop offset="100%" stop-color="#5EE4B6" stop-opacity="0.32"/>
    </linearGradient>
    <linearGradient id="${prefix}OrbitOuter" x1="${bowlCx + outerOrbitR}" y1="${bowlCy - outerOrbitR}" x2="${bowlCx - outerOrbitR}" y2="${bowlCy + outerOrbitR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#8DF7D4" stop-opacity="0.58"/>
      <stop offset="55%" stop-color="#5EE4B6" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#D8FA3A" stop-opacity="0.38"/>
    </linearGradient>
    <linearGradient id="${prefix}MintCollar" x1="${bowlCx - 110}" y1="${bowlCy - 165}" x2="${bowlCx + 120}" y2="${bowlCy + 165}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="${dark ? "#3BA883" : "#C4F3E3"}"/>
      <stop offset="55%" stop-color="${dark ? "#23785B" : "#89D9BE"}"/>
      <stop offset="100%" stop-color="${dark ? "#134C39" : "#56BC9A"}"/>
    </linearGradient>
    <radialGradient id="${prefix}WellFill" cx="${bowlCx}" cy="${bowlCy}" r="${wellR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#22765A"/>
      <stop offset="64%" stop-color="#0F3E2E"/>
      <stop offset="100%" stop-color="#071F17"/>
    </radialGradient>
    <linearGradient id="${prefix}LimeCore" x1="${bowlCx - coreR}" y1="${bowlCy - coreR}" x2="${bowlCx + coreR}" y2="${bowlCy + coreR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#F4FF9A"/>
      <stop offset="50%" stop-color="#D8FA3A"/>
      <stop offset="100%" stop-color="#B5DF14"/>
    </linearGradient>
    <clipPath id="${prefix}PClip">
      <path d="${pinPPath}"/>
    </clipPath>
  </defs>
  <g${scaleTransform(scale)}>
    ${withAmbientGlow ? `<rect width="1024" height="1024" fill="url(#${prefix}LimeAmbient)"/>` : ""}
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${outerOrbitR}" fill="none" stroke="url(#${prefix}OrbitOuter)" stroke-width="12"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${midOrbitR}" fill="none" stroke="url(#${prefix}OrbitMid)" stroke-width="16"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${innerOrbitR}" fill="none" stroke="url(#${prefix}OrbitInner)" stroke-width="14"/>
    <ellipse cx="${stemX}" cy="${ripY}" rx="88" ry="22" fill="none" stroke="#5EE4B6" stroke-opacity="0.52" stroke-width="8"/>
    <ellipse cx="${stemX}" cy="${ripY}" rx="54" ry="14" fill="#062118" fill-opacity="${dark ? "0.56" : "0.48"}"/>
    <ellipse cx="${stemX}" cy="${ripY}" rx="31" ry="8" fill="#D8FA3A" fill-opacity="0.96"/>
    ${withDropShadow ? `<path d="${pinPPath}" fill="#041D15" fill-opacity="0.30" transform="translate(0 18)"/>` : ""}
    ${withDropShadow ? `<circle cx="${bowlCx}" cy="${bowlCy}" r="${collarR}" fill="#041D15" fill-opacity="0.24" transform="translate(0 12)"/>` : ""}
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${collarR}" fill="url(#${prefix}MintCollar)"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${collarR - 2}" fill="none" stroke="#FFFFFF" stroke-opacity="${dark ? "0.18" : "0.35"}" stroke-width="4"/>
    <path d="${pinPPath}" fill="url(#${prefix}PFill)"/>
    <g clip-path="url(#${prefix}PClip)">
      <path d="M 364 ${bowlCy - 218} H ${bowlCx} A 218 218 0 0 1 732 ${bowlCy} L 466 ${bowlCy + 326} V ${bowlCy - 218} Z" fill="url(#${prefix}Arch)"/>
      <path d="M 292 ${bowlCy - 218} H 418 L 292 ${bowlCy - 70} Z" fill="url(#${prefix}CrownFacet)"/>
      <path d="M 292 ${bowlCy - 70} L 418 ${bowlCy - 218}" stroke="#0F5E45" stroke-opacity="${dark ? "0.18" : "0.09"}" stroke-width="3"/>
      <path d="M 292 ${bowlCy + 132} L 392 ${bowlCy + 50} V ${tipY + 10} H 292 Z" fill="url(#${prefix}StemShade)"/>
      <path d="M 292 ${bowlCy + 132} L 374 ${bowlCy + 65}" stroke="#0F5E45" stroke-opacity="${dark ? "0.22" : "0.12"}" stroke-width="3"/>
      <path d="M 364 ${bowlCy - 212} H ${bowlCx} A 212 212 0 0 1 722 ${bowlCy - 18}" fill="none" stroke="#FFFFFF" stroke-opacity="${dark ? "0.34" : "0.84"}" stroke-width="7" stroke-linecap="round"/>
      <circle cx="${bowlCx}" cy="${bowlCy}" r="${collarR}" fill="url(#${prefix}MintCollar)"/>
      <path d="${northDiamondPath}" fill="${dark ? "#D8FA3A" : "#0A4834"}"/>
    </g>
    <line x1="${stemX}" y1="${bowlCy + 162}" x2="${stemX}" y2="${tipY - 74}" stroke="${dark ? "#08291E" : "#0F5E45"}" stroke-opacity="${dark ? "0.34" : "0.20"}" stroke-width="12" stroke-linecap="round"/>
    <circle cx="${capCx}" cy="${capCy}" r="20" fill="#0B3B2B"/>
    <circle cx="${capCx}" cy="${capCy}" r="11" fill="#D8FA3A"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${wellR}" fill="url(#${prefix}WellFill)"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${wellR - 3}" fill="none" stroke="#5EE4B6" stroke-opacity="0.38" stroke-width="5"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${pulseRingR}" fill="none" stroke="#D8FA3A" stroke-opacity="0.54" stroke-width="7"/>
    ${compassTicks("#5EE4B6", 0.92)}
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
    ${beaconPinMark("main", scale, { dark: false, withAmbientGlow: true, withDropShadow: true })}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>${pineBackdropDefs("main")}${clipDef}</defs>
  ${squircleClip ? `<g clip-path="url(#sq)">${body}</g>` : body}
</svg>`;
}

// 2. iOS Dark Mode icon (transparent background per Apple HIG so iOS applies native dark backing)
const iosDarkSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  ${beaconPinMark("dark", 1, { dark: true, withAmbientGlow: false, withDropShadow: false })}
</svg>`;

// 3. iOS Tinted Mode icon (opaque grayscale on solid black; Expo strips alpha on tinted icons)
const iosTintedSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="tintedPFill" x1="296" y1="${bowlCy - 218}" x2="566" y2="${tipY}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#EBEBEB"/>
      <stop offset="45%" stop-color="#D4D4D4"/>
      <stop offset="100%" stop-color="#9E9E9E"/>
    </linearGradient>
    <linearGradient id="tintedCollar" x1="${bowlCx - 110}" y1="${bowlCy - 165}" x2="${bowlCx + 120}" y2="${bowlCy + 165}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#969696"/>
      <stop offset="100%" stop-color="#6B6B6B"/>
    </linearGradient>
    <radialGradient id="tintedWell" cx="${bowlCx}" cy="${bowlCy}" r="${wellR}" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#222222"/>
      <stop offset="100%" stop-color="#0A0A0A"/>
    </radialGradient>
    <clipPath id="tintedPClip">
      <path d="${pinPPath}"/>
    </clipPath>
  </defs>
  <rect width="1024" height="1024" fill="#000000"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${outerOrbitR}" fill="none" stroke="#6E6E6E" stroke-width="12"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${midOrbitR}" fill="none" stroke="#BEBEBE" stroke-width="16"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${innerOrbitR}" fill="none" stroke="#969696" stroke-width="14"/>
  <ellipse cx="${stemX}" cy="${ripY}" rx="88" ry="22" fill="none" stroke="#7A7A7A" stroke-width="8"/>
  <ellipse cx="${stemX}" cy="${ripY}" rx="31" ry="8" fill="#FFFFFF"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${collarR}" fill="url(#tintedCollar)"/>
  <path d="${pinPPath}" fill="url(#tintedPFill)"/>
  <g clip-path="url(#tintedPClip)">
    <path d="M 292 ${bowlCy - 218} H 418 L 292 ${bowlCy - 70} Z" fill="#FFFFFF" fill-opacity="0.28"/>
    <path d="M 292 ${bowlCy + 132} L 392 ${bowlCy + 50} V ${tipY + 10} H 292 Z" fill="#000000" fill-opacity="0.16"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${collarR}" fill="url(#tintedCollar)"/>
    <path d="${northDiamondPath}" fill="#1A1A1A"/>
  </g>
  <line x1="${stemX}" y1="${bowlCy + 162}" x2="${stemX}" y2="${tipY - 74}" stroke="#303030" stroke-opacity="0.35" stroke-width="12" stroke-linecap="round"/>
  <circle cx="${capCx}" cy="${capCy}" r="20" fill="#181818"/>
  <circle cx="${capCx}" cy="${capCy}" r="11" fill="#FFFFFF"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${wellR}" fill="url(#tintedWell)"/>
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${pulseRingR}" fill="none" stroke="#808080" stroke-width="7"/>
  ${compassTicks("#A8A8A8", 0.9)}
  <circle cx="${bowlCx}" cy="${bowlCy}" r="${coreR}" fill="#FFFFFF"/>
</svg>`;

// 4. Android Adaptive Icon layers (65% foreground scale keeps all geometry safely inside the 66dp/108dp safe circle)
const androidBackgroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>${pineBackdropDefs("ab")}</defs>
  <rect width="1024" height="1024" fill="url(#abBg)"/>
  <rect width="1024" height="1024" fill="url(#abTopGlow)"/>
</svg>`;

const androidForegroundSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  ${beaconPinMark("af", 0.65, { dark: false, withAmbientGlow: false, withDropShadow: true })}
</svg>`;

// 5. Android 13+ Monochrome Themed Icon (pure white silhouette on transparent inside 66dp safe circle)
function monochromeSvg(
  scale: number,
  dotR: number,
  options: { outerOrbit: boolean; innerOrbit: boolean; collarRing: boolean; pulseRing: boolean; ripple: boolean },
): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <g${scaleTransform(scale)}>
    ${options.outerOrbit ? `<circle cx="${bowlCx}" cy="${bowlCy}" r="${outerOrbitR}" fill="none" stroke="#FFFFFF" stroke-opacity="0.42" stroke-width="14"/>` : ""}
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${midOrbitR}" fill="none" stroke="#FFFFFF" stroke-opacity="0.78" stroke-width="18"/>
    ${options.innerOrbit ? `<circle cx="${bowlCx}" cy="${bowlCy}" r="${innerOrbitR}" fill="none" stroke="#FFFFFF" stroke-opacity="0.58" stroke-width="14"/>` : ""}
    ${options.collarRing ? `<circle cx="${bowlCx}" cy="${bowlCy}" r="160" fill="none" stroke="#FFFFFF" stroke-opacity="0.52" stroke-width="12"/>` : ""}
    ${options.pulseRing ? `<circle cx="${bowlCx}" cy="${bowlCy}" r="108" fill="none" stroke="#FFFFFF" stroke-opacity="0.76" stroke-width="12"/>` : ""}
    ${options.ripple ? `<ellipse cx="${stemX}" cy="${ripY}" rx="54" ry="14" fill="#FFFFFF" fill-opacity="0.85"/>` : ""}
    <path d="${pinPPath}" fill="#FFFFFF"/>
    <circle cx="${bowlCx}" cy="${bowlCy}" r="${dotR}" fill="#FFFFFF"/>
  </g>
</svg>`;
}

const androidMonochromeSvg = monochromeSvg(0.65, 68, {
  outerOrbit: true,
  innerOrbit: true,
  collarRing: false,
  pulseRing: false,
  ripple: true,
});
// Notification small icon scales down to 24px mdpi; clean single orbital ring and bold silhouette keep it sharp at 24dp.
const notificationIconSvg = monochromeSvg(1.12, 78, {
  outerOrbit: false,
  innerOrbit: false,
  collarRing: false,
  pulseRing: false,
  ripple: false,
});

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
