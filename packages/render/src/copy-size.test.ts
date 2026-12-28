import { compileChannel, type Channel, type RenderLayer, type RenderPlan } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import {
  isGoodEnoughFor,
  isLowered,
  isSameCopy,
  keptCopyOf,
  leastScaleOf,
  sharpCopyOf,
} from "./copy-size.ts";
import { PREVIEW_FRAMES_BYTES } from "./frame-budget.ts";

const VIDEO = { width: 1920, height: 1080 };

/** A video that plays backwards over the whole picture. */
const layer = (id: string, more: Partial<RenderLayer> = {}): RenderLayer => ({
  id,
  start: 0,
  end: 10,
  offset: 0,
  time: { zero: 10, direction: -1, speed: 1 },
  source: { kind: "video", file: "film" },
  fit: "contain",
  channels: {},
  ...more,
});

const planOf = (...layers: RenderLayer[]): RenderPlan => ({
  width: 1600,
  height: 900,
  stage: { width: 1920, height: 1080 },
  camera: {},
  scenes: { format: "f", language: "zh-CN", fps: { num: 30, den: 1 } },
  background: "#000000",
  layers,
  joins: [],
});

const still = { width: 1600, height: 900 };
const quarter = { width: 480, height: 270 };
const limit = PREVIEW_FRAMES_BYTES;
const small = { width: 480, height: 270 };
/** The next of the steps there are above 1600 by 900. */
const whole = VIDEO;

describe("the size of the frames that are kept", () => {
  it("is the least of a few steps that is as sharp as the video itself", () => {
    const [clip] = [layer("a")];
    const plan = planOf(clip);
    expect(sharpCopyOf(clip, VIDEO, plan, still)).toEqual(whole);
    expect(sharpCopyOf(clip, VIDEO, plan, quarter)).toEqual(small);
    expect(sharpCopyOf(clip, VIDEO, plan, { width: 500, height: 281 })).toEqual({
      width: 960,
      height: 540,
    });
    // A smaller file that stands in for it has fewer pixels to begin with.
    const standIn = { width: 960, height: 540, standsFor: VIDEO };
    expect(sharpCopyOf(clip, standIn, plan, quarter)).toEqual({ width: 480, height: 270 });
  });

  it("goes by the picture that stands still as long as all between two key frames fits", () => {
    const clip = layer("a");
    const sizes = { still, moving: quarter, full: VIDEO, limit };
    // Of 1920 by 1080 there is room for 32, of which one shows, one comes next and two did.
    expect(keptCopyOf(clip, { ...VIDEO, longest: 28 }, planOf(clip), sizes)).toMatchObject(whole);
    expect(keptCopyOf(clip, { ...VIDEO, longest: 29 }, planOf(clip), sizes)).toMatchObject(small);
    expect(keptCopyOf(clip, { ...VIDEO, longest: 250 }, planOf(clip), sizes)).toMatchObject(small);
    // Where both are the same there is nothing to choose.
    const same = { still, moving: still, full: VIDEO, limit };
    expect(keptCopyOf(clip, { ...VIDEO, longest: 250 }, planOf(clip), same)).toMatchObject(whole);
  });

  it("shares the room with the clips that are read backwards along with it", () => {
    const clip = layer("a");
    const sizes = { still, moving: quarter, full: VIDEO, limit };
    const keptWith = (...others: RenderLayer[]) =>
      keptCopyOf(clip, { ...VIDEO, longest: 15 }, planOf(clip, ...others), sizes);
    expect(keptWith()).toMatchObject(whole);
    expect(keptWith(layer("b", { start: 8, end: 20 }))).toMatchObject(small);
    // The next one gets ready before this one ends.
    expect(keptWith(layer("b", { start: 10, end: 20 }))).toMatchObject(small);
    expect(keptWith(layer("b", { start: 30, end: 40 }))).toMatchObject(whole);
    const forwards = layer("b", { time: { zero: 0, direction: 1, speed: 2 } });
    const frozen = layer("c", { time: { zero: 0, direction: -1, speed: 0 } });
    expect(keptWith(forwards, frozen)).toMatchObject(whole);
  });

  it("shrinks them quickly only while they show nowhere but on a picture that moves", () => {
    const clip = layer("a");
    const plan = planOf(clip);
    const kept = (longest: number, sizes: { still: typeof still; moving: typeof still }) =>
      keptCopyOf(clip, { ...VIDEO, longest }, plan, { ...sizes, full: VIDEO, limit });
    expect(kept(250, { still, moving: quarter })).toMatchObject({ ...small, quick: true });
    expect(kept(10, { still, moving: quarter })).toMatchObject({ ...whole, quick: false });
    // The panel gets as small as it plays: the same size, for a picture that stands still as well.
    expect(kept(250, { still: quarter, moving: quarter })).toMatchObject({
      ...small,
      quick: false,
    });
  });

  it("lets those of the decoder stay as long as a picture for the export would take as much", () => {
    const most = (clip: RenderLayer, sizes: { still: typeof still; moving: typeof still }) =>
      keptCopyOf(clip, { ...VIDEO, longest: 250 }, planOf(clip), { ...sizes, full: VIDEO, limit })
        .most;
    // On a small screen, on a large one, and at a lower quality.
    const filling = layer("a");
    const all = 1920 * 1080 * 4;
    expect(most(filling, { still: quarter, moving: quarter })).toBe(all);
    expect(most(filling, { still: { width: 3840, height: 2160 }, moving: VIDEO })).toBe(all);
    expect(most(filling, { still, moving: quarter })).toBe(all);
    // A clip that is small on the export too has no need for all of that.
    const channels = { "transform.scale": { kind: "still", value: 0.3 } } as const;
    expect(most(layer("b", { channels }), { still: quarter, moving: quarter })).toBe(all / 4);
  });
});

