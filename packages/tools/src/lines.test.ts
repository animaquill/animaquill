import type { ClipState, ProjectState } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { clipLine, mapLine } from "./lines.ts";
import { openSample } from "./test-support.ts";

/** How the lines about a clip say which seconds of its media it goes over. */

const state = (): ProjectState => ({
  ...openSample().getState(),
  assets: {
    short: {
      kind: "video",
      path: "assets/short.mp4",
      storage: "local",
      hash: "sha256-short",
      info: { duration: "3" },
    },
  } as NonNullable<ProjectState["assets"]>,
});
const clip = (more: object = {}): ClipState => ({
  id: "c",
  track: "V",
  start: "10",
  duration: "20",
  source: { kind: "video", media: { asset: "short" } },
  time: { speed: 2 },
  ...more,
});

describe("the line of a clip with a speed", () => {
  it("says from which second of its media to which it goes", () => {
    const once = clip({ duration: "1", offset: "0.5" });
    expect(clipLine(state(), once)).toContain(" speed=2 media=1..3");
    expect(mapLine(state(), once)).toBe(
      '  map (seconds of its media, seconds on the timeline): [["1","10"],["3","11"]]',
    );
  });

  it("names no second that the media of a loop does not have", () => {
    const looped = clip({ loop: true, offset: "2" });
    const line = clipLine(state(), looped);
    // Four seconds in is one second into its second time around.
    expect(line).toContain(" speed=2 media-start=1 loop-length=3 loop");
    expect(line).not.toContain("media=");
    expect(mapLine(state(), looped)).toContain("it starts over every 3 seconds of media");
    expect(mapLine(state(), looped)).toContain('[["4","10"],["44","30"]]');
  });

  it("says where a loop stands that is a still", () => {
    expect(clipLine(state(), clip({ loop: true, time: { speed: 0, zero: "4" } }))).toContain(
      " frozen@1 ",
    );
  });
});
