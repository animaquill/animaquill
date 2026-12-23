import type { ClipState, CommandFailure } from "@animaquill/core";
import { SOUND_TEMPLATES, choicesOf } from "@animaquill/scene-kit";
import { describe, expect, it, vi } from "vitest";
import type { Audition } from "../audition/player.ts";
import { TimelineEditor } from "../timeline/editor.ts";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { SOUND_CHOICES, SoundTemplates, soundFollows } from "./sound-templates.ts";

/** A project with a scene of 20 seconds, and the sounds that come with the editor. */
async function setup(seconds = 20) {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("声音");
  const store = session.store;
  if (!store) throw new Error("no project");
  const commandFailed = vi.fn<(failure: CommandFailure) => void>();
  const settings = { load: async () => undefined, save: async () => {}, listen: () => () => {} };
  const timeline = new TimelineEditor(session, memoryWindow(), settings, { commandFailed });
  await timeline.load();
  timeline.setViewport(1000, 400);
  const open = vi.fn<Audition["open"]>();
  const push = vi.fn();
  const sounds = new SoundTemplates({
    session,
    timeline,
    audition: { open },
    notifications: { push },
    t: ((key: string) => key) as never,
  });
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  const main = () => store.getState().timelines["main"]!;
  if (seconds > 0) {
    run("track.add", { timeline: "main", id: "v", kind: "video" });
    const source = { kind: "color", color: "#000000" };
    run("clip.add", {
      timeline: "main",
      track: "v",
      id: "film",
      start: "0",
      duration: String(seconds),
      source,
    });
  }
  const clip = (id: string | undefined) => main().clips[id ?? ""] as ClipState;
  /** Gives a clip another sound, as the properties do. */
  const change = (id: string, path: string, value: string) => {
    const edits = [{ owner: { clip: id }, path, op: "set" as const, value }];
    const edit = { type: "property.edit", params: { timeline: "main", edits } };
    const more = soundFollows(store.getState(), "main", edits);
    const result = store.executeBatch([edit, ...more]);
    if (!result.ok) throw new Error(result.error.code);
  };
  return { store, timeline, sounds, open, run, main, clip, change, commandFailed };
}

