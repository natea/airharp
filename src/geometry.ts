/** World units: x runs 0..1 across the mirrored camera image, y uses the same scale. */
export interface Pt {
  x: number;
  y: number;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const side = (a: Pt, b: Pt, p: Pt) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

/** If moving from p to q crosses the string a-b, return where along it (0..1), else null. */
export function crossing(a: Pt, b: Pt, p: Pt, q: Pt): number | null {
  const s1 = side(a, b, p);
  const s2 = side(a, b, q);
  // Half-open test, so a fingertip that stops exactly on the string fires only once.
  if (s1 < 0 === s2 < 0) return null;
  const k = s1 / (s1 - s2);
  const hit = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
  const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (len2 === 0) return null;
  const u = ((hit.x - a.x) * (b.x - a.x) + (hit.y - a.y) * (b.y - a.y)) / len2;
  return u >= 0 && u <= 1 ? u : null;
}

/** One Euro filter: steady when the hand is still, quick when it moves. */
export class SmoothPoint {
  private value: Pt | null = null;
  private velocity: Pt = { x: 0, y: 0 };
  private time = 0;

  constructor(private minCutoff = 2, private beta = 12) {}

  next(p: Pt, t: number): Pt {
    if (!this.value) {
      this.value = p;
      this.time = t;
      return p;
    }
    const dt = Math.max((t - this.time) / 1000, 1e-3);
    this.time = t;
    const alpha = (cutoff: number) => 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
    const va = alpha(3);
    this.velocity = {
      x: this.velocity.x + va * ((p.x - this.value.x) / dt - this.velocity.x),
      y: this.velocity.y + va * ((p.y - this.value.y) / dt - this.velocity.y),
    };
    const speed = Math.hypot(this.velocity.x, this.velocity.y);
    const a = alpha(this.minCutoff + this.beta * speed);
    this.value = {
      x: this.value.x + a * (p.x - this.value.x),
      y: this.value.y + a * (p.y - this.value.y),
    };
    return this.value;
  }
}
