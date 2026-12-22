import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { Draft } from "./draft.ts";
import { followNotes, notesAtCut, notesOffClips, timedNotesOn } from "./note-edits.ts";
import { ProjectStore, USER } from "./store.ts";

/**
 * Every edit of clips asks what is here whether notes have to go along. Most projects have none, and
 * a timeline has thousands of clips: it may cost them nothing that anybody could measure.
 */
const CLIPS = 5000;
const MAIN = "timelines/main/timeline.json";

function open(notes = 0): ProjectStore {
  const files = writeProject(createProject({ name: "大项目" }));
  const timeline = JSON.parse(files.get(MAIN) as string);
  timeline.sections = [{ id: "s1", duration: String(CLIPS) }];
  timeline.tracks = [
    {
      id: "V1",
      kind: "video",
      clips: Array.from({ length: CLIPS }, (_, index) => ({
        id: `c${index}`,
        start: String(index),
        duration: "1",
        source: { kind: "color", color: "#336699" },
      })),
    },
  ];
  files.set(MAIN, JSON.stringify(timeline));
  if (notes > 0) {
    const all = Array.from({ length: notes }, (_, index) => ({
      id: `n${index}`,
      status: "pending",
      text: "改这里",
      timeline: "main",
      time: `${(index % CLIPS) + 0.25}`,
      createdAt: "2026-11-05T10:00:00.000Z",
    }));
    files.set("notes.json", JSON.stringify({ notes: all }));
  }
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  return store;
}

const best = (runs: number, run: () => void): number => {
  let fastest = Number.POSITIVE_INFINITY;
  for (let index = 0; index < runs; index++) {
    const started = performance.now();
    run();
    fastest = Math.min(fastest, performance.now() - started);
  }
  return fastest;
};

describe("a timeline of 5000 clips without notes", () => {
  it("asks about notes in no time, next to what one command takes", () => {
    const store = open();
    const clips = Object.keys(store.getState().timelines["main"]!.clips);
    const all = new Set(clips);
    let at = 0;
    const command = best(5, () => {
      at += 1;
      const params = { timeline: "main", clip: `c${at}`, changes: { name: `n${at}` } };
      const result = store.execute({ type: "clip.update", params });
      expect(result.ok).toBe(true);
    });
    const draft = new Draft(store.getState(), USER);
    draft.set(["manifest", "name"], "x");
    const asking = best(5, () => {
      notesOffClips(draft, "main", all);
      timedNotesOn(draft.state, "main");
      followNotes(draft, []);
    });
    // For each clip there is, which a batch that cuts them all would ask.
    const cutting = best(5, () => {
      for (const clip of clips) notesAtCut(draft, "main", clip, { n: 1n, d: 2n }, "x");
    });
    expect(asking).toBeLessThan(Math.max(0.05, command / 50));
    expect(cutting).toBeLessThan(5);
  });
});

describe("a timeline of 5000 clips and 5000 notes", () => {
  it("moves each note once when thousands of gaps close, not once for each gap", () => {
    const store = open(CLIPS);
    const clips = Array.from({ length: CLIPS / 2 }, (_, index) => `c${index * 2}`);
    const params = { timeline: "main", clips, ripple: true };
    const started = performance.now();
    const result = store.execute({ type: "clip.remove", params });
    const took = performance.now() - started;
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const ofNotes = result.patches.filter(({ path }) => path[0] === "notes");
    // All but the one that is in the first gap at zero have another time, and that has it too.
    expect(ofNotes).toHaveLength(CLIPS);
    const { notes } = store.getState();
    expect([notes?.["n0"]?.time, notes?.["n1"]?.time, notes?.["n4999"]?.time]).toEqual([
      "0",
      "0.25",
      "2499.25",
    ]);
    // Each gap for each note took two and a half minutes.
    expect(took).toBeLessThan(15_000);
    expect(store.undo().ok).toBe(true);
    expect(store.getState().notes?.["n4999"]?.time).toBe("4999.25");
  }, 60_000);
});
