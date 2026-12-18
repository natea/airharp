import { dist, type Pt } from "./geometry";
import type { Ball, Bounds } from "./ball";
import type { Harp, HarpString, Pluck } from "./harp";
import { hueForMidi, midiForLength, noteName } from "./notes";

interface Spark extends Pt {
  vx: number;
  vy: number;
  life: number;
  hue: number;
}

const BONES = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [0, 17],
];

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private sparks: Spark[] = [];
  private last = performance.now();
  private trail: Pt[] = [];
  /** The part of the camera image that is on screen, in world units. */
  bounds: Bounds = { left: 0, right: 1, top: 0, bottom: 9 / 16 };

  constructor(private canvas: HTMLCanvasElement, private video: HTMLVideoElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  burst({ at, direction, strength, string }: Pluck) {
    const count = Math.round(12 + 40 * strength);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 0.25 * strength;
      const push = Math.random() * 0.45 * strength;
      this.sparks.push({
        ...at,
        vx: Math.cos(angle) * speed + direction.x * push,
        vy: Math.sin(angle) * speed + direction.y * push,
        life: 0.5 + Math.random() * 0.5,
        hue: hueForMidi(string.midi) + Math.random() * 30 - 15,
      });
    }
    if (this.sparks.length > 600) this.sparks.splice(0, this.sparks.length - 600);
  }

  draw(harp: Harp, ball: Ball | null, now: number) {
    const { ctx, canvas, video } = this;
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;

    const ratio = Math.min(devicePixelRatio, 2);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const aspect = video.videoHeight / video.videoWidth || 9 / 16;
    const scale = Math.max(width, height / aspect);

    const cropX = (1 - width / scale) / 2;
    const cropY = (aspect - height / scale) / 2;
    this.bounds = { left: cropX, right: 1 - cropX, top: cropY, bottom: aspect - cropY };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = "#07080c";
    ctx.fillRect(0, 0, width, height);
    // From here on, one unit is the width of the camera image.
    ctx.setTransform(scale, 0, 0, scale, (width - scale) / 2, (height - scale * aspect) / 2);
    ctx.save();
    ctx.translate(1, 0);
    ctx.scale(-1, 1);
    ctx.globalAlpha = 0.5;
    ctx.drawImage(video, 0, 0, 1, aspect);
    ctx.restore();

    ctx.lineCap = ctx.lineJoin = "round";
    ctx.globalCompositeOperation = "lighter";
    for (const hand of harp.hands) this.drawHand(hand.landmarks, hand.tip, hand.pinching);
    for (const s of harp.strings) this.drawString(s, now);
    if (harp.draft) this.drawDraft(harp.draft.a, harp.draft.b);
    this.drawSparks(dt);
    this.drawBall(ball);
  }

  private drawBall(ball: Ball | null) {
    if (!ball) {
      this.trail = [];
      return;
    }
    const { ctx } = this;
    const { x, y } = ball.pos;
    const r = ball.radius;
    const color = (alpha: number) =>
      ball.lastMidi === null ? `rgb(255 235 205 / ${alpha})` : `hsl(${hueForMidi(ball.lastMidi)} 95% 68% / ${alpha})`;
    this.trail.push({ x, y });
    if (this.trail.length > 14) this.trail.shift();
    this.trail.forEach((p, i) => this.dot(p, r * (0.3 + (0.6 * i) / 14), color((0.16 * i) / 14)));

    ctx.globalCompositeOperation = "source-over";
    const shade = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r);
    shade.addColorStop(0, "#fff");
    shade.addColorStop(0.35, color(1));
    shade.addColorStop(1, "#2a2230");
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawHand(lm: Pt[], tip: Pt, pinching: boolean) {
    const { ctx } = this;
    ctx.strokeStyle = "rgba(150, 210, 255, 0.3)";
    ctx.lineWidth = 0.0015;
    ctx.beginPath();
    for (const [first, ...rest] of BONES) {
      ctx.moveTo(lm[first].x, lm[first].y);
      for (const i of rest) ctx.lineTo(lm[i].x, lm[i].y);
    }
    ctx.stroke();
    if (!pinching) this.dot(tip, 0.005, "rgba(255, 255, 255, 0.9)");
  }

  private drawString(s: HarpString, now: number) {
    const { ctx } = this;
    const age = (now - s.pluckedAt) / 1000;
    const energy = age >= 0 ? s.strength * Math.exp(-age * 2.2) : 0;
    const length = dist(s.a, s.b);
    const normal = { x: -(s.b.y - s.a.y) / length, y: (s.b.x - s.a.x) / length };
    const hue = hueForMidi(s.midi);

    ctx.beginPath();
    const steps = energy > 0.01 ? 48 : 1;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      let wave = 0;
      // Sum of the first standing waves, weighted by where the string was plucked.
      for (let n = 1; n <= 5 && steps > 1; n++) {
        const weight = Math.sin(n * Math.PI * s.position) / n;
        wave += weight * Math.sin(n * Math.PI * u) * Math.cos(n * age * 55) * Math.exp(-age * n);
      }
      const offset = wave * energy * 0.1 * Math.min(length, 0.4);
      ctx.lineTo(
        s.a.x + (s.b.x - s.a.x) * u + normal.x * offset,
        s.a.y + (s.b.y - s.a.y) * u + normal.y * offset,
      );
    }
    // Stacked translucent strokes make the glow; canvas shadows are much slower.
    for (const [w, alpha] of [[0.016, 0.22], [0.008, 0.35]]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = `hsl(${hue} 100% 60% / ${alpha * (0.2 + energy)})`;
      ctx.stroke();
    }
    ctx.lineWidth = 0.0022;
    ctx.strokeStyle = `hsl(${hue} 90% ${72 + 20 * energy}% / ${0.65 + 0.35 * energy})`;
    ctx.stroke();
    this.dot(s.a, 0.004, `hsl(${hue} 90% 85%)`);
    this.dot(s.b, 0.004, `hsl(${hue} 90% 85%)`);
  }

  private drawDraft(a: Pt, b: Pt) {
    const { ctx } = this;
    const midi = midiForLength(dist(a, b));
    const color = `hsl(${hueForMidi(midi)} 100% 75%)`;
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.002;
    ctx.setLineDash([0.008, 0.008]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
    this.dot(a, 0.007, color);
    this.dot(b, 0.007, color);

    // Text is drawn in pixels, because browsers reject sub-pixel font sizes.
    const m = ctx.getTransform();
    const p = m.transformPoint({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.font = `600 ${Math.round(m.a * 0.022)}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.fillText(noteName(midi), p.x, p.y - m.a * 0.018);
    ctx.restore();
  }

  private drawSparks(dt: number) {
    const { ctx } = this;
    ctx.lineWidth = 0.0016;
    for (const s of this.sparks) {
      s.life -= dt * 1.4;
      s.vy += 0.35 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      ctx.strokeStyle = `hsl(${s.hue} 100% 78% / ${Math.max(s.life, 0)})`;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * 0.02, s.y - s.vy * 0.02);
      ctx.stroke();
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
  }

  private dot(p: Pt, r: number, color: string) {
    this.ctx.fillStyle = color;
    this.ctx.beginPath();
    this.ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    this.ctx.fill();
  }
}
