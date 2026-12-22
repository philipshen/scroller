/** One accelerometer reading, in g (1 g = the phone at rest). */
export type Reading = { x: number; y: number; z: number };

/** How far from rest a reading must be to count as part of a shake. */
const JOLT_G = 1.2;
/** This many jolts, all within the window, make a shake. One bump or a set-down is not enough. */
const JOLTS = 4;
const WINDOW_MS = 1000;
/** Ignore more shaking for a while after one. */
const REST_MS = 2500;

/** Feed it readings; it returns true once per shake. */
export function shakeDetector() {
  let jolts: number[] = [];
  let quietUntil = 0;
  return ({ x, y, z }: Reading, now: number): boolean => {
    if (now < quietUntil) return false;
    if (Math.abs(Math.hypot(x, y, z) - 1) < JOLT_G) return false;
    jolts = [...jolts.filter((t) => now - t < WINDOW_MS), now];
    if (jolts.length < JOLTS) return false;
    jolts = [];
    quietUntil = now + REST_MS;
    return true;
  };
}
