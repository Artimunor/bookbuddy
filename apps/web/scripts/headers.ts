import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

const webDir = fileURLToPath(new URL("..", import.meta.url));
const webEnv = loadEnv("production", webDir, "VITE_");
if (!webEnv.VITE_PLANNEARBY_CARTO_BASEMAPS_KEY?.trim()) {
  throw new Error(
    "VITE_PLANNEARBY_CARTO_BASEMAPS_KEY is required for web production deploys (set it in apps/web/.env.production.local or the shell)",
  );
}
if (Bun.argv.includes("--check-env")) process.exit(0);

// The API config is the single place the public origin and the media bucket are written down.
const apiConfig = new URL("../../api/wrangler.jsonc", import.meta.url);
const headersFile = new URL("../dist/_headers", import.meta.url);
const apiMarker = "api-origin.example.invalid";
const mediaMarker = "r2-media-origin.example.invalid";

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

const config = object(Bun.JSONC.parse(await readFile(apiConfig, "utf8")));
const production = object(object(config?.env)?.production);
const vars = object(production?.vars);

const origin = vars?.PUBLIC_APP_ORIGIN;
// The host goes into a CSP source list, so a wildcard or any other source syntax must never pass.
const parsed = typeof origin === "string" && /^https:\/\/[a-z0-9.-]+$/u.test(origin) ? URL.parse(origin) : null;
if (!parsed || parsed.origin !== origin) {
  throw new Error("env.production.vars.PUBLIC_APP_ORIGIN in apps/api/wrangler.jsonc must be an https://host origin");
}

const buckets = production?.r2_buckets;
const mediaBound = Array.isArray(buckets) && buckets.some((bucket: unknown) => object(bucket)?.binding === "EVIDENCE");
let mediaHost: string | undefined;
if (mediaBound) {
  const account = vars?.R2_ACCOUNT_ID;
  if (typeof account !== "string" || !/^[a-f0-9]{32}$/u.test(account)) {
    throw new Error("env.production.vars.R2_ACCOUNT_ID in apps/api/wrangler.jsonc must be the 32-character account ID while EVIDENCE is bound");
  }
  mediaHost = `${account}.r2.cloudflarestorage.com`;
}

let headers = await readFile(headersFile, "utf8");
for (const marker of [apiMarker, mediaMarker]) {
  if (!headers.includes(marker)) throw new Error(`apps/web/dist/_headers is missing the ${marker} marker`);
}
headers = headers.replaceAll(apiMarker, parsed.host);
headers = mediaHost ? headers.replaceAll(mediaMarker, mediaHost) : headers.replaceAll(` https://${mediaMarker}`, "");
if (headers.includes("example.invalid")) throw new Error("apps/web/dist/_headers still contains example.invalid");
await writeFile(headersFile, headers);
console.log(`Wrote apps/web/dist/_headers for ${parsed.origin}${mediaHost ? ` and ${mediaHost}` : " without a media origin"}`);
