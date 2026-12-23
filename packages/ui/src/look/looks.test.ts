import { ProjectStore } from "@animaquill/core";
import { memoryChatImages } from "@animaquill/host";
import { StillFailed, type FullPicture, type LookSpec } from "@animaquill/render";
import { createProject, writeProject } from "@animaquill/schema";
import type { LookRequest } from "@animaquill/tools";
import { describe, expect, it, vi } from "vitest";
import { FrameLooks, lookPlan, type FrameLooksOptions } from "./looks.ts";

/**
 * Looking at frames for AI: it gives way to people playing and exporting, waits for the page to
 * show, renders each moment once at the size asked for, and says which moment failed.
 */

function openStore(): ProjectStore {
  const { store } = ProjectStore.open(writeProject(createProject({ name: "看" })));
  if (!store) throw new Error("no project");
  return store;
}

const request = (
  state = openStore().getState(),
  extra: Partial<LookRequest> = {},
): LookRequest => ({
  state,
  timeline: "main",
  format: undefined,
  kind: "frames",
  shots: [{ seconds: 1, label: "1", marks: [] }],
  size: undefined,
  texts: true,
  ...extra,
});

function setUp(extra: Partial<FrameLooksOptions> = {}) {
  let busy: "playing" | "exporting" | undefined;
  let hidden = false;
  const listeners = new Set<() => void>();
  const asked: LookSpec[] = [];
  const disposed = vi.fn();
  const look = vi.fn(async (spec: LookSpec) => {
    asked.push(spec);
    return {
      image: new Blob(["jpeg"], { type: "image/jpeg" }),
      width: 1024,
      height: 576,
      ...(spec.lossless && { lossless: new Blob(["png"], { type: "image/png" }) }),
      ...(spec.base && { diff: { image: new Blob(["d"], { type: "image/jpeg" }), ratio: 0.1 } }),
      cells: spec.cells.map(() => ({ texts: [] })),
    };
  });
  const notify = vi.fn();
  const looks = new FrameLooks({
    compositor: () => ({ look, dispose: disposed }),
    images: memoryChatImages(),
    busy: () => busy,
    waitsForPlayback: () => true,
    size: () => "medium",
    hidden: () => hidden,
    watch: (changed) => {
      listeners.add(changed);
      return () => listeners.delete(changed);
    },
    notify,
    ...extra,
  });
  const change = (to: { busy?: typeof busy; hidden?: boolean }) => {
    if ("busy" in to) busy = to.busy;
    if (to.hidden !== undefined) hidden = to.hidden;
    for (const listener of listeners) listener();
  };
  return { looks, look, asked, disposed, notify, change };
}

