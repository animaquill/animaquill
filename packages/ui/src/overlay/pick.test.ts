import type { Point } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { readCover, type Cover } from "./cover.ts";
import type { Grip } from "./editor.ts";
import {
  clickedClip,
  clipsToAsk,
  elementAt,
  framedBy,
  isUnsure,
  pickAt,
  pickInside,
} from "./pick.ts";
import { SQUARE, isInRoundFrame, roundingOf } from "./round-frame.ts";
import { EMPTY, type Body, type OverlayScene, type SceneElement } from "./scene-of.ts";

const box = (x: number, y: number, width: number, height: number): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];

/** Corners turned around their middle, in degrees. */
function turned(corners: readonly Point[], degrees: number): Point[] {
  const [a, , c] = corners;
  if (!a || !c) return [];
  const middle = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return corners.map(({ x, y }) => ({
    x: middle.x + (x - middle.x) * cos - (y - middle.y) * sin,
    y: middle.y + (x - middle.x) * sin + (y - middle.y) * cos,
  }));
}

function element(
  id: string,
  corners: readonly Point[],
  more: Partial<Pick<SceneElement, "clip" | "round" | "zIndex">> = {},
): SceneElement {
  const clip = more.clip ?? "c";
  const grip = { id: `${clip} ${id} move`, role: "object", clip, at: corners[0] } as Grip;
  const known = { clip, id, name: id, corners, grips: [grip.id], move: grip };
  return { ...known, round: SQUARE, zIndex: 0, ...more };
}

/** As round as a box of this size can be. */
const roundOf = (width: number, height: number) => ({
  round: roundingOf(width, height, Math.min(width, height) / 2),
});

/** How much of a picture of 1000 by 1000 it covers. */
const ALL = { fills: true, isLarge: true };
const PART = { fills: false, isLarge: false };

const TARGET: Body = { clip: "c", corners: box(0, 0, 1000, 1000), ...ALL };

/** One row of cells, as much covered as this says. */
const coverOf = (cells: readonly number[]): Cover =>
  readCover({ columns: cells.length, rows: 1, cells: Uint8Array.from(cells) }) as Cover;

/** A clip with a scene, and where its picture has something, if that is known. */
const sceneBody = (clip: string, corners: readonly Point[], cells?: readonly number[]): Body => ({
  clip,
  corners,
  ...PART,
  isScene: true,
  ...(cells && { cover: coverOf(cells) }),
});

/** A scene that covers the picture with these in it, from the back to the front. */
const sceneOf = (...elements: SceneElement[]): OverlayScene => ({
  ...EMPTY,
  bodies: [TARGET],
  target: TARGET,
  elements,
});

const on = (scene: OverlayScene, x: number, y: number) =>
  pickAt(scene, { x, y }, { touch: false, anchors: false })?.what;

/** The same, and whether it may turn out to be on something else. */
const unsure = (scene: OverlayScene, x: number, y: number) => {
  const hit = pickAt(scene, { x, y }, { touch: false, anchors: false });
  return [hit?.what, isUnsure(scene, { x, y }, hit, false)];
};

