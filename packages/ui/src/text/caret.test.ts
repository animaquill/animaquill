import { layoutStyleOf, layoutText, type TextContent } from "@animaquill/core";
import type { Properties } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import {
  caretAt,
  lineEnd,
  lineOfSpot,
  spotAt,
  spotBeside,
  stretchesOf,
  wordAround,
} from "./caret.ts";

/** Chinese characters are 10 wide, others 5; lines are 20 high. */
function lay(content: TextContent, properties: Properties = {}) {
  const style = layoutStyleOf({ "text.size": 10, "text.lineHeight": 2, ...properties });
  return layoutText(content, style, {
    measure: (text, { size }) =>
      [...text].reduce((width, char) => width + (char > "\u2000" ? size : size / 2), 0),
  });
}

const at = (place: number, second = false) => ({ second, at: place });

describe("where the caret is", () => {
  it("is between two characters, and after the last one", () => {
    const layout = lay({ text: "一a二" });
    expect([0, 1, 2, 3].map((place) => caretAt(layout, at(place)).x)).toEqual([0, 10, 15, 25]);
    expect(caretAt(layout, at(1))).toMatchObject({ top: 0, bottom: 20 });
  });

  it("goes on at the start of the next line after a new line, also an empty one", () => {
    const layout = lay({ text: "一二\n\n三" }, { "text.align": "left" });
    expect(caretAt(layout, at(2))).toEqual({ x: 20, top: 0, bottom: 20 });
    expect(caretAt(layout, at(3))).toEqual({ x: 0, top: 20, bottom: 40 });
    expect(caretAt(layout, at(4))).toEqual({ x: 0, top: 40, bottom: 60 });
    expect(caretAt(layout, at(5))).toEqual({ x: 10, top: 40, bottom: 60 });
  });

  it("goes by how the lines are aligned", () => {
    // The first line is 40 wide, the second one 20 in the middle of it.
    const layout = lay({ text: "一二三四\n五六" }, { "text.align": "center" });
    expect(caretAt(layout, at(5)).x).toBe(10);
    expect(caretAt(layout, at(7)).x).toBe(30);
    const right = lay({ text: "一二三四\n五六" }, { "text.align": "right" });
    expect(caretAt(right, at(5)).x).toBe(20);
  });

  it("has two places where a line only breaks because it is full", () => {
    const layout = lay({ text: "一二三四" }, { "transform.width": 20 });
    expect(caretAt(layout, at(2))).toMatchObject({ x: 0, top: 20 });
    expect(caretAt(layout, { ...at(2), upstream: true })).toMatchObject({ x: 20, top: 0 });
    expect(lineEnd(layout, at(0), "end")).toEqual({ ...at(2), upstream: true });
    expect(lineEnd(layout, at(3), "start")).toEqual(at(2));
  });

  it("is in the text of the second language below the first one", () => {
    const layout = lay({ text: "一二", second: "ab" });
    const second = caretAt(layout, at(1, true));
    expect(second.top).toBeGreaterThanOrEqual(20);
    expect(lineOfSpot(layout, at(0, true))).toBe(1);
  });

  it("shows in a text with nothing in it", () => {
    const { top, bottom } = caretAt(lay({ text: "" }), at(0));
    expect(bottom - top).toBe(20);
  });
});

describe("what is chosen", () => {
  it("is a part of each line", () => {
    const layout = lay({ text: "一二\n三四" }, { "text.align": "left" });
    expect(stretchesOf(layout, { second: false, from: 1, to: 4 })).toEqual([
      { left: 10, right: 20, top: 0, bottom: 20 },
      { left: 0, right: 10, top: 20, bottom: 40 },
    ]);
    expect(stretchesOf(layout, { second: false, from: 1, to: 1 })).toEqual([]);
  });

  it("shows an empty line in it", () => {
    const layout = lay({ text: "一\n\n二" });
    expect(stretchesOf(layout, { second: false, from: 0, to: 4 })).toHaveLength(3);
  });
});

describe("where the pointer is", () => {
  it("goes to the nearer side of a character", () => {
    const layout = lay({ text: "一二三" });
    expect(spotAt(layout, { x: 4, y: 5 })).toEqual(at(0));
    expect(spotAt(layout, { x: 6, y: 5 })).toEqual(at(1));
    expect(spotAt(layout, { x: 900, y: -40 })).toEqual(at(3));
  });

  it("takes the nearest line, and only of one text while choosing there", () => {
    const layout = lay({ text: "一\n二", second: "三" }, { "text.align": "left" });
    expect(spotAt(layout, { x: 9, y: 30 })).toEqual(at(3));
    expect(spotAt(layout, { x: 1, y: 900 })).toEqual(at(0, true));
    expect(spotAt(layout, { x: 9, y: 900 }, false)).toEqual(at(3));
  });
});

describe("going up and down", () => {
  const layout = lay({ text: "一二三四\n五\n六七八九", second: "十" }, { "text.align": "left" });

  it("keeps to where it started, through short lines", () => {
    const next = spotBeside(layout, at(3), 1, 30, true);
    expect(next).toEqual(at(6));
    expect(spotBeside(layout, next, 1, 30, true)).toEqual(at(10));
  });

  it("goes on in the other text, but not while choosing", () => {
    expect(spotBeside(layout, at(7), 1, 0, true)).toEqual(at(0, true));
    expect(spotBeside(layout, at(7), 1, 0, false)).toEqual(at(11));
    expect(spotBeside(layout, at(2), -1, 20, true)).toEqual(at(0));
  });
});

it("a double click takes the word there", () => {
  expect(wordAround("say hello there", 6)).toEqual({ from: 4, to: 9 });
  expect(wordAround("ab\ncd", 2)).toEqual({ from: 0, to: 2 });
  expect(wordAround("", 0)).toEqual({ from: 0, to: 0 });
});
