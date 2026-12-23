import {
  ZERO,
  add,
  compare,
  createProject,
  formatTime,
  isAnimation,
  parseTime,
  readProject,
  rational,
  subtract,
  toSeconds,
  writeProject,
  type Rational,
} from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { clockRange, mediaAt, mediaMoment, timeMapOf } from "./clip-time.ts";
import {
  FUZZ,
  checkJoinsKept,
  randomCommand,
  randomFrom,
  openUnlocked,
  replica,
  seedIds,
  sync,
  type Random,
} from "./fuzz-support.ts";
import { clipEnd, clipOffset, clipStart, type ClipState, type TimelineState } from "./model.ts";
import { deepEqual } from "./patch.ts";
import { ProjectStore, type CommandCall } from "./store.ts";

/**
 * Speeds at random, between trims, cuts, slips, undo and redo. After each: it is all or nothing; no
 * clip gets lost, runs into another more than it did, or is shorter than a frame; clips whose speed
 * changed start where they did and show what they did, with their keys where the same shows; what a
 * ripple takes along keeps its order, and nothing shows past the end of its media; undo and redo
 * give back exactly what was there. Two devices that do this at once end up with the same project.
 *
 * `FUZZ_SEEDS` runs more or fewer seeds than the 60 of every check.
 */

const SEEDS = Array.from({ length: Number(process.env["FUZZ_SEEDS"] ?? 60) }, (_, i) => i + 1);
const MAIN = "timelines/main/timeline.json";
const VERSION = "timelines/main/overrides/language.en.json";
const FPS = 30n;
const MEDIA_SECONDS = 20;
const FRAME = rational(1n, FPS);
const frames = (count: number) => formatTime(rational(BigInt(count), FPS));
const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1, 1, 1.1, 1.25, 1.5, 2, 3, 3.7, 16, 100];
const main = (store: ProjectStore): TimelineState => store.getState().timelines["main"]!;
const lengthOf = (clip: ClipState) => parseTime(clip.duration);

function randomProject(random: Random): ProjectStore {
  const files = writeProject(createProject({ name: "随机变速" }));
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  manifest.languages = [{ id: "en", name: "English" }];
  files.set("animaquill.json", JSON.stringify(manifest));
  const timeline = JSON.parse(files.get(MAIN) as string);
  const overrides: Record<string, object> = {};
  let made = 0;
  const clipsOn = (kind: "video" | "audio" | "caption") => {
    const clips = [];
    let at = random.int(20);
    for (let index = 0; index < 8; index += 1) {
      made += 1;
      const id = `c${made}`;
      const duration = 12 + random.int(90);
      const offset = random.int(200);
      const still = kind === "video" && random.chance(0.4);
      const source =
        kind === "caption"
          ? {
              kind: "text",
              text: "字",
              words: [
                { text: "字", time: "0" },
                { text: "幕", time: frames(duration >> 1) },
              ],
            }
          : still
            ? { kind: "color", color: "#336699" }
            : { kind, media: { asset: "file" } };
      const own = still || kind === "caption" ? 0 : offset;
      const path = kind === "audio" ? "audio.volume" : "opacity";
      clips.push({
        id,
        start: frames(at),
        duration: frames(duration),
        ...(own > 0 && { offset: frames(own) }),
        source,
        ...(!still && kind !== "caption" && random.chance(0.15) && { loop: true }),
        ...(kind !== "caption" &&
          random.chance(0.6) && {
            properties: {
              [path]: {
                keys: [
                  { time: frames(own + random.int(10)), value: kind === "audio" ? -6 : 0.2 },
                  { time: frames(own + 11 + random.int(40)), value: kind === "audio" ? 0 : 1 },
                ],
                modifiers: [{ type: "noise", amount: 0.1, frequency: 1 + random.int(5), seed: 3 }],
              },
            },
          }),
        ...(kind === "video" && random.chance(0.3) && { exit: { type: "fade", duration: "0.2" } }),
      });
      if (random.chance(0.2)) overrides[id] = { duration: { value: frames(6 + random.int(80)) } };
      at += duration + (random.chance(0.7) ? 0 : random.int(30));
    }
    return clips;
  };
  const tracks = [
    { id: "V1", kind: "video", clips: clipsOn("video") },
    {
      id: "V2",
      kind: "video",
      clips: clipsOn("video"),
      ...(random.chance(0.2) && { locked: true }),
    },
    { id: "A1", kind: "audio", clips: clipsOn("audio") },
    { id: "C1", kind: "caption", clips: clipsOn("caption") },
  ];
  const joins = [];
  const first = tracks[0]!.clips;
  for (let index = 0; index + 1 < first.length; index += 1) {
    const [from, to] = [first[index]!, first[index + 1]!];
    const end = add(parseTime(from.start), parseTime(from.duration));
    if (compare(end, parseTime(to.start)) !== 0 || random.chance(0.5)) continue;
    joins.push({ id: `j${index}`, from: from.id, to: to.id, type: "fade", duration: "0.3" });
  }
  Object.assign(tracks[0]!, joins.length > 0 && { joins });
  timeline.tracks = tracks;
  timeline.sections = [
    { id: "s1", duration: "15" },
    { id: "s2", duration: "35" },
  ];
  timeline.markers = [{ id: "m1", time: "7" }];
  files.set(MAIN, JSON.stringify(timeline));
  files.set(VERSION, JSON.stringify({ clips: overrides }));
  files.set(
    "assets.json",
    JSON.stringify({
      assets: {
        file: {
          kind: "video",
          path: "assets/file.mp4",
          storage: "local",
          hash: "sha256-f",
          info: { duration: String(MEDIA_SECONDS) },
        },
      },
    }),
  );
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  return store;
}

