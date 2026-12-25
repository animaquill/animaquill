import {
  ProjectStore,
  aiTask,
  folderBatch,
  orderedTracks,
  type CommandCall,
} from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { operationText } from "../app/operation-text.ts";
import type { Describe } from "../chat/change-value.ts";
import { createI18n } from "../i18n/i18n.ts";
import { Emitter } from "./emitter.ts";
import { OperationLog, type Operation, type StoreSource } from "./operations.ts";
import type { RestoredUndo } from "./undo-keeper.ts";

const red = { kind: "color", color: "#ff0000" };

/** A source of stores that can change, as the project session is. */
function sourceOf(store: ProjectStore | undefined) {
  const emitter = new Emitter();
  let snapshot = { store };
  const source: StoreSource = {
    subscribe: emitter.subscribe,
    getSnapshot: () => snapshot,
  };
  return {
    source,
    open(next: ProjectStore | undefined) {
      snapshot = { store: next };
      emitter.emit();
    },
  };
}

function setup(described?: Describe) {
  const store = ProjectStore.create(createProject({ name: "操作" }));
  const timeline = store.getState().timelines["main"];
  const track = timeline && orderedTracks(timeline).find(({ kind }) => kind === "video")?.id;
  const run = (calls: readonly CommandCall[], origin?: string) => {
    const result = store.executeBatch(calls, origin === undefined ? {} : { origin });
    if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  };
  let next = 0;
  const add = (id: string, origin?: string) => {
    const clip = { id, start: String(next++), duration: "1", source: red };
    run([{ type: "clip.add", params: { timeline: "main", track, ...clip } }], origin);
  };
  const opacity = (id: string, value: number) =>
    run([
      {
        type: "property.edit",
        params: {
          timeline: "main",
          edits: [{ owner: { clip: id }, path: "opacity", op: "set", value }],
        },
      },
    ]);
  const { source, open } = sourceOf(store);
  const log = new OperationLog(source, undefined, described);
  return { store, log, add, opacity, run, open };
}