describe("what a press takes hold of where frames overlap", () => {
  it("is who is in front, also where the one behind is smaller or nearer", () => {
    const small = element("small", box(100, 100, 200, 400));
    const large = element("large", box(200, 100, 600, 800));
    expect(on(sceneOf(small, large), 260, 400)).toBe("element c large");
    expect(on(sceneOf(large, small), 260, 400)).toBe("element c small");
    expect(on(sceneOf(small, large), 150, 300)).toBe("element c small");
  });

  it("is who is in front also in the corners of a frame that is not rounded", () => {
    const behind = element("behind", box(100, 100, 300, 600));
    const phone = element("phone", box(300, 100, 400, 600));
    for (const [x, y] of [
      [301, 101],
      [399, 101],
      [301, 699],
    ] as const) {
      expect(on(sceneOf(behind, phone), x, y)).toBe("element c phone");
      expect(on(sceneOf(phone, behind), x, y)).toBe("element c behind");
    }
  });

  it("is who is behind in the corners that the frame in front rounds off", () => {
    const behind = element("behind", box(100, 100, 300, 600));
    const front = element("front", box(300, 100, 400, 600), roundOf(400, 600));
    expect(on(sceneOf(behind, front), 310, 150)).toBe("element c behind");
    expect(on(sceneOf(behind, front), 310, 690)).toBe("element c behind");
    // Its side is straight between them.
    expect(on(sceneOf(behind, front), 302, 400)).toBe("element c front");
    // Only corners there: whoever is in front has it, as if neither were rounded.
    const beside = element("beside", box(390, 100, 400, 600), roundOf(400, 600));
    const round = element("round", box(100, 100, 300, 600), roundOf(300, 600));
    expect(on(sceneOf(round, beside), 392, 110)).toBe("element c beside");
    expect(on(sceneOf(beside, round), 392, 110)).toBe("element c round");
    expect(on(sceneOf(front), 302, 102)).toBe("element c front");
  });

  it("is what somebody holds, where the scene has not said that it is behind them", () => {
    const person = element("person", box(200, 100, 400, 800), roundOf(400, 800));
    const cup = element("cup", box(350, 400, 80, 80), roundOf(80, 80));
    const lid = element("lid", box(370, 400, 40, 20));
    for (const scene of [sceneOf(person, cup, lid), sceneOf(lid, cup, person)]) {
      expect(on(scene, 390, 450)).toBe("element c cup");
      expect(on(scene, 390, 410)).toBe("element c lid");
      expect(on(scene, 300, 450)).toBe("element c person");
      // A corner of it is where they show.
      expect(on(scene, 352, 478)).toBe("element c person");
    }
  });

  it("is not what is hidden behind somebody, by the word of the scene", () => {
    const frame = box(350, 400, 80, 80);
    const person = element("person", box(200, 100, 400, 800), { zIndex: 2 });
    const cup = (zIndex: number) => element("cup", frame, { zIndex });
    expect(on(sceneOf(cup(1), person), 390, 450)).toBe("element c person");
    expect(on(sceneOf(cup(-1), person), 390, 450)).toBe("element c person");
    expect(on(sceneOf(cup(2), person), 390, 450)).toBe("element c cup");
    expect(on(sceneOf(person, cup(3)), 390, 450)).toBe("element c cup");
    // One of those it did not say it of, and not the smaller one behind.
    const bag = element("bag", box(340, 390, 200, 200), { zIndex: 2 });
    expect(on(sceneOf(cup(1), bag, person), 390, 450)).toBe("element c bag");
  });

  it("is the one in front of two in the same place", () => {
    const frame = box(200, 200, 300, 300);
    expect(on(sceneOf(element("a", frame), element("b", frame)), 350, 350)).toBe("element c b");
    expect(on(sceneOf(element("b", frame), element("a", frame)), 350, 350)).toBe("element c a");
  });

  it("goes by the shape of a frame as it is turned", () => {
    const behind = element("behind", box(300, 300, 400, 400));
    // Long and thin, from the top left to the bottom right, with round ends.
    const pole = element("pole", turned(box(200, 460, 600, 80), 45), roundOf(600, 80));
    const scene = sceneOf(behind, pole);
    expect(on(scene, 600, 600)).toBe("element c pole");
    expect(on(scene, 600, 420)).toBe("element c behind");
    expect(on(scene, 420, 600)).toBe("element c behind");
    // In the box around it on the screen, and not in its frame.
    expect(on(sceneOf(pole), 700, 300)).toBe("body c");
  });

  it("is the same for the menu", () => {
    const { move: _, ...ground } = element("ground", box(-10, -10, 1020, 1020));
    const person = element("person", box(200, 100, 400, 800));
    const cup = element("cup", box(350, 400, 80, 80));
    const scene = sceneOf(cup, ground, person);
    const at = (x: number, y: number) => elementAt(scene, { x, y }, on(scene, x, y))?.id;
    expect(at(390, 450)).toBe("cup");
    expect(at(300, 450)).toBe("person");
    // What cannot be moved has nothing to press, and is there to ask about.
    expect(on(scene, 800, 500)).toBe("body c");
    expect(at(800, 500)).toBe("ground");
  });
});

