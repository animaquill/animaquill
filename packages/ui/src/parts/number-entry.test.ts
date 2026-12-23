import { describe, expect, it, vi } from "vitest";
import { NumberEntry, plainScale, type NumberEntryProps } from "./number-entry.ts";
import { sumOf } from "./sum.ts";

const POINTER = 1;
const plain = { shift: false, alt: false };

function setup(props: Partial<NumberEntryProps> = {}) {
  const onPreview = vi.fn<(value: number) => void>();
  const onCommit = vi.fn<(value: number) => void>();
  const onCancel = vi.fn<() => void>();
  const entry = new NumberEntry({
    scale: plainScale({ min: 0, max: 200 }),
    value: 100,
    from: 0,
    readOnly: false,
    onPreview,
    onCommit,
    onCancel,
    ...props,
  });
  return { entry, onPreview, onCommit, onCancel };
}

describe("sums", () => {
  it.each([
    ["1920/2", 960],
    ["(1920 - 80) / 2", 920],
    ["10 × 3 ÷ 2", 15],
    ["-5 + 2", -3],
    ["１２．５", 12.5],
    ["−30", -30],
    ["1e3", 1000],
  ])("%s", (text, value) => expect(sumOf(text)).toBe(value));

  it.each(["", "很多", "1/0", "(1", "2 3", "1+"])("%j is none", (text) => {
    expect(sumOf(text)).toBeUndefined();
  });
});

describe("a plain scale", () => {
  const share = plainScale({ unit: "%", per: 0.01, min: 0, max: 1, step: 0.01, digits: 0 });

  it("shows and reads the unit", () => {
    expect(share.format(0.5)).toBe("50%");
    expect(share.parse("50%")).toBe(0.5);
    expect(share.parse("25*2")).toBe(0.5);
    expect(share.parse("50px")).toBeUndefined();
    expect(share.parse("150")).toBe(1);
  });

  it("goes further with Shift and finer with Alt", () => {
    expect(share.stepped(0.5, 1, plain)).toBe(0.51);
    expect(share.stepped(0.5, -1, { shift: true, alt: false })).toBe(0.4);
    expect(share.dragged(0.5, 10, { shift: false, alt: true })).toBe(0.51);
  });
});

describe("changing a number", () => {
  it("shows a drag as it goes, and writes it once", () => {
    const { entry, onPreview, onCommit } = setup();
    entry.press(POINTER, 0);
    entry.move(POINTER, 10, plain);
    entry.move(POINTER, 20, plain);
    expect(onPreview.mock.calls).toEqual([[110], [120]]);
    expect(entry.release(POINTER)).toBe(false);
    expect(onCommit.mock.calls).toEqual([[120]]);
  });

  it("takes a drag back that ends where it began, or with Escape", () => {
    const { entry, onCommit, onCancel } = setup();
    entry.press(POINTER, 0);
    entry.move(POINTER, 10, plain);
    entry.move(POINTER, 0, plain);
    entry.release(POINTER);
    entry.press(POINTER, 0);
    entry.move(POINTER, 10, plain);
    entry.cancelDrag();
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("is dragged by its name while it is typed in", () => {
    const { entry } = setup();
    entry.startTyping();
    expect(entry.press(POINTER, 0)).toBe(false);
    expect(entry.press(POINTER, 0, true)).toBe(true);
  });

  it("writes what was typed, and nothing when it is the same", () => {
    const { entry, onCommit } = setup();
    entry.startTyping();
    entry.finishTyping();
    expect(onCommit).not.toHaveBeenCalled();
    entry.startTyping();
    entry.type("100 + 20");
    expect(entry.isInvalid).toBe(false);
    entry.finishTyping();
    expect(onCommit.mock.calls).toEqual([[120]]);
  });

  it("keeps the digits it does not show when a key goes on from them", () => {
    const { entry, onCommit } = setup({ value: 33.33333 });
    entry.startTyping();
    entry.nudge(1, plain);
    entry.letGo();
    expect(onCommit.mock.calls).toEqual([[34.33333]]);
  });

  it("goes on from what was typed, and Escape takes a held key back", () => {
    const { entry, onPreview, onCommit, onCancel } = setup();
    entry.startTyping();
    entry.type("50");
    entry.nudge(-1, plain);
    expect(onPreview.mock.calls).toEqual([[49]]);
    entry.discardTyping();
    entry.letGo();
    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("starts from somewhere where there is no value, and has nothing to type from", () => {
    const { entry, onCommit } = setup({ value: undefined, from: 40 });
    entry.startTyping();
    expect(entry.getSnapshot().typed).toBe("");
    entry.finishTyping();
    expect(onCommit).not.toHaveBeenCalled();
    entry.press(POINTER, 0);
    entry.move(POINTER, 10, plain);
    entry.release(POINTER);
    expect(onCommit.mock.calls).toEqual([[50]]);
  });
});
