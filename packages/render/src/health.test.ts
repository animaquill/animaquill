import { describe, expect, it } from "vitest";
import {
  PlaybackHealth,
  ScreenRate,
  type DrawnFrame,
  type FrameOnItsWay,
  type PlayedSecond,
  type SceneNow,
} from "./health.ts";

const FRAME_MS = 1000 / 30;

/** A player whose clock goes along with the timeline, 30 frames a second. */
function player({ isOpen = true } = {}) {
  let now = 0;
  const said: PlayedSecond[] = [];
  /** What a frame waits for that is on its way, and since when. */
  let onItsWay: { readonly since: number; readonly videos: readonly string[] } | undefined;
  const health = new PlaybackHealth(
    (second) => said.push(second),
    () => now,
    (): FrameOnItsWay | undefined => {
      if (!onItsWay) return undefined;
      const ms = now - onItsWay.since;
      const reads = onItsWay.videos.map((layer) => ({ layer, file: layer, ms, standIn: false }));
      return { ms, frameMs: FRAME_MS, reads };
    },
  );
  if (isOpen) health.opened();
  const run = {};
  return {
    health,
    said,
    /** A frame that started some time ago does not get there. */
    waitFor(video: string, waited = 0) {
      onItsWay = { since: now - waited, videos: [video] };
    },
    /** Plays frames from one to another. */
    play(
      from: number,
      to: number,
      each: {
        scene?: (frame: number) => Partial<SceneNow> | undefined;
        drew?: (frame: number) => Partial<DrawnFrame> | undefined;
        screens?: boolean;
        /** All of it is heard in the same moment, as what was said while a frame was drawn. */
        atOnce?: boolean;
      } = {},
    ) {
      for (let frame = from; frame <= to; frame += 1) {
        if (!each.atOnce) now += FRAME_MS;
        if (each.screens !== false) {
          health.screenFrame(now - FRAME_MS / 2);
          health.screenFrame(now);
        }
        const scene = each.scene?.(frame);
        const paces = scene
          ? [{ layer: "star", run, wanted: frame, shown: frame, pictures: frame, ...scene }]
          : [];
        health.asked(frame / 30, FRAME_MS, paces);
        const drew = each.drew ? each.drew(frame) : {};
        if (!drew) continue;
        health.drew({
          ms: 3,
          decodeMs: 1,
          frameMs: FRAME_MS,
          newPlace: true,
          reads: [],
          paints: new Map(),
          ...drew,
        });
      }
    },
  };
}