describe("a frame with rounded corners", () => {
  /** A point of a box of this size around 500, 500, turned with it. */
  const place = (x: number, y: number, degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return {
      x: 500 + x * Math.cos(angle) - y * Math.sin(angle),
      y: 500 + x * Math.sin(angle) + y * Math.cos(angle),
    };
  };

  it("is all of the frame without any, and the circles at its corners with", () => {
    for (const degrees of [0, 30, 135]) {
      const corners = turned(box(300, 400, 400, 200), degrees);
      const has = (x: number, y: number, radius: number) =>
        isInRoundFrame(corners, roundingOf(400, 200, radius), place(x, y, degrees));
      expect(has(-199, -99, 0)).toBe(true);
      expect(has(-201, -99, 0)).toBe(false);
      // 40 from both sides is where a circle of 40 has its middle: 28 from there on the way out.
      for (const [across, down] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        expect(has(across * 188, down * 88, 40)).toBe(true);
        expect(has(across * 189, down * 89, 40)).toBe(false);
      }
      expect(has(-199, 0, 100)).toBe(true);
      expect(has(-199, 20, 100)).toBe(false);
      expect(has(0, 99, 100)).toBe(true);
    }
  });

  it("keeps its shape where it is scaled by more one way than the other", () => {
    // A circle of 100 pulled to three times its width, and turned by 30 degrees after that.
    const corners = turned(box(200, 400, 600, 200), 30);
    const round = roundingOf(200, 200, 100);
    const has = (x: number, y: number) => isInRoundFrame(corners, round, place(x, y, 30));
    expect(has(210, 70)).toBe(true);
    expect(has(214, 72)).toBe(false);
    expect(has(-299, 0)).toBe(true);
    expect(has(-280, 60)).toBe(false);
  });

  it("is nothing where it has no corners, and has nothing to round without a size", () => {
    expect(isInRoundFrame([], SQUARE, { x: 0, y: 0 })).toBe(false);
    expect(roundingOf(0, 100, 0)).toBe(SQUARE);
  });
});

