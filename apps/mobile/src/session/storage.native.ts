import { Directory, File, Paths } from "expo-file-system";
import { deleteItemAsync, getItemAsync, setItemAsync, WHEN_UNLOCKED_THIS_DEVICE_ONLY, type SecureStoreOptions } from "expo-secure-store";
import { Platform } from "react-native";
import { createRecordStorage, type SecureItems } from "./secure-items";

export const secureItems = (options: SecureStoreOptions): SecureItems => ({
  get: (key) => getItemAsync(key, options),
  set: (key, value) => setItemAsync(key, value, options),
  remove: (key) => deleteItemAsync(key, options),
  confirmsByRemoval: Platform.OS === "android",
});

// This directory is not part of a backup. A marker without its record, on another phone, would look like damage.
const directory = () => new Directory(Paths.document, "PlanNearbyOffline");
const saved = () => new File(directory(), ".session-saved");

export const sessionStorage = createRecordStorage(secureItems({ keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY }), "plannearby.session.v1", {
  exists: () => saved().exists,
  create: () => { directory().create({ intermediates: true, idempotent: true }); saved().create(); },
  remove: () => saved().delete(),
});
