type Refreshable = { refresh: () => Promise<unknown> };

/** A pull on Now. Its status comes from the worker's own shift, which only a sync brings; the reads bring the rest. */
export function refreshNow(reads: readonly Refreshable[], sync: Refreshable): Promise<unknown> {
  return Promise.all([...reads, sync].map((source) => source.refresh()));
}
