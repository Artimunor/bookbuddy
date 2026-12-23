import { createHistoryController } from "@plannearby/api-client";
import type { HistoryController, HistoryOptions } from "@plannearby/api-client";
import type { AccountHistory } from "@plannearby/api-contract";
import type { ScopedRepository } from "../../repository";

/** The shared steps, with what this phone itself must do once the server has answered. */
export function createPhoneHistory({ repository, membershipIds, stopSharing, ...options }: Omit<HistoryOptions, "onDeleted"> & {
  repository: () => Pick<ScopedRepository, "forgetHistory"> | null;
  membershipIds: readonly string[];
  stopSharing: () => Promise<void>;
}): HistoryController {
  // The answer lists what is left, so what went is known only from what was shown.
  let shown: AccountHistory | null = null;
  const controller = createHistoryController({ ...options, onDeleted(groups) {
    // A phone that goes on sharing would put a new point where the deleted one was.
    if (groups.includes("live_location")) void stopSharing();
    if (!shown) return;
    const { asOf, groups: ids } = shown;
    // What a failed clean-up leaves behind goes at the next sync of each role.
    void repository()?.forgetHistory({ kind: "deleted", asOf, membershipIds, groups: Object.fromEntries(groups.map((group) => [group, ids[group]])) })
      .catch(() => undefined);
  } });
  return {
    ...controller,
    confirm(code) {
      shown = controller.getState().history;
      return controller.confirm(code);
    },
    async setHidden(hidden) {
      const before = controller.getState().history?.hiddenBefore;
      await controller.setHidden(hidden);
      if (controller.getState().history?.hiddenBefore !== before) await repository()?.forgetHistory({ kind: "past_lists" }).catch(() => undefined);
    },
  };
}
