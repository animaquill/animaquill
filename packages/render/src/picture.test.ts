import { describe, expect, it } from "vitest";
import type { Context2D } from "./compose.ts";
import { videoPicture, type VideoSampleLike } from "./picture.ts";
import type { PassingHalves } from "./shrink.ts";

/** A frame of a video that says how it gets drawn. */
function sample(width: number, height: number, rotation = 0, scale = 1) {
  const drawn: unknown[][] = [];
  const source = { kind: "frame" } as unknown as CanvasImageSource;
  const frame: VideoSampleLike = {
    displayWidth: width,
    displayHeight: height,
    rotation,
    flip: false,
    draw: (_target, ...numbers) => void drawn.push(["sample", ...numbers]),
    toCanvasImageSource: () => source,
  };
  const target = {
    drawImage: (image: unknown, ...numbers: number[]) =>
      void drawn.push([image === source ? "image" : "other", ...numbers]),
    getTransform: () => ({ a: scale, b: 0, c: 0, d: scale }),
  } as unknown as Context2D;
  return { frame, target, drawn };
}

describe("a frame of a video", () => {
  it("is as large as it shows, and draws the part asked for", () => {
    const { frame, target, drawn } = sample(1920, 1080);
    const picture = videoPicture(frame);
    expect([picture.width, picture.height]).toEqual([1920, 1080]);
    picture.draw(target, 10, 20, 300, 200);
    expect(drawn).toEqual([["image", 10, 20, 300, 200, 10, 20, 300, 200]]);
  });

  it("of a stand-in is as large as the video it stands in for, and draws the same part of it", () => {
    const { frame, target, drawn } = sample(960, 540);
    const picture = videoPicture(frame, { standsFor: { width: 3840, height: 2160 } });
    expect([picture.width, picture.height]).toEqual([3840, 2160]);
    // What is at 400,200 of the video is at 100,50 of the stand-in, four times smaller.
    picture.draw(target, 400, 200, 3000, 1800);
    expect(drawn).toEqual([["image", 100, 50, 750, 450, 400, 200, 3000, 1800]]);
  });

  it("that is a smaller copy is as large as the frame it was made of, unless told otherwise", () => {
    const { frame, target, drawn } = sample(240, 135);
    const copy = { ...frame, standsFor: { width: 1920, height: 1080 } };
    const picture = videoPicture(copy);
    expect([picture.width, picture.height]).toEqual([1920, 1080]);
    picture.draw(target, 0, 0, 1920, 1080);
    expect(drawn).toEqual([["image", 0, 0, 240, 135, 0, 0, 1920, 1080]]);
    // A copy of a frame of a stand-in: the video itself is larger still.
    expect(videoPicture(copy, { standsFor: { width: 3840, height: 2160 } }).width).toBe(3840);
  });

  it("of a stand-in that a phone turned is drawn the way the sample turns it", () => {
    const { frame, target, drawn } = sample(540, 960, 90);
    const picture = videoPicture(frame, { standsFor: { width: 2160, height: 3840 } });
    picture.draw(target, 0, 0, 2160, 3840);
    expect(drawn).toEqual([["sample", 0, 0, 540, 960, 0, 0, 2160, 3840]]);
  });

  it("goes on the picture in one go where that has to be quick, but for halves that are there", () => {
    const { frame, target, drawn } = sample(1920, 1080, 0, 0.2);
    let isThere = false;
    const half = { width: 960, height: 540, draw: () => void drawn.push(["half"]) };
    const halves = {
      has: ({ frame: which }: { frame?: object }) => isThere && which === frame,
      of: () => half,
    } as unknown as PassingHalves;
    const draw = (quick: boolean) => {
      videoPicture(frame, { quick, halves }).draw(target, 0, 0, 1920, 1080);
      return drawn.splice(0).map(([what]) => what);
    };
    expect(draw(false)).toEqual(["half"]);
    expect(draw(true)).toEqual(["image"]);
    isThere = true;
    expect(draw(true)).toEqual(["half"]);
  });
});
