import type { MediaFile } from "@plannearby/api-contract";
import { API_BASE_PATH } from "../../config";
import { loadOtpKey, mac, verifyMac } from "../auth/crypto";

const purpose = "media_file";
// One spelling of each URL, signed as it is sent, so nothing can be added, repeated or encoded another way.
const fileUrl = new RegExp(`^${API_BASE_PATH}/media/(evidence/[0-9a-f]{32})\\?t=([a-z]+/[a-z0-9]+)&n=([0-9]+)&e=([0-9]+)&s=([^&]+)$`);

export interface MediaFileUrl {
  method: "GET" | "PUT";
  key: string;
  mime: MediaFile["mime"];
  bytes: number;
}

export type OpenedFileUrl = MediaFileUrl & { expiresAt: number };
export type FileSigner = (file: MediaFileUrl, expiresAt: number) => Promise<string>;

export async function createFileSigner(origin: string, secret?: string): Promise<FileSigner | null> {
  const signingKey = await loadOtpKey(secret);
  if (!signingKey) return null;
  return async ({ method, key, mime, bytes }, expiresAt) => {
    const expiry = Math.floor(expiresAt / 1_000);
    const signature = await mac(signingKey, purpose, method, key, mime, String(bytes), String(expiry));
    return `${origin}${API_BASE_PATH}/media/${key}?t=${mime}&n=${bytes}&e=${expiry}&s=${signature}`;
  };
}

export async function openFileUrl({ method, url }: Request, signingKey: CryptoKey): Promise<OpenedFileUrl | null> {
  if (method !== "GET" && method !== "PUT") return null;
  const { pathname, search } = new URL(url);
  const [, key, mime, bytes, expiry, signature] = fileUrl.exec(pathname + search) ?? [];
  const expiresAt = Number(expiry) * 1_000;
  if (!key || !mime || !bytes || !expiry || !signature || expiresAt <= Date.now()) return null;
  if (!await verifyMac(signingKey, signature, purpose, method, key, mime, bytes, expiry)) return null;
  return { method, key, mime: mime as MediaFile["mime"], bytes: Number(bytes), expiresAt };
}

// Null asks for the whole file: that is also the answer to a header this does not understand.
export function byteRange(header: string | undefined, size: number): { offset: number; length: number } | "unsatisfiable" | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header ?? "");
  if (!match) return null;
  const [, first, last] = match;
  if (!first) {
    if (!last) return null;
    const length = Math.min(Number(last), size);
    return length ? { offset: size - length, length } : "unsatisfiable";
  }
  const offset = Number(first);
  if (last && Number(last) < offset) return null;
  if (offset >= size) return "unsatisfiable";
  return { offset, length: Math.min(last ? Number(last) + 1 : size, size) - offset };
}
