import { describe, expect, it } from "vitest";
import { hasSeen } from "./crossed.ts";

const json = (keys: Readonly<Record<string, number>>, name = "a") =>
  JSON.stringify({
    name,
    keys: Object.entries(keys).map(([time, value]) => ({ time, value })),
  });

describe("whether a file somebody wrote goes from what the editor wrote", () => {
  const before = json({ 0: 0, 1: 1 });
  const written = json({ 0: 5, 1: 6 });

  it("does where it has any of what the editor changed", () => {
    expect(hasSeen(before, written, json({ 0: 0, 1: 6 }))).toBe(true);
    expect(hasSeen(before, written, JSON.stringify(JSON.parse(written), null, 4))).toBe(true);
    // Taken away by the editor, and not there either.
    expect(hasSeen(before, json({ 0: 0 }), json({ 0: 9 }))).toBe(true);
  });

  it("does not where all of it is as it was, whatever else changed", () => {
    expect(hasSeen(before, written, before)).toBe(false);
    expect(hasSeen(before, written, json({ 0: 0, 0.5: 3, 1: 1 }, "b"))).toBe(false);
    expect(hasSeen(before, written, json({ 0: 7, 1: 8 }))).toBe(false);
  });

  it("goes by lines for code", () => {
    expect(hasSeen("a\nb\nc\n", "a\nB\nC\n", "a\nb\nC\n")).toBe(true);
    expect(hasSeen("a\nb\nc\n", "a\nB\nC\n", "a\nb\nc\nd\n")).toBe(false);
    expect(hasSeen("a\nb\n", "a\n", "a\nd\n")).toBe(true);
  });
});