describe("how the preview keeps up while it plays", () => {
  it("is said for each second of the timeline, with nothing wrong when every frame came", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 95, { scene: () => ({}) });
    expect(said.map(({ from, to }) => [from, to])).toEqual([
      [0, 1],
      [1, 2],
      [2, 3],
    ]);
    for (const second of said.slice(1)) {
      expect(second).toMatchObject({ due: 30, asked: 30, drawn: 30, slow: [] });
      expect(second.scenes).toEqual([
        { layer: "star", drawn: 30, wanted: 30, seconds: expect.closeTo(1), behind: 0 },
      ]);
    }
  });

  it("says nothing about the first second after it starts, and after the playhead was moved", () => {
    const { health, said, play } = player();
    const never = { drew: () => undefined };
    health.startOver();
    play(0, 25, never);
    health.startOver();
    play(300, 325, never);
    health.stop();
    expect(said).toEqual([
      expect.objectContaining({ from: 0, to: 25 / 30, judged: 0, asked: 0 }),
      expect.objectContaining({ from: 10, to: 325 / 30, judged: 0, asked: 0 }),
    ]);
  });

  it("says nothing until the page showed a first whole picture, however long that takes", () => {
    // As with a compositor that takes the place of one that lost the graphics card while it played.
    const { health, said, play } = player({ isOpen: false });
    health.startOver();
    play(0, 100, { drew: () => undefined });
    health.opened();
    play(101, 101, { drew: () => ({ ms: 3000, decodeMs: 2990 }) });
    play(102, 185);
    expect(said.map(({ from, judged }) => [Math.floor(from), judged > 0])).toEqual([
      [0, false],
      [1, false],
      [2, false],
      [3, false],
      [4, true],
      [5, true],
    ]);
    expect(said[5]).toMatchObject({ asked: 30, drawn: 30, slow: [] });
  });

  it("says nothing either about what was said while that picture was drawn", () => {
    const { health, said, play } = player({ isOpen: false });
    const never = { drew: () => undefined };
    health.startOver();
    play(0, 40, never);
    health.opened();
    // Without a graphics card, the first one of all takes the longest.
    play(41, 41, { drew: () => ({ ms: 2500, paints: new Map([["blur", 2490]]) }) });
    play(42, 115, { ...never, atOnce: true, screens: false });
    expect(said.map(({ judged }) => judged)).toEqual([0, 0, 0]);
    play(116, 185);
    expect(said.at(-1)).toMatchObject({ from: 5, asked: 30, drawn: 30, slow: [] });
  });

  it("says how many frames were due where the page itself got to ask for fewer", () => {
    const said: PlayedSecond[] = [];
    const long = new PlaybackHealth(
      (second) => said.push(second),
      (() => {
        let now = 0;
        return () => (now += 1000);
      })(),
    );
    long.opened();
    long.startOver();
    for (let at = 0; at <= 11; at += 1) long.asked(at / 5, FRAME_MS, []);
    long.stop();
    expect(said[1]).toMatchObject({ from: 1, to: 2, due: 30, asked: 5 });
  });

  it("says the last second right when playing stops, with every frame done", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 55);
    health.stop();
    expect(said.map(({ to }) => to)).toEqual([1, 55 / 30]);
  });

  it("names the video that frames waited for", () => {
    const { health, said, play } = player();
    health.startOver();
    // One frame of three gets through, and the 4K video is what took the time.
    play(0, 93, {
      drew: (frame) =>
        frame % 3 === 0
          ? {
              ms: 100,
              decodeMs: 95,
              reads: [
                { layer: "sky", file: "4k", ms: 94, standIn: false },
                { layer: "logo", file: "small", ms: 4, standIn: false },
              ],
            }
          : undefined,
    });
    expect(said[2]).toMatchObject({ asked: 30, drawn: 10, scenes: [] });
    expect(said[2]?.slow).toMatchObject([{ kind: "decode", layer: "sky", standIn: false }]);
  });

  // The frame may never get there, as where somebody moves the playhead.
  it("names the video that the frame on its way waits for as soon as a second is over", () => {
    const { health, said, play, waitFor } = player();
    const never = { drew: () => undefined };
    health.startOver();
    play(0, 62);
    waitFor("sky");
    play(63, 121, never);
    expect(said.slice(2)).toMatchObject([
      { from: 2, to: 3, drawn: 2, slow: [{ kind: "decode", layer: "sky", standIn: false }] },
      { from: 3, to: 4, drawn: 0, slow: [{ kind: "decode", layer: "sky", standIn: false }] },
    ]);
    expect(said[3]?.slow[0]?.ms).toBeCloseTo(59 * FRAME_MS, 0);
  });

  it.each([
    ["stops", ({ health }: ReturnType<typeof player>) => health.stop()],
    ["goes on elsewhere", ({ health }: ReturnType<typeof player>) => health.startOver()],
    ["stood still for a while", ({ play }: ReturnType<typeof player>) => play(400, 400)],
  ])("names it for the last moments as well where playing %s", (_, end) => {
    const played = player();
    played.health.startOver();
    played.play(0, 62);
    played.waitFor("sky");
    played.play(63, 80, { drew: () => undefined });
    expect(played.said).toHaveLength(2);
    end(played);
    expect(played.said).toHaveLength(3);
    expect(played.said[2]).toMatchObject({
      to: 80 / 30,
      asked: 20,
      drawn: 2,
      slow: [{ kind: "decode", layer: "sky" }],
    });
  });

  it.each([
    ["does not blame", "is not late yet", FRAME_MS - 1, 0],
    ["blames", "is late by now", FRAME_MS, 1],
  ])("%s a frame that %s", (_, __, waited, blamed) => {
    const { health, said, play, waitFor } = player();
    health.startOver();
    play(0, 80);
    waitFor("sky", waited);
    health.stop();
    expect(said.at(-1)).toMatchObject({ from: 2, drawn: 20 });
    expect(said.at(-1)?.slow).toHaveLength(blamed);
  });

  it("names what was drawn while time went on unheard, also for all of the seconds in between", () => {
    const { health, said, play, waitFor } = player();
    health.startOver();
    play(0, 45);
    // Without a graphics card a frame can take seconds to draw, and nothing is heard meanwhile.
    const late = { ms: 2200, decodeMs: 60, paints: new Map([["blur", 2100]]) };
    play(46, 46, { drew: () => late });
    play(47, 112, { drew: () => undefined, atOnce: true, screens: false });
    // The next one waits for a video as it stops, which is not what took the time.
    waitFor("sky", 100);
    health.stop();
    const slow = [{ kind: "draw", layer: "blur" }];
    expect(said.slice(1)).toMatchObject([
      { from: 1, slow, drawsLate: true },
      { from: 2, drawn: 0, slow, drawsLate: true },
      { from: 3, drawn: 0, slow, drawsLate: true },
    ]);
    expect(said.slice(1).map((second) => second.slow.length)).toEqual([1, 1, 1]);
  });

  // Time goes on while a frame waits, and what is asked for meanwhile is heard.
  it("does not blame a video that came late for the second after that", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 59);
    const sky = { layer: "sky", file: "sky", ms: 890, standIn: false };
    play(60, 60, { drew: () => ({ ms: 900, decodeMs: 890, reads: [sky] }) });
    play(61, 91);
    expect(said.slice(1).map(({ slow }) => slow.length)).toEqual([1, 0]);
  });

  it("does not blame a late frame for what is asked for once the next one started", () => {
    const { health, said, play, waitFor } = player();
    health.startOver();
    play(0, 44);
    play(45, 45, { drew: () => ({ ms: 900, decodeMs: 5, paints: new Map([["blur", 890]]) }) });
    waitFor("sky");
    play(46, 91, { drew: () => undefined });
    expect(said[1]?.slow.map(({ layer }) => layer)).toEqual(["blur", "sky"]);
    expect(said[2]?.slow.map(({ layer }) => layer)).toEqual(["sky"]);
  });

  it("says when drawing alone would be late as well, whatever took longer", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 60, { drew: () => ({ ms: 400, decodeMs: 390 }) });
    play(61, 90, { drew: (frame) => ({ ms: 400, decodeMs: frame % 2 === 0 ? 390 : 300 }) });
    health.stop();
    expect(said.map(({ drawsLate }) => drawsLate)).toEqual([undefined, undefined, true]);
  });

  it("names the clip that took most of the drawing, or none when it was no single one", () => {
    const { health, said, play } = player();
    health.startOver();
    const slowly = (paints: [string, number][]) => ({
      drew: (frame: number) =>
        frame % 2 === 0 ? { ms: 60, decodeMs: 2, paints: new Map(paints) } : undefined,
    });
    play(0, 60, slowly([["blur", 50], ["text", 1]])); // prettier-ignore
    play(61, 93, slowly([["blur", 9], ["text", 8]])); // prettier-ignore
    expect(said[1]?.slow).toMatchObject([{ kind: "draw", layer: "blur" }]);
    expect(said[2]?.slow.map(({ kind, layer }) => [kind, layer])).toEqual([["draw", undefined]]);
  });

  it("counts the pictures of a scene that goes slower than the project, while every frame came", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 93, {
      scene: (frame) => {
        const pictures = Math.floor(frame / 3);
        return { pictures, shown: pictures * 3 - 3 };
      },
    });
    expect(said[2]).toMatchObject({ asked: 30, drawn: 30 });
    expect(said[2]?.scenes).toEqual([
      { layer: "star", drawn: 10, wanted: 30, seconds: expect.closeTo(1), behind: 4 },
    ]);
  });

  it("says for how much of the second a scene was there, where that is not all of it", () => {
    const { health, said, play } = player();
    health.startOver();
    // It starts at 2.7 seconds.
    play(0, 93, {
      scene: (frame) => (frame < 81 ? undefined : { pictures: Math.floor(frame / 3) }),
    });
    expect(said[2]?.scenes).toEqual([
      expect.objectContaining({ drawn: 3, wanted: 9, seconds: expect.closeTo(0.3) }),
    ]);
  });

  it("asks no more of a scene than the screen shows", () => {
    const { health, said, play } = player();
    health.startOver();
    // A scene at 120 frames a second on a screen that shows 60.
    play(0, 150, { scene: (frame) => ({ wanted: frame * 4, pictures: frame * 2 }) });
    expect(said[3]?.scenes).toEqual([expect.objectContaining({ drawn: 60, wanted: 60 })]);
  });

  it("says nothing about scenes when the page got no frame of the screen, as behind others", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 93, { screens: false, scene: () => ({ pictures: 0 }) });
    expect(said[2]?.scenes).toEqual([]);
  });

  it("starts counting over when another run of a scene comes", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 45, { scene: () => ({}) });
    const run = {};
    play(46, 90, { scene: (frame) => ({ run, pictures: frame - 46 }) });
    expect(said[1]?.scenes).toEqual([expect.objectContaining({ drawn: 29, wanted: 29 })]);
  });

  it("says nothing about the rest of a second in which the editor stood still", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 40);
    play(55, 125);
    expect(said.map(({ from, to, judged }) => [from, to, judged > 0])).toEqual([
      [0, 1, false],
      // What is in between did not play.
      [1, 40 / 30, false],
      [55 / 30, 2, false],
      [2, 3, true],
      [3, 4, true],
    ]);
  });

  it("says nothing about a second in which what plays changed", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 70);
    health.spoil();
    play(71, 125);
    expect(said.map(({ judged }) => judged > 0)).toEqual([false, true, false, true]);
  });

  it("keeps what it saw before time went far on by itself, and starts over from there", () => {
    const { health, said, play } = player();
    const slowly = {
      drew: (frame: number) =>
        frame % 3 === 0
          ? {
              ms: 100,
              decodeMs: 95,
              reads: [{ layer: "sky", file: "4k", ms: 94, standIn: false }],
            }
          : {},
    };
    health.startOver();
    play(0, 80, slowly);
    // Another tab showed meanwhile, and the sound went on. The first frame there takes long.
    play(450, 450, {
      drew: () => ({
        ms: 900,
        decodeMs: 890,
        reads: [{ layer: "logo", file: "small", ms: 890, standIn: false }],
      }),
    });
    play(451, 540);
    expect(said.map(({ from, to, judged }) => [from, to, judged > 0])).toEqual([
      [0, 1, false],
      [1, 2, true],
      [2, 80 / 30, true],
      [15, 16, false],
      [16, 17, true],
    ]);
    expect(said[2]?.slow).toMatchObject([{ kind: "decode", layer: "sky" }]);
  });

  it("counts late frames of the editor for nobody: only what it asked for can be missing", () => {
    const { health, said, play } = player();
    health.startOver();
    play(0, 30);
    // The page of the editor asks for every other frame.
    for (let frame = 32; frame <= 92; frame += 2) play(frame, frame);
    expect(said[1]).toMatchObject({ asked: 15, drawn: 15 });
  });
});

describe("how many frames a second the screen shows", () => {
  it("is taken from the shortest times between two, whatever the page missed", () => {
    const screen = new ScreenRate();
    let at = 0;
    for (let index = 0; index < 60; index += 1) {
      at += index % 2 === 0 ? 1000 / 60 : 100;
      screen.note(at);
    }
    expect(Math.round(screen.perSecond ?? 0)).toBe(60);
  });

  it("is not known at first, nor counts what was between two times it played", () => {
    const screen = new ScreenRate();
    screen.note(0);
    screen.pause();
    screen.note(5000);
    expect(screen.perSecond).toBeUndefined();
  });
});
