/**
 * Runs the sounds of `sounds/` as the editor does, in Node.js: for the waveforms that people see of
 * them, and for tests that measure them.
 */
import { readFileSync } from "node:fs";
import type { SoundTemplate } from "../src/sounds.ts";

export const RATE = 48_000;
/** How long people hear one that is as long as its clip, in the list of what there is. */
const HEARD = 12;
/** How many levels a waveform has: one for each pixel across a card. */
const LEVELS = 192;

export const lengthOf = ({ lengths }: Pick<SoundTemplate, "lengths">, choice: string): number =>
  lengths?.[choice] ?? HEARD;

/** The left and right side of a sound, with what is not given as in its manifest. */
export function playSound(
  { id, manifest }: Pick<SoundTemplate, "id" | "manifest">,
  {
    duration,
    seed = 1,
    ...values
  }: { readonly duration: number } & Readonly<Record<string, unknown>>,
): readonly Float32Array[] {
  const code = readFileSync(new URL(`../sounds/${id}/${manifest.entry}`, import.meta.url), "utf8");
  const own = Object.fromEntries(manifest.params.map((param) => [param.id, param.default]));
  const params = { ...own, ...values, seed, duration };
  const real = Math.random;
  let state = Number(seed);
  Math.random = () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state / 0x80000000;
  };
  try {
    let samples: readonly Float32Array[] = [];
    const frames = Math.round(duration * RATE);
    const aq = {
      sound: (make: (info: object) => readonly Float32Array[]) => {
        samples = make({ duration, frames, sampleRate: RATE, seed, params });
      },
    };
    // eslint-disable-next-line no-new-func -- It is code of a project, which runs it as a module.
    new Function("aq", code)(aq);
    return samples;
  } finally {
    Math.random = real;
  }
}

/** How loud a sound is along its length, against its loudest moment. */
export function peaksOf(sides: readonly Float32Array[]): Uint8Array {
  const [first = new Float32Array(0)] = sides;
  const size = first.length / LEVELS;
  const levels = Array.from({ length: LEVELS }, (_, index) => {
    let top = 0;
    const end = Math.min(first.length, Math.ceil((index + 1) * size));
    for (let at = Math.floor(index * size); at < end; at += 1)
      for (const side of sides) top = Math.max(top, Math.abs(side[at] ?? 0));
    return top;
  });
  const loudest = Math.max(...levels, 1e-9);
  return Uint8Array.from(levels, (level) => Math.round((level / loudest) * 255));
}
