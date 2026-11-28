"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Counts a number up to its value (from 0 on first show, then from the previous
 * value when it changes). Purely presentational: the final text is exactly
 * `format(value)`, and screen readers only ever get the final text.
 */
export function CountUp({
  value, format, duration = 900, className = "",
}: { value: number; format: (v: number) => string; duration?: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  const first = useRef(true);

  useEffect(() => {
    if (prefersReducedMotion()) { setShown(value); from.current = value; return; }
    const start = first.current ? 0 : from.current;
    first.current = false;
    if (start === value) { setShown(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(start + (value - start) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value, duration]);

  return (
    <span className={className}>
      <span aria-hidden>{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

/**
 * Fades and lifts its content in when it scrolls into view. Content already on
 * screen at load is left alone, and with no JavaScript (or reduced motion) the
 * content is simply visible: it is only hidden once we know we can reveal it.
 */
export function Reveal({
  children, className = "", as: Tag = "div", id,
}: { children: ReactNode; className?: string; as?: "div" | "section"; id?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [phase, setPhase] = useState<"idle" | "pending" | "in">("idle");

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || !("IntersectionObserver" in window)) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.9) return; // already visible
    setPhase("pending");
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setPhase("in"); io.disconnect(); }
    }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const state = phase === "pending" ? "is-pending" : phase === "in" ? "is-in" : "";
  return (
    <Tag ref={ref as never} id={id} className={`reveal-io ${state} ${className}`}>
      {children}
    </Tag>
  );
}
