import { describe, expect, it } from "vitest";
import { done, main, withCaptions } from "../caption-support.ts";
import type { TrackState } from "../model.ts";
import type { ProjectStore } from "../store.ts";
import { layoutText, type Measure } from "./layout.ts";
import { inherited } from "./inherit.ts";
import { textAreaOf, textContentOf, widestIn } from "./source.ts";
import { layoutStyleOf } from "./style.ts";
import { textWidth } from "./script.ts";

type CaptionTrack = Extract<TrackState, { kind: "caption" }>;

const measure: Measure = (text, { size }) => textWidth(text) * size;
const trackOf = (store: ProjectStore, id: string) => main(store).tracks[id] as CaptionTrack;
const upOf = (store: ProjectStore, id: string) =>
  (trackOf(store, id).properties?.["transform.y"] ?? 0) as number;

/** With a track of captions as everybody gets it. */
function started() {
  const store = withCaptions([]);
  done(store, "track.remove", { track: "C1" });
  done(store, "track.add", { id: "C1", kind: "caption" });
  return store;
}

/** From where to where a caption at the lower edge reaches, up from that edge. */
function reach(store: ProjectStore, id: string): readonly [number, number] {
  const clip = main(store).clips[id]!;
  const track = trackOf(store, clip.track);
  const { properties } = inherited(clip, track);
  const maxWidth = widestIn(store.getState().manifest.formats[0]!);
  const content = textContentOf(store.getState(), clip);
  const { height } = layoutText(content, layoutStyleOf(properties), { measure, maxWidth });
  const y = (properties?.["transform.y"] ?? 0) as number;
  return [-y, -y + height];
}

describe("the captions of a second track", () => {
  it("are where the first ones were before, on the first track", () => {
    expect(upOf(started(), "C1")).toBe(0);
  });

  it("show above those of the first, however many lines those have", () => {
    const long = "这一条字幕特别长，一行放不下，要分成两行才能放得下，所以占的地方比别的都高";
    for (const [text, second] of [["一"], [long], ["你好", "Hello there"]]) {
      const store = started();
      const items = [{ start: "0", end: "2", text, ...(second && { second }) }];
      done(store, "caption.add", { track: "C1", items });
      done(store, "track.add", { id: "C2", kind: "caption" });
      const there = [{ start: "0", end: "2", text: "二" }];
      const { ids } = done(store, "caption.add", { track: "C2", items: there });
      const [first] = Object.values(main(store).clips).filter(({ track }) => track === "C1");
      expect(reach(store, ids[0])[0]).toBeGreaterThan(reach(store, first!.id)[1]);
    }
  });

  it("do so however the track comes to be, also for a third one", () => {
    const store = started();
    const text = [
      "1\n00:00:00,000 --> 00:00:03,000\n一\n",
      "2\n00:00:01,000 --> 00:00:04,000\n二\n",
      "3\n00:00:02,000 --> 00:00:05,000\n三\n",
    ].join("\n");
    const { tracks } = done(store, "caption.import", { text });
    const ups = (tracks as string[]).map((id) => upOf(store, id));
    expect(ups).toHaveLength(3);
    expect(ups[0]).toBe(0);
    expect(ups[1]).toBeLessThan(0);
    expect(ups[2]).toBeLessThan(ups[1]!);
  });

  it("stay on the picture, and do not make room for captions that are somewhere else", () => {
    const store = started();
    const { formats } = store.getState().manifest;
    const { top, bottom } = textAreaOf(formats[0]!);
    for (let index = 0; index < 12; index += 1)
      done(store, "track.add", { id: `T${index}`, kind: "caption" });
    expect(upOf(store, "T11")).toBeGreaterThan(top - bottom);
    const other = started();
    const edits = [{ owner: { track: "C1" }, path: "text.place", op: "set", value: "top" }];
    done(other, "property.edit", { edits });
    done(other, "track.add", { id: "C2", kind: "caption" });
    expect(upOf(other, "C2")).toBe(0);
  });

  it("keep their place when they get another style", () => {
    const store = started();
    done(store, "track.add", { id: "C2", kind: "caption" });
    const up = upOf(store, "C2");
    expect(up).toBeLessThan(0);
    done(store, "text.style", { track: "C2", style: "caption-bar" });
    expect(upOf(store, "C2")).toBe(up);
  });
});
