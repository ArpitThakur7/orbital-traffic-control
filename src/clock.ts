/** How far time can move from now. Public orbit data drifts too much beyond this. */
export const LIMIT = 3 * 86400e3;

let base = Date.now(), mark = performance.now(), warp = 1;
const listeners = new Set<() => void>();

const raw = () => base + (performance.now() - mark) * warp;

export const clock = {
  now() {
    const t = raw(), real = Date.now(), held = Math.min(real + LIMIT, Math.max(real - LIMIT, t));
    if (held !== t && warp > 1) { this.set(held); this.setWarp(0); }
    return held;
  },
  get warp() { return warp; },
  get live() { return warp === 1 && Math.abs(raw() - Date.now()) < 1500; },
  set(t: number) { base = t; mark = performance.now(); listeners.forEach((l) => l()); },
  setWarp(w: number) { base = raw(); mark = performance.now(); warp = w; listeners.forEach((l) => l()); },
  goLive() { warp = 1; this.set(Date.now()); },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};
