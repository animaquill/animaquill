import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { ProjectStore, type CommandResult } from "./store.ts";

function success(result: CommandResult) {
  if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  return result;
}

const PAIRS = 2500;

/** 2500 videos with their sound, each right after the one before: 5000 clips. */
function longTimeline(): ProjectStore {
  const project = createProject({ name: "大项目" });
  const main = project.timelines.get("main")?.document;
  if (!main) throw new Error("no timeline");
  const clipsOf = (kind: "video" | "audio", prefix: string) =>
    Array.from({ length: PAIRS }, (_, index) => ({
      id: `${prefix}${index}`,
      start: String(index * 2),
      duration: "2",
      offset: "1",
      link: `l${index}`,
      source: { kind, media: { asset: "file" } },
    }));
  const tracks = [
    { id: "video", kind: "video", clips: clipsOf("video", "v") },
    { id: "audio", kind: "audio", clips: clipsOf("audio", "s") },
  ];
  return ProjectStore.create({
    ...project,
    timelines: new Map([
      [
        "main",
        {
          document: { ...main, sections: [{ id: "all", duration: "6000" }], tracks } as never,
          overrides: new Map(),
        },
      ],
    ]),
  });
}

/** The whole timeline goes along in one pass: no more than moving each clip of it. */
describe("the speed of a clip", () => {
  it("with 5000 clips going along takes about as long as moving them", { timeout: 60_000 }, () => {
    const store = longTimeline();
    const run = (type: string, params: Record<string, unknown>) =>
      success(store.execute({ type, params: { timeline: "main", ...params } }));
    const timed = (work: () => void) => {
      const took: number[] = [];
      for (let index = 0; index < 3; index++) {
        const started = performance.now();
        work();
        took.push(performance.now() - started);
        store.undo();
      }
      return Math.min(...took);
    };
    const later = Array.from({ length: PAIRS }, (_, index) => [`v${index}`, `s${index}`]).flat();
    const move = timed(() =>
      run("clip.move", {
        clips: later.map((clip) => ({ clip, start: String(Number(clip.slice(1)) * 2 + 1) })),
      }),
    );
    const speed = timed(() =>
      run("clip.setSpeed", { clips: ["v0", "s0"], speed: 2, ripple: true }),
    );
    // A pass for each of them would take hundreds of times as long; busy machines are off by some.
    expect(speed).toBeLessThan(move * 4);
  });
});
