import { parseEnv } from "node:util";

const lanEnabled = process.env.PLANNEARBY_DEV_LAN === "1";

export const hostname = lanEnabled ? "0.0.0.0" : "127.0.0.1";
export const port = 8787;
const loopbackHosts = /^(?:127\.0\.0\.1|localhost):(?:5173|8787)$/;
const privateLanHosts = /^(?:10(?:\.\d{1,3}){3}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2}|[a-z0-9-]+\.local):(?:5173|8787)$/i;

export async function fixtureBindings() {
  const vars = parseEnv(await Bun.file(new URL("../.dev.vars", import.meta.url)).text());
  if (vars.OTP_MAIL_DEV !== "true") throw new Error("The Bun demo API requires OTP_MAIL_DEV=true in apps/api/.dev.vars");
  // Do not import deployment mail, public link, or push provider configuration.
  return {
    OTP_MAIL_DEV: vars.OTP_MAIL_DEV,
    OTP_HMAC_KEY: vars.OTP_HMAC_KEY,
    EFFECTS_ENCRYPTION_KEY: vars.EFFECTS_ENCRYPTION_KEY,
    SYNC_CURSOR_HMAC_KEY: vars.SYNC_CURSOR_HMAC_KEY,
    OTP_DEV_LOG_CODE: vars.OTP_DEV_LOG_CODE,
    OTP_DEV_TEST_CODE: vars.OTP_DEV_TEST_CODE,
    SUPPORT_EMAIL: vars.SUPPORT_EMAIL,
  };
}

export function localRequest(request: Request): Request | null {
  // Vite preserves Host on /api. Keep that same origin for the real API's
  // cookie and CSRF checks, and reject non-loopback hosts unless LAN dev is enabled.
  const host = request.headers.get("Host");
  if (!host) return null;
  if (loopbackHosts.test(host)) {
    const url = new URL(request.url);
    if (url.host === host) return request;
    url.host = host;
    return new Request(url, request);
  }
  if (lanEnabled && privateLanHosts.test(host)) {
    // Normalize the internal URL host to loopback so local-only demo checks
    // (such as synthetic .test OTP fixtures) work over private Wi-Fi LAN.
    const url = new URL(request.url);
    url.host = `127.0.0.1:${port}`;
    return new Request(url, request);
  }
  return null;
}
