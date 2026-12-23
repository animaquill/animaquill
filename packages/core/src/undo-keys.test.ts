/** Taking back what was done to some keyframes of a property where others of it changed since. */
import { isAnimation } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { openUnlocked } from "./fuzz-support.ts";
import { ProjectStore, USER, aiTask, folderBatch, type CommandCall } from "./store.ts";

const MAIN = "timelines/main/timeline.json";
const BATCH = folderBatch("1");
const PATH = "transform.y";

const edit = (store: ProjectStore, op: object, origin = USER) => {
  const edits = [{ owner: { clip: "clip_title" }, path: PATH, ...op }];
  const call = { type: "property.edit", params: { timeline: "main", edits } } as CommandCall;
  const result = store.execute(call, { origin });
  if (!result.ok) throw new Error(result.error.code);
};
const setKey = (store: ProjectStore, time: string, value: number, origin = USER) =>
  edit(store, { op: "setKey", time, value }, origin);

const keysOf = (store: ProjectStore) => {
  const value = store.getState().timelines["main"]?.clips["clip_title"]?.properties?.[PATH];
  if (value === undefined || !isAnimation(value)) throw new Error("no keys");
  return Object.fromEntries(value.keys.map((key) => [key.time, key.value]));
};

/** A property with three keys, and the file as the editor wrote it then. */
function open() {
  const store = openUnlocked();
  edit(store, { op: "set", value: 0 });
  for (const [time, value] of Object.entries({ 0: 0, 1: 10, 2: 20 })) setKey(store, time, value);
  const base = store.exportFiles().files.get(MAIN) as string;
  /** Something else gives the key at a time another value in the file, which comes in. */
  const outside = (time: string, value: number) => {
    const document = JSON.parse(base);
    const clips = document.tracks.flatMap((track: any) => track.clips);
    const { properties } = clips.find(({ id }: any) => id === "clip_title");
    properties[PATH].keys.find((key: any) => key.time === time).value = value;
    const change = { path: MAIN, base, text: JSON.stringify(document) };
    const result = store.mergeFiles([change], { origin: BATCH, baseOf: undefined });
    if (!result.ok) throw new Error(result.error.code);
  };
  return { store, outside };
}

describe("taking back some keyframes of a property", () => {
  it("goes for what people did before something else changed other ones", () => {
    const { store, outside } = open();
    setKey(store, "0", 1);
    edit(store, { op: "moveKey", moves: [{ from: "1", to: "1.5" }] });
    outside("2", 777);
    expect(keysOf(store)).toEqual({ 0: 1, 1.5: 10, 2: 777 });
    expect(store.undo()).toMatchObject({ ok: true, kept: [] });
    expect(keysOf(store)).toEqual({ 0: 1, 1: 10, 2: 777 });
    expect(store.undo().ok).toBe(true);
    expect(keysOf(store)).toEqual({ 0: 0, 1: 10, 2: 777 });
    expect(store.redo().ok).toBe(true);
    expect(store.redo().ok).toBe(true);
    expect(keysOf(store)).toEqual({ 0: 1, 1.5: 10, 2: 777 });
  });

  it("goes for a batch of files that people changed other ones after", () => {
    const { store, outside } = open();
    setKey(store, "0", 1);
    outside("2", 777);
    setKey(store, "1", 11);
    expect(store.undoOutlook(BATCH)).toEqual({ direction: "undo" });
    expect(store.undoOrigin(BATCH).ok).toBe(true);
    expect(keysOf(store)).toEqual({ 0: 1, 1: 11, 2: 20 });
    expect(store.redoOrigin(BATCH).ok).toBe(true);
    expect(keysOf(store)).toEqual({ 0: 1, 1: 11, 2: 777 });
  });

  it("leaves a key alone that somebody changed since", () => {
    const { store } = open();
    setKey(store, "0", 1);
    setKey(store, "0", 2, aiTask("a"));
    const result = store.undo();
    expect(result.ok || result.error).toMatchObject({
      code: "undo-blocked",
      obstacle: "changed",
    });
    expect(keysOf(store)).toEqual({ 0: 2, 1: 10, 2: 20 });
  });
});
