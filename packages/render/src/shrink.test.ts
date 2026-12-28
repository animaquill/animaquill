import { describe, expect, it } from "vitest";
import type { Context2D } from "./compose.ts";
import { videoPicture, type VideoSampleLike } from "./picture.ts";
import { drawPart, halvingsOf, KeptHalves, PassingHalves, type Drawable } from "./shrink.ts";

const PHOTO = { width: 4000, height: 2250 };

/** Notes what is drawn on what, by name. */
function studio() {
  const log: string[] = [];
  let sheets = 0;
  const contextOf = (name: string, canvas: object, scale = 1) => ({
    canvas,
    getTransform: () => ({ a: scale, b: 0, c: 0, d: scale }),
    clearRect: () => {},
    drawImage: (image: { name: string }, ...where: number[]) =>
      void log.push(`${image.name} -> ${name}: ${where.join(" ")}`),
  });
  const make = (width: number, height: number) => {
    const name = `sheet ${(sheets += 1)}`;
    const canvas = {
      name,
      width,
      height,
      transferToImageBitmap: () => ({
        name: `${name} kept`,
        width,
        height,
        close: () => void log.push(`close ${name}`),
      }),
    };
    return contextOf(name, canvas) as unknown as OffscreenCanvasRenderingContext2D;
  };
  const target = (scale: number) => contextOf("picture", {}, scale) as unknown as Context2D;
  const photo = (name = "photo", { width, height } = PHOTO): Drawable => ({
    width,
    height,
    draw: (onto, ...where) => onto.drawImage({ name } as unknown as CanvasImageSource, ...where),
  });
  const taken = () => log.splice(0);
  return { make, target, photo, taken };
}

describe("how often a picture is halved", () => {
  it.each([
    [2, 0],
    [0.7, 0],
    [0.5, 0],
    // A hair under a half is a half that did not come out even.
    [0.499, 0],
    [0.48, 1],
    [0.25, 1],
    [0.24, 2],
    [0.19, 2],
    [0.01, 6],
  ])("at %s of its size: %i times, so that never less than half is left to do", (scale, times) => {
    expect(halvingsOf(scale, PHOTO)).toBe(times);
  });

  it("has an end, however small it gets", () => {
    expect(halvingsOf(1e-9, { width: 8, height: 2 })).toBe(3);
    expect(halvingsOf(0, PHOTO)).toBe(0);
    expect(halvingsOf(Number.NaN, PHOTO)).toBe(0);
  });
});

