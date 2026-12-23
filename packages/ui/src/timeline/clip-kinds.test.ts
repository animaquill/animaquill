import { describe, expect, it } from "vitest";
import { clipKindOf } from "./clip-kinds.ts";

const kindOf = (kind: string, track: { name?: string; role?: unknown } = {}) =>
  clipKindOf({ source: { kind } } as never, track);

describe("the kind of a clip", () => {
  it("is what it shows", () => {
    expect(["video", "color", "scene", "image", "caption"].map((kind) => kindOf(kind))).toEqual([
      "video",
      "video",
      "scene",
      "image",
      "text",
    ]);
  });

  it("is what the track of a sound is for, before what the track is called", () => {
    expect(kindOf("audio", { role: "effects", name: "配音" })).toBe("sfx");
    expect(kindOf("sound", { role: "voice" })).toBe("voice");
  });

  it("is told by the name of the track otherwise", () => {
    expect(
      ["旁白", "Voice over", "背景音乐", "BGM", "音效 2"].map((name) => kindOf("audio", { name })),
    ).toEqual(["voice", "voice", "music", "music", "sfx"]);
  });

  it("is music where nothing tells, and an effect where code makes the sound", () => {
    expect(kindOf("audio", { name: "音频 1" })).toBe("music");
    expect(kindOf("sound")).toBe("sfx");
  });
});