describe("a frame that was copied for another size", () => {
  const quick = { ...small, quick: true, most: 0 };
  const careful = { ...small, quick: false, most: 0 };
  const frame = (displayWidth: number, rough = false) => ({
    displayWidth,
    rough,
    standsFor: VIDEO,
  });

  it("will do where it is as large as they are now, or larger", () => {
    expect(isGoodEnoughFor(frame(480), careful)).toBe(true);
    expect(isGoodEnoughFor(frame(960), careful)).toBe(true);
    expect(isGoodEnoughFor(frame(479), careful)).toBe(false);
  });

  it("will do as the decoder gave it, though some of a file can be smaller than it says", () => {
    expect(isGoodEnoughFor({ displayWidth: 320 }, careful)).toBe(true);
  });

  it("will not do for a picture that stands still when it was shrunk quickly", () => {
    expect(isGoodEnoughFor(frame(480, true), careful)).toBe(false);
    expect(isGoodEnoughFor(frame(480, true), quick)).toBe(true);
    expect(isGoodEnoughFor(frame(480, false), careful)).toBe(true);
  });

  it("is told from others by all that makes a difference", () => {
    expect(isSameCopy(quick, { ...quick })).toBe(true);
    for (const change of [{ width: 1 }, { height: 1 }, { quick: false }, { most: 1 }]) {
      expect(isSameCopy(quick, { ...quick, ...change })).toBe(false);
    }
  });
});

describe("how small a photo gets", () => {
  const photo = { width: 7680, height: 4320 };
  const image = { source: { kind: "image", file: "photo" } } as const;

  it("is the least it is drawn at, moving or standing", () => {
    const clip = layer("a", image);
    const least = (...pictures: (typeof still)[]) =>
      leastScaleOf(clip, photo, planOf(clip), pictures);
    expect(least(still)).toBeCloseTo(1600 / 7680);
    expect(least(still, quarter)).toBeCloseTo(480 / 7680);
  });

  it("goes by all of the clip, but for where nothing is there", () => {
    const growing = compileChannel(
      {
        keys: [
          { time: "0", value: 0, interp: "linear" },
          { time: "5", value: 1, interp: "linear" },
          { time: "10", value: 0.5 },
        ],
      },
      "number",
    );
    const least = (scale: Channel | undefined) => {
      const clip = layer("a", { ...image, channels: scale ? { "transform.scale": scale } : {} });
      return leastScaleOf(clip, photo, planOf(clip), [still]);
    };
    // At 1.25 seconds, the first of the moments it goes by where there is any of it.
    expect(least(growing)).toBeCloseTo((0.25 * 1600) / 7680);
    expect(least({ kind: "still", value: 0 })).toBe(Infinity);
  });

  it("goes by what effects get to work on, where that is smaller than what shows", () => {
    const least = (more: Partial<RenderLayer>) => {
      const clip = layer("a", { ...image, fit: "fixed", ...more });
      return leastScaleOf(clip, photo, planOf(clip), [still]);
    };
    const effects = [{}] as unknown as NonNullable<RenderLayer["effects"]>;
    expect(least({})).toBeCloseTo(1600 / 1920);
    // Four pictures' worth of pixels, see `effectInputSize`, instead of more than eleven.
    expect(least({ effects })).toBeCloseTo((2 * 1600) / 7680);
    expect(least({ effects, fit: "contain" })).toBeCloseTo(1600 / 7680);
  });
});

describe("a picture whose quality is lowered", () => {
  const full = { width: 640, height: 360 };

  it("moves with fewer pixels than the screen shows of the export", () => {
    const moving = { width: 320, height: 180 };
    expect(isLowered({ still: { width: 1280, height: 720 }, moving, full })).toBe(true);
    expect(isLowered({ still: { width: 400, height: 225 }, moving, full })).toBe(true);
    expect(isLowered({ still: moving, moving, full })).toBe(false);
  });

  it("is not one that only stands still with more pixels than the export has", () => {
    expect(isLowered({ still: { width: 1280, height: 720 }, moving: full, full })).toBe(false);
  });
});