/** After the log has heard all of it. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

let loaded: TFunction | undefined;
async function words(): Promise<TFunction> {
  loaded ??= (await createI18n()).t;
  return loaded;
}

describe("the list of what changed the project", () => {
  it("names what people did here, newest first, with properties by their names", async () => {
    const { log, add, opacity } = setup();
    add("a");
    opacity("a", 0.5);
    await settled();
    const t = await words();
    const list = log.getSnapshot();
    expect(list.map((operation) => operationText(t, operation))).toEqual([
      "改了不透明度",
      "添加片段",
    ]);
    expect(list.map(({ source }) => source)).toEqual(["you", "you"]);
  });

  it("says what of a text changed, and not only that a clip did", async () => {
    const { store, log, add, run } = setup();
    const timeline = store.getState().timelines["main"];
    const track = timeline && orderedTracks(timeline).find(({ kind }) => kind === "video")?.id;
    const text = (said: string) => ({ kind: "text", text: said });
    const place = { timeline: "main", track, start: "20", duration: "4" };
    run([{ type: "clip.add", params: { ...place, id: "t", source: text("一") } }]);
    add("a");
    const t = await words();
    const nameOf = async (type: string, params: object) => {
      run([{ type, params: { timeline: "main", ...params } }]);
      await settled();
      return operationText(t, log.getSnapshot()[0] as Operation);
    };
    const enter = { type: "text-fade", duration: "0.4" };
    const exit = { type: "text-fade", duration: "0.4" };
    expect(await nameOf("clip.update", { clip: "t", changes: { source: text("二") } })).toBe(
      "改了“二”的文字",
    );
    expect(await nameOf("clip.setTransition", { clip: "t", enter })).toBe("文字入场动画");
    expect(await nameOf("clip.setTransition", { clip: "t", exit })).toBe("文字出场动画");
    expect(await nameOf("clip.setTransition", { clip: "t", enter: null, exit: null })).toBe(
      "文字动画",
    );
    // Of other clips, and other things of a text, the commands say it.
    const fade = { type: "fade", duration: "0.4" };
    expect(await nameOf("clip.setTransition", { clip: "a", enter: fade })).toBe("设置转场");
    expect(await nameOf("clip.update", { clip: "t", changes: { hidden: true } })).toBe("改片段");
  });

  it("says whose words changed, also where their font comes along, and once it is gone", async () => {
    const { store, log, run } = setup();
    const timeline = store.getState().timelines["main"];
    const track = timeline && orderedTracks(timeline).find(({ kind }) => kind === "video")?.id;
    const source = (text: string) => ({ kind: "text", text });
    const place = { timeline: "main", track, duration: "4" };
    run([
      {
        type: "clip.add",
        params: { ...place, start: "20", id: "t", name: "片名", source: source("一") },
      },
      { type: "clip.add", params: { ...place, start: "30", id: "u", source: source("二") } },
    ]);
    const update = (clip: string, text: string) => ({
      type: "clip.update",
      params: { timeline: "main", clip, changes: { source: source(text) } },
    });
    const hash = "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=";
    const asset = { kind: "font", name: "字体", path: "assets/f.woff2", size: 1, hash };
    run([{ type: "asset.add", params: { id: "f", asset } }, update("t", "三")]);
    await settled();
    run([update("t", "四"), update("u", "五")]);
    await settled();
    run([{ type: "clip.remove", params: { timeline: "main", clips: ["t"] } }]);
    await settled();
    const t = await words();
    const said = log.getSnapshot().map((operation) => operationText(t, operation));
    // Those of several are none of them.
    expect(said.slice(1, 3)).toEqual(["改文字", "改了“片名”的文字"]);
  });

  it("names a parameter as its scene does, also once the clip is gone", async () => {
    const { store, log, run } = setup();
    const timeline = store.getState().timelines["main"];
    const track = timeline && orderedTracks(timeline).find(({ kind }) => kind === "video")?.id;
    const params = [{ id: "bell", name: "“叮”几点响", type: "number", default: 1 }];
    const manifest = { name: "铃", entry: "index.html", runtime: 1, params };
    const files = { "index.html": "<!doctype html>" };
    run([{ type: "scene.add", params: { id: "ring", manifest, files } }]);
    const source = { kind: "scene", scene: "ring" };
    const place = { timeline: "main", track, start: "20", duration: "4" };
    run([{ type: "clip.add", params: { ...place, id: "r", source } }]);
    const edits = [{ owner: { clip: "r" }, path: "param.bell", op: "set", value: 2 }];
    run([{ type: "property.edit", params: { timeline: "main", edits } }]);
    await settled();
    run([{ type: "clip.remove", params: { timeline: "main", clips: ["r"] } }]);
    await settled();
    const t = await words();
    expect(operationText(t, log.getSnapshot()[1] as Operation)).toBe("改了“叮”几点响");
  });

  it("names what something in a scene has as its code does, also once the clip is gone", async () => {
    const objects = [
      {
        id: "object.her",
        name: "她",
        properties: [
          { path: "object.her.x", name: "左右", type: "number" as const },
          { path: "object.her.y", name: "上下", type: "number" as const },
          { path: "object.her.scale", name: "大小", type: "number" as const },
          { path: "object.her.tilt", type: "number" as const },
        ],
      },
      { id: "object.cup", properties: [{ path: "object.cup.x", type: "number" as const }] },
    ];
    const { store, log, add, run } = setup((clip) => (clip.id === "a" ? { objects } : undefined));
    add("a");
    const t = await words();
    const nameOf = async (...paths: string[]) => {
      const edits = paths.map((path) => ({
        owner: { clip: "a" },
        path,
        op: "set",
        value: Math.random(),
      }));
      run([{ type: "property.edit", params: { timeline: "main", edits } }]);
      await settled();
      return operationText(t, log.getSnapshot()[0] as Operation);
    };
    expect(await nameOf("object.her.scale")).toBe("改了“她”的大小");
    expect(await nameOf("object.her.x", "object.her.y")).toBe("改了“她”的位置");
    expect(await nameOf("object.her.x")).toBe("改了“她”的左右");
    expect(await nameOf("object.her.tilt")).toBe("改了“她”的tilt");
    expect(await nameOf("object.her.x", "object.her.scale")).toBe("改了“她”的 2 个属性");
    expect(await nameOf("object.her.x", "object.cup.x")).toBe("改了 2 个属性");
    expect(await nameOf("object.cup.x")).toBe("改了“cup”的x");
    // Nothing describes it any more: by its name in the code, as before.
    expect(await nameOf("object.gone.size")).toBe("改了size");
    expect(await nameOf("transform.x", "transform.y")).toBe("改了位置");
    expect(await nameOf("transform.x", "opacity")).toBe("改了 2 个属性");
    await nameOf("object.her.scale");
    run([{ type: "clip.remove", params: { timeline: "main", clips: ["a"] } }]);
    await settled();
    expect(store.getState().timelines["main"]?.clips["a"]).toBeUndefined();
    expect(operationText(t, log.getSnapshot()[1] as Operation)).toBe("改了“她”的大小");
  });

  it("names a new scene, and not the font that came with it", async () => {
    const { log, run } = setup();
    const manifest = { name: "标题", entry: "index.html", runtime: 1 };
    const files = { "index.html": "<!doctype html>" };
    const asset = { kind: "font", path: "assets/fonts/a.woff2" };
    run([
      { type: "asset.add", params: { id: "font-a", asset } },
      { type: "scene.add", params: { id: "title", manifest, files } },
    ]);
    await settled();
    const t = await words();
    expect(log.getSnapshot().map((operation) => operationText(t, operation))).toEqual(["新建场景"]);
  });

  it("takes back up to a step from there, and does the last one again", async () => {
    const { log, store, add } = setup();
    add("a");
    add("b");
    add("c");
    await settled();
    const [c, b, a] = log.getSnapshot();
    if (!a || !b || !c) throw new Error("not listed");
    expect([a, b, c].every((operation) => log.canUndoTo(operation))).toBe(true);
    store.undo();
    store.undo();
    await settled();
    const list = log.getSnapshot();
    expect(list.map(({ undone }) => undone)).toEqual([true, true, false]);
    // What was taken back last comes back first, and only that.
    expect(log.redoable?.id).toBe(b.id);
    store.redo();
    await settled();
    expect(log.getSnapshot().map(({ undone }) => undone)).toEqual([true, false, false]);
    expect(log.redoable?.id).toBe(c.id);
    // Something new leaves nothing to do again.
    add("d");
    await settled();
    expect(log.getSnapshot()).toHaveLength(3);
    expect(log.redoable).toBeUndefined();
    expect(Object.keys(store.getState().timelines["main"]?.clips ?? {}).toSorted()).toEqual([
      "a",
      "b",
      "d",
    ]);
  });

  it("has an AI task and a batch of files as one each, which go back as a whole", async () => {
    const { log, store, add } = setup();
    const task = aiTask("t1");
    add("a", task);
    add("b", task);
    add("c");
    add("d", task);
    add("e", folderBatch("1"));
    await settled();
    const t = await words();
    const list = log.getSnapshot();
    expect(list.map((operation) => operationText(t, operation))).toEqual([
      "外部文件：并入 1 个文件",
      "AI：改了 3 处",
      "添加片段",
    ]);
    const ai = list[1];
    if (!ai) throw new Error("not listed");
    expect(log.canUndoOrigin(ai)).toBe(true);
    store.undoOrigin(task);
    await settled();
    expect(log.getSnapshot()[1]?.undone).toBe(true);
    expect(log.canUndoOrigin(ai)).toBe(false);
    expect(log.canRedoOrigin(ai)).toBe(true);
    // Taking back the AI task is no step of the person here.
    expect(log.getSnapshot()[2]?.undone).toBe(false);
  });

  it("lists what another window did, which it cannot take back", async () => {
    const { log, store } = setup();
    const other = ProjectStore.fromUpdates([store.encodeState()]).store;
    if (!other) throw new Error("no copy");
    const updates: Uint8Array[] = [];
    other.onLocalUpdate((update) => updates.push(update));
    const timeline = other.getState().timelines["main"];
    const track = timeline && orderedTracks(timeline).find(({ kind }) => kind === "video")?.id;
    other.execute({
      type: "clip.add",
      params: {
        timeline: "main",
        track,
        id: "x",
        start: "0",
        duration: "1",
        source: red,
      },
    });
    store.applyUpdates(updates);
    await settled();
    const [operation] = log.getSnapshot();
    expect(operation?.source).toBe("other");
    expect(operation && log.canUndoTo(operation)).toBe(false);
  });

  it("starts afresh with another project, and keeps only the latest", async () => {
    const { log, add, open } = setup();
    for (let index = 0; index < 40; index++) add(`c${index}`);
    await settled();
    expect(log.getSnapshot()).toHaveLength(30);
    open(ProjectStore.create(createProject({ name: "另一个" })));
    await settled();
    expect(log.getSnapshot()).toEqual([]);
  });

  it("has AI tasks and batches whose undo logs came back, where they happened", async () => {
    const store = ProjectStore.create(createProject({ name: "操作" }));
    const { source } = sourceOf(store);
    const emitter = new Emitter();
    let restored: readonly RestoredUndo[] = [];
    const log = new OperationLog(source, {
      subscribe: emitter.subscribe,
      getSnapshot: () => ({ restored }),
    });
    restored = [
      {
        origin: folderBatch("tool-1"),
        about: { kind: "folder", count: 3, from: 1000, to: 5000, tool: "Claude Code" },
      },
      {
        origin: aiTask("t1"),
        about: { kind: "ai", count: 2, from: 2000, to: 2000, label: "挪标题" },
      },
    ];
    emitter.emit();
    await settled();
    // Newest first, by when they changed the project last.
    expect(log.getSnapshot()).toMatchObject([
      {
        source: "folder",
        origin: folderBatch("tool-1"),
        count: 3,
        tool: "Claude Code",
        from: 1000,
      },
      { source: "ai", origin: aiTask("t1"), count: 2, label: "挪标题", time: 2000 },
    ]);
    const t = await words();
    expect(operationText(t, log.getSnapshot()[1] as Operation)).toBe("AI：“挪标题”改了 2 处");
  });
});