describe("frames for AI", () => {
  it("are as large as the setting says, and a part of the picture fills one", () => {
    const base = { width: 1920, height: 1080, stage: { width: 1920, height: 1080 } } as never;
    expect(lookPlan(base, 1024)).toMatchObject({ width: 1024, height: 576 });
    const part = lookPlan(base, 1024, { x: -960, y: 0, width: 960, height: 540 });
    expect(part).toMatchObject({ width: 1024, height: 576 });
    expect(part.camera).toEqual({
      "camera.x": { kind: "still", value: -480 },
      "camera.y": { kind: "still", value: 270 },
      "camera.zoom": { kind: "still", value: 2 },
    });
    // A cell of an overview is as wide as asked for, also upright: the letters on it stay readable.
    expect(lookPlan(base, 384, undefined, true)).toMatchObject({ width: 384, height: 216 });
    const upright = { width: 1080, height: 1920, stage: { width: 1080, height: 1920 } } as never;
    expect(lookPlan(upright, 384, undefined, true)).toMatchObject({ width: 384 });
  });

  it("wait while people play or export, and go on once they stop", async () => {
    const { looks, look, change } = setUp();
    change({ busy: "playing" });
    const answer = looks.look(request(), true);
    await vi.waitFor(() => expect(looks.getSnapshot()).toEqual({ kind: "playing" }));
    expect(look).not.toHaveBeenCalled();
    change({ busy: "exporting" });
    await vi.waitFor(() => expect(looks.getSnapshot()).toEqual({ kind: "exporting" }));
    change({ busy: undefined });
    const done = await answer;
    expect(done).toMatchObject({ ok: true, sees: true, width: 1024, height: 576 });
    expect(look).toHaveBeenCalledTimes(1);
    expect(looks.getSnapshot()).toEqual({ kind: "idle" });
  });

  it("do not wait for playing where the settings say so, and still give way to an export", async () => {
    const { looks, look, change } = setUp({ waitsForPlayback: () => false });
    change({ busy: "playing" });
    await looks.look(request(), true);
    expect(look).toHaveBeenCalledTimes(1);
    change({ busy: "exporting" });
    const answer = looks.look(request(), true);
    await vi.waitFor(() => expect(looks.getSnapshot()).toEqual({ kind: "exporting" }));
    change({ busy: undefined });
    await answer;
    expect(look).toHaveBeenCalledTimes(2);
  });

  it("wait for the page to show, and tell people once", async () => {
    const { looks, look, change, notify } = setUp();
    change({ hidden: true });
    const answer = looks.look(
      request(undefined, {
        shots: [
          { seconds: 1, label: "1", marks: [] },
          { seconds: 2, label: "2", marks: [] },
        ],
      }),
      true,
    );
    await vi.waitFor(() => expect(looks.getSnapshot()).toEqual({ kind: "hidden" }));
    expect(notify).toHaveBeenCalledTimes(1);
    change({ hidden: false });
    await answer;
    expect(look).toHaveBeenCalledTimes(2);
  });

  it("stop with the task while they wait", async () => {
    const { looks, change } = setUp();
    change({ busy: "playing" });
    const controller = new AbortController();
    const answer = looks.look(request(), true, controller.signal);
    await vi.waitFor(() => expect(looks.getSnapshot()).toEqual({ kind: "playing" }));
    controller.abort();
    expect(await answer).toEqual({ ok: false, shot: 0, failure: { reason: "stopped" } });
  });

  it("render the frame before and compare with it, and keep nothing for a model that does not see", async () => {
    const { looks, asked } = setUp();
    const state = openStore().getState();
    const answer = await looks.look(request(state, { before: state }), false);
    expect(asked.map(({ lossless, base }) => [lossless === true, base !== undefined])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(answer).toMatchObject({ ok: true, sees: false, shots: [{ changed: { ratio: 0.1 } }] });
    expect(answer.ok && answer.shots[0]?.picture).toBeUndefined();
  });

  it("are of the picture as it would be exported, however small or close they are", async () => {
    const drawn: { width: number; camera: object; full: FullPicture }[] = [];
    const { looks, look } = setUp({
      compositor: (_, { width, camera }, full) => {
        drawn.push({ width, camera, full });
        return { look, dispose: () => {} };
      },
    });
    const state = openStore().getState();
    const region = { x: 0, y: 0, width: 480, height: 270 };
    await looks.look(request(state, { size: "small", region, before: state }), true);
    await looks.pictures({ before: state, after: state, timeline: "main", seconds: 0, side: 320 });
    expect(drawn).toHaveLength(4);
    for (const { width, full } of drawn) {
      expect(width).toBeLessThan(1920);
      expect(full).toEqual({ width: 1920, height: 1080, camera: {} });
    }
    expect(drawn[0]?.camera).toHaveProperty("camera.zoom");
  });

  it("share the moments of an overview out over pictures, and say which one failed", async () => {
    const shots = [0, 1, 2, 3, 4].map((seconds) => ({ seconds, label: `${seconds}`, marks: [] }));
    const sheet = { cell: 384, columns: 2, perPicture: 4 };
    const { looks, asked } = setUp();
    const answer = await looks.look(request(undefined, { kind: "sheet", shots, sheet }), true);
    expect(asked.map(({ cells, columns }) => [cells.length, columns])).toEqual([
      [4, 2],
      [1, 2],
    ]);
    expect(answer.ok && [answer.shots.length, answer.moments.length]).toEqual([2, 5]);
  });

  it("say which moment has no picture, and why", async () => {
    const { looks } = setUp({
      compositor: () => ({
        look: async (spec) => {
          if (spec.cells[0]?.seconds === 2)
            throw new StillFailed({ reason: "missing-file", layer: "clip_a", file: "f" });
          return { image: new Blob(["x"]), width: 10, height: 10, cells: [] };
        },
        dispose: () => {},
      }),
    });
    const answer = await looks.look(
      request(undefined, {
        shots: [
          { seconds: 1, label: "1", marks: [] },
          { seconds: 2, label: "2", marks: [] },
        ],
      }),
      true,
    );
    expect(answer).toEqual({
      ok: false,
      shot: 1,
      failure: { reason: "missing-file", layer: "clip_a", file: "f" },
      problems: [],
    });
  });
});

describe("pictures before and after a change, for people", () => {
  it("render the moment of each state at the size asked for, keep nothing, and never wait", async () => {
    const images = memoryChatImages();
    const save = vi.spyOn(images, "save");
    const { looks, asked, disposed, change } = setUp({ images });
    change({ busy: "playing", hidden: true });
    const state = openStore().getState();
    const answer = await looks.pictures({
      before: state,
      after: state,
      timeline: "main",
      seconds: 2,
      side: 320,
    });
    expect(answer).toMatchObject({
      before: { ok: true, width: 1024, height: 576 },
      after: { ok: true, width: 1024, height: 576 },
    });
    expect(asked).toHaveLength(2);
    expect(asked.every((spec) => spec.cells[0]?.seconds === 2 && !spec.base)).toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(disposed).toHaveBeenCalledTimes(2);
    expect(looks.getSnapshot()).toEqual({ kind: "idle" });
  });

  it("say for each side whether it failed, and why", async () => {
    let calls = 0;
    const { looks } = setUp({
      compositor: () => ({
        look: async () => {
          calls += 1;
          if (calls === 1) throw new StillFailed({ reason: "missing-file", layer: "c", file: "h" });
          return { image: new Blob(["jpeg"]), width: 320, height: 180, cells: [] };
        },
        dispose: () => {},
      }),
    });
    const state = openStore().getState();
    const answer = await looks.pictures({
      before: state,
      after: state,
      timeline: "main",
      seconds: 1,
      side: 320,
    });
    expect(answer.before).toEqual({
      ok: false,
      failure: { reason: "missing-file", layer: "c", file: "h" },
    });
    expect(answer.after).toMatchObject({ ok: true, width: 320 });
    expect(
      await looks.pictures({
        before: state,
        after: state,
        timeline: "nope",
        seconds: 1,
        side: 320,
      }),
    ).toMatchObject({ before: { ok: false, failure: { reason: "failed" } } });
  });
});

describe("running code for a check", () => {
  /** A project with two clips that show scenes. */
  function withScenes() {
    const store = openStore();
    const add = (id: string, start: string) => [
      {
        type: "scene.add",
        params: {
          id,
          manifest: { name: id, entry: "index.html", runtime: 1 },
          files: { "index.html": "<p>x</p>" },
        },
      },
      {
        type: "clip.add",
        params: {
          timeline: "main",
          track: Object.keys(store.getState().timelines.main?.tracks ?? {})[0],
          id: `clip_${id}`,
          start,
          duration: "1",
          source: { kind: "scene", scene: id },
        },
      },
    ];
    const done = store.executeBatch([...add("a", "0"), ...add("b", "1")] as never);
    if (!done.ok) throw new Error(JSON.stringify(done.error));
    return store.getState();
  }
  const run = (id: string, start: number) => ({
    scene: id,
    timeline: "main",
    clip: `clip_${id}`,
    moments: [start, start + 0.5],
  });

  it("runs each scene by itself, and says which ran to the end", async () => {
    const checked = vi.fn();
    const { looks, asked, disposed } = setUp({ checked });
    const state = withScenes();
    const ran = await looks.run({
      state,
      scenes: [run("a", 0), run("b", 1)],
      sounds: [],
      within: 5,
      check: {},
    });
    expect(ran.map(({ id, ran: did }) => [id, did])).toEqual([
      ["a", true],
      ["b", true],
    ]);
    expect(asked).toHaveLength(2);
    expect(checked.mock.calls.map(([scene]) => scene).toSorted()).toEqual(["a", "b"]);
    expect(disposed).toHaveBeenCalled();
    expect(looks.getSnapshot()).toEqual({ kind: "idle" });
  });

  it("does not wait for people for longer than it has, and does not call that a pass", async () => {
    const checked = vi.fn();
    const { looks, look, change } = setUp({ checked });
    change({ busy: "exporting" });
    const ran = await looks.run({
      state: withScenes(),
      scenes: [run("a", 0)],
      sounds: [],
      within: 0.05,
      check: {},
    });
    expect(ran).toEqual([
      expect.objectContaining({ id: "a", ran: false, why: { reason: "time", busy: "exporting" } }),
    ]);
    expect(look).not.toHaveBeenCalled();
    expect(checked).not.toHaveBeenCalled();
  });

  it("says why a scene did not run, and why a sound was not made", async () => {
    const { looks } = setUp({
      makeSound: async () => "time",
      compositor: () => ({
        look: async () => {
          throw new StillFailed({
            reason: "scene",
            layer: "clip_a",
            status: { state: "stopped" },
          } as never);
        },
        dispose: () => {},
      }),
    });
    const ran = await looks.run({
      state: withScenes(),
      scenes: [run("a", 0)],
      sounds: ["ding"],
      within: 5,
      check: {},
    });
    expect(ran).toMatchObject([
      { ran: false, why: { reason: "failed", failure: { reason: "scene", state: "stopped" } } },
      { kind: "sound", ran: false, why: { reason: "sound-failed", message: "time" } },
    ]);
  });

  it("runs what stopped next to others once more by itself, and blames only the one that hangs", async () => {
    const heard = vi.fn();
    const checked = vi.fn();
    let running = 0;
    let most = 0;
    const alone: string[] = [];
    const stopped = vi.fn();
    const { looks } = setUp({
      heard,
      checked,
      stopped,
      compositor: (_, plan, _full, ears) => ({
        look: async (spec) => {
          const id = plan.layers[0]?.id as string;
          running += 1;
          most = Math.max(most, running);
          await new Promise((done) => setTimeout(done, 5));
          const isCrowded = running > 1 || most > 1;
          running -= 1;
          if (running === 0) most = 0;
          if (!isCrowded) alone.push(id);
          if (isCrowded || id === "clip_b") {
            const status = { state: "stopped", reason: "silent", target: 45 } as const;
            ears?.status(id, status);
            throw new StillFailed({ reason: "scene", layer: id, status } as never);
          }
          return {
            image: new Blob(["jpeg"]),
            width: 1,
            height: 1,
            cells: spec.cells.map(() => ({ texts: [] })),
          };
        },
        dispose: () => {},
      }),
    });
    const ask = () =>
      looks.run({
        state: withScenes(),
        scenes: [run("a", 0), run("b", 1)],
        sounds: [],
        within: 5,
        check: {},
      });
    const [a, b] = await ask();
    expect(alone).toEqual(["clip_a", "clip_b"]);
    expect(a).toMatchObject({ id: "a", ran: true });
    expect(b).toMatchObject({ id: "b", ran: false, why: { failure: { why: "silent" } } });
    // Which scene, which file, and why.
    expect(b?.problems).toMatchObject([
      {
        problem: {
          code: "scene-stopped",
          params: { reason: "silent" },
          subject: { kind: "scene", id: "b" },
          file: "scenes/b/index.html",
        },
      },
    ]);
    expect(checked.mock.calls.map(([scene]) => scene)).toEqual(["a"]);
    // The list of problems hears of the one that is to blame, and only that.
    expect(heard.mock.calls.map(([scene]) => scene)).toEqual(["b"]);
    expect(stopped.mock.calls.map(([source]) => source.scene)).toEqual(["b"]);
  });
});
