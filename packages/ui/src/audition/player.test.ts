import { ProjectStore } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Audition, type AuditionSound } from "./player.ts";

/** A sound card and a screen whose time only goes on when told. */
function clockwork() {
  let now = 1000;
  let frames: (() => void)[] = [];
  vi.stubGlobal("requestAnimationFrame", (each: () => void) => frames.push(each));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  return {
    now: () => now,
    pass(ms: number) {
      now += ms;
      const due = frames;
      frames = [];
      for (const each of due) each();
    },
  };
}

function project() {
  const store = ProjectStore.create(createProject({ name: "试听" }));
  for (const [id, duration] of [
    ["one", "4"],
    ["two", "2"],
  ] as const) {
    const asset = { kind: "audio", path: `assets/${id}.wav`, info: { duration } } as const;
    store.execute({ type: "asset.add", params: { id, asset } });
  }
  const manifest = { name: "场景", entry: "index.html", runtime: 1 } as const;
  const files = { "index.html": "<p>动</p>" };
  store.execute({ type: "scene.add", params: { id: "scene", manifest, files } });
  return store.getState();
}

describe("playing something on its own", () => {
  let clock: ReturnType<typeof clockwork>;
  let made: boolean;
  const play = vi.fn<AuditionSound["play"]>();
  const stop = vi.fn<AuditionSound["stop"]>();
  const quiet = vi.fn<() => void>();
  let audition: Audition;
  const open = (id: string, loop = false) => {
    const player = audition.open({ kind: "asset", id }, { loop });
    if (!player) throw new Error("Nothing to play");
    return player;
  };
  const ready = () => new Promise((resolve) => setTimeout(resolve));

  beforeEach(() => {
    vi.clearAllMocks();
    clock = clockwork();
    made = true;
    const state = project();
    audition = new Audition({
      state: () => state,
      quiet,
      sound: { now: clock.now, ready: async () => made, play, stop },
    });
  });

  it("goes along with the clock of the sound, to its end, and starts over from there", async () => {
    const player = open("one");
    player.play();
    expect(player.getSnapshot()).toMatchObject({ playing: false, waiting: true });
    // The timeline stops: only one thing sounds at a time.
    expect(quiet).toHaveBeenCalledOnce();
    await ready();
    expect(play).toHaveBeenCalledWith(player.plan, 0, 1000);
    clock.pass(1500);
    expect(player.seconds).toBeCloseTo(1.5);
    clock.pass(3000);
    expect(player.seconds).toBe(4);
    expect(player.getSnapshot().playing).toBe(false);
    expect(stop).toHaveBeenCalled();
    expect(audition.current).toBeUndefined();
    player.play();
    await ready();
    expect(player.seconds).toBe(0);
  });

  it("stops what plays when something else starts", async () => {
    const one = open("one");
    const two = open("two");
    one.play();
    await ready();
    two.play();
    await ready();
    expect(one.getSnapshot().playing).toBe(false);
    expect(audition.current).toBe(two);
    audition.stop();
    expect(two.getSnapshot().playing).toBe(false);
  });

  it("goes round where it should, and where people put it", async () => {
    const player = open("two", true);
    player.play();
    await ready();
    clock.pass(2100);
    expect(player.getSnapshot().playing).toBe(true);
    expect(player.seconds).toBe(0);
    player.seek(1.25);
    expect(play).toHaveBeenLastCalledWith(player.plan, 1.25, clock.now());
    player.pause();
    player.seek(99);
    expect(player.seconds).toBe(2);
  });

  it("leaves the timeline and what sounds alone where a scene only moves aside", async () => {
    const one = open("one");
    one.play();
    await ready();
    quiet.mockClear();
    const scene = audition.open({ kind: "scene", id: "scene" }, { loop: true });
    scene?.play(true);
    await ready();
    expect(scene?.getSnapshot().playing).toBe(true);
    expect(quiet).not.toHaveBeenCalled();
    expect(one.getSnapshot().playing).toBe(true);
    scene?.dispose();
    // The sound is one for all of them: it goes on.
    expect(stop).not.toHaveBeenCalled();
    expect(audition.current).toBe(one);
    // Played by people, it takes over as anything does.
    scene?.play();
    expect(quiet).toHaveBeenCalledOnce();
    expect(one.getSnapshot().playing).toBe(false);
  });

  it("does not start any more once it is stopped while its sound is being made", async () => {
    const player = open("one");
    player.play();
    player.pause();
    await ready();
    expect(play).not.toHaveBeenCalled();
    expect(player.getSnapshot()).toEqual({ playing: false, waiting: false, failed: false });
  });

  it("says so where its sound could not be made", async () => {
    made = false;
    const player = open("one");
    player.play();
    await ready();
    expect(player.getSnapshot()).toEqual({ playing: false, waiting: false, failed: true });
    expect(play).not.toHaveBeenCalled();
  });

  it("tells the picture where it is, and that time goes on", async () => {
    const show = vi.fn<(seconds: number, playing: boolean, jump: boolean) => void>();
    const player = open("one");
    const detach = player.attach({ show } as never);
    expect(show).toHaveBeenLastCalledWith(0, false, true);
    player.play();
    await ready();
    expect(show).toHaveBeenLastCalledWith(0, true, true);
    clock.pass(500);
    expect(show).toHaveBeenLastCalledWith(0.5, true, false);
    detach();
    show.mockClear();
    clock.pass(500);
    expect(show).not.toHaveBeenCalled();
  });
});
