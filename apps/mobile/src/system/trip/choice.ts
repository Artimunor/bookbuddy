const key = (accountId: string) => `plannearby-trip-share-v1.${accountId}`;

/** The last answer each account on this phone gave to sharing its location on the way. */
export function createShareChoice(storage: { read: (key: string) => Promise<string | null>; write: (key: string, value: string) => Promise<void> }) {
  return {
    read: async (accountId: string): Promise<boolean | null> => {
      const saved = await storage.read(key(accountId));
      return saved === null ? null : saved === "on";
    },
    write: (accountId: string, share: boolean) => storage.write(key(accountId), share ? "on" : "off"),
  };
}
