import { mediaFileSchema, mediaLimits } from "@plannearby/api-contract";
import type { MediaUploadGrant, RouteResponse, createMediaGrantsRoute, settleMediaRoute, recoverMediaRoute } from "@plannearby/api-contract";
import type { Bindings } from "../../bindings";
import { PRIVATE_CACHE_CONTROL } from "../../config";
import type { RequestScope } from "../../db/scope";
import type { SessionAccess } from "../auth/session";
import { uploadLifetime } from "./deadlines";
import type { FileSigner } from "./file-url";
import { claim, reserve, saveResults, stageAccess } from "./storage";
import type { AttachmentRow, GrantInput, MediaResult, RecoverInput, SettleInput } from "./storage";

export const readLifetime = 5 * 60_000;

type Grant = RouteResponse<typeof createMediaGrantsRoute.output>["grants"][number];
type Acknowledgement = RouteResponse<typeof settleMediaRoute.output>["acknowledgements"][number];
type Recovery = RouteResponse<typeof recoverMediaRoute.output>["files"][number];

export type MediaFailure = "UNAUTHENTICATED" | "NOT_FOUND" | "CONFLICT" | "VALIDATION_FAILED" | "UNAVAILABLE";

function ack(row: AttachmentRow, state = row.state): Acknowledgement {
  return { attachmentId: row.id as Acknowledgement["attachmentId"], uploadGeneration: row.upload_generation, state };
}

async function signUpload(signer: FileSigner, row: AttachmentRow, now: number): Promise<MediaUploadGrant | null> {
  const expiresAt = Math.floor(Math.min(now + uploadLifetime, row.expires_at, row.session_expires_at) / 1_000) * 1_000;
  if (expiresAt <= now) return null;
  const { mime } = mediaFileSchema.parse(row.duration_ms === null ? { kind: "photo", mime: row.mime, bytes: row.bytes }
    : { kind: "voice", mime: row.mime, bytes: row.bytes, durationMs: row.duration_ms });
  const url = await signer({ method: "PUT", key: row.object_key, mime, bytes: row.bytes }, expiresAt);
  return { kind: "single", method: "PUT", url, expiresAt,
    headers: { "If-None-Match": "*", "Content-Type": mime, "Cache-Control": PRIVATE_CACHE_CONTROL } };
}

export async function grantMedia(ctx: RequestScope, session: SessionAccess, env: Bindings, signer: FileSigner | null,
  body: GrantInput): Promise<Grant[] | MediaFailure> {
  if (!env.EVIDENCE || !signer) return "UNAVAILABLE";
  const { status, rows } = await reserve(ctx, session, body);
  if (!status.signed_in) return "UNAUTHENTICATED";
  if (!status.in_scope) return "NOT_FOUND";
  const byId = new Map(rows.map((row) => [row.id, row]));
  if (body.files.some(({ attachmentId, refresh }) => {
    const row = byId.get(attachmentId);
    return !row || (refresh && row.upload_generation !== refresh.uploadGeneration);
  })) return "CONFLICT";

  const outcomes = await Promise.all(body.files.map(async ({ attachmentId }): Promise<Grant | null> => {
    const row = byId.get(attachmentId)!;
    const { state } = row;
    const reservation = { attachmentId, uploadGeneration: row.upload_generation };
    if (state !== "uploading") return { ...reservation, state };
    const grant = await signUpload(signer, row, ctx.now);
    return grant ? { ...reservation, state, grant } : null;
  }));
  return outcomes.every((grant) => grant !== null) ? outcomes : "UNAVAILABLE";
}

function verified(row: AttachmentRow, object: R2Object): MediaResult {
  const metadata = object.httpMetadata;
  const ready = object.key === row.object_key && object.size === row.bytes && object.etag && metadata?.contentType === row.mime
    // R2 attests byte count, not the coded stream. MIME and duration remain unverified without a trusted decoder.
    && (row.duration_ms === null || object.size <= mediaLimits.voiceBytes)
    && metadata.cacheControl === PRIVATE_CACHE_CONTROL && !metadata.contentEncoding && !metadata.contentDisposition;
  return { id: row.id, upload_generation: row.upload_generation, ...(ready ? { state: "ready", etag: object.etag } : { state: "rejected" }) };
}

export async function settleMedia(ctx: RequestScope, session: SessionAccess, env: Bindings,
  { stageId, files }: SettleInput): Promise<Acknowledgement[] | MediaFailure> {
  const bucket = env.EVIDENCE;
  if (!bucket) return "UNAVAILABLE";
  const access = stageAccess(ctx, session, stageId);
  const { status, rows, claimed } = await claim(ctx, access, files, "settle");
  if (!status.signed_in) return "UNAUTHENTICATED";
  if (!status.in_scope || rows.length !== files.length) return "NOT_FOUND";
  const byId = new Map(rows.map((row) => [row.id, row]));
  const results = (await Promise.all(files.filter(({ attachmentId }) => claimed.has(attachmentId)).map(async ({ attachmentId }) => {
    const row = byId.get(attachmentId)!;
    try {
      const object = await bucket.head(row.object_key);
      return object ? verified(row, object) : null;
    } catch {
      return null; // Recovery looks again once this claim runs out.
    }
  }))).filter((result) => result !== null);
  const saved = await saveResults(ctx, access, results);
  return files.map(({ attachmentId }) => {
    const row = byId.get(attachmentId)!;
    return ack(row, saved.get(row.id) ?? row.state);
  });
}

export async function recoverMedia(ctx: RequestScope, session: SessionAccess, env: Bindings,
  { stageId, files }: RecoverInput): Promise<Recovery[] | MediaFailure> {
  const bucket = env.EVIDENCE;
  if (!bucket) return "UNAVAILABLE";
  const access = stageAccess(ctx, session, stageId);
  const { status, rows, claimed } = await claim(ctx, access, files, "recover");
  if (!status.signed_in) return "UNAUTHENTICATED";
  if (!status.in_scope || rows.length !== files.length) return "NOT_FOUND";
  const byId = new Map(rows.map((row) => [row.id, row]));
  const checks = await Promise.all(files.map(async ({ attachmentId }): Promise<MediaResult | "failed" | null> => {
    if (!claimed.has(attachmentId)) return null;
    const row = byId.get(attachmentId)!;
    try {
      const object = await bucket.head(row.object_key);
      return object ? verified(row, object) : { id: row.id, upload_generation: row.upload_generation, state: "uploading" };
    } catch {
      return "failed";
    }
  }));
  const saved = await saveResults(ctx, access, checks.filter((check) => check !== null && check !== "failed"));
  if (checks.includes("failed")) return "UNAVAILABLE";
  return files.map(({ attachmentId }): Recovery => {
    const row = byId.get(attachmentId)!;
    const state = saved.get(row.id) ?? row.state;
    const reservation = { attachmentId, uploadGeneration: row.upload_generation };
    return state === "uploading" ? { ...reservation, state, transfer: { kind: "single", object: "missing" } } : { ...reservation, state };
  });
}
