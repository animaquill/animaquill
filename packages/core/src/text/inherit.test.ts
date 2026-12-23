import {
  BUILT_IN_PROPERTIES,
  SUPPORTED_TRANSITIONS,
  Timeline,
  isTextMotion,
  propertyValueProblem,
  type Animation,
  type Properties,
  type PropertySpec,
} from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../schema/scripts/fixture.ts";
import type { ClipState, TimelineState, TrackState } from "../model.ts";
import { effectiveProperties } from "../render-plan.ts";
import { ProjectStore, type CommandResult } from "../store.ts";
import { valueWithout } from "../objects.ts";
import { Trial } from "../trial.ts";
import { inherited } from "./inherit.ts";
import { TEXT_STYLES, textMotionFor, textStyleOf } from "./styles.ts";

const MAIN = "timelines/main/timeline.json";

/** The example project without its locked tag, and with another first format when one is given. */
function open(files = loadFixture("v1"), format: object = {}): ProjectStore {
  const manifest = JSON.parse(files.get("animaquill.json") as string);
  delete manifest.tags;
  manifest.formats[0] = { ...manifest.formats[0], ...format };
  files.set("animaquill.json", JSON.stringify(manifest));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("fixture did not open");
  return store;
}

const main = (store: ProjectStore) => store.getState().timelines.main as TimelineState;
const clip = (store: ProjectStore, id = "clip_line") => main(store).clips[id] as ClipState;
const track = (store: ProjectStore, id = "track_captions") => main(store).tracks[id] as TrackState;
const trackOf = (store: ProjectStore, id = "clip_line") => track(store, clip(store, id).track);

const run = (store: ProjectStore, type: string, params: object): CommandResult =>
  store.execute({ type, params: { timeline: "main", ...params } });

function done(outcome: CommandResult): void {
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
}

const onTrack = (store: ProjectStore, path: string, value: unknown, id = "track_captions") =>
  run(store, "property.edit", {
    edits: [
      value === undefined
        ? { owner: { track: id }, path, op: "clear" }
        : { owner: { track: id }, path, op: "set", value },
    ],
  });

const onClip = (store: ProjectStore, path: string, value: unknown) =>
  run(store, "property.edit", {
    edits: [
      value === undefined
        ? { owner: { clip: "clip_line" }, path, op: "clear" }
        : { owner: { clip: "clip_line" }, path, op: "set", value },
    ],
  });

const look = (store: ProjectStore): Properties => inherited(clip(store), trackOf(store)).properties;

describe("how a caption looks", () => {
  it("is what it says itself, and for the rest what its track says", () => {
    const store = open();
    expect(look(store)).toMatchObject({ "text.size": 48, "text.stroke.color": "#000000" });
    done(onClip(store, "text.size", undefined));
    expect(look(store)["text.size"]).toBe(54);
    done(onTrack(store, "text.size", 70));
    expect(look(store)["text.size"]).toBe(70);
    done(onTrack(store, "text.size", undefined));
    expect(look(store)["text.size"]).toBeUndefined();
  });

  it("never gets into what edits a clip", () => {
    const store = open();
    expect(effectiveProperties(clip(store))).toEqual({ "text.size": 48 });
  });

  it("is the same object while the clip and the track are", () => {
    const store = open();
    const before = inherited(clip(store), trackOf(store));
    done(run(store, "clip.update", { clip: "clip_title", changes: { name: "别的" } }));
    expect(inherited(clip(store), trackOf(store))).toBe(before);
    done(onTrack(store, "text.color", "#ff0000"));
    expect(inherited(clip(store), trackOf(store))).not.toBe(before);
  });

  it("takes nothing of a track that is not of captions, nor of one that is gone", () => {
    const store = open();
    const line = clip(store);
    const pictures = track(store, "track_video");
    expect(inherited(line, pictures).properties).toBe(line.properties);
    expect(inherited(line, undefined)).toEqual({ properties: line.properties });
  });

  it("goes by the first key of a track that a file gave keys", () => {
    const store = open();
    const odd = {
      ...track(store),
      properties: { opacity: { keys: [{ time: "0", value: 0.5 }] } },
    } as TrackState;
    expect(inherited(clip(store), odd).properties["opacity"]).toBe(0.5);
  });

  it("is what a value goes back to without one of its own", () => {
    const store = open();
    const without = (path: string, on: TrackState | undefined = trackOf(store)) =>
      valueWithout(
        store.getState(),
        clip(store),
        BUILT_IN_PROPERTIES[path] as PropertySpec,
        5,
        undefined,
        on,
      );
    expect(without("text.size")).toBe(54);
    expect(
      valueWithout(
        store.getState(),
        clip(store),
        BUILT_IN_PROPERTIES["text.size"] as PropertySpec,
        5,
      ),
    ).toBe(72);
    expect(without("text.color")).toBe("#ffffff");
    // The stroke goes by the size that the clip has.
    expect(without("text.stroke.width")).toBeCloseTo(48 * 0.12);
    expect(without("transform.width")).toBeUndefined();
    done(onTrack(store, "transform.y", -40));
    expect(without("transform.y")).toBe(-40);
  });
});

