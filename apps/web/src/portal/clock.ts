import { useEffect, useState } from "react";

/** The time left until `deadline`, which is on a clock `offset` ahead of this device's. */
export function useClock(deadline: number, offset = 0) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (deadline <= Date.now() + offset) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current + offset >= deadline) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline, offset]);
  return Math.max(0, deadline - now - offset);
}
