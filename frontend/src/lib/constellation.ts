/* Hand-off between the sign-in page and the landing page. */

/** Set by the sign-in page just before it navigates to "/", read once there. */
export const ARRIVAL_KEY = "altair:arrival";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
