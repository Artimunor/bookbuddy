const endpoint = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/cloud-translation";
const lifetimeSeconds = 3_600;
// A token handed out near its end must still outlive the translation calls that use it.
const expiryMarginMs = 60_000;
const encoder = new TextEncoder();

export interface ServiceAccount { email: string; privateKey: string; keyId?: string }

// The key file names its own token endpoint; it is ignored so that a wrong secret cannot redirect a signed assertion.
export function parseServiceAccount(credential: string): ServiceAccount | null {
  try {
    const file = JSON.parse(credential) as { client_email?: unknown; private_key?: unknown; private_key_id?: unknown } | null;
    if (typeof file?.client_email !== "string" || typeof file.private_key !== "string") return null;
    return { email: file.client_email, privateKey: file.private_key,
      ...(typeof file.private_key_id === "string" ? { keyId: file.private_key_id } : {}) };
  } catch {
    return null;
  }
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

async function signedAssertion({ email, privateKey, keyId }: ServiceAccount): Promise<string> {
  const der = Uint8Array.from(atob(privateKey.replace(/-----[^-]+-----|\s/g, "")), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const issuedAt = Math.floor(Date.now() / 1_000);
  const body = [{ alg: "RS256", typ: "JWT", kid: keyId }, { iss: email, scope, aud: endpoint, iat: issuedAt, exp: issuedAt + lifetimeSeconds }]
    .map((part) => base64url(encoder.encode(JSON.stringify(part)))).join(".");
  return `${body}.${base64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(body))))}`;
}

// Only a finished token outlives an invocation: a Worker cannot await another request's pending I/O.
let cached: { privateKey: string; token: string; expiresAt: number } | undefined;

// Null covers every failure. The cause is not reported, because an error here could quote the key or the assertion.
export async function googleAccessToken(account: ServiceAccount, fetcher: typeof fetch, signal: AbortSignal): Promise<string | null> {
  if (cached?.privateKey === account.privateKey && cached.expiresAt > Date.now()) return cached.token;
  try {
    const assertion = await signedAssertion(account);
    const response = await fetcher(endpoint, {
      // workerd rejects redirect: "error".
      method: "POST", redirect: "manual", signal,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const { access_token: token, expires_in: seconds } = await response.json() as { access_token?: unknown; expires_in?: unknown };
    if (typeof token !== "string" || !token || typeof seconds !== "number") return null;
    cached = { privateKey: account.privateKey, token, expiresAt: Date.now() + seconds * 1_000 - expiryMarginMs };
    return token;
  } catch {
    return null;
  }
}

export function forgetGoogleToken(token: string): void {
  if (cached?.token === token) cached = undefined;
}
