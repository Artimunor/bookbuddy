// Offline work is kept in numbered stores. One that can no longer be read stays as it is, and the next one is used.
const storeName = /^store-([2-9])$/;
const storeLimit = 5;

/** The highest number on the disk, so that an attempt cut off at any step is finished by the next start. */
export function currentStore(names: readonly string[]): number {
  return Math.max(1, ...names.map((name) => Number(storeName.exec(name)?.[1] ?? 1)));
}

export function storeAfter(store: number): number {
  if (store >= storeLimit) throw new Error("No more offline stores may be started");
  return store + 1;
}

export class UnreadableStoreError extends Error {}

/** SQLite's own words for a wrong key, a newer format or damaged pages. A full disk or a busy file reads differently and may pass. */
export const isUnreadableStore = (error: unknown): boolean => error instanceof UnreadableStoreError
  || /file is not a database|database disk image is malformed/.test(String(error));

export type StoreContents = { database: boolean; journal: boolean; stagedFiles: boolean };

/** The key to open the store with, or null where a new one may be made because nothing depends on it. */
export function storeKey(key: string | null, { database, journal, stagedFiles }: StoreContents): string | null {
  const usable = key !== null && /^[0-9a-f]{64}$/.test(key);
  if (journal && !database || stagedFiles && !database || !usable && database) throw new UnreadableStoreError("The offline store cannot be read");
  return usable ? key : null;
}

/** Only a new sign-in (`fresh`) may leave an unreadable store behind, and only once. */
export async function openForSignIn<Store>(open: () => Promise<Store>, startNext: () => Promise<void>, fresh: boolean): Promise<Store> {
  try { return await open(); }
  catch (error) {
    if (!fresh || !isUnreadableStore(error)) throw error;
    await startNext();
    return open();
  }
}
