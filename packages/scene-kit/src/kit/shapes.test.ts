import { expect, test, vi } from "vitest";
import { linkBetween } from "./links.ts";
import { aligned, pathBetween, type Points } from "./morph.ts";

const box = (x: number, y: number) => ({ x, y, width: 100, height: 60 });

test("a link goes between the sides that face each other", () => {
  expect(linkBetween(box(0, 0), box(300, 0), "curve", 10)).toBe("M110 30 L290 30");
  expect(linkBetween(box(300, 0), box(0, 0), "curve", 10)).toBe("M290 30 L110 30");
  expect(linkBetween(box(0, 0), box(0, 200), "straight", 0)).toBe("M50 60 L50 200");
  expect(linkBetween(box(0, 200), box(0, 0), "straight", 0)).toBe("M50 200 L50 60");
  // Boxes that are close to each other: some of the line is worth more than the space around it.
  expect(linkBetween(box(0, 0), box(0, 96), "curve", 14, 52)).toBe("M50 63.6 L50 92.4");
  expect(linkBetween(box(0, 0), box(0, 130), "curve", 14, 52)).toBe("M50 69 L50 121");
  expect(linkBetween(box(0, 0), box(300, 100), "elbow", 0)).toBe(
    "M100 30 L200 30 L200 130 L300 130",
  );
  expect(linkBetween(box(0, 0), box(300, 100), "curve", 0)).toBe("M100 30 C200 30 200 130 300 130");
});

const square: Points = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

test("an outline that starts elsewhere and goes the other way is the same outline", () => {
  const other: Points = [
    [11, 11],
    [11, 10],
    [10, 10],
    [10, 11],
  ];
  expect(aligned(square, other, true)).toEqual(square.map(([x, y]) => [x + 10, y + 10]));
});

test("a line that is open is only turned around", () => {
  const line: Points = [
    [0, 0],
    [1, 0],
    [2, 0],
  ];
  expect(aligned(line, line.toReversed(), false)).toEqual(line);
});

test("a shape on its way", () => {
  const far = square.map(([x, y]) => [x + 10, y] as const);
  expect(pathBetween(square, far, 0.5, true)).toBe("M5 0L6 0L6 1L5 1Z");
  expect(pathBetween(square, far, 0, false)).toBe("M0 0L1 0L1 1L0 1");
});

test("the camera", async () => {
  // The rest of that module follows the clip, which there is none of in here.
  vi.stubGlobal("aq", { frame: () => () => {}, param: () => undefined, view: { pixelRatio: 1 } });
  vi.stubGlobal("document", { fonts: { addEventListener: () => {} } });
  const { viewAt, viewBetween } = await import("./camera.ts");
  vi.unstubAllGlobals();

  const rest = { x: 960, y: 540, zoom: 1, rotate: 0 };
  const close = { x: 300, y: 200, zoom: 4, rotate: 10 };
  expect(viewBetween(rest, close, 0)).toEqual(rest);
  expect(viewBetween(rest, close, 1)).toEqual(close);
  // Twice as close is half of the way to four times as close.
  expect(viewBetween(rest, close, 0.5).zoom).toBeCloseTo(2);
  // The point the camera heads for stays where it is in the picture, all the way.
  const { x: fixed } = { x: (close.x * 4 - rest.x) / 3 };
  const seen = [0, 0.2, 0.5, 0.9, 1].map((k) => {
    const { x, zoom } = viewBetween(rest, close, k);
    return (fixed - x) * zoom;
  });
  for (const at of seen) expect(at).toBeCloseTo(seen[0] as number);

  const moves = [
    { at: 1, duration: 2, ease: "linear", to: () => close },
    { at: 2, duration: 1, ease: "linear", to: () => rest },
  ];
  expect(viewAt(rest, moves, 0.5)).toEqual(rest);
  expect(viewAt(rest, moves, 3)).toEqual(rest);
  // A move that comes too early goes on from where the camera is, without a jump.
  const [before, after] = [viewAt(rest, moves, 1.999), viewAt(rest, moves, 2.001)];
  expect(before.zoom).toBeCloseTo(after.zoom, 1);
  expect(before.x).toBeCloseTo(after.x, -1);
});
