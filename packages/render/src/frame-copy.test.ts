import type { VideoSample } from "mediabunny";
import { afterEach, describe, expect, it, vi } from "vitest";
import { pictureCopyOf, previewCopyOf } from "./frame-copy.ts";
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

  describe("where a frame is in memory already", () => {
    /** Some of 60 bytes, in a format that says where it is. */
    const inMemory = (frame: VideoSample, format: string | null) => {
      const copyTo = () => Promise.reject(new Error("Copied as it is"));
      const sample = { format, visibleRect: {}, allocationSize: () => 60, copyTo };
      return { ...frame, ...sample } as unknown as VideoSample;
    };
    const small = { width: 4, height: 3 };
    const larger = { width: 5, height: 3 };
    const [withCard, without] = [{ onCard: () => true }, { onCard: () => false }];

    it("is not made without a graphics card, however small it shows", async () => {
      const { log, frame } = studio();
      const copyOf = (format: string) => previewCopyOf(inMemory(frame, format), small, without);
      await expect(copyOf("I420")).rejects.toThrow("as it is");
      await expect(copyOf("I422P10")).rejects.toThrow("as it is");
      expect(log).toEqual([]);
    });

    it("is made with one, which takes no time, but where it would take more room", async () => {
      const { log, frame } = studio();
      await previewCopyOf(inMemory(frame, "I420"), small, { ...withCard, quick: true });
      expect(log.splice(0)).toEqual(["frame -> 4x3"]);
      await expect(previewCopyOf(inMemory(frame, "I420"), larger, withCard)).rejects.toThrow();
      expect(log).toEqual([]);
    });

    it("is always made of one that is not, and nobody asks for the card", async () => {
      const { log, frame } = studio();
      const onCard = vi.fn(() => false);
      await previewCopyOf(inMemory(frame, "NV12"), larger, { onCard, quick: true });
      await previewCopyOf(inMemory(frame, null), larger, { onCard, quick: true });
      expect(log).toEqual(["frame -> 5x3", "frame -> 5x3"]);
      expect(onCard).not.toHaveBeenCalled();
    });
  });
});
