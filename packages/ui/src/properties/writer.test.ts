import { type ClipPropertyEdit, type CommandFailure } from "@animaquill/core";
import { describe, expect, it, vi } from "vitest";
import { orderedTracks } from "@animaquill/core";
import { trackClipId } from "../mixer/track-clip.ts";
import { TimelineEditor } from "../timeline/editor.ts";
import {
  MemoryLibrary,
  MemoryTrials,
  memoryAddress,
  memoryWindow,
} from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { TrialSession } from "./trial.ts";
import { PropertyWriter } from "./writer.ts";

async function setup({ trying = false } = {}) {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("属性");
  const store = session.store;
  if (!store) throw new Error("no project");
  const settings = {
    load: async (key: string) => (key === "trial" ? { version: 1, enabled: trying } : undefined),
    save: async () => {},
    listen: () => () => {},
  };
  const timeline = new TimelineEditor(session, memoryWindow(), settings, {
    commandFailed: vi.fn(),
  });
  const commandFailed = vi.fn<(failure: CommandFailure) => void>();
  const trials = new TrialSession(session, timeline, new MemoryTrials(), settings, {
    commandFailed,
    overwrote: vi.fn(),
    discarded: vi.fn(),
    setAside: vi.fn(),
    back: vi.fn(),
    asideDropped: vi.fn(),
    unsure: vi.fn(),
    restored: vi.fn(),
    dropped: vi.fn(),
    readFailed: vi.fn(),
    keepFailed: vi.fn(),
    keepRecovered: vi.fn(),
  });
  await trials.load();
  await trials.settle();
  const comparingMessage = vi.fn();
  const writer = new PropertyWriter(session, timeline, trials, {
    commandFailed,
    comparing: comparingMessage,
  });
  const state = () => store.getState().timelines["main"];
  const track = orderedTracks(state() as never).find(({ kind }) => kind === "video")?.id;
  const clip = { id: "c", start: "0", duration: "5", source: { kind: "color", color: "#ff0000" } };
  store.execute({ type: "clip.add", params: { timeline: "main", track, ...clip } });
  const value = (path: string) => state()?.clips["c"]?.properties?.[path];
  const shown = (path: string) => writer.getPreviewed().get("c")?.get(path);
  return {
    session,
    store,
    timeline,
    writer,
    trials,
    commandFailed,
    comparingMessage,
    value,
    shown,
    track,
  };
}

const owner = { clip: "c" };
const write = (value: number, time = "1", path = "transform.x"): ClipPropertyEdit => ({
  owner,
  path,
  op: "write",
  time,
  value,
});

