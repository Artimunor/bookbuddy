export interface SecureItems {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
  /** Android's library ignores a failed write; removing any item reports it, after writing what is still only in memory. */
  confirmsByRemoval: boolean;
}
/** A file beside the records, with nothing in it. */
export interface Marker { exists: () => boolean; create: () => void; remove: () => void }

const unusedKey = "plannearby.unused";

/** Resolves only once the value is on the disk. */
export async function saveSecurely(items: SecureItems, key: string, value: string): Promise<void> {
  await items.set(key, value);
  if (items.confirmsByRemoval) await items.remove(unusedKey);
}

/** The library answers null both for nothing and for something it cannot decrypt; the marker tells them apart. */
export function createRecordStorage(items: SecureItems, key: string, marker: Marker) {
  // The record counts without its marker, so a full disk must not turn a saved sign-in into a failed one.
  const mark = () => { try { if (!marker.exists()) marker.create(); } catch { /* Tried again at the next read. */ } };
  return {
    async read(): Promise<string | null> {
      const value = await items.get(key);
      if (value === null) {
        if (marker.exists()) throw new Error("The saved session can no longer be decrypted");
        return null;
      }
      mark();
      return value;
    },
    async save(value: string): Promise<void> {
      await saveSecurely(items, key, value);
      mark();
    },
    async remove(): Promise<void> {
      if (marker.exists()) marker.remove();
      await items.remove(key);
    },
  };
}
