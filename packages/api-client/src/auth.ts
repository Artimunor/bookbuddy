import {
  accountHistoryRoute, accountSettingsRoute, deleteHistoryRoute, emailResendRoute, emailStartRoute, emailStatusRoute,
  emailVerifyRoute, historyVisibilityRoute, sessionContextRoute, sessionEndRoute, sessionRevokeRoute, sessionRoute,
} from "@plannearby/api-contract";
import type { RouteRequest } from "@plannearby/api-contract";
import type { ApiClient, RequestOptions } from "./client";

export function createAuthClient(api: ApiClient) {
  return {
    start: (body: RouteRequest<typeof emailStartRoute.input>["body"], options?: RequestOptions) =>
      api.request(emailStartRoute, { body }, options),
    resend: (attempt: string, body: RouteRequest<typeof emailResendRoute.input>["body"], options?: RequestOptions) =>
      api.request(emailResendRoute, { params: { attempt }, body }, options),
    verify: (attempt: string, body: RouteRequest<typeof emailVerifyRoute.input>["body"], options?: RequestOptions) =>
      api.request(emailVerifyRoute, { params: { attempt }, body }, options),
    status: (attempt: string, query?: RouteRequest<typeof emailStatusRoute.input>["query"], options?: RequestOptions) =>
      api.request(emailStatusRoute, { params: { attempt }, query }, options),
    getSession: (options?: RequestOptions) => api.request(sessionRoute, {}, options),
    switchContext: (body: RouteRequest<typeof sessionContextRoute.input>["body"], options?: RequestOptions) =>
      api.request(sessionContextRoute, { body }, options),
    end: (options?: RequestOptions) => api.request(sessionEndRoute, {}, options),
    revoke: (body: RouteRequest<typeof sessionRevokeRoute.input>["body"], options?: RequestOptions) =>
      api.request(sessionRevokeRoute, { body }, options),
    patchSettings: (body: RouteRequest<typeof accountSettingsRoute.input>["body"], options?: RequestOptions) =>
      api.request(accountSettingsRoute, { body }, options),
    getHistory: (options?: RequestOptions) => api.request(accountHistoryRoute, {}, options),
    deleteHistory: (body: RouteRequest<typeof deleteHistoryRoute.input>["body"], options?: RequestOptions) =>
      api.request(deleteHistoryRoute, { body }, options),
    setHistoryVisibility: (body: RouteRequest<typeof historyVisibilityRoute.input>["body"], options?: RequestOptions) =>
      api.request(historyVisibilityRoute, { body }, options),
  };
}