describe("previewing", () => {
  it("shows a value and leaves the project alone", async () => {
    const { store, writer, shown, value } = await setup();
    const { revision } = store;
    writer.preview([write(10)]);
    expect(shown("transform.x")).toBe(10);
    expect(value("transform.x")).toBeUndefined();
    expect(store.revision).toBe(revision);
    expect(store.canUndo).toBe(true);
  });

  it("tells who is listening, every time", async () => {
    const { writer } = await setup();
    const listener = vi.fn();
    writer.subscribe(listener);
    writer.preview([write(10)]);
    writer.preview([write(20)]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("replaces what was shown before, instead of adding to it", async () => {
    const { writer, shown } = await setup();
    writer.preview([write(10), write(0.5, "1", "opacity")]);
    writer.preview([write(20)]);
    expect(shown("transform.x")).toBe(20);
    expect(shown("opacity")).toBeUndefined();
    expect(writer.getPreviewed().get("c")?.has("opacity")).toBe(false);
  });

  it("works from what the project holds, so a key lands between the others", async () => {
    const { writer, shown, store } = await setup();
    const keys = {
      keys: [
        { time: "0", value: 0 },
        { time: "2", value: 2 },
      ],
    };
    const edit = { owner, path: "transform.x", op: "set", value: keys };
    store.execute({ type: "property.edit", params: { timeline: "main", edits: [edit] } });
    writer.preview([write(9)]);
    expect(shown("transform.x")).toEqual({
      keys: [
        { time: "0", value: 0 },
        { time: "1", value: 9 },
        { time: "2", value: 2 },
      ],
    });
  });

  it("shows exactly what gets written", async () => {
    const { writer, shown, value, store } = await setup();
    const edit = { owner, path: "opacity", op: "setKey", time: "0", value: 1 } as const;
    store.execute({ type: "property.edit", params: { timeline: "main", edits: [edit] } });
    const edits = [write(0.5, "1/3", "opacity")];
    writer.preview(edits);
    const previewed = shown("opacity");
    writer.commit(edits);
    expect(value("opacity")).toEqual(previewed);
  });

  it("takes several edits of one property in order", async () => {
    const { writer, shown } = await setup();
    const x = { owner, path: "transform.x" };
    writer.preview([
      { ...x, op: "setKey", time: "0", value: 1 },
      { ...x, op: "write", time: "1", value: 2 },
    ]);
    expect(shown("transform.x")).toMatchObject({ keys: [{ time: "0" }, { time: "1" }] });
  });

  it("says what is moved on the picture, and nothing of what a control shows", async () => {
    const { writer } = await setup();
    writer.preview([write(10)], "picture");
    expect(writer.getOnPicture()).toBe(writer.getPreviewed());
    expect(writer.getOnPicture().get("c")?.get("transform.x")).toBe(10);
    writer.cancel();
    expect(writer.getOnPicture().size).toBe(0);
    writer.preview([write(20)]);
    expect(writer.getOnPicture().size).toBe(0);
    writer.preview([write(30)], "picture");
    writer.commit([write(30)]);
    expect(writer.getOnPicture().size).toBe(0);
  });

  it("can show that a property goes away", async () => {
    const { writer } = await setup();
    writer.preview([{ owner, path: "opacity", op: "clear" }]);
    expect(writer.getPreviewed().get("c")?.has("opacity")).toBe(true);
    expect(writer.getPreviewed().get("c")?.get("opacity")).toBeUndefined();
  });

  it("passes over a clip that is gone and a key that somebody took away", async () => {
    const { writer, shown } = await setup();
    writer.preview([
      { owner: { clip: "gone" }, path: "opacity", op: "clear" },
      { owner, path: "opacity", op: "removeKey", time: "9" },
      write(3),
    ]);
    expect(shown("transform.x")).toBe(3);
    expect(writer.getPreviewed().has("gone")).toBe(false);
  });
});

describe("cancelling", () => {
  it("goes back to the project, and tells who is listening", async () => {
    const { writer, value } = await setup();
    writer.preview([write(10)]);
    const listener = vi.fn();
    writer.subscribe(listener);
    writer.cancel();
    expect(writer.getPreviewed().size).toBe(0);
    expect(value("transform.x")).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("says nothing when nothing was shown", async () => {
    const { writer } = await setup();
    const listener = vi.fn();
    writer.subscribe(listener);
    writer.cancel();
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("committing", () => {
  it("writes, as one step, however many edits it is", async () => {
    const { store, writer, value } = await setup();
    expect(writer.commit([write(10), write(0.5, "1", "opacity")])).toBe(true);
    expect(value("transform.x")).toBe(10);
    expect(value("opacity")).toBe(0.5);
    store.undo();
    expect(value("transform.x")).toBeUndefined();
    expect(value("opacity")).toBeUndefined();
  });

  it("leaves one step after a whole drag", async () => {
    const { store, writer, value } = await setup();
    const steps = () => store.history.length;
    const before = steps();
    for (const position of [1, 2, 3, 4, 5]) writer.preview([write(position)]);
    expect(steps()).toBe(before);
    writer.commit([write(5)]);
    expect(steps()).toBe(before + 1);
    store.undo();
    expect(value("transform.x")).toBeUndefined();
  });

  it("ends the preview after the project has the value, so that nothing flashes", async () => {
    const { store, writer, value } = await setup();
    const order: string[] = [];
    store.subscribe(() => order.push(`project ${String(value("transform.x"))}`));
    writer.preview([write(1)]);
    writer.subscribe(() => order.push(`preview ${writer.getPreviewed().size}`));
    writer.commit([write(1)]);
    expect(order).toEqual(["project 1", "preview 0"]);
  });

  it("says when it fails, and still ends the preview", async () => {
    const { store, writer, commandFailed } = await setup();
    store.execute({
      type: "project.setTags",
      params: { tags: [{ name: "已发布", locked: true }] },
    });
    writer.preview([write(1)]);
    expect(writer.commit([write(1)])).toBe(false);
    expect(commandFailed).toHaveBeenCalledOnce();
    expect(writer.getPreviewed().size).toBe(0);
  });

  it("with nothing to write only ends the preview", async () => {
    const { store, writer, commandFailed } = await setup();
    const { revision } = store;
    writer.preview([write(1)]);
    expect(writer.commit([])).toBe(false);
    expect(writer.getPreviewed().size).toBe(0);
    expect(commandFailed).not.toHaveBeenCalled();
    expect(store.revision).toBe(revision);
  });
});

describe("while people try things out", () => {
  const trying = { trying: true };

  it("a step goes there, and the project stays as it is", async () => {
    const { store, writer, trials, value, shown } = await setup(trying);
    const { revision } = store;
    expect(writer.commit([write(10)])).toBe(true);
    expect(value("transform.x")).toBeUndefined();
    expect(store.revision).toBe(revision);
    expect(trials.getSnapshot().count).toBe(1);
    expect(shown("transform.x")).toBe(10);
  });

  it("the picture keeps it after the step", async () => {
    const { writer, shown } = await setup(trying);
    writer.preview([write(10)]);
    writer.commit([write(10)]);
    expect(shown("transform.x")).toBe(10);
  });

  it("a drag starts from what is being tried, not from what is saved", async () => {
    const { writer, shown, store } = await setup(trying);
    const key = { owner, path: "transform.x", op: "setKey", time: "0", value: 1 } as const;
    writer.commit([key]);
    writer.preview([write(9)]);
    expect(shown("transform.x")).toEqual({
      keys: [
        { time: "0", value: 1 },
        { time: "1", value: 9 },
      ],
    });
    expect(store.getState().timelines["main"]?.clips["c"]?.properties).toBeUndefined();
  });

  it("a drag that gets cancelled goes back to what is being tried", async () => {
    const { writer, shown } = await setup(trying);
    writer.commit([write(10)]);
    writer.preview([write(20)]);
    expect(shown("transform.x")).toBe(20);
    writer.cancel();
    expect(shown("transform.x")).toBe(10);
  });

  it("a drag on one property leaves the others in the picture", async () => {
    const { writer, shown } = await setup(trying);
    writer.commit([write(0.5, "1", "opacity")]);
    writer.preview([write(20)]);
    expect(shown("opacity")).toBe(0.5);
    expect(shown("transform.x")).toBe(20);
  });

  it("a drag on one clip leaves what is tried on the others in the picture", async () => {
    const { writer, shown, store, track } = await setup(trying);
    const clip = {
      id: "d",
      start: "9",
      duration: "1",
      source: { kind: "color", color: "#00ff00" },
    };
    store.execute({ type: "clip.add", params: { timeline: "main", track, ...clip } });
    writer.commit([{ owner: { clip: "d" }, path: "opacity", op: "set", value: 0.5 }]);
    writer.preview([write(20)]);
    expect(shown("transform.x")).toBe(20);
    expect(writer.getPreviewed().get("d")?.get("opacity")).toBe(0.5);
  });

  it("a hand has a property only where it moves it, not where a value is tried", async () => {
    const { writer, store, track } = await setup(trying);
    const color = { kind: "color", color: "#00ff00" };
    const clip = { id: "d", start: "9", duration: "1", source: color };
    store.execute({ type: "clip.add", params: { timeline: "main", track, ...clip } });
    writer.commit([{ owner: { clip: "d" }, path: "opacity", op: "set", value: 0.5 }]);
    expect(writer.draggedOn("opacity").size).toBe(0);
    writer.preview([write(0.4, "1", "opacity")]);
    expect([...writer.draggedOn("opacity")]).toEqual(["c"]);
    expect(writer.draggedOn("transform.x").size).toBe(0);
    writer.commit([write(0.4, "1", "opacity")]);
    expect(writer.draggedOn("opacity").size).toBe(0);
  });

  it("the picture hears about what happens to what is being tried", async () => {
    const { writer, trials, shown } = await setup(trying);
    writer.commit([write(10)]);
    const listener = vi.fn();
    writer.subscribe(listener);
    trials.discard();
    expect(listener).toHaveBeenCalled();
    expect(shown("transform.x")).toBeUndefined();
  });

  it("comparing shows the project, and going back shows what is being tried", async () => {
    const { writer, trials, shown } = await setup(trying);
    writer.commit([write(10)]);
    trials.toggleCompare();
    expect(writer.getPreviewed().size).toBe(0);
    trials.toggleCompare();
    expect(shown("transform.x")).toBe(10);
  });

  it("says when something cannot be tried, like when it cannot be written", async () => {
    const { store, writer, commandFailed, trials } = await setup(trying);
    store.execute({
      type: "project.setTags",
      params: { tags: [{ name: "已发布", locked: true }] },
    });
    expect(writer.commit([write(1)])).toBe(false);
    expect(commandFailed).toHaveBeenCalledOnce();
    expect(trials.getSnapshot().count).toBe(0);
  });

  it("what is being tried stays in charge after the setting went off", async () => {
    const { store, writer, trials, value, shown } = await setup(trying);
    writer.commit([write(10)]);
    trials.setEnabled(false);
    writer.commit([write(20)]);
    expect(value("transform.x")).toBeUndefined();
    expect(shown("transform.x")).toBe(20);
    trials.save();
    expect(value("transform.x")).toBe(20);
    writer.commit([write(30)]);
    expect(value("transform.x")).toBe(30);
    expect(store.canUndo).toBe(true);
  });
});

describe("automatic handles", () => {
  /** Keys at 0, 1 and 2 seconds, the one in the middle with handles the editor works out. */
  async function automatic(trying: boolean) {
    const setting = await setup({ trying });
    const keys = [
      { time: "0", value: 0, interp: "bezier" as const, out: [0.3, 0.3] as [number, number] },
      {
        time: "1",
        value: 10,
        interp: "bezier" as const,
        tangent: "auto" as const,
        out: [0.333333, 0.333333] as [number, number],
        in: [0.666667, 0.666667] as [number, number],
      },
      { time: "2", value: 20 },
    ];
    setting.store.execute({
      type: "property.edit",
      params: {
        timeline: "main",
        edits: [{ owner, path: "transform.x", op: "set", value: { keys } }],
      },
    });
    return setting;
  }

  const middle = (value: unknown) =>
    (value as { keys: { out?: number[]; in?: number[] }[] } | undefined)?.keys[1];

  it("follow what moves around them, on the way and in the same step", async () => {
    for (const trying of [false, true]) {
      const { writer, shown, value, store, trials } = await automatic(trying);
      const saved = JSON.stringify(value("transform.x"));
      const steps = store.history.length;
      writer.preview([write(40, "2")]);
      const previewed = middle(shown("transform.x"));
      // The rise after the key is three times the one before it: it leaves steeper than a line.
      expect(previewed?.out?.[1]).toBeLessThan(0.333333);
      expect(previewed?.in?.[1]).toBeLessThan(0.666667);
      writer.commit([write(40, "2")]);
      const after = trying ? trials.getValues().get("c")?.get("transform.x") : value("transform.x");
      expect(middle(after)).toEqual(previewed);
      expect((after as { keys: { value: number }[] }).keys[2]?.value).toBe(40);
      if (trying) {
        expect(trials.getSnapshot().count).toBe(1);
        trials.undo();
        expect(trials.getValues().get("c")?.get("transform.x")).toBeUndefined();
        expect(trials.canUndo).toBe(false);
      } else {
        // One step: one undo takes the value and the handles back together.
        expect(store.history.length).toBe(steps + 1);
        store.undo();
        expect(JSON.stringify(value("transform.x"))).toBe(saved);
      }
    }
  });

  it("are not written while people compare with what is saved, nor is anything else", async () => {
    const { writer, trials, store, comparingMessage } = await automatic(true);
    writer.commit([write(5, "1")]);
    const tried = JSON.stringify(trials.getValues().get("c")?.get("transform.x"));
    trials.toggleCompare();
    const { revision } = store;
    expect(writer.commit([write(30, "2")])).toBe(false);
    expect(comparingMessage).toHaveBeenCalledTimes(1);
    trials.toggleCompare();
    expect(JSON.stringify(trials.getValues().get("c")?.get("transform.x"))).toBe(tried);
    expect(store.revision).toBe(revision);
  });

  it("leave everything else as it is", async () => {
    const { writer, value } = await setup();
    const key = (time: string, number: number): ClipPropertyEdit => ({
      owner,
      path: "transform.x",
      op: "setKey",
      time,
      value: number,
    });
    writer.commit([key("0", 0), key("2", 20)]);
    writer.commit([write(5, "0"), write(15, "2")]);
    expect(value("transform.x")).toEqual({
      keys: [
        { time: "0", value: 5 },
        { time: "2", value: 15 },
      ],
    });
  });
});

describe("all captions of a track and a clip changed at once", () => {
  async function captioned(options?: { readonly trying?: boolean }) {
    const context = await setup(options);
    const { store, writer } = context;
    const run = (type: string, params: object) =>
      store.execute({ type, params: { timeline: "main", ...params } });
    run("track.add", { id: "cap", kind: "caption" });
    const source = { kind: "text", text: "字幕" };
    run("clip.add", { track: "cap", id: "k", start: "0", duration: "5", source });
    const ofTrack = () => {
      const track = store.getState().timelines["main"]?.tracks["cap"];
      return (track as { properties?: Record<string, unknown> }).properties?.["transform.y"];
    };
    /** Moves both down, as a drag of both does. */
    const move = () =>
      writer.commit([
        write(-40, "0", "transform.y"),
        { ...write(-40, "0", "transform.y"), owner: { clip: trackClipId("cap") } },
      ]);
    return { ...context, ofTrack, move };
  }

  it("is one step", async () => {
    const { store, value, ofTrack, move } = await captioned();
    move();
    expect([value("transform.y"), ofTrack()]).toEqual([-40, -40]);
    store.undo();
    expect([value("transform.y"), ofTrack()]).toEqual([undefined, undefined]);
    store.redo();
    expect([value("transform.y"), ofTrack()]).toEqual([-40, -40]);
  });

  it("tries the clip where people try things out, and writes the track", async () => {
    const { value, shown, ofTrack, move, trials } = await captioned({ trying: true });
    move();
    expect([value("transform.y"), ofTrack()]).toEqual([undefined, -40]);
    expect(shown("transform.y")).toBe(-40);
    expect(trials.getSnapshot().count).toBe(1);
  });
});

describe("a caption on a track that says how its captions look", () => {
  async function caption(trying = false) {
    const made = await setup({ trying });
    const { store } = made;
    const run = (type: string, params: object) =>
      store.execute({ type, params: { timeline: "main", ...params } });
    run("track.add", { id: "captions", kind: "caption" });
    run("clip.add", {
      id: "line",
      track: "captions",
      start: "0",
      duration: "3",
      source: { kind: "text", text: "字" },
    });
    run("property.edit", {
      edits: [
        { owner: { track: "captions" }, path: "transform.y", op: "set", value: -40 },
        { owner: { track: "captions" }, path: "opacity", op: "set", value: 0.6 },
      ],
    });
    const own = () => store.getState().timelines["main"]?.clips["line"]?.properties;
    return { ...made, own };
  }
  const line = { clip: "line" };

  it("gets only what was tried when that is saved", async () => {
    const { writer, trials, own } = await caption(true);
    writer.commit([{ owner: line, path: "opacity", op: "write", time: "1", value: 0.2 }]);
    expect(own()).toBeUndefined();
    trials.save();
    await vi.waitFor(() => expect(own()).toEqual({ opacity: 0.2 }));
  });

  it("starts automatic keys from what the track says", async () => {
    const { writer, own } = await caption();
    writer.setRecording(true);
    writer.commit([{ owner: line, path: "transform.y", op: "write", time: "1", value: 10 }]);
    expect(own()).toEqual({
      "transform.y": {
        keys: [expect.objectContaining({ time: "0", value: -40 }), { time: "1", value: 10 }],
      },
    });
  });
});

describe("automatic keys", () => {
  const keysOf = (value: unknown) =>
    (value as { keys: { time: string; value: unknown }[] }).keys.map(({ time, value: v }) => [
      time,
      v,
    ]);

  it("are off to begin with, and say when they go on and off", async () => {
    const { writer } = await setup();
    expect(writer.getRecording()).toBe(false);
    const listener = vi.fn();
    writer.subscribeRecording(listener);
    writer.toggleRecording();
    expect(writer.getRecording()).toBe(true);
    writer.setRecording(true);
    writer.setRecording(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("start off in a new window, whatever the one before did", async () => {
    const first = await setup();
    first.writer.setRecording(true);
    const second = await setup();
    expect(second.writer.getRecording()).toBe(false);
  });

  it("go off when another project opens", async () => {
    const { writer, session } = await setup();
    writer.setRecording(true);
    await session.create("另一个");
    expect(writer.getRecording()).toBe(false);
  });

  it("leave edits exactly as asked while off", async () => {
    const { writer, store } = await setup();
    const execute = vi.spyOn(store, "execute");
    const edits = [write(10), write(0.5, "2", "opacity")];
    writer.commit(edits);
    expect(execute.mock.calls[0]?.[0]).toEqual({
      type: "property.edit",
      params: { timeline: "main", edits },
    });
  });

  it("animate a property without keys from what it was at the first frame, in one step", async () => {
    const { writer, store, value } = await setup();
    store.execute({
      type: "property.edit",
      params: { timeline: "main", edits: [{ owner, path: "opacity", op: "set", value: 0.8 }] },
    });
    writer.setRecording(true);
    writer.commit([write(0.3, "2", "opacity"), write(50, "2")]);
    expect(keysOf(value("opacity"))).toEqual([
      ["0", 0.8],
      ["2", 0.3],
    ]);
    // Without a value of its own, it was its default.
    expect(keysOf(value("transform.x"))).toEqual([
      ["0", 0],
      ["2", 50],
    ]);
    store.undo();
    expect(value("opacity")).toBe(0.8);
    expect(value("transform.x")).toBeUndefined();
  });

  it("write only one key at the first frame", async () => {
    const { writer, value } = await setup();
    writer.setRecording(true);
    writer.commit([write(50, "0")]);
    expect(keysOf(value("transform.x"))).toEqual([["0", 50]]);
  });

  it("start at the first frame that the clip shows, where its start was trimmed", async () => {
    const { writer, value, store, track } = await setup();
    const clip = {
      id: "t",
      start: "6",
      duration: "2",
      offset: "1.5",
      source: { kind: "color", color: "#00ff00" },
    };
    store.execute({ type: "clip.add", params: { timeline: "main", track, ...clip } });
    writer.setRecording(true);
    writer.commit([{ owner: { clip: "t" }, path: "opacity", op: "write", time: "2.5", value: 0 }]);
    const saved = store.getState().timelines["main"]?.clips["t"]?.properties?.["opacity"];
    expect(keysOf(saved)).toEqual([
      ["1.5", 1],
      ["2.5", 0],
    ]);
    expect(value("opacity")).toBeUndefined();
  });

  it("write a key at the playhead only, where there are keys already", async () => {
    const { writer, value } = await setup();
    writer.commit([{ owner, path: "transform.x", op: "setKey", time: "1", value: 5 }]);
    writer.setRecording(true);
    writer.commit([write(9, "3")]);
    expect(keysOf(value("transform.x"))).toEqual([
      ["1", 5],
      ["3", 9],
    ]);
  });

  it("leave what keys do nothing for yet, and what cannot have keys, as values", async () => {
    const { writer, value } = await setup();
    writer.setRecording(true);
    writer.commit([
      write(3, "2", "audio.pitch"),
      { owner, path: "fit", op: "set", value: "cover" },
    ]);
    expect(value("audio.pitch")).toBe(3);
    expect(value("fit")).toBe("cover");
  });

  it("write keys of the volume and the pan of sound, which the mix follows", async () => {
    const { writer, value } = await setup();
    writer.setRecording(true);
    writer.commit([write(-6, "2", "audio.volume"), write(-0.5, "2", "audio.pan")]);
    expect(keysOf(value("audio.volume"))).toEqual([
      ["0", 0],
      ["2", -6],
    ]);
    expect(keysOf(value("audio.pan"))).toEqual([
      ["0", 0],
      ["2", -0.5],
    ]);
  });

  it("write a value that does not change as it is", async () => {
    const { writer, value } = await setup();
    writer.setRecording(true);
    writer.commit([write(1, "2", "opacity")]);
    expect(value("opacity")).toBe(1);
  });

  it("show the keys while dragging, and write them as one step at the end", async () => {
    const { writer, store, shown, value } = await setup();
    writer.setRecording(true);
    const { revision } = store;
    writer.preview([write(10, "2")]);
    writer.preview([write(20, "2")]);
    expect(keysOf(shown("transform.x"))).toEqual([
      ["0", 0],
      ["2", 20],
    ]);
    expect(store.revision).toBe(revision);
    writer.commit([write(30, "2")]);
    expect(keysOf(value("transform.x"))).toEqual([
      ["0", 0],
      ["2", 30],
    ]);
    store.undo();
    expect(value("transform.x")).toBeUndefined();
  });

  it("go into what is being tried, like anything else", async () => {
    const { writer, value, shown } = await setup({ trying: true });
    writer.setRecording(true);
    writer.commit([write(30, "2")]);
    expect(value("transform.x")).toBeUndefined();
    expect(keysOf(shown("transform.x"))).toEqual([
      ["0", 0],
      ["2", 30],
    ]);
    // What is being tried has keys now, so the next change is a key at the playhead only.
    writer.commit([write(40, "3")]);
    expect(keysOf(shown("transform.x"))).toEqual([
      ["0", 0],
      ["2", 30],
      ["3", 40],
    ]);
    expect(value("transform.x")).toBeUndefined();
  });
});

describe("what is being turned, which AI waits for", () => {
  it("is the clip, until it is written or taken back", async () => {
    const { writer, value } = await setup();
    expect(writer.heldObjects).toEqual([]);
    writer.preview([write(10)]);
    expect(writer.heldObjects).toEqual([{ kind: "clip", id: "c", timeline: "main" }]);
    writer.cancel();
    expect(writer.heldObjects).toEqual([]);
    writer.preview([write(10)]);
    writer.commit([write(20)]);
    expect(writer.heldObjects).toEqual([]);
    expect(value("transform.x")).toBe(20);
  });
});

describe("with the playhead away from the clip", () => {
  const add = async () => {
    const made = await setup();
    const { store, track, timeline } = made;
    const source = { kind: "color", color: "#00ff00" };
    const clip = { id: "later", start: "6", duration: "2", source };
    // The timeline is as long as what is on it, and the playhead goes no further.
    const last = { ...clip, id: "last", start: "20" };
    for (const one of [clip, last]) {
      store.execute({ type: "clip.add", params: { timeline: "main", track, ...one } });
    }
    timeline.seek(300);
    return made;
  };

  it("a value without keys changes, and the playhead stays", async () => {
    const { writer, value, timeline } = await add();
    writer.commit([write(10)]);
    expect(value("transform.x")).toBe(10);
    expect(timeline.frame).toBe(300);
  });

  it("a value with keys takes it to the nearest frame of the clip first", async () => {
    const { writer, value, timeline } = await add();
    writer.commit([{ owner, path: "transform.x", op: "setKey", time: "0", value: 0 }]);
    writer.preview([write(10, "4.95")]);
    // The clip is there from 0 to 5 seconds.
    const last = Math.round(5 * (timeline.model?.rate.fps ?? 0)) - 1;
    expect(timeline.frame).toBe(last);
    writer.commit([write(10, "4.95")]);
    expect(value("transform.x")).toMatchObject({ keys: [{ time: "0" }, { time: "4.95" }] });
  });

  it("stays where any of several clips has it", async () => {
    const { writer, store, timeline } = await add();
    const [here, there] = [{ clip: "later" }, owner];
    for (const one of [here, there]) {
      writer.commit([{ owner: one, path: "opacity", op: "setKey", time: "0", value: 1 }]);
    }
    const on = Math.round(6.5 * (timeline.model?.rate.fps ?? 0));
    timeline.seek(on);
    writer.commit([
      { owner: there, path: "opacity", op: "write", time: "4.95", value: 0.5 },
      { owner: here, path: "opacity", op: "write", time: "0.5", value: 0.5 },
    ]);
    expect(timeline.frame).toBe(on);
    expect(store.canUndo).toBe(true);
  });
});

describe("values that bring a font", () => {
  it("run with the fonts only where a scene starts to use one", async () => {
    const { store, session, timeline, trials, track } = await setup();
    const runFonts = vi.fn();
    const writer = new PropertyWriter(session, timeline, trials, {
      commandFailed: vi.fn(),
      comparing: vi.fn(),
      runFonts,
    });
    const text = '<script type="module">import "aq/kit"</script>';
    const manifest = {
      name: "s",
      entry: "index.html",
      runtime: 1,
      params: [
        {
          id: "theme",
          name: "主题",
          type: "choice",
          options: ["ink", "mint", "paper"],
          default: "ink",
        },
        { id: "title", name: "标题", type: "text", default: "标题" },
      ],
    };
    const source = { kind: "scene", scene: "s" };
    const clip = { timeline: "main", track, id: "s", start: "5", duration: "2", source };
    const made = store.executeBatch([
      { type: "scene.add", params: { id: "s", manifest, files: { "index.html": text } } },
      { type: "clip.add", params: clip },
    ]);
    if (!made.ok) throw new Error(made.error.code);
    const edit = (path: string, value: string): ClipPropertyEdit => ({
      owner: { clip: "s" },
      path,
      op: "set",
      value,
    });
    writer.commit([edit("param.title", "新的标题")]);
    writer.commit([edit("param.theme", "mint")]);
    expect(runFonts).not.toHaveBeenCalled();
    const themeNow = () => store.getState().timelines["main"]?.clips["s"]?.properties;
    expect(themeNow()).toMatchObject({ "param.title": "新的标题", "param.theme": "mint" });
    const serif = edit("param.theme", "paper");
    writer.commit([serif]);
    expect(runFonts).toHaveBeenCalledWith([
      { type: "property.edit", params: { timeline: "main", edits: [serif] } },
    ]);
  });
});
