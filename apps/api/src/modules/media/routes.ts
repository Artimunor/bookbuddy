import { createMediaGrantsRoute, createMediaReadGrantsRoute, recoverMediaRoute, settleMediaRoute } from "@plannearby/api-contract";
import { Hono } from "hono";
import type { Context } from "hono";
import type { ApiEnv, Bindings } from "../../bindings";
import { PRIVATE_CACHE_CONTROL } from "../../config";
import { openRequestScope } from "../../db/scope";
import type { RequestScope } from "../../db/scope";
import { withCaseSteward } from "../aftercare/case-policy";
import { loadOtpKey } from "../auth/crypto";
import { resolveSession } from "../auth/session";
import type { SessionAccess } from "../auth/session";
import { boundedBody, transportFailure, transportSuccess } from "../sync/http";
import { byteRange, createFileSigner, openFileUrl } from "./file-url";
import type { FileSigner, MediaFileUrl, OpenedFileUrl } from "./file-url";
import { readMedia } from "./read";
import { sweepAgain } from "./retention";
import { grantMedia, recoverMedia, settleMedia } from "./transfer";
import type { MediaFailure } from "./transfer";

export const mediaRoutes = new Hono<ApiEnv>();

function post<Body>(route: {
  path: string;
  input: { safeParse(input: unknown): { success: true; data: { body: Body } } | { success: false } };
  output: { parse(input: unknown): unknown };
}, run: (ctx: RequestScope, access: SessionAccess, env: Bindings, body: Body, signer: () => Promise<FileSigner | null>)
  => Promise<Record<string, unknown> | MediaFailure>) {
  mediaRoutes.post(route.path, async (c) => {
    const parsed = route.input.safeParse({ body: await boundedBody(c.req.raw) });
    if (!parsed.success) return transportFailure(c, "VALIDATION_FAILED");
    const ctx = openRequestScope(c.env.DB, c.var.requestId);
    const access = await resolveSession(c.req.raw, null, ctx.now);
    if (!access) return transportFailure(c, "UNAUTHENTICATED");
    const outcome = await run(ctx, withCaseSteward(access, c.env.CASE_STEWARD_ACCOUNT_ID), c.env, parsed.data.body,
      () => createFileSigner(new URL(c.req.url).origin, c.env.OTP_HMAC_KEY));
    if (typeof outcome === "string") return transportFailure(c, outcome);
    return transportSuccess(c, route.output.parse(outcome), ctx.now);
  });
}

post(createMediaGrantsRoute, async (ctx, access, env, body, signer) => {
  const grants = await grantMedia(ctx, access, env, await signer(), body);
  return typeof grants === "string" ? grants : { stageId: body.stageId, grants };
});
post(settleMediaRoute, async (ctx, access, env, body) => {
  const acknowledgements = await settleMedia(ctx, access, env, body);
  return typeof acknowledgements === "string" ? acknowledgements : { stageId: body.stageId, acknowledgements };
});
post(createMediaReadGrantsRoute, async (ctx, access, env, body, signer) => {
  const grants = await readMedia(ctx, access, env, await signer(), body);
  return typeof grants === "string" ? grants : { grants };
});
post(recoverMediaRoute, async (ctx, access, env, body) => {
  const files = await recoverMedia(ctx, access, env, body);
  return typeof files === "string" ? files : { stageId: body.stageId, files };
});

// The signature is the whole authorization: no session, so no D1 for an image or an audio range. Every method comes here,
// so that a URL used the wrong way is refused like a forged one. Never 401, which costs a D1 read in the middleware.
mediaRoutes.all("/media/evidence/:name", async (c) => {
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Content-Security-Policy", "default-src 'none'; sandbox");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  const bucket = c.env.EVIDENCE;
  const key = await loadOtpKey(c.env.OTP_HMAC_KEY);
  if (!bucket || !key) return c.body(null, 503);
  const file = await openFileUrl(c.req.raw, key);
  if (!file) return c.body(null, 403);
  return file.method === "PUT" ? storeFile(c, bucket, file) : sendFile(c, bucket, file);
});

async function storeFile(c: Context<ApiEnv>, bucket: R2Bucket, file: OpenedFileUrl) {
  const { key, mime, bytes } = file;
  const { body, headers } = c.req.raw;
  if (!body || headers.get("Content-Type") !== mime || headers.get("Content-Length") !== String(bytes)) return c.body(null, 403);
  const limited = await c.env.MEDIA_UPLOAD_LIMIT?.limit({ key });
  if (limited?.success === false) return c.body(null, 429);
  const storing = putFile(c.env.DB, bucket, file, body);
  // The file may be stored although its sender has hung up, which ends everything else.
  try { c.executionCtx.waitUntil(storing); } catch { /* No execution context outside Workers. */ }
  return c.body(null, await storing);
}

async function putFile(db: D1Database, bucket: R2Bucket, { key, mime, expiresAt }: OpenedFileUrl, body: ReadableStream) {
  let status: 200 | 412 | 503;
  try {
    const stored = await bucket.put(key, body, {
      onlyIf: { etagDoesNotMatch: "*" }, httpMetadata: { contentType: mime, cacheControl: PRIVATE_CACHE_CONTROL },
    });
    status = stored ? 200 : 412;
  } catch {
    status = 503; // The bytes may be stored; both clients then ask to recover.
  }
  if (status !== 412 && Date.now() >= expiresAt) await sweepAgain(db, key);
  return status;
}

async function sendFile(c: Context<ApiEnv>, bucket: R2Bucket, { key, mime, bytes }: MediaFileUrl) {
  const range = byteRange(c.req.header("Range"), bytes);
  c.header("Accept-Ranges", "bytes");
  if (range === "unsatisfiable") {
    c.header("Content-Range", `bytes */${bytes}`);
    return c.body(null, 416);
  }
  const object = await bucket.get(key, range ? { range } : undefined);
  if (!object) return c.body(null, 404);
  c.header("Content-Type", mime);
  c.header("Content-Length", String(range?.length ?? bytes));
  if (range) c.header("Content-Range", `bytes ${range.offset}-${range.offset + range.length - 1}/${bytes}`);
  return c.body(object.body, range ? 206 : 200);
}
