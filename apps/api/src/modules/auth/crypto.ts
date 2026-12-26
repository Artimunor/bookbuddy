import { authTokenPattern } from "@plannearby/api-contract";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64url(value: string) {
  return Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
}

export function randomToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export function randomOtp(exclude?: string): string {
  let code: string;
  const sample = new Uint32Array(1);
  do {
    // Reject the incomplete final million to avoid modulo bias.
    do crypto.getRandomValues(sample); while (sample[0]! >= 4_294_000_000);
    code = String(sample[0]! % 1_000_000).padStart(6, "0");
  } while (code === exclude);
  return code;
}

const otpKeys = new Map<string, Promise<CryptoKey>>();
const deliveryKeys = new Map<string, Promise<CryptoKey>>();

function cachedKey(cache: Map<string, Promise<CryptoKey>>, secret: string, factory: () => Promise<CryptoKey>): Promise<CryptoKey> {
  const existing = cache.get(secret);
  if (existing) return existing;
  if (cache.size >= 16) cache.delete(cache.keys().next().value!);
  const promise = factory().catch((error) => { cache.delete(secret); throw error; });
  cache.set(secret, promise);
  return promise;
}

export async function loadOtpKey(secret?: string): Promise<CryptoKey | null> {
  if (!secret || secret.length < 32) return null;
  return cachedKey(otpKeys, secret, () =>
    crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]),
  );
}

// Domain-separated, unambiguous inputs; do not share MACs between lookup,
// authentication, retry proofs, and credential derivation.
const macInput = (purpose: string, values: (string | number)[]) => encoder.encode(JSON.stringify([purpose, ...values]));

export async function mac(key: CryptoKey, purpose: string, ...values: (string | number)[]): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, macInput(purpose, values))));
}

export async function verifyMac(key: CryptoKey, signature: string, purpose: string, ...values: (string | number)[]): Promise<boolean> {
  return authTokenPattern.test(signature)
    && crypto.subtle.verify("HMAC", key, fromBase64url(signature), macInput(purpose, values));
}

// Shared with invitation issue and acceptance; only verified accounts carry this key.
export function mailboxKey(key: CryptoKey, normalizedEmail: string): Promise<string> {
  return mac(key, "invitation_recipient_email", normalizedEmail);
}

export async function loadDeliveryKey(secret?: string): Promise<CryptoKey | null> {
  if (!secret || !authTokenPattern.test(secret)) return null;
  return cachedKey(deliveryKeys, secret, () =>
    crypto.subtle.importKey("raw", fromBase64url(secret), "AES-GCM", false, ["encrypt", "decrypt"]),
  );
}

export async function sealDelivery(key: CryptoKey, effectId: string, message: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(effectId) }, key, encoder.encode(message));
  return `${base64url(iv)}.${base64url(new Uint8Array(ciphertext))}`;
}

export async function openDelivery(key: CryptoKey, effectId: string, sealed: string): Promise<unknown> {
  const [iv, ciphertext] = sealed.split(".");
  if (!iv || !ciphertext) throw new TypeError("Invalid delivery envelope");
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64url(iv), additionalData: encoder.encode(effectId) }, key, fromBase64url(ciphertext));
  return JSON.parse(decoder.decode(data));
}
