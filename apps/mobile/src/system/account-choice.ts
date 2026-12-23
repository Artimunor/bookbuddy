/** The last answer each account on this phone gave to one question about its location. */
export function createAccountChoice(name: string, storage: { read: (key: string) => Promise<string | null>; write: (key: string, value: string) => Promise<void> }) {
  const key = (accountId: string) => `${name}.${accountId}`;
  return {
    read: async (accountId: string): Promise<boolean | null> => {
      const saved = await storage.read(key(accountId));
      return saved === null ? null : saved === "on";
    },
    write: (accountId: string, on: boolean) => storage.write(key(accountId), on ? "on" : "off"),
  };
}
