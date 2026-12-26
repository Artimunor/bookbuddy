export const uploadLifetime = 10 * 60_000;
// How long an upload may still run after its URL expired. A later one is undone, so the sweep can delete a file for good.
export const uploadGrace = 20 * 60_000;
export const noMediaDeadline = String(Number.MAX_SAFE_INTEGER);
