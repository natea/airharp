import { clamp, type Pt } from "./geometry";
import type { Hand, Harp, Pluck } from "./harp";

export interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Distances are in screen widths, speeds in screen widths per second. */
export const BALL = {
  radius: 0.032,
  /** About the Moon's, for a camera view 1.2 m wide. Earth's would be 8, too fast to play. */
  gravity: 1.4,
  /** Share of speed kept after each kind of bounce. */
  stringBounce: 0.9,
  wallBounce: 0.8,
  handBounce: 0.6,
  handRadius: 0.012,
  maxSpeed: 3.5,
  /** Impacts below this make no sound and do not bounce, so the ball can come to rest. */
  softHit: 0.08,
  hardHit: 1.6,
  /** A ball lying on the floor is out of reach, so drop a new one after this long. */
  restMs: 2000,
};

const STEP = 1 / 240;
const STILL: Pt = { x: 0, y: 0 };

/** Finger bones, plus enough lines across the palm that the ball cannot slip through. */
const BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [0, 9], [9, 10], [10, 11],
  [11, 12], [0, 13], [13, 14], [14, 15], [15, 16], [0, 17], [17, 18], [18, 19], [19, 20],
  [5, 9], [9, 13], [13, 17],
];

/** The camera is slower than the physics, so each hand glides between the last two sightings. */
interface MovingHand {
  from: Pt[];
  to: Pt[];
  start: number;
  duration: number;
}

const lerp = (a: Pt, b: Pt, k: number): Pt => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });

export class Ball {
  readonly radius = BALL.radius;
  pos: Pt = { x: 0, y: 0 };
  vel: Pt = { x: 0, y: 0 };
  lastMidi: number | null = null;
  private hands = new Map<number, MovingHand>();
  private time: number;
  private restingSince: number | null = null;

  constructor(bounds: Bounds, now: number) {
    this.time = now;
    this.drop(bounds);
  }

  drop(bounds: Bounds) {
    const middle = (bounds.left + bounds.right) / 2;
    this.pos = { x: middle + (Math.random() - 0.5) * 0.2, y: bounds.top + this.radius * 1.5 };
    this.vel = { x: (Math.random() - 0.5) * 0.2, y: 0 };
    this.lastMidi = null;
    this.restingSince = null;
  }

  setHands(hands: Hand[], now: number) {
    const next = new Map<number, MovingHand>();
    for (const hand of hands) {
      if (hand.pinching) continue; // Busy making a string.
      const old = this.hands.get(hand.id);
      if (old && old.to === hand.landmarks) next.set(hand.id, old);
      else {
        next.set(hand.id, {
          from: old ? this.poseAt(old, now) : hand.landmarks,
          to: hand.landmarks,
          start: now,
          duration: old ? clamp(now - old.start, 8, 60) : 1,
        });
      }
    }
    this.hands = next;
  }

  /** Advance to `now` in small fixed steps. Returns the strings it hit. */
  update(harp: Harp, bounds: Bounds, now: number): Pluck[] {
    const plucks: Pluck[] = [];
    this.time = Math.max(this.time, now - 50); // After a pause, do not try to catch up.
    while (this.time + STEP * 1000 <= now) {
      this.time += STEP * 1000;
      this.step(harp, bounds, plucks);
    }
    return plucks;
  }

  private step(harp: Harp, bounds: Bounds, plucks: Pluck[]) {
    const { pos, vel } = this;
    pos.x += vel.x * STEP;
    pos.y += vel.y * STEP + 0.5 * BALL.gravity * STEP * STEP;
    vel.y += BALL.gravity * STEP;

    for (const hand of this.hands.values()) {
      const k = clamp((this.time - hand.start) / hand.duration, 0, 1);
      const moving = k < 1 ? 1000 / hand.duration : 0;
      for (const [i, j] of BONES) {
        const a = lerp(hand.from[i], hand.to[i], k);
        const b = lerp(hand.from[j], hand.to[j], k);
        const touch = this.touching(a, b, BALL.handRadius);
        if (!touch) continue;
        const from = lerp(hand.from[i], hand.from[j], touch.u);
        const to = lerp(hand.to[i], hand.to[j], touch.u);
        const surface = { x: (to.x - from.x) * moving, y: (to.y - from.y) * moving };
        this.bounce(touch.normal, touch.depth, BALL.handBounce, surface);
      }
    }

    for (const s of harp.strings) {
      const touch = this.touching(s.a, s.b, 0);
      if (!touch) continue;
      const heading = { ...vel };
      const impact = this.bounce(touch.normal, touch.depth, BALL.stringBounce);
      if (impact < BALL.softHit) continue;
      const pluck = harp.strike(s, touch.u, impact / BALL.hardHit, heading, this.time);
      if (pluck) {
        this.lastMidi = s.midi;
        plucks.push(pluck);
      }
    }

    const r = this.radius;
    const wall = (x: number, y: number, depth: number) => {
      if (depth > 0) this.bounce({ x, y }, depth, BALL.wallBounce);
    };
    wall(1, 0, bounds.left + r - pos.x);
    wall(-1, 0, pos.x + r - bounds.right);
    wall(0, 1, bounds.top + r - pos.y);
    wall(0, -1, pos.y + r - bounds.bottom);

    const speed = Math.hypot(vel.x, vel.y);
    if (speed > BALL.maxSpeed) {
      vel.x *= BALL.maxSpeed / speed;
      vel.y *= BALL.maxSpeed / speed;
    }

    const onFloor = pos.y + r > bounds.bottom - 0.003 && Math.abs(vel.y) < BALL.softHit;
    if (!onFloor) this.restingSince = null;
    else if (this.restingSince === null) this.restingSince = this.time;
    else if (this.time - this.restingSince > BALL.restMs) this.drop(bounds);
  }

  /** Where the ball overlaps the line a-b, if it does. The normal points toward the ball. */
  private touching(a: Pt, b: Pt, thickness: number) {
    const { pos } = this;
    const ab = { x: b.x - a.x, y: b.y - a.y };
    const len2 = ab.x ** 2 + ab.y ** 2 || 1e-9;
    const u = clamp(((pos.x - a.x) * ab.x + (pos.y - a.y) * ab.y) / len2, 0, 1);
    const away = { x: pos.x - (a.x + ab.x * u), y: pos.y - (a.y + ab.y * u) };
    const gap = Math.hypot(away.x, away.y);
    const depth = this.radius + thickness - gap;
    if (depth <= 0) return null;
    const length = Math.sqrt(len2);
    const normal = gap > 1e-6 ? { x: away.x / gap, y: away.y / gap } : { x: ab.y / length, y: -ab.x / length };
    return { u, normal, depth };
  }

  /**
   * Push the ball out along the normal and reverse its approach speed, measured relative to
   * the surface. A moving hand therefore adds its own speed. Returns the approach speed.
   */
  private bounce(normal: Pt, depth: number, bounciness: number, surface = STILL): number {
    const { pos, vel } = this;
    pos.x += normal.x * depth;
    pos.y += normal.y * depth;
    const approach = -((vel.x - surface.x) * normal.x + (vel.y - surface.y) * normal.y);
    if (approach <= 0) return 0;
    const push = approach * (1 + (approach < BALL.softHit ? 0 : bounciness));
    vel.x += normal.x * push;
    vel.y += normal.y * push;
    return approach;
  }

  private poseAt(hand: MovingHand, now: number): Pt[] {
    const k = clamp((now - hand.start) / hand.duration, 0, 1);
    return hand.from.map((p, i) => lerp(p, hand.to[i], k));
  }
}
