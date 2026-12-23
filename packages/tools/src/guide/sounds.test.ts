import { afterEach, describe, expect, it, vi } from "vitest";
import { HOWTO_PAGES } from "./pages.ts";

interface Param {
  readonly id: string;
  readonly default: unknown;
  readonly options?: readonly string[];
}
interface Added {
  readonly op: string;
  readonly id: string;
  readonly manifest: { readonly entry: string; readonly params: readonly Param[] };
  readonly files: Readonly<Record<string, string>>;
}

const RATE = 48_000;
const batch = HOWTO_PAGES.find(({ topic }) => topic === "howto/make-sound")
  ?.text.split("\n")
  .find((line) => line.startsWith('[{"op":'));
const sounds = (JSON.parse(batch ?? "[]") as Added[]).filter(({ op }) => op === "sound.add");

/** Runs a program of the page as the worker does: with its params, and random numbers of a seed. */
function make(id: string, duration: number, values: object, seed = 1): Float32Array[] {
  const sound = sounds.find((each) => each.id === id)!;
  let state = seed;
  vi.spyOn(Math, "random").mockImplementation(() => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return state / 0x80000000;
  });
  let samples: Float32Array[] = [];
  const aq = {
    sound: (made: (info: object) => Float32Array[]) => {
      const defaults = Object.fromEntries(sound.manifest.params.map((p) => [p.id, p.default]));
      const params = { ...defaults, ...values };
      samples = made({ duration, frames: duration * RATE, sampleRate: RATE, params });
    },
  };
  // eslint-disable-next-line no-new-func -- The page has it as text, as a project does.
  new Function("aq", sound.files[sound.manifest.entry]!)(aq);
  return samples;
}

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

const optionsOf = (id: string, param: string) =>
  sounds.find((each) => each.id === id)?.manifest.params.find((each) => each.id === param)
    ?.options ?? [];

describe("the programs for sound in the manual", () => {
  afterEach(() => vi.restoreAllMocks());

  it("are two, short enough to copy", () => {
    expect(sounds.map(({ id }) => id)).toEqual(["music", "sfx"]);
    for (const { files } of sounds) {
      for (const code of Object.values(files)) {
        expect(new TextEncoder().encode(code).length).toBeLessThanOrEqual(3.5 * 1024);
      }
    }
    expect(optionsOf("music", "mood")).toHaveLength(4);
    expect(optionsOf("sfx", "kind")).toHaveLength(8);
  });

  it.each(optionsOf("music", "mood"))("make music that is %s, of any length", (mood) => {
    for (const duration of [0.5, 5]) {
      expectClean(make("music", duration, { mood }), duration * RATE, [0.2, 0.8]);
    }
  });

  it("make the same music from the same seed, and other music from another", () => {
    const [first] = make("music", 4, {});
    expect(make("music", 4, {})[0]).toEqual(first);
    expect(make("music", 4, {}, 2)[0]).not.toEqual(first);
    expect(make("music", 4, { key: "G" })[0]).not.toEqual(first);
  });

  it.each(optionsOf("sfx", "kind"))(
    "make the effect %s, also where its clip ends early",
    (kind) => {
      for (const duration of [1.5, 0.1]) {
        expectClean(make("sfx", duration, { kind }), duration * RATE, [0.2, 0.41]);
      }
    },
  );
});
