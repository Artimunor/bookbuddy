import { listMarketListingsRoute, listPublicMarketListingsRoute, type ActiveContext } from "@plannearby/api-contract";
import type { ApiError, ReadIsolation } from "../../api/requests";
import type { ScopedRepository } from "../../repository/repository";
import type { DeviceSession } from "../../session/sign-out";

const guest = { key: "public", viewScope: "public", route: listPublicMarketListingsRoute, member: null } as const;

export type MarketAccess = typeof guest | {
  key: string;
  // Guests and each account context keep separate remembered tabs and filters.
  viewScope: string;
  route: typeof listMarketListingsRoute;
  member: { identity: Exclude<ReadIsolation, "public">; role: ActiveContext["role"]; teamName?: string };
};

export function marketAccess(session: DeviceSession | null, repo: Pick<ScopedRepository, "scope" | "isActive"> | null,
  visibility: number): MarketAccess | "/setup" | "/help" {
  if (!session) return guest;
  if (session.setup === "required") return "/setup";
  const context = session.activeContext;
  if (!context || !repo?.isActive || repo.scope.accountId !== session.accountId || repo.scope.contextId !== context.contextId) {
    return "/help";
  }
  const { sessionId, accountId } = session;
  const { contextId, role } = context;
  return {
    key: [sessionId, accountId, contextId, role, visibility].join(":"),
    viewScope: [accountId, contextId].join(":"),
    route: listMarketListingsRoute,
    member: { identity: { sessionId, contextId }, role, teamName: role === "provider_admin" && context.businessId ? context.businessName : undefined },
  };
}

type Denial = "missing" | "denied";

export function marketDenial(error: ApiError | null): Denial | null {
  if (error?.code === "NOT_FOUND") return "missing";
  if (error?.code === "UNAUTHENTICATED" || error?.code === "CONFLICT" ||
    (error?.code === "INVALID_RESPONSE" && (error.status === 401 || error.status === 403 || error.status === 404))) return "denied";
  return null;
}

export type ContactFailure = Denial | "limited" | "retry";

export function contactFailure(error: ApiError): ContactFailure {
  if (error.code === "RATE_LIMITED" || (error.code === "INVALID_RESPONSE" && error.status === 429)) return "limited";
  return marketDenial(error) ?? "retry";
}
