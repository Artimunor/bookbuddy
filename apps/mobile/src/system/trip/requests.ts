import { createApiClient, isUnreachable, type ApiClientOptions, type ApiResult } from "@plannearby/api-client";
import { departAssignmentRoute, shareVisitLocationRoute, stopVisitLocationRoute } from "@plannearby/api-contract";
import type { DepartAnswer, SendOutcome, TripRequests } from "./controller";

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

function departAnswer(result: ApiResult<{ at: number }>): DepartAnswer {
  if (result.ok) return { state: "recorded", at: result.data.at };
  const { error } = result;
  // An earlier attempt may have been recorded, which only the server's own verdict on this very request can rule out.
  return { state: isUnreachable(error) || ("delivery" in error && error.code !== "INVALID_INPUT") ? "unanswered" : "refused" };
}

/** The client stays inside, so a credential that outlives the app's lock can report a departure and send or remove a trip's point, and nothing else. */
export function createTripRequests(options: ApiClientOptions): TripRequests {
  const client = createApiClient(options);
  return {
    depart: async (request, signal) => departAnswer(await client.request(departAssignmentRoute, request, { signal })),
    send: async (id, { latitude, longitude, heading, accuracyMeters }, signal) => outcome(await client.request(shareVisitLocationRoute, {
      params: { id },
      body: { latitude, longitude, heading: heading === null ? null : heading % 360,
        accuracyMeters: accuracyMeters === null ? null : Math.min(maxReportedAccuracyMeters, accuracyMeters) },
    }, { signal })),
    remove: async (id, signal) => outcome(await client.request(stopVisitLocationRoute, { params: { id } }, { signal })),
  };
}
