/**
 * One refresh at a time: a pull while another is still running is dropped rather than queued,
 * so a restless thumb cannot stack reads. A rejection only ends the flight; the screen already
 * shows its own failed-read state.
 */
export function singleFlight(run: () => Promise<unknown>, onBusy: (busy: boolean) => void): () => void {
  let busy = false;
  return () => {
    if (busy) return;
    busy = true;
    onBusy(true);
    void Promise.resolve().then(run).catch(() => {}).finally(() => {
      busy = false;
      onBusy(false);
    });
  };
}
