import type { AttendanceLocationInput } from "@plannearby/api-contract";
import { savesAttendanceLocation } from "@plannearby/domain";
import type { ScopedRepository } from "../../repository/repository";

const pointWaitMs = 8_000;

/** `mocked`: another app or a simulator made it up. */
export type PointFix = { latitude: number; longitude: number; accuracyMeters: number | null; at: number; mocked: boolean };
export interface PointSource {
  /** Ask the person for access. Call it only for something they just did. */
  request: () => Promise<boolean>;
  granted: () => Promise<boolean>;
  /** `onEnd` means no further position will come. */
  watch: (onFix: (fix: PointFix) => void, onEnd: () => void) => () => void;
  /** Reports the app leaving the screen, at once if it already has. */
  onLeave: (leave: () => void) => () => void;
}

/**
 * The first usable position measured after the tap. The phone also offers older ones, and the latest of those
 * may be the last point of a shared trip.
 */
async function takePoint(source: PointSource, tappedAt: number, waitMs: number): Promise<AttendanceLocationInput | null> {
  let stop: (() => void) | undefined;
  let stay: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
      // A phone put away may be suspended within seconds, and the check-in has to be sent before that.
      stay = source.onLeave(() => resolve(null));
      stop = source.watch(({ latitude, longitude, accuracyMeters, at, mocked }) => {
        if (mocked || accuracyMeters === null) return;
        const point = { latitude, longitude, accuracyMeters, fixedAt: Math.round(at) };
        if (point.fixedAt >= tappedAt && savesAttendanceLocation(point, tappedAt)) resolve(point);
      }, () => resolve(null));
    });
  } finally {
    clearTimeout(timer);
    stay?.();
    stop?.();
  }
}

/** Call it once the check-in or check-out is queued: that one stands whatever comes of the point. */
export async function addPoint(source: PointSource, repository: Pick<ScopedRepository, "attachAttendanceLocation">,
  { operationId, tappedAt }: { operationId: string; tappedAt: number }, waitMs = pointWaitMs): Promise<boolean> {
  try {
    const point = await takePoint(source, tappedAt, waitMs);
    return point !== null && await repository.attachAttendanceLocation(operationId, point);
  } catch { return false; }
}
