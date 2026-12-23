import { describe, expect, it } from "vitest";
import { fitName, readableOn } from "./paint.ts";

describe("words and waveforms on a clip", () => {
  it("are in whichever of black and white stands out more on its colour", () => {
    // The colours of new clips: pictures, sound, captions, and those people get to choose from.
    expect(readableOn("#3f6fb5")).toBe("#ffffff");
    expect(readableOn("#3f9a7a")).toBe("#000000");
    expect(readableOn("#a8873f")).toBe("#000000");
    expect(readableOn("#8f5fb5")).toBe("#ffffff");
    expect(readableOn("#000000")).toBe("#ffffff");
    expect(readableOn("#ffffff")).toBe("#000000");
    // As the build writes some of the theme.
    expect(readableOn("#fff")).toBe("#000000");
    expect(readableOn("#225")).toBe("#ffffff");
  });
});

describe("the name of a clip", () => {
  // Every letter ten wide, and the ellipsis too.
  const fit = (text: string, width: number) =>
    fitName((some) => [...some].length * 10, text, width).text;

  it("is whole where it fits", () => {
    expect(fitName((some) => some.length * 10, "采访", 20)).toEqual({ text: "采访", width: 20 });
  });

  it("is cut between letters, with an ellipsis where at least four fit", () => {
    expect(fit("采访第二段.mp4", 48)).toBe("采访第…");
    expect(fit("采访第二段.mp4", 38)).toBe("采访第");
    expect(fit("采访第二段.mp4", 20)).toBe("采访");
  });

  it("is not there where not two letters fit, and never half of one", () => {
    expect(fit("采访第二段.mp4", 19)).toBe("");
    expect(fit("采访第二段.mp4", -5)).toBe("");
    expect(fit("🎬🎬🎬🎬🎬", 25)).toBe("🎬🎬");
  });
});
