export const uploadLifetime = 10 * 60_000;
// How long the sweep waits for uploads still running when their URL expired. One that ends even later has its file swept again.
export const uploadGrace = 20 * 60_000;
export const noMediaDeadline = String(Number.MAX_SAFE_INTEGER);
