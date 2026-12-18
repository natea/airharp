import { expect, test } from "bun:test";
import { BALL, Ball } from "./ball";
import type { Pt } from "./geometry";
import { Harp, type Hand, type Pluck } from "./harp";

const room = { left: 0, right: 1, top: 0, bottom: 0.5625 };

function setup(strings: [Pt, Pt][], pos: Pt, vel: Pt) {
  const harp = new Harp();
  strings.forEach(([a, b], id) =>
    harp.strings.push({ id, a, b, midi: 60, pluckedAt: -Infinity, strength: 0, position: 0.5 }),
  );
  const ball = new Ball(room, 0);
  ball.pos = pos;
  ball.vel = vel;
  let t = 0;
  const run = (ms: number, each = () => {}) => {
    const plucks: Pluck[] = [];
    for (const end = t + ms; t < end; ) {
      plucks.push(...ball.update(harp, room, (t += 1000 / 60)));
      each();
    }
    return plucks;
  };
  return { harp, ball, run };
}

const flat: [Pt, Pt] = [{ x: 0.2, y: 0.45 }, { x: 0.8, y: 0.45 }];

test("falls like gravity says", () => {
  const { ball, run } = setup([], { x: 0.5, y: 0.1 }, { x: 0, y: 0 });
  run(500);
  expect(ball.vel.y).toBeCloseTo(BALL.gravity * 0.5, 1);
  expect(ball.pos.y - 0.1).toBeCloseTo(0.5 * BALL.gravity * 0.25, 1);
});

test("rings the string and rebounds to the height its bounciness allows", () => {
  const { ball, run } = setup([flat], { x: 0.5, y: 0.1 }, { x: 0, y: 0 });
  const drop = 0.45 - BALL.radius - 0.1;
  const plucks = run(700);
  expect(plucks).toHaveLength(1);
  let top = 1;
  run(800, () => (top = Math.min(top, ball.pos.y)));
  const rebound = 0.45 - BALL.radius - top;
  expect(rebound / drop).toBeCloseTo(BALL.stringBounce ** 2, 1);
});

test("leaves a slanted string at the mirror angle", () => {
  const { ball, run } = setup([[{ x: 0.3, y: 0.1 }, { x: 0.7, y: 0.5 }]], { x: 0.6, y: 0.2 }, { x: -2, y: 0 });
  expect(run(120)).toHaveLength(1);
  // A 45 degree string turns leftward motion into upward motion, less the part lost.
  expect(ball.vel.y).toBeLessThan(-1.5);
  expect(Math.abs(ball.vel.x)).toBeLessThan(0.3);
});

test("never passes through a string, even at top speed", () => {
  const { ball, run } = setup([[{ x: 0, y: 0.45 }, { x: 1, y: 0.45 }]], { x: 0.5, y: 0.1 }, { x: 0.4, y: 3.5 });
  let lowest = 0;
  run(10000, () => (lowest = Math.max(lowest, ball.pos.y)));
  expect(lowest).toBeLessThan(0.45);
});

test("goes quiet once it settles on a string", () => {
  const { run } = setup([flat], { x: 0.5, y: 0.3 }, { x: 0, y: 0 });
  run(20000);
  expect(run(3000)).toHaveLength(0);
});

test("a swinging hand knocks it away faster than the hand moves", () => {
  const { ball, run } = setup([], { x: 0.5, y: 0.25 }, { x: 0, y: 0 });
  let x = 0.3;
  let now = 0;
  const landmarks = () => Array.from({ length: 21 }, (_, i) => ({ x, y: 0.15 + i * 0.01 }));
  let fastest = 0;
  run(350, () => {
    now += 1000 / 60;
    x += 1 / 60; // One screen width per second.
    ball.setHands([{ id: 1, landmarks: landmarks(), pinching: false } as Hand], now);
    fastest = Math.max(fastest, ball.vel.x);
  });
  expect(fastest).toBeGreaterThan(1.3);
  expect(fastest).toBeLessThan(2);
});

test("a ball left on the floor drops again from the top", () => {
  const { ball, run } = setup([], { x: 0.5, y: 0.5 }, { x: 0, y: 0 });
  let dropped = false;
  run(15000, () => (dropped ||= ball.pos.y < 0.1));
  expect(dropped).toBe(true);
});
