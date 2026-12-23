import { localPreferenceStorage } from "../../i18n/storage";
import { capture } from "./capture";
import { createTripController } from "./controller";

const key = "plannearby-trip-v1";

export const requestLocationAccess = () => capture.request().catch(() => false);

/** Outside React, so that no screen, sheet or relock can end a trip by unmounting. */
export const trips = createTripController({
  capture,
  storage: {
    read: () => localPreferenceStorage.read(key),
    write: (value) => localPreferenceStorage.write(key, value),
    remove: () => localPreferenceStorage.remove(key),
  },
});