function speedStep(timeline: TimelineState, random: Random): CommandCall {
  const timed = Object.values(timeline.clips).filter(
    ({ source }) => source.kind === "video" || source.kind === "audio",
  );
  const count = 1 + (random.chance(0.3) ? random.int(3) : 0);
  const clips = [
    ...new Set(Array.from({ length: count }, () => random.pick(timed)?.id ?? "none")),
  ].toSorted();
  const ripple = random.chance(0.75);
  return {
    type: "clip.setSpeed",
    params: {
      timeline: "main",
      clips,
      ...(clips.length === 1 && random.chance(0.2)
        ? { duration: frames(10 + random.int(80)) }
        : { speed: random.pick(SPEEDS) }),
      ...(random.chance(0.25) && { reverse: random.chance(0.6) }),
      ...(random.chance(0.2) && { keys: "keep" }),
      ...(ripple && { ripple }),
      ...(ripple && random.chance(0.2) && { rippleTracks: ["C1", "V1"] }),
    },
  };
}

function otherStep(timeline: TimelineState, random: Random): CommandCall {
  const clip = random.pick(Object.keys(timeline.clips).toSorted()) ?? "none";
  const own = timeline.clips[clip];
  const inside = own
    ? formatTime(add(clipStart(own), rational(BigInt(1 + random.int(20)), FPS)))
    : "1";
  const params = { timeline: "main" };
  return random.pick<CommandCall>([
    { type: "clip.split", params: { ...params, clip, at: inside } },
    { type: "clip.trim", params: { ...params, clip, start: inside } },
    {
      type: "clip.trim",
      params: {
        ...params,
        clip,
        end: own ? formatTime(subtract(clipEnd(own), rational(BigInt(random.int(9)), FPS))) : "2",
      },
    },
    { type: "clip.slip", params: { ...params, clips: [clip], by: String(random.int(5) - 2) } },
    {
      type: "clip.setProperty",
      params: { ...params, clip, path: "transform.x", value: random.int(9) },
    },
  ])!;
}

function shared(a: ClipState, b: ClipState): Rational {
  const from = compare(clipStart(a), clipStart(b)) >= 0 ? clipStart(a) : clipStart(b);
  const to = compare(clipEnd(a), clipEnd(b)) <= 0 ? clipEnd(a) : clipEnd(b);
  return compare(to, from) > 0 ? subtract(to, from) : ZERO;
}

