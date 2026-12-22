import { useLayoutEffect } from "react";

const positions = new Map<string, number>();
const readerInput = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/**
 * Remembers each history entry's scroll offset. Pages fetch after they mount, so the browser's own restore on
 * back or forward lands on a page that is still too short; this repeats it as the page grows, until the offset
 * is reached or the reader takes over. The offset is read when the page unmounts, while its content is still
 * in the document, because removing a tall page clamps the scroll position.
 */
export function useScrollMemory(entryKey: string, restore: boolean) {
  useLayoutEffect(() => {
    const target = restore ? positions.get(entryKey) : undefined;
    let waiting = false;
    let stop = () => {};
    if (target) {
      waiting = true;
      const apply = () => { window.scrollTo(0, target); if (Math.abs(window.scrollY - target) < 1) stop(); };
      const observer = new ResizeObserver(apply);
      const timer = window.setTimeout(() => stop(), 4000);
      stop = () => {
        waiting = false;
        observer.disconnect();
        window.clearTimeout(timer);
        for (const type of readerInput) window.removeEventListener(type, stop);
      };
      for (const type of readerInput) window.addEventListener(type, stop, { passive: true });
      observer.observe(document.documentElement);
      apply();
    }
    return () => {
      // Leaving mid-restore would record a clamped offset over the one still being restored.
      if (!waiting) positions.set(entryKey, window.scrollY);
      stop();
    };
  }, [entryKey, restore]);
}