describe("the sounds that come with the editor", () => {
  it("are one each: four moods and eight effects, with how long each effect is", () => {
    expect(SOUND_CHOICES).toHaveLength(12);
    for (const { template, choice, seconds } of SOUND_CHOICES) {
      expect(choicesOf(template)).toContain(choice);
      expect(seconds === undefined).toBe(template.id === "music");
    }
  });

  it("go at the playhead in one step: music to the end of the film, effects on another track", async () => {
    const { store, timeline, sounds, clip, main, commandFailed } = await setup();
    timeline.seek(5 * 30);
    const music = await sounds.add("music/明亮");
    const effect = await sounds.add("sfx/弹出");
    const bgm = clip(music?.clips[0]);
    const pop = clip(effect?.clips[0]);
    expect(bgm).toMatchObject({
      start: "5",
      duration: "15",
      name: "配乐 · 明亮",
      source: { kind: "sound", sound: "music" },
      properties: { "param.mood": "明亮", "audio.volume": -4 },
    });
    expect(pop).toMatchObject({
      start: "5",
      duration: "0.2",
      name: "弹出",
      properties: { "param.kind": "弹出" },
    });
    expect(main().tracks[bgm.track]?.kind).toBe("audio");
    expect(pop.track).not.toBe(bgm.track);
    expect(commandFailed).not.toHaveBeenCalled();
    store.undo();
    store.undo();
    expect(store.getState().sounds).toEqual({});
    expect(Object.keys(main().clips)).toEqual(["film"]);
  });

  it("share one sound of the project, and its track where that is free", async () => {
    const { store, timeline, sounds, clip, main, run } = await setup();
    const first = clip((await sounds.add("sfx/弹出"))?.clips[0]);
    timeline.seek(60);
    const second = clip((await sounds.add("sfx/叮"))?.clips[0]);
    expect(second.source).toEqual(first.source);
    expect(second.track).toBe(first.track);
    // At the same moment there is no room there.
    const third = clip((await sounds.add("sfx/落地"))?.clips[0]);
    expect(third.track).not.toBe(first.track);
    expect(Object.keys(store.getState().sounds)).toEqual(["sfx"]);

    // A sound whose code somebody changed is theirs, and stays as it is.
    run("file.write", { path: "sounds/sfx/sfx.js", text: "aq.sound(() => []);" });
    const other = clip((await sounds.add("sfx/闪光"))?.clips[0]);
    expect(other.source).not.toEqual(first.source);
    expect(Object.keys(store.getState().sounds)).toHaveLength(2);
    expect(main().clips[first.id]).toBe(first);
  });

  it("leaves tracks alone that people set up for something else, and goes under a voice", async () => {
    const { sounds, clip, run } = await setup();
    run("track.add", { timeline: "main", id: "voice", kind: "audio", name: "旁白" });
    const alone = clip((await sounds.add("music/平静"))?.clips[0]);
    expect(alone.track).not.toBe("voice");
    run("asset.add", {
      id: "talk",
      asset: { kind: "audio", path: "assets/a.wav", hash: "sha256-a" },
    });
    run("clip.add", {
      timeline: "main",
      track: "voice",
      start: "0",
      duration: "3",
      source: { kind: "audio", media: { asset: "talk" } },
    });
    const under = clip((await sounds.add("music/紧张"))?.clips[0]);
    expect(under.properties).toMatchObject({ "audio.volume": -18 });
  });

  it("is for all of a film that has just ended, for half a minute without one, and comes round again in a long one", async () => {
    const { timeline, sounds, clip } = await setup();
    timeline.seek(20 * 30);
    expect(clip((await sounds.add("music/平静"))?.clips[0])).toMatchObject({
      start: "0",
      duration: "20",
    });
    const empty = await setup(0);
    expect(empty.clip((await empty.sounds.add("music/平静"))?.clips[0])).toMatchObject({
      start: "0",
      duration: "30",
    });
    const long = await setup(700);
    expect(long.clip((await long.sounds.add("music/平静"))?.clips[0])).toMatchObject({
      duration: "700",
      loop: true,
      properties: { "param.duration": 700 / 3, "param.mood": "平静" },
    });
  });

  it("goes where it was dropped, on the track there or else on one of its own", async () => {
    const { sounds, clip, run, timeline } = await setup();
    run("track.add", { timeline: "main", id: "a", kind: "audio", name: "我的" });
    const row = timeline.model!.rows.find(({ id }) => id === "a")!;
    const lane = row.top + row.height / 2;
    const first = clip((await sounds.add("music/好奇", { lane, seconds: 4 }))?.clips[0]);
    expect(first).toMatchObject({ track: "a", start: "4", duration: "16" });
    const second = clip((await sounds.add("sfx/叮", { lane, seconds: 6 }))?.clips[0]);
    expect(second).toMatchObject({ start: "6", duration: "1.5" });
    expect(second.track).not.toBe("a");
  });

  it("plays one before the project has it, as its card shows it", async () => {
    const { store, sounds, open } = await setup();
    const [music, effect] = [SOUND_CHOICES[1]!, SOUND_CHOICES[4]!];
    sounds.open(music);
    expect(open).not.toHaveBeenCalled();
    await sounds.load();
    sounds.open(music);
    sounds.open(effect);
    const [first, second] = open.mock.calls.map(([target, options]) => {
      const { params, entry } = options!.state!.sounds[target.id]!;
      expect(options?.state?.files[`sounds/${target.id}/${entry}`]).toContain("aq.sound(");
      return Object.fromEntries((params ?? []).map((one) => [one.id, one.default]));
    });
    expect(first).toMatchObject({ mood: music.choice, duration: 12 });
    expect(second).toEqual({ kind: effect.choice, duration: effect.seconds });
    expect(store.getState().sounds).toEqual({});
  });
});

describe("another sound for a clip", () => {
  it("changes its name and its length with it, up to the next clip", async () => {
    const { sounds, timeline, clip, change, store } = await setup();
    const id = (await sounds.add("sfx/弹出"))!.clips[0]!;
    change(id, "param.kind", "叮");
    expect(clip(id)).toMatchObject({ name: "叮", duration: "1.5" });
    store.undo();
    expect(clip(id)).toMatchObject({ name: "弹出", duration: "0.2" });
    timeline.seek(15);
    await sounds.add("sfx/点击");
    change(id, "param.kind", "闪光");
    expect(clip(id)).toMatchObject({ name: "闪光", duration: "0.5" });
  });

  it("leaves a name and a length that people gave it", async () => {
    const { sounds, clip, change, run } = await setup();
    const id = (await sounds.add("sfx/打字"))!.clips[0]!;
    run("clip.update", { timeline: "main", clip: id, changes: { name: "敲标题" } });
    run("clip.trim", { timeline: "main", clip: id, end: "3" });
    change(id, "param.kind", "叮");
    expect(clip(id)).toMatchObject({ name: "敲标题", duration: "3" });
    const music = (await sounds.add("music/平静"))!.clips[0]!;
    change(music, "param.mood", "紧张");
    expect(clip(music)).toMatchObject({ name: "配乐 · 紧张", duration: "20" });
    change(music, "param.key", "G");
    expect(clip(music).name).toBe("配乐 · 紧张");
  });

  it("knows the name of every group that there is", () => {
    expect(SOUND_TEMPLATES.map(({ group }) => group)).toEqual(["music", "effects"]);
  });
});
