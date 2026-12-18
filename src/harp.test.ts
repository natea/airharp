import { expect, test } from "bun:test";
import { crossing, type Pt } from "./geometry";
import { Harp } from "./harp";
import { midiForLength, midiToHz, SCALE } from "./notes";
import { renderPluck } from "./pluck";

/** A hand of size 0.1 whose thumb and index meet at (x, y), or are spread when open. */
function hand(x: number, y: number, pinched: boolean): Pt[] {
  const lm: Pt[] = Array.from({ length: 21 }, () => ({ x, y: y + 0.1 }));
  lm[0] = { x, y: y + 0.2 };
  lm[8] = { x, y };
  lm[4] = pinched ? { x: x + 0.005, y } : { x: x + 0.08, y };
  return lm;
}

function stretch(harp: Harp, x1: number, x2: number, y = 0.3) {
  let t = 0;
  for (let i = 0; i < 20; i++) harp.update([hand(x1, y, true), hand(x2, y, true)], (t += 33));
  expect(harp.draft).not.toBeNull();
  harp.update([hand(x1, y, false), hand(x2, y, false)], (t += 33));
  return t;
}

function flick(harp: Harp, t: number, step: number) {
  const plucks = [];
  for (let y = 0.15; y < 0.45; y += step) plucks.push(...harp.update([hand(0.5, y, false)], (t += 33)));
  return plucks;
}

test("a two-handed pinch leaves a string behind, without plucking it", () => {
  const harp = new Harp();
  stretch(harp, 0.3, 0.7);
  expect(harp.strings).toHaveLength(1);
  expect(harp.draft).toBeNull();
  expect(harp.strings[0].pluckedAt).toBe(-Infinity);
});

test("a flick plucks once, and faster is louder", () => {
  const harp = new Harp();
  const t = stretch(harp, 0.3, 0.7);
  const soft = flick(harp, t + 1000, 0.012);
  const hard = flick(harp, t + 5000, 0.06);
  expect(soft).toHaveLength(1);
  expect(hard).toHaveLength(1);
  expect(hard[0].strength).toBeGreaterThan(soft[0].strength);
});

test("losing a hand cancels the draft; tiny strings are dropped", () => {
  const harp = new Harp();
  let t = 0;
  for (let i = 0; i < 5; i++) harp.update([hand(0.3, 0.3, true), hand(0.7, 0.3, true)], (t += 33));
  for (let i = 0; i < 12; i++) harp.update([hand(0.3, 0.3, true)], (t += 33));
  expect(harp.draft).toBeNull();
  expect(harp.strings).toHaveLength(0);
  const other = new Harp();
  stretch(other, 0.5, 0.53);
  expect(other.strings).toHaveLength(0);
});

test("crossing only counts within the string", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 1, y: 0 };
  expect(crossing(a, b, { x: 0.25, y: -1 }, { x: 0.25, y: 1 })).toBeCloseTo(0.25);
  expect(crossing(a, b, { x: 2, y: -1 }, { x: 2, y: 1 })).toBeNull();
  expect(crossing(a, b, { x: 0.5, y: 1 }, { x: 0.5, y: 2 })).toBeNull();
});

test("doubling the length drops an octave", () => {
  expect(midiForLength(0.2)).toBe(midiForLength(0.1) - 12);
  expect(midiForLength(0.4)).toBe(midiForLength(0.1) - 24);
});

test("every note is in tune within 5 cents", () => {
  const rate = 48000;
  for (const midi of SCALE) {
    const hz = midiToHz(midi);
    const samples = renderPluck(hz, rate, 1.5);
    const power = (f: number) => {
      let re = 0, im = 0;
      const from = 12000, count = 48000;
      for (let i = 0; i < count; i++) {
        const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / count);
        const p = (2 * Math.PI * f * i) / rate;
        re += samples[from + i] * w * Math.cos(p);
        im += samples[from + i] * w * Math.sin(p);
      }
      return re * re + im * im;
    };
    let best = 0, bestPower = 0;
    for (let cents = -40; cents <= 40; cents += 1) {
      const p = power(hz * 2 ** (cents / 1200));
      if (p > bestPower) [best, bestPower] = [cents, p];
    }
    expect(Math.abs(best)).toBeLessThanOrEqual(5);
  }
}, 60000);