describe("what is in front of the clip with handles", () => {
  const title: Body = { clip: "t", corners: box(300, 300, 200, 60), ...PART, name: "标题" };
  const person = element("person", box(200, 100, 400, 800));

  it("goes first where that covers the picture, and has its frame", () => {
    const scene = { ...sceneOf(person), bodies: [title, TARGET] };
    expect(on(scene, 400, 330)).toBe("body t");
    expect(framedBy(scene, "body t")).toEqual({ name: "标题", corners: title.corners });
    expect(on(scene, 400, 500)).toBe("element c person");
    expect(on({ ...scene, bodies: [TARGET, title] }, 400, 330)).toBe("element c person");
  });

  it("goes first with what is in its scene, by the clip that has it", () => {
    const twin = element("person", box(300, 300, 100, 60), { clip: "t" });
    const scene = { ...sceneOf(person), bodies: [title, TARGET], ahead: [twin] };
    expect(on(scene, 350, 330)).toBe("element t person");
    expect(framedBy(scene, "element t person")).toBe(twin);
    expect(framedBy(scene, "element c person")).toBe(person);
  });

  it("leaves a drag to one that is only a part of the picture", () => {
    const target = { ...TARGET, ...PART };
    const scene = { ...sceneOf(person), bodies: [title, target], target };
    expect(on(scene, 400, 330)).toBe("element c person");
  });

  it("lets through where it is clear, whether what is behind is selected or nothing is", () => {
    // Its picture has something from 200 to 300 across, all the way down.
    const pen = sceneBody("p", box(0, 300, 1000, 400), [0, 0, 255, 0, 0, 0, 0, 0, 0, 0]);
    const line = element("line", box(250, 400, 200, 40), { clip: "p" });
    const selected = { ...sceneOf(person), bodies: [pen, TARGET], ahead: [line] };
    const nothing = {
      ...selected,
      target: undefined,
      elements: [],
      ahead: [line, ...selected.elements],
    };
    for (const scene of [selected, nothing]) {
      const at = (x: number, y: number) => {
        const hit = on(scene, x, y);
        return [hit, clickedClip(scene, { x, y }, hit), elementAt(scene, { x, y }, hit)?.id];
      };
      expect(at(400, 600)).toEqual(["element c person", "c", "person"]);
      expect(at(900, 600).slice(0, 2)).toEqual(["body c", "c"]);
      // On its picture, and in the frame of something in it, also where that is clear.
      expect(at(250, 600)).toEqual(["body p", "p", undefined]);
      expect(at(420, 420)).toEqual(["element p line", "p", "line"]);
      // What is between the two goes before the one behind.
      const words: Body = { ...title, corners: box(300, 580, 200, 60) };
      expect(on({ ...scene, bodies: [pen, words, TARGET] }, 400, 600)).toBe("body t");
    }
  });

  it("goes by all of its frame until its picture is known, but for what is certain", () => {
    const pen = sceneBody("p", box(0, 300, 1000, 400));
    const line = element("line", box(250, 400, 100, 40), { clip: "p" });
    const scene = { ...sceneOf(person), bodies: [pen, TARGET], ahead: [line] };
    expect(unsure(scene, 400, 600)).toEqual(["body p", true]);
    expect(unsure(scene, 300, 420)).toEqual(["element p line", false]);
    expect(unsure(scene, 400, 200)).toEqual(["element c person", false]);
    expect(unsure({ ...scene, bodies: [title, pen, TARGET] }, 400, 330)).toEqual(["body t", false]);
    const clear = { ...pen, cover: coverOf([0]) };
    expect(unsure({ ...scene, bodies: [clear, TARGET] }, 400, 600)).toEqual([
      "element c person",
      false,
    ]);
    // It shows nothing there, and can still say that something of it is.
    const silent = { ...clear, isSilent: true as const };
    const early = { ...scene, bodies: [silent, TARGET] };
    expect(unsure(early, 400, 600)).toEqual(["element c person", true]);
    expect(unsure(early, 300, 420)).toEqual(["element p line", false]);
    expect(unsure(early, 400, 200)).toEqual(["element c person", false]);
    // What is all over the picture in front stays out of it, whatever it says.
    const grain = { ...silent, ...ALL, corners: TARGET.corners, cover: coverOf([9, 9, 9, 0]) };
    expect(unsure({ ...scene, bodies: [grain, TARGET] }, 900, 600)).toEqual(["body c", false]);
    // With nothing there either, as between the letters of a word.
    const alone = { ...sceneOf(), bodies: [silent], target: undefined };
    expect(unsure(alone, 400, 600)).toEqual([undefined, true]);
    expect(unsure(alone, 400, 200)).toEqual([undefined, false]);
    expect(unsure({ ...alone, bodies: [clear] }, 400, 600)).toEqual([undefined, false]);
  });

  it("does not take something around all of a scene for something there", () => {
    const { move: _, ...all } = element("all", box(0, 300, 1000, 400), { clip: "p" });
    const pen = sceneBody("p", box(0, 300, 1000, 400), [0]);
    const scene = { ...sceneOf(person), bodies: [pen, TARGET], ahead: [all] };
    expect(on(scene, 400, 600)).toBe("element c person");
    // What is there without being movable is in the way like anything else.
    const plate = { ...all, corners: box(0, 300, 990, 400) };
    expect(on({ ...scene, ahead: [plate] }, 400, 600)).toBe("body p");
  });

  it("lets through in the corners that a frame rounds off, where nothing is drawn", () => {
    const ball = element("ball", box(300, 400, 200, 200), { clip: "p", ...roundOf(200, 200) });
    const clear = sceneBody("p", box(0, 300, 1000, 400), [0]);
    const scene = { ...sceneOf(person), bodies: [clear, TARGET], ahead: [ball] };
    expect(on(scene, 310, 500)).toBe("element p ball");
    expect(on(scene, 310, 410)).toBe("element c person");
    // Something is drawn there after all: of that scene this is the one that it belongs to.
    const drawn = { ...clear, cover: coverOf([255]) };
    expect(on({ ...scene, bodies: [drawn, TARGET] }, 310, 410)).toBe("element p ball");
  });

  it("reaches a few pixels around the lines of a text and what a scene draws, a finger more", () => {
    const lines = [box(400, 300, 100, 30), box(350, 330, 200, 30)];
    const words: Body = { ...title, corners: box(0, 300, 1000, 60), lines };
    const pen = sceneBody("p", box(0, 300, 1000, 400), [0, 0, 0, 0, 255, 0, 0, 0, 0, 0]);
    const touch = (scene: OverlayScene, x: number, y: number) => {
      const hit = pickAt(scene, { x, y }, { touch: true, anchors: false })?.what;
      return [hit, clickedClip(scene, { x, y }, hit, true)];
    };
    for (const target of [TARGET, undefined]) {
      const behind = { ...sceneOf(), bodies: [words, TARGET], target };
      expect(on(behind, 450, 310)).toBe("body t");
      expect(on(behind, 394, 310)).toBe("body t");
      expect(on(behind, 390, 310)).toBe("body c");
      expect(touch(behind, 386, 310)).toEqual(["body t", "t"]);
      expect(on(behind, 360, 310)).toBe("body c");
      expect(on(behind, 900, 340)).toBe("body c");
      const drawn = { ...behind, bodies: [pen, TARGET] };
      expect(on(drawn, 450, 500)).toBe("body p");
      expect(on(drawn, 506, 500)).toBe("body p");
      expect(on(drawn, 508, 500)).toBe("body c");
      expect(touch(drawn, 515, 500)).toEqual(["body p", "p"]);
      expect(touch(drawn, 517, 500)).toEqual(["body c", "c"]);
    }
  });

  it("does not matter to the clip with handles, which a press moves by all of its frame", () => {
    const pen = sceneBody("p", box(0, 300, 1000, 400), [0]);
    const words = { ...title, corners: box(300, 580, 200, 60) };
    const scene = { ...sceneOf(), bodies: [words, pen, TARGET], target: pen };
    expect(on(scene, 100, 600)).toBe("body p");
    expect(on(scene, 400, 600)).toBe("body p");
    // A click without a drag goes to what is over it there.
    expect(clickedClip(scene, { x: 400, y: 600 }, "body p")).toBe("t");
    expect(clickedClip(scene, { x: 100, y: 600 }, "body p")).toBe("p");
    expect(on(scene, 100, 100)).toBe("body c");
  });

  it("has to say what is in it, as far as a press can go there", () => {
    const pen = sceneBody("p", box(0, 300, 1000, 400));
    const cover = { ...sceneBody("v", TARGET.corners), ...ALL };
    const back = { ...TARGET, isScene: true as const };
    const words: Body = { ...title, lines: [] };
    const scene = { ...sceneOf(person), bodies: [cover, words, pen, back], target: back };
    const at = (what: OverlayScene, x: number, y: number) => clipsToAsk(what, { x, y });
    expect(at(scene, 400, 330)).toEqual(["v", "p"]);
    expect(at(scene, 400, 100)).toEqual(["v"]);
    // Behind the one with handles as well, where that covers the picture and may be clear there.
    expect(at({ ...scene, bodies: [back, pen] }, 400, 330)).toEqual(["p"]);
    expect(at({ ...scene, bodies: [TARGET, pen], target: TARGET }, 400, 330)).toEqual([]);
    // A picture in front that covers all of it stays out of it, and does not end it.
    const photo: Body = { clip: "i", corners: TARGET.corners, ...ALL };
    expect(at({ ...scene, bodies: [photo, pen, back] }, 400, 330)).toEqual(["p"]);
    // With nothing selected, or beside what is, any of them, whatever is known of those in front.
    expect(at({ ...scene, target: undefined }, 400, 330)).toEqual(["v", "p", "c"]);
    const known = { ...cover, cover: coverOf([255]) };
    expect(at({ ...scene, bodies: [known, pen, back], target: undefined }, 400, 330)).toEqual([
      "v",
      "p",
      "c",
    ]);
    const small = sceneBody("s", box(600, 300, 100, 100));
    const beside = { ...scene, bodies: [small, pen, back], target: small };
    expect(at(beside, 400, 330)).toEqual(["p", "c"]);
    expect(at(beside, 650, 350)).toEqual([]);
    expect(at({ ...beside, bodies: [pen, small, back] }, 650, 350)).toEqual(["p"]);
    // Nothing gets through to what is behind a picture or a video.
    const image: Body = { clip: "i", corners: box(0, 300, 1000, 400), ...PART };
    expect(at({ ...scene, bodies: [pen, image, back], target: undefined }, 400, 330)).toEqual([
      "p",
    ]);
    const many = Array.from({ length: 12 }, (_, index) => sceneBody(`s${index}`, pen.corners));
    expect(at({ ...scene, bodies: many, target: undefined }, 400, 330)).toHaveLength(8);
  });
});

