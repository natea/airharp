import { clamp } from "./geometry";

const PENTATONIC = [0, 2, 4, 7, 9];
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const LOW = 45;
const HIGH = 84;

export const SCALE = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i).filter((m) =>
  PENTATONIC.includes(m % 12),
);

/** Like a real string: doubling the length drops the pitch an octave. Snapped to C pentatonic. */
export function midiForLength(length: number): number {
  const raw = clamp(HIGH - 12 * Math.log2(Math.max(length, 0.01) / 0.1), LOW, HIGH);
  return SCALE.reduce((best, m) => (Math.abs(m - raw) < Math.abs(best - raw) ? m : best));
}

export const midiToHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const noteName = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
/** Low notes are warm, high notes are violet. */
export const hueForMidi = (midi: number) => 30 + ((midi - LOW) / (HIGH - LOW)) * 270;
