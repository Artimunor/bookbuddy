import { Directory, File, Paths } from "expo-file-system";
import { currentStore, storeAfter, type StoreContents } from "./store";

const databaseName = "plannearby.sqlite";
const root = () => new Directory(Paths.document, "PlanNearbyOffline");
let store: number | undefined;

function number() {
  return store ??= currentStore(root().exists ? root().list().flatMap((entry) => entry instanceof Directory ? [entry.name] : []) : []);
}
const directory = () => number() === 1 ? root() : new Directory(root(), `store-${number()}`);

export const excludedFromBackup = () => new File(root(), ".no-backup").exists;
export const stagedDirectory = () => new Directory(directory(), "staged-media");

export function storeLocation() {
  return { databaseName, directory: directory(), keyName: `plannearby.sqlite-key.v1${number() === 1 ? "" : `.store-${number()}`}` };
}

export function storeContents(): StoreContents {
  const staged = stagedDirectory();
  return {
    database: new File(directory(), databaseName).exists,
    journal: ["-journal", "-wal"].some((suffix) => new File(directory(), databaseName + suffix).exists),
    stagedFiles: staged.exists && staged.list().length > 0,
  };
}

export function startNextStoreDirectory() {
  const next = storeAfter(number());
  new Directory(root(), `store-${next}`).create({ intermediates: true, idempotent: true });
  store = next;
}