describe("how a caption comes and goes", () => {
  const caption = (more: Partial<ClipState>, onTrackToo: object) => {
    const store = open();
    const { enter: _enter, ...plain } = track(store) as TrackState & { enter?: unknown };
    return inherited(
      { ...clip(store), ...more } as ClipState,
      { ...plain, ...onTrackToo } as TrackState,
    );
  };
  const fade = (duration: string) => ({ type: "fade", duration });

  it("is as its track says, unless it says so itself", () => {
    const enter = fade("0.2");
    expect(caption({}, { enter })).toMatchObject({ enter });
    expect(caption({ enter: fade("1") }, { enter }).enter).toEqual(fade("1"));
    expect(caption({ properties: { "text.enter": "none" } }, { enter }).enter).toBeUndefined();
    expect(caption({ properties: { "text.exit": "none" } }, { enter }).enter).toEqual(enter);
  });

  it("gets shorter with a short caption, both ends by the same share", () => {
    const both = { enter: fade("0.4"), exit: fade("0.2") };
    expect(caption({ duration: "0.3" }, both)).toMatchObject({
      enter: fade("0.2"),
      exit: fade("0.1"),
    });
    expect(caption({ duration: "0.5", exit: fade("0.3") }, both)).toMatchObject({
      enter: fade("0.2"),
      exit: fade("0.3"),
    });
    expect(caption({ duration: "0.3", exit: fade("0.3") }, both).enter).toBeUndefined();
  });
});

describe("the look of a whole track", () => {
  it("starts so that captions can be read, larger in a picture that is high", () => {
    const store = open();
    done(run(store, "track.add", { id: "new", kind: "caption" }));
    expect(track(store, "new")).toMatchObject({
      properties: { "text.size": 54, "text.stroke.color": "#000000", "text.place": "bottom" },
    });
    done(run(store, "track.add", { id: "pictures", kind: "video" }));
    expect(track(store, "pictures")).not.toHaveProperty("properties");
    const high = open(loadFixture("v1"), { width: 1080, height: 1920 });
    done(run(high, "track.add", { id: "new", kind: "caption" }));
    expect(track(high, "new")).toMatchObject({ properties: { "text.size": 64 } });
  });

  it("has no keys, and only what captions go by", () => {
    const store = open();
    expect(onTrack(store, "opacity", { keys: [{ time: "0", value: 1 }] })).toMatchObject({
      ok: false,
      error: { code: "not-animatable", params: { path: "opacity", track: "track_captions" } },
    });
    expect(onTrack(store, "audio.volume", -6)).toMatchObject({
      error: { code: "wrong-target", params: { takes: ["text.*", "transform.*", "opacity"] } },
    });
    expect(onTrack(store, "text.size", 40, "track_video")).toMatchObject({
      error: { code: "wrong-target" },
    });
    expect(onTrack(store, "text.size", "large")).toMatchObject({
      error: { code: "invalid-value" },
    });
  });

  it("comes and goes as track.update says, and stops with null", () => {
    const store = open();
    const update = (changes: object, id = "track_captions") =>
      run(store, "track.update", { track: id, changes });
    done(update({ exit: { type: "wipe", duration: "0.3", values: { direction: "up" } } }));
    expect(track(store)).toMatchObject({ enter: { type: "fade" }, exit: { type: "wipe" } });
    done(update({ enter: null }));
    expect(track(store)).not.toHaveProperty("enter");
    done(update({ enter: null }));
    expect(update({ enter: { type: "nope", duration: "1" } })).toMatchObject({
      error: { code: "transition-missing" },
    });
    done(update({ enter: { type: "text-rise", duration: "1", values: { by: "word" } } }));
    expect(
      update({ enter: { type: "text-rise", duration: "1", values: { by: "x" } } }),
    ).toMatchObject({ error: { code: "invalid-value" } });
    expect(update({ exit: { type: "wipe", duration: "1", values: { x: 1 } } })).toMatchObject({
      error: { code: "invalid-value" },
    });
    for (const enter of [null, { type: "fade", duration: "1" }]) {
      expect(update({ enter }, "track_video")).toMatchObject({
        error: { code: "invalid-value", params: { rule: "track-settings" } },
      });
    }
  });

  it("keeps what two people change of it at the same time", () => {
    const a = open();
    const b = ProjectStore.fromUpdates([a.encodeState()]).store as ProjectStore;
    done(onTrack(a, "text.size", 80));
    done(onTrack(b, "text.color", "#ffd84d"));
    a.applyUpdates([b.encodeState()]);
    b.applyUpdates([a.encodeState()]);
    for (const store of [a, b]) {
      expect(track(store)).toMatchObject({
        properties: { "text.size": 80, "text.color": "#ffd84d", "text.place": "bottom" },
      });
    }
  });
});

