import { z } from "zod";
import { threadDetailsSchema, threadEntriesPageSchema } from "./chat";
import { idSchema, timestampSchema } from "./common";
import { liveTravelerMarkerSchema } from "./field";

export const livePath = "/live";
// Optional `points=1`: a moved marker then arrives as a position frame instead of a refresh hint. A socket that
// asks for it and may not read the map gets neither. Without it, every move stays an `invalidate` hint.
export const livePointsParam = "points";
export const liveTopicKinds = ["customer-visit", "provider-job", "provider-crew", "scope-inbox", "thread"] as const;
const topicKind = z.enum(liveTopicKinds);

export type LiveTopicKey = Readonly<{ kind: (typeof liveTopicKinds)[number]; opaqueId: string }>;

export function liveTopicName({ kind, opaqueId }: LiveTopicKey): string {
  return `${kind}:${opaqueId}`;
}

export function parseLiveTopic(value: string | null): LiveTopicKey | null {
  if (value === null) return null;
  const separator = value.indexOf(":");
  if (separator < 0) return null;
  const kind = topicKind.safeParse(value.slice(0, separator));
  const id = idSchema.safeParse(value.slice(separator + 1));
  return kind.success && id.success ? { kind: kind.data, opaqueId: id.data } : null;
}

// `travelerId` is the marker's `id` in the arrival map that this viewer reads. One job topic carries all its
// visits, so `visitId` tells a viewer which map moved. `updatedAt` is server time.
export const livePositionSchema = liveTravelerMarkerSchema.pick({
  latitude: true, longitude: true, heading: true, accuracyMeters: true, updatedAt: true, expiresAt: true,
}).extend({ kind: z.literal("position"), visitId: idSchema, travelerId: liveTravelerMarkerSchema.shape.id });

// A thread's first frame is a checked read, not a hint. Later frames are invalidations, or positions where asked for.
export const liveFrameSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("invalidate") }),
  z.strictObject({ kind: z.literal("ready") }),
  z.strictObject({ kind: z.literal("thread_catch_up"), at: timestampSchema, details: threadDetailsSchema, page: threadEntriesPageSchema }),
  livePositionSchema,
]);
export type LiveFrame = z.output<typeof liveFrameSchema>;
export type LiveThreadCatchUp = Extract<LiveFrame, { kind: "thread_catch_up" }>;
export type LivePosition = Extract<LiveFrame, { kind: "position" }>;

export function parseLiveFrame(data: unknown): LiveFrame | null {
  if (typeof data !== "string") return null;
  try {
    const parsed = liveFrameSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
