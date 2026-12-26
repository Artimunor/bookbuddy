import { uuid } from "expo";
import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from "expo-local-authentication";
import { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY } from "expo-secure-store";
import { openDatabaseAsync } from "expo-sqlite";
import { Platform } from "react-native";
import { clearEphemeralStagedFiles, eraseStagedFile, listStagedFiles } from "../media/files.native";
import { saveSecurely } from "../session/secure-items";
import { secureItems } from "../session/storage.native";
import { createMemoryExecutor } from "./memory";
import { createRepositoryAccess } from "./open-policy";
import { MobileRepository } from "./repository";
import { createSqliteExecutor } from "./sqlite";
import { storeKey } from "./store";
import { excludedFromBackup, startNextStoreDirectory, storeContents, storeLocation } from "./store-files.native";

let opening: Promise<MobileRepository> | undefined;
let memory: MobileRepository | undefined;

async function open(): Promise<MobileRepository> {
  if (Platform.OS === "ios" && !excludedFromBackup()) throw new Error("Offline storage is not excluded from backup");
  const { databaseName, directory, keyName } = storeLocation();
  const items = secureItems({ keychainAccessible: AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  let key = storeKey(await items.get(keyName), storeContents());
  if (key === null) {
    // Use only variable nibbles from three platform-CSPRNG UUIDs (no version or variant bits).
    const randomHex = [uuid.v4(), uuid.v4(), uuid.v4()].map((id) => id.replaceAll("-", ""))
      .map((hex) => hex.slice(0, 12) + hex.slice(13, 16) + hex.slice(17)).join("");
    key = randomHex.slice(0, 64);
    await saveSecurely(items, keyName, key);
  }
  const db = await openDatabaseAsync(databaseName, { useNewConnection: true }, decodeURIComponent(new URL(directory.uri).pathname));
  try {
    const cipher = await db.getFirstAsync<{ cipher_version: string }>("PRAGMA cipher_version");
    if (!cipher?.cipher_version) throw new Error("Offline storage requires a SQLCipher native build");
    await db.execAsync(`PRAGMA key = "x'${key}'"; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY;`);
    const executor = await createSqliteExecutor({
      exec: (sql) => db.execAsync(sql),
      run: async (sql, values) => { await db.runAsync(sql, values); },
      all: (sql, values) => db.getAllAsync(sql, values),
    });
    const repository = new MobileRepository(executor, uuid.v4, Date.now, eraseStagedFile, true);
    await repository.reconcileStagedFiles(listStagedFiles, removeStagedFiles);
    return repository;
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}

function openPersistentRepository(): Promise<MobileRepository> {
  return opening ??= open().catch((error: unknown) => { opening = undefined; throw error; });
}

/** Leaves the current store as it is; the next open makes a new one beside it. */
export async function startNextStore() {
  startNextStoreDirectory();
  opening = undefined;
}

function openMemoryRepository(): MobileRepository {
  if (!memory) {
    memory = new MobileRepository(createMemoryExecutor(), uuid.v4, Date.now, eraseStagedFile);
  }
  return memory;
}

const access = createRepositoryAccess({
  eligible: async () => await getEnrolledLevelAsync() !== SecurityLevel.NONE,
  existing: () => Object.values(storeContents()).includes(true),
  authenticate: async (promptMessage) => (await authenticateAsync({ promptMessage, disableDeviceFallback: false })).success,
  sweepEphemeral: clearEphemeralStagedFiles,
  persistent: openPersistentRepository,
  memory: openMemoryRepository,
});
export const openMobileRepository = access.open;
export const lockMobileRepository = access.lock;
export const openSignOutRepository = access.openForSignOut;

export async function removeStagedFiles(uris: readonly string[]) {
  for (const uri of uris) await eraseStagedFile(uri);
}
