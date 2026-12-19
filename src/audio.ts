import { midiToHz, SCALE } from "./notes";
import { renderPluck } from "./pluck";
import type { Pluck } from "./harp";

export class HarpAudio {
  private ctx = new AudioContext({ latencyHint: "interactive" });
  private bus = this.ctx.createGain();
  private notes = new Map<number, AudioBuffer>();
  private ringing = new Map<number, GainNode>();

  constructor() {
    // iPhones mute web audio in silent mode unless the page says it is playing media.
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = "playback";
    const { ctx } = this;
    for (const midi of SCALE) {
      const samples = renderPluck(midiToHz(midi), ctx.sampleRate);
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      this.notes.set(midi, buffer);
    }
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 12;
    const reverb = ctx.createConvolver();
    reverb.buffer = this.room(2.8);
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.bus.gain.value = 0.6;
    this.bus.connect(limiter);
    this.bus.connect(reverb).connect(wet).connect(limiter);
    limiter.connect(ctx.destination);
  }

  resume() {
    return this.ctx.resume();
  }

  play({ string, strength, at }: Pluck) {
    const { ctx } = this;
    const now = ctx.currentTime;
    // The same string cannot ring twice: damp the old note under the new one.
    this.ringing.get(string.id)?.gain.setTargetAtTime(0, now, 0.015);

    const source = ctx.createBufferSource();
    source.buffer = this.notes.get(string.midi)!;
    const tone = ctx.createBiquadFilter();
    tone.type = "lowpass";
    tone.frequency.value = 900 + 9000 * strength ** 2;
    const gain = ctx.createGain();
    gain.gain.value = strength;
    const pan = ctx.createStereoPanner();
    pan.pan.value = (at.x - 0.5) * 1.2;
    source.connect(tone).connect(gain).connect(pan).connect(this.bus);
    source.start();
    this.ringing.set(string.id, gain);
    source.onended = () => {
      pan.disconnect();
      if (this.ringing.get(string.id) === gain) this.ringing.delete(string.id);
    };
  }

  private room(seconds: number): AudioBuffer {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(2, length, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    }
    return buffer;
  }
}
