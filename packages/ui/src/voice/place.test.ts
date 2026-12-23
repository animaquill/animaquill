import type { ClipState, TimelineState, TrackState } from "@animaquill/core";
import { expect, it } from "vitest";
import { buildModel, type Row } from "../timeline/model.ts";
import { newVoiceName, rowFor, wantedRow } from "./place.ts";

const clip = (id: string, track: string, start: string, duration: string): ClipState => ({
  id,
  track,
  start,
  duration,
  source: { kind: "color", color: "#000000" },
});

const model = (tracks: readonly Partial<TrackState>[], clips: readonly ClipState[] = []) =>
  buildModel(
    "main",
    {
      name: "主线",
      sections: { s: { id: "s", duration: "10", order: 0 } },
      tracks: Object.fromEntries(
        tracks.map((track, order) => [track.id, { kind: "audio", order, ...track }]),
      ),
      clips: Object.fromEntries(clips.map((each) => [each.id, each])),
      markers: {},
      overrides: {},
    } as TimelineState,
    "30",
  );

const wish = { chosen: undefined, selected: [], name: "配音" };

it("goes where people say, then where they are, then where voices go", () => {
  const tracks = [
    { id: "v", kind: "video" as const },
    { id: "music" },
    { id: "talk", name: "配音" },
  ];
  const busy = model(tracks, [clip("m", "music", "0", "10")]);
  expect(wantedRow(busy, { ...wish, chosen: "music", selected: ["talk"] })?.id).toBe("music");
  expect(wantedRow(busy, { ...wish, selected: ["v", "music"] })?.id).toBe("music");
  expect(wantedRow(busy, wish)?.id).toBe("talk");
  expect(wantedRow(busy, { ...wish, chosen: "new", selected: ["music"] })).toBeUndefined();
  // A track that people chose and then removed.
  expect(wantedRow(busy, { ...wish, chosen: "gone" })?.id).toBe("talk");
});

it("takes an empty track before a new one, and never one that is locked or for music", () => {
  const music = clip("m", "music", "0", "10");
  expect(wantedRow(model([{ id: "music" }, { id: "empty" }], [music]), wish)?.id).toBe("empty");
  expect(wantedRow(model([{ id: "music" }], [music]), wish)).toBeUndefined();
  expect(wantedRow(model([{ id: "a", locked: true }]), { ...wish, selected: ["a"] })).toBe(
    undefined,
  );
});

it("fits between what is there, touching it on both sides, and over nothing", () => {
  const row = model([{ id: "a" }], [clip("x", "a", "0", "2"), clip("y", "a", "5", "1")])
    .rows[0] as Row;
  expect(rowFor(row, 2, 5)).toBe(row);
  expect(rowFor(row, 2, 5.1)).toBeUndefined();
  expect(rowFor(row, 1.9, 3)).toBeUndefined();
  // One that just began is over what it starts in, and not over what ends there.
  expect(rowFor(row, 1, 1)).toBeUndefined();
  expect(rowFor(row, 2, 2)).toBe(row);
});

it("gives a new track a name that nothing has yet", () => {
  expect(newVoiceName(model([{ id: "a" }]), "配音")).toBe("配音");
  const named = model([
    { id: "a", name: "配音" },
    { id: "b", name: "配音 2" },
  ]);
  expect(newVoiceName(named, "配音")).toBe("配音 3");
});
