type Read = { status: string; data: unknown };
export type Held = { scope: string; data: unknown } | null;

/**
 * A read that is loading again keeps showing what it last confirmed, so a pull-to-refresh never swaps
 * content for placeholders. `scope` names what the data is for (account, context, segment, page): a different
 * scope, an error or an offline read never reuses another one's data.
 */
export function holdRead<R extends Read>(held: Held, read: R, scope: string): { view: R; held: Held } {
  if (read.status === "ready") return { view: read, held: { scope, data: read.data } };
  if (read.status === "loading" && held?.scope === scope) return { view: { ...read, status: "ready", data: held.data } as R, held };
  return { view: read, held: read.status === "error" ? null : held };
}
