import { localPreferenceStorage } from "../../i18n/storage";
import { capture } from "./capture";
import { createShareChoice } from "./choice";
import { createTripController } from "./controller";

export { describeTrip } from "./capture";

const key = "plannearby-trip-v1";
const choice = createShareChoice(localPreferenceStorage);

/** Whether positions keep going out with the phone locked or another app in front. */
export const sharesOffScreen = capture.background;
export const requestLocationAccess = () => capture.request().catch(() => false);

/** The switch must not promise what the phone already refuses, nor switch on someone whose answer cannot be read. */
export async function initialShare(accountId: string, byDefault: boolean) {
  const [share, access] = await Promise.all([choice.read(accountId).catch(() => false), capture.access().catch(() => "undecided" as const)]);
  return access !== "refused" && (share ?? byDefault);
}
export const rememberShare = (accountId: string, share: boolean) => choice.write(accountId, share).catch(() => undefined);

/** Outside React, so that no screen, sheet or relock can end a trip by unmounting. */
export const trips = createTripController({
  capture,
  storage: {
    read: () => localPreferenceStorage.read(key),
    write: (value) => localPreferenceStorage.write(key, value),
    remove: () => localPreferenceStorage.remove(key),
  },
});
