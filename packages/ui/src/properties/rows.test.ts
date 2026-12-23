import { ProjectStore, orderedTracks } from "@animaquill/core";
import { createProject, type PropertySpec, type PropertyValue } from "@animaquill/schema";
import { describe, expect, it, vi } from "vitest";
import { Emitter } from "../workbench/emitter.ts";
import { buildModel, type TimelineModel } from "../timeline/model.ts";
import { inspectSelection } from "./inspect.ts";
import { PropertyRows } from "./rows.ts";
import type { PreviewedValues } from "./trial.ts";

function setup() {
  const format = { id: "f", name: "画幅", width: 1920, height: 1080, fps: "30" };
  const store = ProjectStore.create(createProject({ name: "属性", format }));
  const main = () => {
    const timeline = store.getState().timelines["main"];
    if (!timeline) throw new Error("no timeline");
    return timeline;
  };
  const track = orderedTracks(main()).find(({ kind }) => kind === "video")?.id;
  const properties = {
    "transform.x": {
      keys: [
        { time: "0", value: 0 },
        { time: "1", value: 30 },
      ],
    },
  };
  const source = { kind: "color", color: "#ff0000" };
  const clip = { id: "c", start: "1", duration: "2", properties, source };
  const added = store.execute({ type: "clip.add", params: { timeline: "main", track, ...clip } });
  if (!added.ok) throw new Error(`${added.error.code}: ${JSON.stringify(added.error.params)}`);
  const view = new Emitter();
  const project = new Emitter();
  const tried = new Emitter();
  const trialSnapshot = { comparing: false };
  const picture = new Emitter();
  let onPicture: PreviewedValues = new Map();
  let frame = 0;
  let model: TimelineModel = buildModel("main", main(), "30");
  store.subscribe(() => {
    model = buildModel("main", main(), "30");
    project.emit();
  });
  const rows = new PropertyRows({
    timeline: {
      get model() {
        return model;
      },
      get frame() {
        return frame;
      },
      subscribe: project.subscribe,
      subscribeView: view.subscribe,
    },
    trials: {
      look: undefined,
      // As the trial session has it: the same until something changes.
      getSnapshot: () => trialSnapshot,
      subscribe: tried.subscribe,
    },
    onPicture: { get: () => onPicture, subscribe: picture.subscribe },
    state: () => store.getState(),
  });
  const selected = inspectSelection(model, new Set(["c"]));
  if (selected.kind !== "clip") throw new Error(selected.kind);
  const spec = (path: string) =>
    selected.objects.flatMap((object) => object.properties).find((one) => one.path === path) as
      PropertySpec | undefined;
  const go = (to: number) => {
    frame = to;
    view.emit();
  };
  /** Moves something on the picture, or lets go of it with nothing. */
  const move = (values: Record<string, PropertyValue>) => {
    const held = Object.entries(values);
    onPicture = new Map(held.length > 0 ? [["c", new Map(held)]] : []);
    picture.emit();
  };
  return { store, rows, spec, go, view, move };
}

