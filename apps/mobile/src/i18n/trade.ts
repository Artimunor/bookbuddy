import { tradeLabelKey } from "@plannearby/domain";
import { sharedEnumLabel } from "@plannearby/i18n/shared";

/** Titles, tasks and skills are usually a trade code, but a job reference or free text must read as it was sent. */
export function tradeName<V extends string | null | undefined>(t: Parameters<typeof sharedEnumLabel>[0], value: V): string | V {
  const key = tradeLabelKey(value);
  return key === "shared.trade.unspecified" ? value : sharedEnumLabel(t, key);
}

/** A shift's task is its job's trade whenever the job has one, so its skill would often say that trade a second time. */
export function tradeBeside<V extends string | null | undefined>(t: Parameters<typeof sharedEnumLabel>[0], shown: unknown, value: V): string | V | null {
  return value === shown ? null : tradeName(t, value);
}
