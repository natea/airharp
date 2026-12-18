/**
 * Karplus-Strong plucked string, rendered ahead of time. The allpass filter supplies the
 * fractional part of the delay, which keeps high notes in tune.
 */
export function renderPluck(hz: number, sampleRate: number, seconds = 4): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.floor(sampleRate * seconds));
  const period = sampleRate / hz;
  const n = Math.floor(period - 0.6);
  const frac = period - 0.5 - n; // the averaging filter below adds half a sample
  const c = (1 - frac) / (1 + frac);
  const decay = 10 ** (-3 / (hz * 4.5));

  const burst = new Float32Array(n);
  let smooth = 0;
  for (let i = 0; i < n; i++) {
    smooth += 0.55 * (Math.random() * 2 - 1 - smooth);
    burst[i] = smooth;
  }
  // Plucking a quarter of the way along thins out every fourth harmonic, as on a harp.
  const offset = Math.max(1, Math.round(n / 4));
  const line = burst.map((v, i) => v - burst[(i + n - offset) % n]);

  let index = 0;
  let previous = 0;
  let apIn = 0;
  let apOut = 0;
  for (let i = 0; i < out.length; i++) {
    const x = line[index];
    out[i] = x;
    const averaged = decay * 0.5 * (x + previous);
    previous = x;
    apOut = c * averaged + apIn - c * apOut;
    apIn = averaged;
    line[index] = apOut;
    index = (index + 1) % n;
  }

  const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
  const fade = Math.floor(sampleRate * 0.2);
  for (let i = 0; i < out.length; i++) {
    out[i] = (out[i] / peak) * Math.min(1, (out.length - i) / fade);
  }
  return out;
}
