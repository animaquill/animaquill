import type { RenderLayer } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { LastPicture } from "./last-picture.ts";

type Kind = RenderLayer["source"]["kind"];

const layer = (id: string, start: number, end: number, kind: Kind = "scene") =>
  ({
    id,
    start,
    end,
    offset: 0,
    source: { kind },
    fit: "contain",
    channels: {},
  }) as unknown as RenderLayer;

const NOBODY = new Set<string>();

/** What was on the picture, and then what should be, with `next` still on its way. */
function stays(
  was: readonly RenderLayer[],
  now: readonly RenderLayer[],
  { opening = new Set(["next"]), jumps = 0, joins = [] as { from: string; to: string }[] } = {},
) {
  const last = new LastPicture();
  last.painted(was, 0);
  return last.stays(now, joins, opening, jumps);
}

describe("the last picture, while a scene is on its way", () => {
  const first = layer("first", 0, 3);
  const next = layer("next", 3, 6);
  const caption = layer("caption", 1, 5, "text");
  const color = layer("color", 0, 6, "color");
  const back = layer("back", 0, 6);
  const video = layer("video", 0, 6, "video");

  it("stays up over a cut, also with only a color or a text around", () => {
    expect(stays([first], [next])).toBe(true);
    expect(stays([color, first, caption], [color, next, caption])).toBe(true);
    // After an empty stretch the picture was empty, and stays so.
    expect(stays([], [next])).toBe(true);
  });

  it("goes once the scene has a picture, or is not going to get one", () => {
    expect(stays([first], [next], { opening: NOBODY })).toBe(false);
  });

  it("is not for somebody who moves the playhead, nor for a scene that was missing before", () => {
    expect(stays([first], [next], { jumps: 1 })).toBe(false);
    expect(stays([next], [next])).toBe(false);
    expect(new LastPicture().stays([next], [], new Set(["next"]), 0)).toBe(false);
  });

  it("stays for a scene that takes over in front of another picture, and not for one that joins it", () => {
    expect(stays([back, first], [back, next])).toBe(true);
    expect(stays([back], [back, next])).toBe(false);
  });

  it("never stops a video that goes on behind", () => {
    expect(stays([video, first], [video, next])).toBe(false);
  });

  it("stays for the other side of a join", () => {
    const joins = [{ from: "first", to: "next" }];
    expect(stays([first], [first, next], { joins })).toBe(true);
  });
});