/** What holds for a timeline after any step of these. */
function checkTimeline(store: ProjectStore, before: TimelineState, about: unknown): void {
  const after = main(store);
  const clips = Object.values(after.clips);
  const say = JSON.stringify(about);
  for (const clip of clips) {
    expect(compare(clipStart(clip), ZERO) >= 0, `${say} ${clip.id} start`).toBe(true);
    expect(compare(clipOffset(clip), ZERO) >= 0, `${say} ${clip.id} offset`).toBe(true);
    const { from, to } = clockRange(store.getState(), clip);
    if (from) expect(compare(clipOffset(clip), from) >= 0, `${say} ${clip.id} from`).toBe(true);
    const end = add(clipOffset(clip), lengthOf(clip));
    const known = before.clips[clip.id];
    // Shorter than a frame it cannot get, even where its media is over sooner.
    if (to && known && compare(lengthOf(clip), FRAME) > 0) {
      expect(compare(end, to) <= 0, `${say} ${clip.id} to ${formatTime(end)}`).toBe(true);
    }
    for (const value of Object.values(clip.properties ?? {})) {
      if (!isAnimation(value)) continue;
      const times = value.keys.map(({ time }) => parseTime(time));
      for (const [index, time] of times.entries()) {
        expect(compare(time, ZERO) >= 0, `${say} ${clip.id} key`).toBe(true);
        if (index > 0) expect(compare(time, times[index - 1]!)).toBeGreaterThan(0);
      }
    }
  }
  const sorted = clips.toSorted((a, b) => compare(clipStart(a), clipStart(b)));
  for (const track of Object.keys(after.tracks)) {
    const own = sorted.filter((clip) => clip.track === track);
    own.slice(1).forEach((clip, index) => {
      const overlap = shared(own[index]!, clip);
      expect(compare(overlap, ZERO), `${say} ${own[index]!.id} ${clip.id} overlap`).toBe(0);
    });
  }
}

/** What a change of speed promises about the clips it is about. */
function checkSpeed(call: CommandCall, before: TimelineState, after: TimelineState): void {
  const { clips, speed, keys, ripple } = call.params as {
    clips: string[];
    speed?: number;
    keys?: string;
    ripple?: boolean;
  };
  const say = JSON.stringify(call);
  expect(Object.keys(after.clips).toSorted(), say).toEqual(Object.keys(before.clips).toSorted());
  for (const id of clips) {
    const [was, now] = [before.clips[id]!, after.clips[id]!];
    if (!ripple) expect(now.start, say).toBe(was.start);
    if (speed !== undefined) expect(now.time?.speed ?? 1, say).toBe(speed);
    const first = (clip: ClipState) => mediaMoment(clip.time, clipOffset(clip));
    const turned = (was.time?.reverse === true) !== (now.time?.reverse === true);
    if (!turned) expect(compare(first(was), first(now)), say).toBe(0);
    expect(compare(lengthOf(now), FRAME) >= 0, say).toBe(true);
    // Its end is where it was, up to a frame of the timeline.
    const until = (clip: ClipState) =>
      toSeconds(
        clip.time?.until === undefined
          ? mediaMoment(clip.time, add(clipOffset(clip), lengthOf(clip)))
          : parseTime(clip.time.until),
      );
    const rate = (now.time?.speed as number | undefined) ?? 1;
    const ends = [until(was), toSeconds(first(was))] as const;
    const [end, start] = turned ? [ends[1], ends[0]] : ends;
    expect(Math.abs(end - until(now)), say).toBeLessThanOrEqual(rate / 30 + 1e-9);
    // Backwards it starts at the end of what it showed, as exactly as that is known.
    const slack = turned ? ((was.time?.speed as number | undefined) ?? 1) / 30 : 0;
    expect(Math.abs(start - toSeconds(first(now))), say).toBeLessThanOrEqual(slack + 1e-9);
    if (keys === "keep") continue;
    for (const [path, value] of Object.entries(was.properties ?? {})) {
      if (!isAnimation(value)) continue;
      const next = now.properties?.[path];
      if (next === undefined || !isAnimation(next)) throw new Error(`${say} ${path}`);
      value.keys.forEach((key, index) => {
        const moment = toSeconds(parseTime(next.keys[index]!.time));
        const old = toSeconds(parseTime(key.time));
        if (turned) {
          // What is around it is where it was from its start on, slower or faster.
          const ratio = ((was.time?.speed as number | undefined) ?? 1) / rate;
          const since = old - toSeconds(clipOffset(was));
          expect(moment - toSeconds(clipOffset(now)), say).toBeCloseTo(since * ratio, 6);
          return;
        }
        const shown = mediaAt(timeMapOf(was), old);
        expect(mediaAt(timeMapOf(now), moment), `${say} ${path}`).toBeCloseTo(shown, 6);
      });
    }
  }
  if (!ripple) {
    for (const [id, clip] of Object.entries(before.clips)) {
      if (!clips.includes(id)) expect(after.clips[id], say).toEqual(clip);
    }
    return;
  }
  // What starts after something else on its track still does.
  const order = (timeline: TimelineState, track: string) =>
    Object.values(timeline.clips)
      .filter((clip) => clip.track === track)
      .toSorted((a, b) => compare(clipStart(a), clipStart(b)))
      .map(({ id }) => id);
  for (const track of Object.keys(before.tracks)) {
    expect(order(after, track), say).toEqual(order(before, track));
  }
}

