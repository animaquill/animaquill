import { describe, expect, it } from "vitest";
import { ProjectStore } from "../../packages/core/src/index.ts";
import { createProject } from "../../packages/schema/src/index.ts";
import { errorsIn, issuesIn, momentsIn, tableOf, type TaskResult } from "./report.ts";

const result = (more: Partial<TaskResult> = {}): TaskResult => ({
  task: "sky",
  title: "15 秒科普",
  model: "m",
  ok: true,
  checks: [{ name: "长 13–17 秒", ok: true }],
  rounds: 5,
  calls: 7,
  failed: 0,
  input: 12_000,
  cached: 0,
  output: 900,
  seconds: 40,
  picture: "sky.png",
  ...more,
});

describe("the table of a run", () => {
  it("has a line for each task, and says what did not hold", () => {
    const table = tableOf([
      result(),
      result({
        task: "path",
        title: "沿路径",
        ok: false,
        checks: [{ name: "长 5 秒", ok: false, found: "10 秒" }],
      }),
    ]);
    expect(table).toContain("1 / 2 成");
    expect(table).toContain("path：长 5 秒，实际10 秒");
  });

  it("counts neither a task that left no result nor one not all measured as done", () => {
    const unmeasured = { name: "画面检查没有问题", ok: true, unmeasured: true } as const;
    const table = tableOf([result({ checks: [unmeasured] })], [], ["sky", "sound"]);
    expect(table).toContain("0 / 2 成");
    expect(table).toMatch(/^sky 15 秒科普\s+没量全/m);
    expect(table).toMatch(/^sound\s+没跑完$/m);
    expect(table).toContain("这些任务不算成：\n  sky：画面检查没有问题");
  });

  it("sets each number against the last run", () => {
    const table = tableOf([result()], [result({ ok: false, rounds: 8, input: 11_000 })]);
    expect(table).toContain("成（上次没成）");
    expect(table).toContain("5 (-3)");
    expect(table).toContain("12,000 (+1,000)");
  });
});

describe("what the tools say is wrong", () => {
  it("is read from their results", () => {
    expect(errorsIn("2 problems\nE scene-error scenes/a\nW unused b")).toEqual([
      "E scene-error scenes/a",
    ]);
  });

  // As aq_render_frames writes it.
  const LOOKED = [
    "rev k3x9:42",
    "code problems (the scenes ran for these frames):",
    'E scene-error scene intro "片头" scenes/intro/index.html:12:7: the code threw an error (at t=0) | said: "ReferenceError: gsap is not defined"',
    '  fix: {"op":"scene.update","scene":"intro"}',
    'W scene-resource scene intro "片头": a file the scene asked for did not load (at t=0) | said: "x.png"',
    "picture issues:",
    '- t=2 text "标题" (h1 in clip_intro) is 20 units high: hard to read below 28',
    "- and 3 more",
    "2 pictures of 512×288 come before this text, about 394 tokens in all",
    "2 frames of timeline main in format main (1920×1080), as the export renders them",
    "",
    "t=0 (image 1)",
    "clips, back to front (1):",
    '- clip_intro "片头" scene=intro box -960,-540 1920×1080; 100% of the picture; opacity 1',
    '  text "天为什么是" box -800,-160 700×180',
    '  text "\\"蓝\\"" box 900,-160 160×180; past the edge: right 100',
    "",
    "t=2 (image 2)",
    "clips, back to front (1):",
    "- clip_words caption box 0,0 10×10; 1% of the picture; opacity 1",
  ].join("\n");

  it("has the errors of the code as well as what is wrong with the picture", () => {
    expect(issuesIn(LOOKED)?.map((line) => line.slice(0, 14))).toEqual([
      "E scene-error ",
      "W scene-resour",
      '- t=2 text "标题',
      "- and 3 more",
    ]);
    expect(issuesIn("code problems: none\npicture issues: none\n- clip_a")).toEqual([]);
    expect(
      issuesIn("code problems: none (no scene on these frames)\npicture issues: none"),
    ).toEqual([]);
    expect(issuesIn("frame 1 of 2\n- clip_a")).toBeUndefined();
  });

  it("has the words of each frame, of scenes and of clips that are words", () => {
    const state = ProjectStore.create(createProject({ name: "a" })).getState();
    const [id, timeline] = Object.entries(state.timelines)[0] as [string, object];
    const clips = { clip_words: { source: { kind: "caption", text: "字幕" } } };
    const withWords = { ...state, timelines: { [id]: { ...timeline, clips } } } as never;
    expect(momentsIn(LOOKED, ["0", "2"], withWords)).toEqual([
      { at: 0, words: ["天为什么是", '"蓝"'], past: ['"蓝"'] },
      { at: 2, words: ["字幕"], past: [] },
    ]);
  });
});