describe("what people see around a scene that covers the picture and has the handles", () => {
  const person = element("person", box(200, 100, 400, 800));
  const back = { ...TARGET, isScene: true as const, cover: coverOf([255]) };
  /** A title as people and AI write it: all of the picture, and words from 700 to 800 across. */
  const words = {
    ...sceneBody("w", TARGET.corners, [0, 0, 0, 0, 0, 0, 0, 255, 0, 0]),
    ...ALL,
  };
  const at = (scene: OverlayScene, x: number, y: number) => {
    const hit = on(scene, x, y);
    return [hit, clickedClip(scene, { x, y }, hit)];
  };

  it("is a title in front of it, on its words, and nothing that is all over the picture", () => {
    const scene = { ...sceneOf(person), bodies: [words, back], target: back };
    expect(at(scene, 750, 500)).toEqual(["body w", "w"]);
    expect(at(scene, 400, 500)).toEqual(["element c person", "c"]);
    expect(at(scene, 900, 500)).toEqual(["body c", "c"]);
    const grain = { ...words, cover: coverOf([9, 9, 9, 9, 9, 9, 9, 0, 0, 0]) };
    expect(at({ ...scene, bodies: [grain, back] }, 400, 500)).toEqual(["element c person", "c"]);
    // Not until it is known what it is, which a press waits for.
    const { cover: _, ...unknown } = words;
    const early = { ...scene, bodies: [unknown, back] };
    expect(at(early, 750, 500)).toEqual(["body c", "c"]);
    expect(unsure(early, 750, 500)).toEqual(["body c", true]);
    expect(unsure(scene, 900, 500)).toEqual(["body c", false]);
  });

  it("is what is behind a title, beside its words", () => {
    const photo: Body = { clip: "i", corners: box(850, 100, 100, 100), ...PART, name: "照片" };
    const scene: OverlayScene = {
      ...sceneOf(),
      bodies: [words, photo, back],
      target: words,
      ahead: [person],
    };
    expect(at(scene, 750, 500)).toEqual(["body w", "w"]);
    expect(at(scene, 400, 500)).toEqual(["element c person", "c"]);
    expect(at(scene, 900, 150)).toEqual(["body i", "i"]);
    // A background is nothing to take hold of there: a drag is of the title, and a click goes to it.
    expect(at(scene, 900, 500)).toEqual(["body w", "c"]);
    expect(unsure(scene, 900, 500)).toEqual(["body w", false]);
    // But something in that may be, as long as it has not said what is there.
    const silent = { ...back, isSilent: true as const };
    const early = { ...scene, bodies: [words, photo, silent] };
    expect(unsure(early, 900, 500)).toEqual(["body w", true]);
    expect(unsure(early, 400, 500)).toEqual(["element c person", false]);
    expect(unsure(early, 750, 500)).toEqual(["body w", false]);
    // With nothing behind it, it is what there is.
    expect(at({ ...scene, bodies: [words] }, 900, 500)).toEqual(["body w", "w"]);
    // Moved up a bit it is still most of the picture, and so is a background that is.
    const moved = { ...words, corners: box(0, -100, 1000, 1000), fills: false };
    const lower = { ...back, corners: box(0, 50, 1000, 1000), fills: false };
    const shifted = { ...scene, bodies: [moved, photo, lower], target: moved };
    expect(at(shifted, 400, 500)).toEqual(["element c person", "c"]);
    expect(at(shifted, 900, 500)).toEqual(["body w", "c"]);
    // One that shows something nearly everywhere, or a small one, has a frame that people see: all in
    // it is its own.
    const card = { ...moved, cover: coverOf([9, 9, 9, 9, 9, 9, 9, 9, 0, 9]) };
    expect(at({ ...shifted, bodies: [card, photo, back], target: card }, 850, 500)).toEqual([
      "body w",
      "w",
    ]);
    const small = { ...words, corners: box(100, 0, 600, 600), ...PART };
    const beside = { ...scene, bodies: [small, photo, back], target: small };
    expect(at(beside, 400, 500)).toEqual(["body w", "w"]);
    // Nobody knows yet what it shows: a press waits for that where it is large.
    const press = (target: Body) => {
      const { cover: _, ...unknown } = target;
      return unsure({ ...scene, bodies: [unknown, back], target: unknown }, 400, 500);
    };
    expect(press(moved)).toEqual(["body w", true]);
    expect(press(small)).toEqual(["body w", false]);
  });

  it("has a frame around what it shows, and not around all of the picture", () => {
    const frame = box(700, 0, 100, 1000);
    const named = { ...words, name: "标题", frame };
    const scene = { ...sceneOf(), bodies: [named, back], target: undefined };
    expect(framedBy(scene, on(scene, 750, 500))).toEqual({ name: "标题", corners: frame });
    expect(framedBy(scene, on(scene, 900, 500))).toBeUndefined();
    // Nothing until it is known where it shows something: it may be clear here.
    const { cover: _, ...early } = named;
    const unknown = { ...scene, bodies: [early, back] };
    expect(on(unknown, 750, 500)).toBe("body w");
    expect(framedBy(unknown, "body w")).toBeUndefined();
  });
});

describe("what is in a clip that was pressed before it was known", () => {
  const person = element("person", box(200, 100, 400, 800));

  it("is something in it, and no handle that came up there", () => {
    const [grip] = [{ id: "c rotate", role: "rotate", at: { x: 400, y: 500 } } as Grip];
    const scene = { ...sceneOf(person), grips: [grip] };
    expect(on(scene, 400, 500)).toBe("c rotate");
    expect(pickInside(scene, "c", { x: 400, y: 500 })?.what).toBe("element c person");
    expect(pickInside(scene, "c", { x: 900, y: 500 })).toBeUndefined();
    expect(pickInside(scene, "other", { x: 400, y: 500 })).toBeUndefined();
  });
});