describe.each(SEEDS)("speeds at random, seed %i", FUZZ, (seed) => {
  it("do all or nothing, and keep what they promise", () => {
    seedIds(seed);
    const random = randomFrom(seed);
    const store = randomProject(random);
    checkTimeline(store, main(store), "as it was made");
    let done = 0;
    for (let round = 0; round < 25; round += 1) {
      const before = store.getState();
      const timeline = main(store);
      const isSpeed = random.chance(0.6);
      const call = isSpeed ? speedStep(timeline, random) : otherStep(timeline, random);
      const result = store.execute(call);
      if (!result.ok) {
        expect(store.getState(), JSON.stringify(call)).toBe(before);
        continue;
      }
      if (isSpeed) {
        done += 1;
        checkSpeed(call, timeline, main(store));
        checkJoinsKept(timeline, main(store), call);
      }
      checkTimeline(store, timeline, call);
      const after = store.getState();
      if (after === before) continue;
      store.undo();
      expect(deepEqual(store.getState(), before), JSON.stringify(call)).toBe(true);
      store.redo();
      expect(deepEqual(store.getState(), after), JSON.stringify(call)).toBe(true);
    }
    expect(done).toBeGreaterThan(2);
    const { files, problems } = store.exportFiles();
    expect(problems).toEqual([]);
    expect(readProject(files).problems.filter(({ severity }) => severity === "error")).toEqual([]);
  });

  it("back at its own speed, a clip that nobody trimmed is what it was", () => {
    seedIds(seed);
    const random = randomFrom(seed);
    const store = randomProject(random);
    const timeline = main(store);
    for (const clip of Object.values(timeline.clips)) {
      if (clip.source.kind !== "video" && clip.source.kind !== "audio") continue;
      let changed = 0;
      for (let round = 0; round < 4; round += 1) {
        const reverse = random.chance(0.4);
        const speed = random.pick(SPEEDS);
        const params = { timeline: "main", clips: [clip.id], speed, reverse };
        if (store.execute({ type: "clip.setSpeed", params }).ok) changed += 1;
      }
      const params = { timeline: "main", clips: [clip.id], speed: 1, reverse: false };
      const result = store.execute({ type: "clip.setSpeed", params });
      // Nothing moved in between, so there is room for it as there was.
      expect(result.ok, JSON.stringify(result)).toBe(true);
      const now = main(store).clips[clip.id]!;
      // All but a transition: one that a short clip had no room for got shorter.
      const { exit: _exit, ...kept } = now;
      const { exit: _was, ...was } = clip;
      expect(kept, `${clip.id} after ${changed}`).toEqual(was);
    }
  });

  it("on two devices at once with other edits, end up the same and valid", () => {
    seedIds(seed);
    const random = randomFrom(seed);
    const a = random.chance(0.5) ? randomProject(random) : openUnlocked();
    const b = replica(a);
    for (let round = 0; round < 30; round += 1) {
      const store = random.chance(0.5) ? a : b;
      const roll = random.int(100);
      if (roll < 10) store.undo();
      else if (roll < 15) store.redo();
      else if (roll < 55) store.execute(speedStep(main(store), random));
      else store.execute(randomCommand(store, random));
      if (random.chance(0.15)) sync(a, b);
    }
    sync(a, b);
    sync(a, b);
    expect(deepEqual(a.getState(), b.getState())).toBe(true);
    expect(deepEqual(new ProjectStore(a.doc).getState(), a.getState())).toBe(true);
    const { files, problems } = a.exportFiles();
    expect(problems).toEqual([]);
    expect(readProject(files).problems.filter(({ severity }) => severity === "error")).toEqual([]);
  });
});
