import { describe, expect, it } from "vitest";
import {
  PlaybackHealth,
  ScreenRate,
  type DrawnFrame,
  type PlayedSecond,
  type SceneNow,
} from "./health.ts";

const FRAME_MS = 1000 / 30;

/** A player whose clock goes along with the timeline, 30 frames a second. */
function player() {
  let now = 0;
  const said: PlayedSecond[] = [];
  const health = new PlaybackHealth(
    (second) => said.push(second),
    () => now,
  );
  const run = {};
  return {
    health,
    said,
    /** Plays frames from one to another. */
    play(
      from: number,
      to: number,
      each: {
        scene?: (frame: number) => Partial<SceneNow> | undefined;
        drew?: (frame: number) => Partial<DrawnFrame> | undefined;
        screens?: boolean;
      } = {},
    ) {
      for (let frame = from; frame <= to; frame += 1) {
        now += FRAME_MS;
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
    // The frame on its way may still say something.
    expect(said).toHaveLength(1);
    health.settle();
    expect(said).toEqual([
      expect.objectContaining({ from: 0, to: 25 / 30, judged: 0, asked: 0 }),
      expect.objectContaining({ from: 10, to: 325 / 30, judged: 0, asked: 0 }),
    ]);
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
    long.startOver();
    for (let at = 0; at <= 11; at += 1) long.asked(at / 5, FRAME_MS, []);
    long.stop();
    long.settle();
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
