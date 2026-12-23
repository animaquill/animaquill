import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RATE, lengthOf, peaksOf, playSound } from "../scripts/sounds.ts";
import { soundSources } from "../scripts/templates.ts";
import { soundPeaks } from "./pictures.ts";
import { SOUND_TEMPLATES, choicesOf, soundOfTemplate, soundTemplateOf } from "./sounds.ts";

const template = (id: string) => {
  const found = soundTemplateOf(id);
  if (!found) throw new Error(`no template ${id}`);
  return found;
};
const music = template("music");
const sfx = template("sfx");

/** What a listener would notice at once: too loud or silent, an offset, a click at either end. */
function expectClean(samples: readonly Float32Array[], frames: number, peaks: [number, number]) {
  expect(samples).toHaveLength(2);
  let peak = 0;
  for (const side of samples) {
    expect(side).toHaveLength(frames);
    let sum = 0;
    for (const value of side) {
      sum += value;
      peak = Math.max(peak, Math.abs(value));
    }
    expect(Math.abs(sum / frames)).toBeLessThan(0.01);
    expect(Math.abs(side[0]!)).toBeLessThan(0.02);
    expect(Math.abs(side.at(-1)!)).toBeLessThan(0.02);
  }
  expect(peak).toBeGreaterThan(peaks[0]);
  expect(peak).toBeLessThan(peaks[1]);
}

describe("the sounds that come with the editor", () => {
  it("are as their folders are now", () => {
    // Run `pnpm --filter @animaquill/scene-kit templates` when one of them changed.
    for (const [name, text] of Object.entries(soundSources())) {
      const now = readFileSync(new URL(`./templates/${name}`, import.meta.url), "utf8");
      expect(now, name).toBe(text);
    }
    expect(SOUND_TEMPLATES.map(({ id }) => id)).toEqual(["music", "sfx"]);
    expect(choicesOf(music)).toHaveLength(4);
    expect(choicesOf(sfx)).toHaveLength(8);
    expect(Object.keys(sfx.lengths ?? {})).toEqual(choicesOf(sfx));
  });

  it.each(choicesOf(sfx))("show %s as it sounds", (choice) => {
    const seen = soundPeaks("sfx", choice) ?? new Uint8Array(0);
    const now = peaksOf(playSound(sfx, { duration: lengthOf(sfx, choice), kind: choice }));
    expect(seen).toHaveLength(now.length);
    // The last digit can be another one with another version of Node.js.
    expect(Math.max(...now.map((level, at) => Math.abs(level - (seen[at] ?? 0))))).toBeLessThan(3);
  });

  it.each(choicesOf(music))("make music that is %s, of any length", (mood) => {
    expect(soundPeaks("music", mood)?.some((level) => level > 200)).toBe(true);
    for (const duration of [0.5, 5]) {
      expectClean(playSound(music, { duration, mood }), duration * RATE, [0.2, 0.8]);
    }
  });

  it("make the same music from the same seed, and other music from another", () => {
    const first = playSound(music, { duration: 4 })[0];
    expect(playSound(music, { duration: 4 })[0]).toEqual(first);
    expect(playSound(music, { duration: 4, seed: 2 })[0]).not.toEqual(first);
    expect(playSound(music, { duration: 4, key: "G" })[0]).not.toEqual(first);
    // Whole bars fill the clip: faster, there are more of them.
    const [slow, fast] = [1, 2].map((tempo) => playSound(music, { duration: 8, tempo })[0]);
    expect(fast).not.toEqual(slow);
  });

  it.each(choicesOf(sfx))("make the effect %s, also where its clip ends early", (kind) => {
    for (const duration of [lengthOf(sfx, kind), 0.1]) {
      const frames = Math.round(duration * RATE);
      expectClean(playSound(sfx, { duration, kind }), frames, [0.2, 0.41]);
    }
  });

  it("make something of values they do not know", () => {
    const strange = { mood: "x", key: "H", tempo: undefined };
    expectClean(playSound(music, { duration: 2, ...strange }), 2 * RATE, [0.2, 0.8]);
    expectClean(playSound(sfx, { duration: 1, kind: "x" }), RATE, [0.2, 0.41]);
  });

  it("come with the values they are given as defaults, or say what a param takes", async () => {
    const made = await soundOfTemplate(music, { mood: "紧张", tempo: 1.2 });
    if (!made.ok) throw new Error("not made");
    const defaults = Object.fromEntries(made.manifest.params.map((one) => [one.id, one.default]));
    expect(defaults).toEqual({ mood: "紧张", tempo: 1.2, key: "C", seed: 1 });
    expect(Object.keys(made.files)).toEqual(["music.js"]);
    expect(await soundOfTemplate(music, { mood: "sad", tempo: 90 })).toEqual({
      ok: false,
      issues: [
        { param: "mood", takes: '"平静", "明亮", "好奇", "紧张"' },
        { param: "tempo", takes: "a number from 0.5 to 2" },
      ],
    });
  });
});
