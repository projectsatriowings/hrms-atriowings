"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Returns the numeric display value without flashing a false 0 on first paint.
 */
export function useCountUp(target: number, duration = 450): number {
  const [display, setDisplay] = useState(target);
  const rafRef = useRef<number | null>(null);
  const prevRef = useRef<number>(target);

  useEffect(() => {
    if (typeof window === "undefined" || !Number.isInteger(target)) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || prevRef.current === target) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }
    const from = prevRef.current;
    prevRef.current = target;
    let start: number | null = null;
    const tick = (now: number) => {
      if (start === null) start = now;
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(from + (target - from) * eased));
      if (t < 1) rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [target, duration]);

  return display;
}
