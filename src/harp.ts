import { clamp, crossing, dist, mid, SmoothPoint, type Pt } from "./geometry";
import { midiForLength } from "./notes";

export const TUNING = {
  /** Thumb-to-index gap, as a fraction of hand size. Two values, so the pinch does not flicker. */
  pinchClose: 0.28,
  pinchOpen: 0.42,
  minLength: 0.06,
  maxStrings: 12,
  /** A lost hand is kept this long, to ride out motion blur. */
  lostMs: 250,
  /** After letting go, a hand cannot pluck for this long. */
  releaseMs: 300,
  repluckMs: 90,
  /** Fingertip speed, in screen widths per second, for the quietest and loudest pluck. */
  softSpeed: 0.15,
  hardSpeed: 2.2,
};

export interface HarpString {
  id: number;
  a: Pt;
  b: Pt;
  midi: number;
  pluckedAt: number;
  /** 0..1, how hard and where along the string the last pluck was. */
  strength: number;
  position: number;
}

export interface Hand {
  id: number;
  landmarks: Pt[];
  seen: number;
  tip: Pt;
  tipTime: number;
  pinch: Pt;
  pinching: boolean;
  releasedAt: number;
  smoothTip: SmoothPoint;
  smoothPinch: SmoothPoint;
}

export interface Pluck {
  string: HarpString;
  strength: number;
  at: Pt;
  direction: Pt;
}

interface Draft {
  a: Pt;
  b: Pt;
  hands: [number, number];
}

const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_TIP = 8;

const handSize = (lm: Pt[]) => Math.max(dist(lm[0], lm[9]), dist(lm[5], lm[17]) * 1.3, 1e-4);

/** Turns hand landmarks into strings and plucks. No camera, audio or drawing in here. */
export class Harp {
  strings: HarpString[] = [];
  hands: Hand[] = [];
  draft: Draft | null = null;
  private nextId = 1;

  update(detected: Pt[][], t: number): Pluck[] {
    const moves = this.track(detected, t);
    this.updateDraft();
    return this.findPlucks(moves, t);
  }

  undo() {
    this.strings.pop();
  }

  clear() {
    this.strings = [];
  }

  /** Match detections to known hands by wrist position. Returns each hand's fingertip move. */
  private track(detected: Pt[][], t: number) {
    const moves: { hand: Hand; from: Pt; dt: number }[] = [];
    this.hands = this.hands.filter((h) => t - h.seen <= TUNING.lostMs);
    const pairs = detected
      .flatMap((lm, d) => this.hands.map((hand) => ({ d, hand, gap: dist(lm[WRIST], hand.landmarks[WRIST]) })))
      .filter((p) => p.gap < 0.35)
      .sort((p, q) => p.gap - q.gap);
    const matched = new Map<number, Hand>();
    const used = new Set<Hand>();
    for (const { d, hand } of pairs) {
      if (matched.has(d) || used.has(hand)) continue;
      matched.set(d, hand);
      used.add(hand);
    }

    detected.forEach((lm, d) => {
      const gap = dist(lm[THUMB_TIP], lm[INDEX_TIP]) / handSize(lm);
      let hand = matched.get(d);
      if (!hand) {
        const smoothTip = new SmoothPoint();
        const smoothPinch = new SmoothPoint();
        hand = {
          id: this.nextId++,
          landmarks: lm,
          seen: t,
          tip: smoothTip.next(lm[INDEX_TIP], t),
          tipTime: t,
          pinch: smoothPinch.next(mid(lm[THUMB_TIP], lm[INDEX_TIP]), t),
          pinching: gap < TUNING.pinchClose,
          releasedAt: -Infinity,
          smoothTip,
          smoothPinch,
        };
        this.hands.push(hand);
        return;
      }
      const from = hand.tip;
      const dt = t - hand.tipTime;
      hand.landmarks = lm;
      hand.seen = hand.tipTime = t;
      hand.tip = hand.smoothTip.next(lm[INDEX_TIP], t);
      hand.pinch = hand.smoothPinch.next(mid(lm[THUMB_TIP], lm[INDEX_TIP]), t);
      const pinching = gap < (hand.pinching ? TUNING.pinchOpen : TUNING.pinchClose);
      if (hand.pinching && !pinching) hand.releasedAt = t;
      hand.pinching = pinching;
      moves.push({ hand, from, dt });
    });
    return moves;
  }

  private updateDraft() {
    if (this.draft) {
      const [a, b] = this.draft.hands.map((id) => this.hands.find((h) => h.id === id));
      if (!a || !b) {
        this.draft = null;
      } else if (a.pinching && b.pinching) {
        this.draft.a = a.pinch;
        this.draft.b = b.pinch;
      } else {
        // Keep the last pinched position, not the one from the opening fingers.
        this.commit(this.draft);
        this.draft = null;
      }
      return;
    }
    const pinched = this.hands.filter((h) => h.pinching);
    if (pinched.length === 2) {
      const [a, b] = pinched;
      this.draft = { a: a.pinch, b: b.pinch, hands: [a.id, b.id] };
    }
  }

  private commit({ a, b }: Draft) {
    const length = dist(a, b);
    if (length < TUNING.minLength) return;
    this.strings.push({
      id: this.nextId++,
      a,
      b,
      midi: midiForLength(length),
      pluckedAt: -Infinity,
      strength: 0,
      position: 0.5,
    });
    if (this.strings.length > TUNING.maxStrings) this.strings.shift();
  }

  private findPlucks(moves: { hand: Hand; from: Pt; dt: number }[], t: number): Pluck[] {
    const plucks: Pluck[] = [];
    for (const { hand, from, dt } of moves) {
      if (hand.pinching || t - hand.releasedAt < TUNING.releaseMs || dt <= 0) continue;
      const speed = dist(from, hand.tip) / (dt / 1000);
      if (speed < TUNING.softSpeed) continue;
      for (const s of this.strings) {
        const u = crossing(s.a, s.b, from, hand.tip);
        if (u === null) continue;
        const k = (speed - TUNING.softSpeed) / (TUNING.hardSpeed - TUNING.softSpeed);
        const pluck = this.strike(s, u, k, { x: hand.tip.x - from.x, y: hand.tip.y - from.y }, t);
        if (pluck) plucks.push(pluck);
      }
    }
    return plucks;
  }

  /** Set a string ringing. `force` runs 0..1. Returns null if it was struck a moment ago. */
  strike(s: HarpString, u: number, force: number, toward: Pt, t: number): Pluck | null {
    if (t - s.pluckedAt < TUNING.repluckMs) return null;
    s.strength = 0.2 + 0.8 * clamp(force, 0, 1) ** 0.7;
    s.position = u;
    s.pluckedAt = t;
    const d = Math.hypot(toward.x, toward.y) || 1;
    return {
      string: s,
      strength: s.strength,
      at: { x: s.a.x + (s.b.x - s.a.x) * u, y: s.a.y + (s.b.y - s.a.y) * u },
      direction: { x: toward.x / d, y: toward.y / d },
    };
  }
}