describe("drawing a picture small", () => {
  const all = { x: 0, y: 0, ...PHOTO };

  it("changes nothing down to half its size", () => {
    const { target, photo, taken } = studio();
    const picture = photo();
    const none = () => {
      throw new Error("Not halved");
    };
    drawPart(target(0.5), picture, none, { x: 10, y: 20, width: 300, height: 200 });
    expect(taken()).toEqual(["photo -> picture: 10 20 300 200 10 20 300 200"]);
  });

  /** Where a line of the log says that something was drawn, or that it went away. */
  const what = (line: string) => line.split(":")[0];

  it("draws the same part of the half that fits", () => {
    const { make, target, photo, taken } = studio();
    const halves = new KeptHalves(photo("photo", { width: 1000, height: 750 }), make);
    const part = { x: 200, y: 100, width: 500, height: 300 };
    drawPart(
      target(0.2),
      photo("photo", { width: 1000, height: 750 }),
      (count) => halves.of(count),
      part,
    );
    expect(taken()).toEqual([
      "photo -> sheet 2: 0 0 1000 750 0 0 500 375",
      "sheet 2 kept -> sheet 1: 0 0",
      "close sheet 2",
      "sheet 1 kept -> sheet 4: 0 0 500 375 0 0 250 188",
      "sheet 4 kept -> sheet 3: 0 0",
      "close sheet 4",
      `sheet 3 kept -> picture: 50 ${100 * (188 / 750)} 125 ${300 * (188 / 750)} 200 100 500 300`,
    ]);
  });

  it("halves an odd number of rows evenly, wherever the strips end", () => {
    const { make, photo, taken } = studio();
    new KeptHalves(photo("photo", { width: 4000, height: 2251 }), make).of(1);
    const strips = taken()
      .filter((line) => line.startsWith("photo"))
      .map((line) => (line.split(": ")[1] as string).split(" ").map(Number));
    expect(strips).toHaveLength(5);
    let row = 0;
    for (const [, y, , height, , , , rows] of strips as number[][]) {
      expect(y).toBeCloseTo((row * 2251) / 1126);
      expect(height).toBeCloseTo(((rows as number) * 2251) / 1126);
      row += rows as number;
    }
    expect(row).toBe(1126);
  });

  it("makes the halves of a photo once, and lets go of them with it", () => {
    const { make, target, photo, taken } = studio();
    const halves = new KeptHalves(photo(), make);
    const draw = (scale: number) =>
      drawPart(target(scale), photo(), (count) => halves.of(count), all);
    draw(0.2);
    taken();
    draw(0.19);
    draw(0.4);
    const drawn = taken().map(what);
    expect(drawn).toEqual([
      expect.stringMatching(/^sheet \d+ kept -> picture$/),
      "sheet 1 kept -> picture",
    ]);
    halves.close();
    expect(taken()).toEqual([
      "close sheet 1",
      drawn[0]?.replace(/ kept.*/, "").replace(/^/, "close "),
    ]);
  });

  /** The rows of the photo that went into its half, by where each strip starts. */
  const stripsOf = (log: readonly string[]) =>
    log
      .filter((line) => line.startsWith("photo -> sheet"))
      .map((line) => Number(line.split(": ")[1]?.split(" ")[1]));
  const STRIPS = [0, 524, 1048, 1572, 2096];

  it("has the halves of a photo ready ahead, a strip whenever it is its turn", async () => {
    const { make, target, photo, taken } = studio();
    const halves = new KeptHalves(photo(), make);
    const turns: string[][] = [];
    await halves.getReady(2, async () => turns.push(taken()) > 0);
    // Nothing before the first turn.
    expect(turns.shift()).toEqual([]);
    turns.push(taken());
    expect(stripsOf(turns.flat())).toEqual(STRIPS);
    // One strip, and where it goes.
    const sheets = turns.map((turn) => turn.filter((line) => line.includes("-> sheet")).length);
    expect(Math.max(...sheets)).toBe(2);
    drawPart(target(0.2), photo(), (count) => halves.of(count), all);
    expect(taken().map(what)).toEqual([expect.stringMatching(/kept -> picture$/)]);
    await halves.getReady(2, () => Promise.reject(new Error("There is nothing to do")));
    expect(taken()).toEqual([]);
  });

  it("goes on from the strips there are when a frame needs a half before it is ready", async () => {
    const { make, photo, taken } = studio();
    const halves = new KeptHalves(photo(), make);
    const before: number[] = [];
    await halves.getReady(1, async () => {
      before.push(...stripsOf(taken()));
      if (before.length === 2) halves.of(1);
      return true;
    });
    expect(before).toEqual(STRIPS.slice(0, 2));
    // The rest at once, and none of them again.
    expect(stripsOf(taken())).toEqual(STRIPS.slice(2));
  });

  it("draws a photo that waits for nothing from what there is by now", async () => {
    const { make, target, photo, taken } = studio();
    const halves = new KeptHalves(photo(), make);
    const drawn = (scale: number) => {
      taken();
      drawPart(target(scale), photo(), (count) => halves.soFar(count), all);
      return taken();
    };
    const whole = "photo -> picture: 0 0 4000 2250 0 0 4000 2250";
    expect(drawn(0.2)).toEqual([whole]);
    // The memory, and the first two strips.
    let turns = 3;
    await halves.getReady(2, async () => (turns -= 1) >= 0);
    expect(drawn(0.2)).toEqual([whole]);
    await halves.getReady(1, async () => true);
    const half = "sheet 1 kept -> picture: 0 0 2000 1125 0 0 4000 2250";
    expect(drawn(0.2)).toEqual([half]);
    expect(drawn(0.4)).toEqual([half]);
    await halves.getReady(2, async () => true);
    const [quarter] = drawn(0.2);
    expect(quarter).toMatch(/^sheet \d+ kept -> picture: 0 0 1000 563 /);
    expect(drawn(0.4)).toEqual([half]);
    expect(drawn(0.6)).toEqual([whole]);
  });

  it("stops getting halves ready when the photo goes away", async () => {
    const { make, photo, taken } = studio();
    const halves = new KeptHalves(photo(), make);
    const before: number[] = [];
    await halves.getReady(2, async () => {
      before.push(...stripsOf(taken()));
      if (before.length === 2) halves.close();
      return true;
    });
    expect(before).toEqual(STRIPS.slice(0, 2));
    expect(taken()).toEqual([]);
  });

  it("leaves the rest for another time when something else is more urgent, and goes on from there", async () => {
    const { make, photo, taken } = studio();
    const halves = new KeptHalves(photo(), make);
    // The first turn gets the memory.
    let turns = 3;
    await halves.getReady(1, async () => (turns -= 1) >= 0);
    expect(stripsOf(taken())).toEqual(STRIPS.slice(0, 2));
    await halves.getReady(1, async () => true);
    expect(stripsOf(taken())).toEqual(STRIPS.slice(2));
  });

  it("halves each frame of a video, on the same sheets", () => {
    const { make, target, photo, taken } = studio();
    const halves = new PassingHalves(make);
    for (const name of ["one", "two"]) {
      const frame = photo(name, { width: 3840, height: 2160 });
      halves.of(frame, 2).draw(target(1), 0, 0, 1, 1, 0, 0, 1, 1);
    }
    expect(taken().map((line) => line.split(":")[0])).toEqual([
      "one -> sheet 1",
      "sheet 1 -> sheet 2",
      "sheet 2 -> picture",
      "two -> sheet 1",
      "sheet 1 -> sheet 2",
      "sheet 2 -> picture",
    ]);
  });

  describe("a frame that is drawn again, as when something on it is dragged", () => {
    /** Says what gets halved when some frames are asked for, one after the other. */
    function halving() {
      const { make, photo, taken } = studio();
      const halves = new PassingHalves(make);
      const frames = new Map<string, object>();
      const frameOf = (name: string, size = { width: 3840, height: 2160 }): Drawable => {
        const frame = frames.get(name) ?? {};
        frames.set(name, frame);
        return { ...photo(name, size), frame };
      };
      const drew = (name: string, halvings: number, size?: { width: number; height: number }) => {
        halves.of(frameOf(name, size), halvings);
        return taken().map(what);
      };
      return { halves, frameOf, drew };
    }

    it("is not halved again, and goes on from the halves there are", () => {
      const { drew } = halving();
      expect(drew("one", 2)).toEqual(["one -> sheet 1", "sheet 1 -> sheet 2"]);
      expect(drew("one", 2)).toEqual([]);
      expect(drew("one", 1)).toEqual([]);
      // Smaller than before, as at a lower quality.
      expect(drew("one", 3)).toEqual(["sheet 2 -> sheet 3"]);
      expect(drew("two", 1)).toEqual(["two -> sheet 1"]);
      // Its second half is still there, and the first one is not.
      expect(drew("one", 2)).toEqual(["one -> sheet 1"]);
      expect(drew("two", 2)).toEqual(["two -> sheet 1", "sheet 1 -> sheet 2"]);
    });

    it("is halved again where something else took one of its sheets", () => {
      const { drew } = halving();
      drew("one", 2);
      // As large as a half of the other.
      expect(drew("small", 1, { width: 1920, height: 1080 })).toEqual(["small -> sheet 2"]);
      expect(drew("one", 2)).toEqual(["sheet 1 -> sheet 2"]);
    });

    it("tells whether the first half is there", () => {
      const { halves, frameOf, drew } = halving();
      expect(halves.has(frameOf("one"))).toBe(false);
      drew("one", 2);
      expect(halves.has(frameOf("one"))).toBe(true);
      expect(halves.has(frameOf("two"))).toBe(false);
      drew("two", 1);
      expect(halves.has(frameOf("one"))).toBe(false);
      // Of something that may look different the next time there never is one.
      const { frame: _, ...changing } = frameOf("one");
      halves.of(changing, 1);
      expect(halves.has(changing)).toBe(false);
    });

    it("counts for nothing where drawing it failed", () => {
      const { halves, frameOf, drew } = halving();
      const one = frameOf("one");
      drew("one", 1);
      const fail = () => {
        throw new Error("Closed");
      };
      expect(() => halves.of({ ...frameOf("two"), draw: fail }, 1)).toThrow("Closed");
      expect(halves.has(one)).toBe(false);
      expect(halves.has(frameOf("two"))).toBe(false);
      expect(drew("one", 1)).toEqual(["one -> sheet 1"]);
    });
  });

  it("makes no sheet anew for the next frame, however many sizes one takes", () => {
    let made = 0;
    const halves = new PassingHalves((width, height) => {
      made += 1;
      return studio().make(width, height);
    });
    const { photo } = studio();
    const frame = (sizes: number) => {
      for (let size = 0; size < sizes; size += 1) {
        halves.of(photo("video", { width: 1000 + 10 * size, height: 600 }), 2);
      }
      halves.end();
    };
    frame(12);
    expect(made).toBe(24);
    frame(12);
    // One that shows only every other frame, as in slow motion, is still there for the next.
    frame(1);
    frame(12);
    expect(made).toBe(24);
    // What nothing took for two frames is let go of.
    frame(1);
    frame(1);
    expect(halves.held).toBe(2);
    frame(12);
    expect(made).toBe(24 + 22);
  });

  it("goes by the pixels a frame has, not by those of the video it stands in for", () => {
    const { make, target, taken } = studio();
    const sample: VideoSampleLike = {
      displayWidth: 960,
      displayHeight: 540,
      rotation: 0,
      flip: false,
      draw: () => {},
      toCanvasImageSource: () => ({ name: "stand-in" }) as unknown as CanvasImageSource,
    };
    const picture = videoPicture(sample, {
      standsFor: { width: 3840, height: 2160 },
      halves: new PassingHalves(make),
    });
    // As small as 768 across, for which it has pixels enough and not too many.
    picture.draw(target(0.2), 0, 0, 3840, 2160);
    expect(taken()).toEqual(["stand-in -> picture: 0 0 960 540 0 0 3840 2160"]);
    picture.draw(target(0.1), 0, 0, 3840, 2160);
    expect(taken()).toEqual([
      "stand-in -> sheet 1: 0 0 960 540 0 0 480 270",
      "sheet 1 -> picture: 0 0 480 270 0 0 3840 2160",
    ]);
    // Quickly, it is drawn as it is however small it gets.
    const quick = videoPicture(sample, {
      standsFor: { width: 3840, height: 2160 },
      halves: new PassingHalves(make),
      quick: true,
    });
    quick.draw(target(0.02), 0, 0, 3840, 2160);
    expect(taken()).toEqual(["stand-in -> picture: 0 0 960 540 0 0 3840 2160"]);
  });
});