describe("a text and the track it is on", () => {
  it("looks the same after it left the captions for a track of pictures", () => {
    const store = open();
    done(run(store, "track.add", { id: "titles", kind: "video" }));
    done(run(store, "track.update", { track: "track_captions", changes: { exit: null } }));
    const before = inherited(clip(store), trackOf(store));
    done(run(store, "clip.move", { clips: [{ clip: "clip_line", track: "titles" }] }));
    expect(clip(store).track).toBe("titles");
    expect(inherited(clip(store), trackOf(store))).toEqual(before);
    expect(clip(store).properties).toMatchObject({ "text.size": 48, "text.place": "bottom" });
    store.undo();
    expect(clip(store).properties).toEqual({ "text.size": 48 });
    expect(clip(store).enter).toBeUndefined();
  });

  it("takes on the look of another track of captions", () => {
    const store = open();
    done(run(store, "track.add", { id: "other", kind: "caption" }));
    done(run(store, "clip.move", { clips: [{ clip: "clip_line", track: "other" }] }));
    expect(clip(store).properties).toEqual({ "text.size": 48 });
    expect(clip(store).enter).toBeUndefined();
  });

  it("can be written, saved and read, as a title and as a caption", () => {
    const store = open();
    const source = {
      kind: "text",
      text: "人的一切痛苦\n都是对无能的愤怒",
      second: "All pain",
      emphasis: ["无能"],
      words: [{ text: "人的", time: "0.12" }],
    };
    done(run(store, "track.add", { id: "titles", kind: "video" }));
    const properties = { "text.font": "得意黑", "text.weight": 900 };
    for (const [id, on] of [
      ["title", "titles"],
      ["line", "track_captions"],
    ]) {
      done(
        run(store, "clip.add", { id, track: on, start: "20", duration: "2", source, properties }),
      );
    }
    const { files, problems } = store.exportFiles();
    expect(problems).toEqual([]);
    Timeline.parse(JSON.parse(files.get(MAIN) as string));
    const again = open(new Map(files));
    expect(clip(again, "title")).toMatchObject({ track: "titles", source, properties });
    expect(clip(again, "line")).toMatchObject({ track: "track_captions", source, properties });
    expect(track(again)).toEqual(track(store));
  });

  it("has no keys for the width that its lines break at", () => {
    const store = open();
    const keys = { keys: [{ time: "0", value: 400 }] };
    expect(onClip(store, "transform.width", keys)).toMatchObject({
      error: { code: "not-animatable" },
    });
    done(onClip(store, "transform.width", 400));
    done(onClip(store, "text.weight", { keys: [{ time: "0", value: 400 }] }));
  });
});

