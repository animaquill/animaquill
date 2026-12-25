import type { ClipPropertyEdit, PlannedTransition, RenderJoin } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import type { Gesture } from "./gestures.ts";
import { isCarried, together } from "./group.ts";

const transition = (type: string, start: number, end: number): PlannedTransition => ({
  how: { kind: "built-in", type },
  start,
  end,
  duration: end - start,
});

describe("a clip that a transition carries", () => {
  const isAt = (seconds: number, type: string) =>
    isCarried({ id: "c", enter: transition(type, 0, 1) }, [], seconds);

  it("is one that comes in or goes out as a whole, for as long as that takes", () => {
    expect([isAt(0, "push"), isAt(0.9, "push"), isAt(1, "push")]).toEqual([true, true, false]);
    const leaving = { id: "c", exit: transition("push", 3, 4) };
    expect(isCarried(leaving, [], 2.9)).toBe(false);
    expect(isCarried(leaving, [], 3.5)).toBe(true);
  });

  it("is not one that fades, or that comes from a short way off", () => {
    expect(["fade", "slide", "pop"].map((type) => isAt(0.5, type))).toEqual([false, false, false]);
    expect(["cover", "zoom", "spin", "whip"].map((type) => isAt(0.5, type))).toEqual([
      true,
      true,
      true,
      true,
    ]);
    // What this editor does not know is drawn as a fade.
    expect(isAt(0.5, "somebody/else")).toBe(false);
  });

  it("is on either side of a cut where one pushes the other out, and not a third one", () => {
    const join: RenderJoin = {
      ...transition("push", 3.5, 4.5),
      id: "j",
      track: "V1",
      from: "a",
      to: "b",
    };
    const carried = (id: string, seconds: number) => isCarried({ id }, [join], seconds);
    expect([carried("a", 4), carried("b", 4), carried("c", 4)]).toEqual([true, true, false]);
    expect([carried("a", 3), carried("b", 5)]).toEqual([false, false]);
  });
});

describe("dragging several together", () => {
  const edit = (clip: string, value: number): ClipPropertyEdit => ({
    owner: { clip },
    path: "transform.x",
    op: "set",
    value,
  });
  const moves = (clip: string): Gesture => ({ edits: ({ x }) => [edit(clip, x)] });
  const gone: Gesture = { edits: () => undefined };
  const at = { x: 5, y: 0, shift: false, alt: false };

  it("changes all of them, the one that people hold first", () => {
    const gesture = together(moves("b"), [moves("a"), moves("c")]);
    expect(gesture.edits(at)).toEqual([edit("b", 5), edit("a", 5), edit("c", 5)]);
  });

  it("goes on without one that went away, and ends when it is the one that people hold", () => {
    expect(together(moves("b"), [gone, moves("c")]).edits(at)).toEqual([
      edit("b", 5),
      edit("c", 5),
    ]);
    expect(together(gone, [moves("a")]).edits(at)).toBeUndefined();
  });
});
