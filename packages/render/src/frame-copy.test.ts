import type { VideoSample } from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pictureCopyOf, previewCopyOf, rawBytesOf } from "./frame-copy.ts";
import { passing } from "./shrink.ts";

/** Notes what is drawn on what, by size. */
function studio() {
  const log: string[] = [];
  const nameOf = ({ width, height }: { width: number; height: number }) => `${width}x${height}`;
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      readonly width: number;
      readonly height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext() {
        return {
          canvas: this,
          drawImage: (image: { width: number; height: number }) =>
            void log.push(`${nameOf(image)} -> ${nameOf(this)}`),
        };
      }
      transferToImageBitmap() {
        return { width: this.width, height: this.height, close: () => {} };
      }
    },
  );
  const frame = {
    displayWidth: 3840,
    displayHeight: 2160,
    timestamp: 1,
    draw: ({ canvas }: OffscreenCanvasRenderingContext2D) =>
      void log.push(`frame -> ${nameOf(canvas)}`),
  } as unknown as VideoSample;
  return { log, frame };
}

describe("a small copy of a frame", () => {
  afterEach(() => {
    // Sheets of this test are of no use to the next.
    passing.end();
    passing.end();
    vi.unstubAllGlobals();
  });

  it("is halved on its way where it gets less than half as large", () => {
    const { log, frame } = studio();
    const copy = pictureCopyOf(frame, 480, 270);
    expect(log).toEqual(["frame -> 1920x1080", "1920x1080 -> 960x540", "960x540 -> 480x270"]);
    expect(copy).toMatchObject({
      displayWidth: 480,
      displayHeight: 270,
      standsFor: { width: 3840, height: 2160 },
      bytes: 480 * 270 * 4,
    });
  });

  it("is drawn as it is where that has to be quick, and down to half its size", () => {
    const { log, frame } = studio();
    pictureCopyOf(frame, 1920, 1080);
    expect(log.splice(0)).toEqual(["frame -> 1920x1080"]);
    pictureCopyOf(frame, 480, 270, true);
    expect(log).toEqual(["frame -> 480x270"]);
  });

  it("is not made of a frame that is in memory already, where that may stay as it is", async () => {
    const { log, frame } = studio();
    const bytes = rawBytesOf(3840, 2160);
    const inMemory = (format: string) => {
      const copied = vi.fn(() => Promise.reject(new Error("Copied as it is")));
      const sample = { format, visibleRect: {}, allocationSize: () => bytes, copyTo: copied };
      return { copied, sample: { ...frame, ...sample } as unknown as VideoSample };
    };
    const { copied, sample } = inMemory("I420");
    // Quicker than any picture, and as sharp as can be.
    await expect(previewCopyOf(sample, 480, 270, { most: bytes })).rejects.toThrow("as it is");
    await expect(previewCopyOf(sample, 3840, 2160)).rejects.toThrow("as it is");
    expect(log).toEqual([]);
    expect(copied).toHaveBeenCalledTimes(2);
    // Too large, or on the graphics card, where it takes no time to make a picture.
    await previewCopyOf(sample, 480, 270, { most: bytes - 1, quick: true });
    await previewCopyOf(inMemory("NV12").sample, 480, 270, { most: bytes, quick: true });
    expect(log).toEqual(["frame -> 480x270", "frame -> 480x270"]);
    expect(copied).toHaveBeenCalledTimes(2);
  });
});
