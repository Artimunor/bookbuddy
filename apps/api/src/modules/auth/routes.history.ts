import { accountHistoryRoute, deleteHistoryRoute, historyVisibilityRoute, operationIdHeader } from "@plannearby/api-contract";
import type { RouteResponse } from "@plannearby/api-contract";
import { Hono } from "hono";
import type { ApiEnv } from "../../bindings";
import { commitCommand, prepareCommand } from "../../db/commit";
import { openRequestScope } from "../../db/scope";
import { boundedBody, scheduleOperationSignals, transportFailure, transportSuccess } from "../sync/http";
import { loadOtpKey } from "./crypto";
import { decodeHistory, deleteHistory, readHistory, setHistoryVisibility } from "./history";
import { isSignedIn, resolveSession } from "./session";

export const historyRoutes = new Hono<ApiEnv>();

// Every id a full preview shows can come back at once: all groups at their limit, with ids of UUID length.
const deletionBytes = 1024 * 1024;

historyRoutes.get(accountHistoryRoute.path, async (c) => {
  const ctx = openRequestScope(c.env.DB, c.var.requestId);
  const session = await resolveSession(c.req.raw, null, ctx.now, undefined, "account");
  if (!session) return transportFailure(c, "UNAUTHENTICATED");
  const { sql, params } = readHistory(session, ctx.now);
  const history = decodeHistory(await ctx.binding.prepare(sql).bind(...params ?? []).first());
  return history ? transportSuccess(c, history, ctx.now) : transportFailure(c, "UNAUTHENTICATED");
});

historyRoutes.post(deleteHistoryRoute.path, async (c) => {
  const ctx = openRequestScope(c.env.DB, c.var.requestId);
  const session = await resolveSession(c.req.raw, null, ctx.now, undefined, "account");
  if (!session) return transportFailure(c, "UNAUTHENTICATED");
  // The deletion itself checks the session in its batch, so only a body of unusual size costs a read.
  let signedIn = true;
  const body = await boundedBody(c.req.raw, { maxBytes: deletionBytes, admit: async () => signedIn = await isSignedIn(ctx, session) });
  if (!signedIn) return transportFailure(c, "UNAUTHENTICATED");
  const input = deleteHistoryRoute.input.safeParse({ body });
  if (!input.success || input.data.body.operationId !== c.req.header(operationIdHeader) || input.data.body.payload.asOf > ctx.now) {
    return transportFailure(c, "VALIDATION_FAILED");
  }
  const key = await loadOtpKey(c.env.OTP_HMAC_KEY);
  if (!key) return transportFailure(c, "UNAVAILABLE");
  const command = await deleteHistory(ctx, key, session, input.data.body, c.req.header("CF-Connecting-IP") ?? null);
  const result = await commitCommand(ctx, prepareCommand(ctx, command));
  const answer = (data: RouteResponse<typeof deleteHistoryRoute.output>) => transportSuccess(c, data, ctx.now);
  switch (result.kind) {
    case "deleted":
      scheduleOperationSignals(c, [result.operation]);
      return answer({ status: "deleted", history: result.history });
    case "wrong_code": return answer({ status: "wrong_code", triesLeft: result.triesLeft });
    case "expired": return answer({ status: "expired" });
    case "locked": return transportFailure(c, { code: "RATE_LIMITED", retryAt: result.retryAt });
    case "consumed": return transportFailure(c, "CONFLICT");
    case "missing": return transportFailure(c, "NOT_FOUND");
    case "error": return transportFailure(c, result.error);
  }
});

historyRoutes.post(historyVisibilityRoute.path, async (c) => {
  const input = historyVisibilityRoute.input.safeParse({ body: await boundedBody(c.req.raw) });
  if (!input.success || input.data.body.operationId !== c.req.header(operationIdHeader)) return transportFailure(c, "VALIDATION_FAILED");
  const ctx = openRequestScope(c.env.DB, c.var.requestId);
  const session = await resolveSession(c.req.raw, null, ctx.now, undefined, "account");
  if (!session) return transportFailure(c, "UNAUTHENTICATED");
  const { operation, hiddenBefore } = await commitCommand(ctx, prepareCommand(ctx, await setHistoryVisibility(ctx, session, input.data.body)));
  if (operation.outcome.status === "rejected") return transportFailure(c, operation.outcome.error);
  return transportSuccess(c, { hiddenBefore }, ctx.now);
});