describe("a caption that begins to shake", () => {
  const shake = (store: ProjectStore, path: string) =>
    run(store, "property.edit", {
      edits: [{ owner: { clip: "clip_line" }, path, op: "setNoise", noise: { amount: 0.1 } }],
    });
  const firstOf = (store: ProjectStore, path: string) =>
    (clip(store).properties as Record<string, Animation>)[path]?.keys.map(({ value }) => value);

  it("starts from what its track says", () => {
    const store = open();
    done(onTrack(store, "transform.y", -200));
    done(onTrack(store, "opacity", 0.5));
    done(shake(store, "transform.y"));
    done(shake(store, "opacity"));
    expect(firstOf(store, "transform.y")).toEqual([-200]);
    expect(firstOf(store, "opacity")).toEqual([0.5]);
  });

  it("starts from its own value first, and from the default when nothing says one", () => {
    const store = open();
    done(onTrack(store, "transform.y", -200));
    done(onClip(store, "transform.y", 30));
    done(shake(store, "transform.y"));
    done(shake(store, "transform.x"));
    expect(firstOf(store, "transform.y")).toEqual([30]);
    expect(firstOf(store, "transform.x")).toEqual([0]);
  });

  it("starts from what a property without a default goes by", () => {
    const store = open();
    done(shake(store, "text.stroke.width"));
    expect(firstOf(store, "text.stroke.width")).toEqual([expect.closeTo(48 * 0.12)]);
  });

  it("starts from what the edits before it in the same step say, for its track and for itself", () => {
    const store = open();
    const owner = { clip: "clip_line" };
    const onItsTrack = { track: "track_captions" };
    const noise = { amount: 0.1 };
    const strokeWidth = "text.stroke.width";
    done(onTrack(store, "transform.x", 40));
    done(
      run(store, "property.edit", {
        edits: [
          { owner, path: "opacity", op: "clear" },
          { owner: onItsTrack, path: "transform.y", op: "set", value: -200 },
          { owner, path: "transform.y", op: "setNoise", noise },
          { owner: onItsTrack, path: "transform.x", op: "clear" },
          { owner, path: "transform.x", op: "setNoise", noise },
          { owner, path: "text.size", op: "set", value: 100 },
          { owner, path: strokeWidth, op: "setNoise", noise },
        ],
      }),
    );
    expect(firstOf(store, "transform.y")).toEqual([-200]);
    expect(firstOf(store, "transform.x")).toEqual([0]);
    expect(firstOf(store, strokeWidth)).toEqual([expect.closeTo(100 * 0.12)]);
  });

  it("does so while it is tried out", () => {
    const store = open();
    done(onTrack(store, "transform.y", -200));
    const trial = new Trial(store, "main");
    const owner = { clip: "clip_line" };
    trial.write([{ owner, path: "transform.y", op: "setNoise", noise: { amount: 5 } }]);
    expect(trial.apply(clip(store)).properties?.["transform.y"]).toMatchObject({
      keys: [{ value: -200 }],
    });
  });
});

describe("the looks that come with the editor", () => {
  it("set only what texts have, with values they can have", () => {
    const store = open();
    for (const [name, style] of Object.entries(TEXT_STYLES)) {
      const all = { ...style.properties, ...("portrait" in style ? style.portrait : {}) };
      for (const [path, value] of Object.entries(all)) {
        expect(path.startsWith("text."), `${name} ${path}`).toBe(true);
        expect(propertyValueProblem(path, value), `${name} ${path}`).toBeUndefined();
      }
      expect(textStyleOf(store.getState(), name as keyof typeof TEXT_STYLES)).toEqual(
        style.properties,
      );
    }
  });

  it("move in ways that texts can, for as long as what they say needs", () => {
    const { enter } = SUPPORTED_TRANSITIONS.picture;
    const said = "为什么天是蓝的";
    for (const [name, style] of Object.entries(TEXT_STYLES)) {
      if (!("enter" in style)) continue;
      expect(isTextMotion(style.enter) && enter.includes(style.enter), name).toBe(true);
      expect(Number(textMotionFor(style.enter, said).duration), name).toBeLessThan(1);
    }
    const lasts = (type: string, text: string) => textMotionFor(type, text).duration;
    expect(textMotionFor("text-rise", said)).toEqual({ type: "text-rise", duration: "0.57" });
    // Only what is seen counts, and it is never too short to be seen, or so long that it bores.
    expect(lasts("text-rise", " 为什么 天是蓝的\n")).toBe("0.57");
    expect(lasts("text-rise", "天")).toBe("0.4");
    expect(lasts("text-rise", said.repeat(20))).toBe("1.2");
    expect(lasts("typewriter", said)).toBe("0.56");
    expect(lasts("typewriter", said.repeat(20))).toBe("3");
    expect(lasts("text-spread", said)).toBe("0.4");
    expect(lasts("fade", said)).toBe("0.5");
  });
});
