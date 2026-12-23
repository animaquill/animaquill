import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import type { TimelineEditor } from "../timeline/editor.ts";
import { firstChoice, type ExportChoice } from "./choice.ts";
import { freeName, suggestedName } from "./names.ts";
import { placeOn, sizeIn } from "./preview-draw.ts";
import { rangesOf } from "./request.ts";
import { sampleEncoding, sampleRuns } from "./sample.ts";
import { framesOf } from "./frames.ts";
import { parseTime } from "@animaquill/schema";

const t = ((key: string) => key.split(".").at(-1)) as never;
const WIDE = { id: "wide", name: "横屏", width: 1920, height: 1080, fps: "30" };

describe("the name of an export", () => {
  const { manifest } = createProject({ name: "片子", format: WIDE });
  const choice = firstChoice(manifest.formats) as ExportChoice;
  const taken = new Set<string>();

  it("is that of the project, and says what became of it where that is another output", () => {
    expect(suggestedName(t, { manifest }, choice, taken)).toBe("片子");
    const vertical = { ...choice, width: 1080, height: 1920 };
    expect(suggestedName(t, { manifest }, vertical, taken)).toBe("片子-vertical");
    const odd = { ...choice, width: 1000, height: 400 };
    expect(suggestedName(t, { manifest }, odd, taken)).toBe("片子-1000x400");
    expect(suggestedName(t, { manifest }, odd, taken, "我的")).toBe("片子-我的");
  });

  it("says the version where there are several, and gets a number where it is taken", () => {
    const second = { ...WIDE, id: "b", name: "竖屏", width: 1080, height: 1920 };
    const both = { ...manifest, formats: [...manifest.formats, second] } as typeof manifest;
    expect(suggestedName(t, { manifest: both }, choice, taken)).toBe("片子-横屏");
    const square = { ...choice, width: 1080, height: 1080 };
    expect(suggestedName(t, { manifest: both }, square, taken)).toBe("片子-square");
    expect(freeName("片子", new Set(["片子", "片子 2"]))).toBe("片子 3");
  });
});

describe("the parts of a timeline to export", () => {
  const timelineOf = (selection: readonly string[], marks?: { from: string; to: string }) => {
    const boxes = new Map([
      ["a", { start: 1, end: 3 }],
      ["b", { start: 5, end: 12 }],
    ]);
    const model = { duration: 10, boxes };
    return {
      getSnapshot: () => ({ model, selection: new Set(selection) }),
      hasMarks: marks !== undefined,
      markedRange: marks && { from: parseTime(marks.from), to: parseTime(marks.to) },
    } as unknown as TimelineEditor;
  };

  it("are all of it, and the selected clips up to where the timeline ends", () => {
    expect(rangesOf(timelineOf([]))).toEqual([{ id: "all", from: 0, to: 10 }]);
    expect(rangesOf(timelineOf(["a", "b"]))).toEqual([
      { id: "all", from: 0, to: 10 },
      { id: "selection", from: 1, to: 10 },
    ]);
  });

  it("are in to out first, where people marked them", () => {
    expect(rangesOf(timelineOf([], { from: "2", to: "4.5" }))[0]).toEqual({
      id: "marks",
      from: 2,
      to: 4.5,
    });
  });
});

describe("the picture of an output", () => {
  const picture = { width: 1600, height: 900 };

  it("fills a frame of another shape from its middle, or shows whole in it", () => {
    const frame = { width: 900, height: 1600 };
    expect(placeOn(frame, picture, true)).toMatchObject({ y: 0, height: 1600 });
    expect(placeOn(frame, picture, true).x).toBeLessThan(0);
    expect(placeOn(frame, picture, false)).toMatchObject({ x: 0, width: 900 });
    expect(placeOn(frame, picture, false).y).toBeGreaterThan(0);
  });

  it("is as large as fits in the dialog", () => {
    expect(sizeIn({ width: 1080, height: 1920 }, { width: 320, height: 320 })).toEqual({
      width: 180,
      height: 320,
    });
  });
});

describe("the samples of an export", () => {
  it("are a few short runs all over it, or all of a short one", () => {
    expect(sampleRuns(0)).toEqual([]);
    expect(sampleRuns(40)).toEqual([{ from: 0, to: 40 }]);
    const runs = sampleRuns(1000);
    expect(runs).toHaveLength(4);
    expect(runs[0]?.from).toBeGreaterThan(0);
    expect(runs.at(-1)?.to).toBeLessThan(1000);
  });

  it("weigh key frames and the others apart, each run from a key frame", async () => {
    const asked: { keyFrame: boolean; timestamp: number }[] = [];
    let give: ((chunk: { data: ArrayBuffer; key: boolean }) => void) | undefined;
    const samples = await sampleEncoding(
      {
        startEncoding: async (_, onChunk) => {
          give = onChunk as never;
        },
        encodeFrame: async (frame) => {
          asked.push(frame);
          const data = new ArrayBuffer(frame.keyFrame ? 5000 : 100);
          give?.({ data, key: frame.keyFrame });
          return undefined;
        },
        finishEncoding: async () => {},
      },
      { codec: "avc1.640028", width: 16, height: 16 },
      framesOf({ from: 0, to: 60 }, { num: 30, den: 1 }),
      new AbortController().signal,
    );
    expect(samples).toEqual({ key: 5000, delta: 100 });
    expect(asked.filter(({ keyFrame }) => keyFrame)).toHaveLength(4);
    const times = asked.map(({ timestamp }) => timestamp);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });
});