describe("rows of the properties tab", () => {
  it("say something new only when what they show changes", () => {
    const { rows, spec, go } = setup();
    const x = spec("transform.x") as PropertySpec;
    const y = spec("transform.y") as PropertySpec;
    // Not on the first frame of the clip, where the arrow back has nowhere to go.
    go(35);
    const [atX, atY] = [rows.signatureOf("c", x), rows.signatureOf("c", y)];
    go(40);
    // Where it goes, x changes, and y stays what it was.
    expect(rows.signatureOf("c", x)).not.toBe(atX);
    expect(rows.signatureOf("c", y)).toBe(atY);
    expect(rows.inspect("c", x)?.row.value).toBe(10);
  });

  it("go along with what is moved on the picture, and look at nothing else again", () => {
    const { rows, spec, go, move, store } = setup();
    const [x, y] = [spec("transform.x"), spec("transform.y")] as [PropertySpec, PropertySpec];
    const [width, height] = [spec("transform.width"), spec("transform.height")] as [
      PropertySpec,
      PropertySpec,
    ];
    go(45);
    const [before, atY] = [rows.inspect("c", x), rows.signatureOf("c", y)];
    let heard = 0;
    const stop = rows.subscribe(() => (heard += 1));
    const keys = [
      { time: "0", value: 0 },
      { time: "0.5", value: 90 },
      { time: "1", value: 30 },
    ];
    move({ "transform.x": { keys } });
    expect(heard).toBe(1);
    expect(rows.inspect("c", x)?.row).toMatchObject({ value: 90, keyTime: "0.5", tried: false });
    expect(rows.signatureOf("c", y)).toBe(atY);
    // Somebody changes something else of the clip in the meantime.
    const edit = { owner: { clip: "c" }, path: "transform.y", op: "set", value: 7 };
    store.execute({ type: "property.edit", params: { timeline: "main", edits: [edit] } });
    expect(rows.inspect("c", x)?.row.value).toBe(90);
    expect(rows.inspect("c", y)?.row.value).toBe(7);
    // What nothing of this changes stays looked up.
    const [still, opacity] = [rows.inspect("c", y), spec("opacity") as PropertySpec];
    const clear = rows.inspect("c", opacity);
    move({ "transform.x": 5 });
    expect(rows.inspect("c", x)?.row.value).toBe(5);
    expect(rows.inspect("c", y)).toBe(still);
    expect(rows.inspect("c", opacity)).toBe(clear);
    // A side without a size goes by the other one.
    const side = rows.inspect("c", height)?.row.value;
    move({ "transform.width": 100 });
    expect(rows.inspect("c", width)?.row.value).toBe(100);
    expect(rows.inspect("c", height)?.row.value).not.toBe(side);
    move({});
    expect(rows.inspect("c", x)).toEqual(before);
    stop();
  });

  it("say that a folded group has keys once a move on the picture gives it some", () => {
    const { rows, spec, move } = setup();
    const specs = [spec("transform.y") as PropertySpec];
    expect(rows.keyed("c", specs)).toBe(false);
    move({ "transform.y": { keys: [{ time: "0", value: 1 }] } });
    expect(rows.keyed("c", specs)).toBe(true);
    move({});
    expect(rows.keyed("c", specs)).toBe(false);
  });

  it("hear of the playhead, the project and what is tried", () => {
    const { rows, go, store } = setup();
    let heard = 0;
    const stop = rows.subscribe(() => (heard += 1));
    go(1);
    store.execute({
      type: "clip.update",
      params: { timeline: "main", clip: "c", changes: { name: "红" } },
    });
    expect(heard).toBe(2);
    stop();
    go(2);
    expect(heard).toBe(2);
  });

  it("about many clips hear of the playhead once it rests, and of a change right away", () => {
    vi.useFakeTimers();
    const { rows, go, store } = setup();
    expect(rows.subscribeFor(2)).toBe(rows.subscribe);
    let heard = 0;
    const stops = [1, 2].map(() => rows.subscribeFor(1000)(() => (heard += 1)));
    for (const frame of [1, 2, 3]) {
      go(frame);
      vi.advanceTimersByTime(30);
    }
    expect(heard).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(heard).toBe(2);
    // Scrolling says so as well, and the playhead is where it was.
    go(3);
    vi.advanceTimersByTime(1000);
    expect(heard).toBe(2);
    const params = { timeline: "main", clip: "c", changes: { name: "红" } };
    store.execute({ type: "clip.update", params });
    expect(heard).toBe(4);
    go(4);
    for (const stop of stops) stop();
    vi.advanceTimersByTime(1000);
    expect(heard).toBe(4);
    vi.useRealTimers();
  });

  it("can change with the playhead away from their clip, and say where it has to go for keys", () => {
    const { rows, go, spec } = setup();
    const x = spec("transform.x") as PropertySpec;
    go(0);
    expect(rows.blockedOf("c")).toBeUndefined();
    expect(rows.inspect("c", x)).toMatchObject({ away: 30, blocked: undefined });
    go(31);
    expect(rows.inspect("c", x)?.away).toBeUndefined();
  });

  it("cannot change on a locked track", () => {
    const { rows, store } = setup();
    const track = store.getState().timelines["main"]?.clips["c"]?.track;
    const params = { timeline: "main", track, changes: { locked: true } };
    store.execute({ type: "track.update", params });
    expect(rows.blockedOf("c")).toBe("locked");
  });

  it("look once for each moment, however often they are asked", () => {
    const { rows, spec, go, store } = setup();
    const x = spec("transform.x") as PropertySpec;
    go(40);
    const first = rows.inspect("c", x);
    expect(rows.inspect("c", x)).toBe(first);
    // Handed on by itself, as rows do for what they write.
    const { inspect } = rows;
    expect(inspect("c", x)).toBe(first);
    go(41);
    expect(rows.inspect("c", x)).not.toBe(first);
    const moved = rows.inspect("c", x);
    store.execute({
      type: "clip.update",
      params: { timeline: "main", clip: "c", changes: { name: "红" } },
    });
    expect(rows.inspect("c", x)).not.toBe(moved);
  });

  it("have nothing to show of a clip that is gone", () => {
    const { rows, spec, store } = setup();
    const x = spec("transform.x") as PropertySpec;
    store.execute({ type: "clip.remove", params: { timeline: "main", clips: ["c"] } });
    expect(rows.inspect("c", x)).toBeUndefined();
    expect(rows.signatureOf("c", x)).toBe("");
    expect(rows.blockedOf("c")).toBeUndefined();
  });
});
