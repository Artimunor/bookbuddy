import { createApiClient, type ApiClientOptions, type ApiResult } from "@plannearby/api-client";
import { shareVisitLocationRoute, stopVisitLocationRoute } from "@plannearby/api-contract";
import type { SendOutcome, TripRequests } from "./controller";

const maxReportedAccuracyMeters = 5_000;

function outcome(result: ApiResult<unknown>): SendOutcome {
  if (result.ok) return "ok";
  if ("delivery" in result.error) return result.error.delivery === "unknown" ? "uncertain" : "failed";
  switch (result.error.code) {
    case "NOT_FOUND": return "not_found";
    case "RATE_LIMITED": return "rate_limited";
    case "UNAUTHENTICATED": return "unauthenticated";
    default: return "failed";
  }
}

/** The client stays inside, so a credential that outlives the app's lock can send or remove a trip's point and nothing else. */
export function createTripRequests(options: ApiClientOptions): TripRequests {
  const client = createApiClient(options);
  return {
    send: async (id, { latitude, longitude, heading, accuracyMeters }, signal) => outcome(await client.request(shareVisitLocationRoute, {
      params: { id },
      body: { latitude, longitude, heading: heading === null ? null : heading % 360,
        accuracyMeters: accuracyMeters === null ? null : Math.min(maxReportedAccuracyMeters, accuracyMeters) },
    }, { signal })),
    remove: async (id, signal) => outcome(await client.request(stopVisitLocationRoute, { params: { id } }, { signal })),
  };
}
