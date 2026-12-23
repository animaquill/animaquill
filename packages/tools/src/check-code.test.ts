import { ProblemSet, ProjectStore, type ProjectProblem } from "@animaquill/core";
import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { momentsOf } from "./check-code.ts";
import { missingFilesOf } from "./loads.ts";
import { PICTURE_PROBLEM_CODES, PROBLEM_TEXTS } from "./problems-en.ts";
import { openSample, testHost, toolsOn } from "./test-support.ts";
import type { FoundProblem, RanObject, RunRequest } from "./types.ts";

/**
 * aq_check_run as it runs code: what it runs, what it says of what did not run, and that it never
 * calls code fine that nobody ran.
 */

/** A host that runs scenes as `answer` says, and has a list for what is found. */
function runningOn(
  answer: (request: RunRequest) => readonly RanObject[] = (request) => [
    ...request.scenes.map(({ scene, moments }): RanObject => ({
      kind: "scene",
      id: scene,
      ran: true,
      moments: moments.map((_, index) => ({ texts: [], changed: index === 0 ? 0 : 0.2 })),
      problems: [],
    })),
    ...request.sounds.map((id): RanObject => ({
      kind: "sound",
      id,
      ran: true,
      moments: [],
      problems: [],
    })),
  ],
) {
  const store = openSample();
  const problems = new ProblemSet();
  const asked: RunRequest[] = [];
  const found: FoundProblem[] = [];
  const host = {
    ...testHost(store),
    problems: () => {
      problems.update(store.getState());
      problems.report(
        "picture",
        "test",
        found.filter(({ holds }) => holds(store.getState())).map(({ problem }) => problem),
      );
      return problems;
    },
    run: async (request: RunRequest) => {
      asked.push(request);
      return answer(request);
    },
    ranNow: () => false,
    checkedNow: () => false,
    found: (more: readonly FoundProblem[]) => void found.push(...more),
  };
  return { store, asked, found, ...toolsOn(host) };
}

const change = async (
  call: ReturnType<typeof runningOn>["call"],
  body = "<body><script>drawEye()</script>",
) => {
  await call("aq_file_read", { path: "scenes/title/index.html" });
  return call("aq_file_edit", {
    path: "scenes/title/index.html",
    edits: [{ old_text: "<body>", new_text: body }],
  });
};

const firstLine = (text: string) =>
  text.split("\n").find((line) => /\d+ errors?, /.test(line)) as string;

describe("aq_check_run", () => {
  it("runs the scenes that changed at three moments, and says so first", async () => {
    const { call, caller, asked } = runningOn();
    await change(call);
    caller.beginAnswer();
    const result = await call("aq_check_run");
    expect(asked).toHaveLength(1);
    expect(asked[0]?.scenes.map(({ scene }) => scene)).toEqual(["title"]);
    expect(asked[0]?.scenes[0]?.moments).toHaveLength(3);
    expect(firstLine(result.text)).toMatch(
      /^\d+ errors?, \d+ warnings?; ran 1 scene at 3 moments; format ok$/,
    );
    expect(result.data).toMatchObject({ ran: { scenes: 1, moments: 3 }, notRun: 0 });
  });

  it("runs nothing where nothing changed, and all of it when asked", async () => {
    const { call, asked } = runningOn();
    const none = await call("aq_check_run");
    expect(asked).toHaveLength(0);
    expect(firstLine(none.text)).toContain("no changed code to run");
    // What never ran is said, so that no result reads as if all were fine.
    expect(none.text).toContain("never ran in this editor as they are: ");
    await call("aq_check_run", { run: "all" });
    expect(asked[0]?.scenes.length).toBeGreaterThan(0);
  });

  it("says why something did not run, before any number", async () => {
    for (const [why, words] of [
      [{ reason: "time" }, "not run within the 30 s of a check"],
      [{ reason: "time", busy: "playing" }, "the user was playing the preview"],
      [{ reason: "time", busy: "hidden" }, "in the background, where the browser draws nothing"],
      [
        {
          reason: "failed",
          failure: { reason: "scene", layer: "x", state: "stopped", message: "too long" },
        },
        "it stopped: too long",
      ],
    ] as const) {
      const { call, caller } = runningOn((request) =>
        request.scenes.map(({ scene }): RanObject => ({
          kind: "scene",
          id: scene,
          ran: false,
          why,
          problems: [],
        })),
      );
      await change(call);
      caller.beginAnswer();
      const result = await call("aq_check_run");
      expect(firstLine(result.text)).toMatch(
        /^not all checked, 1 of 1 did not run; so far .*; ran nothing;/,
      );
      expect(result.text).toContain("not run: scene title: ");
      expect(result.text).toContain(words);
      expect(result.data).toMatchObject({ notRun: 1 });
    }
  });

  it("tells a scene whose animation does not run, and drops that once its code changed", async () => {
    const { call, caller, store } = runningOn((request) =>
      request.scenes.map(({ scene, moments }): RanObject => ({
        kind: "scene",
        id: scene,
        ran: true,
        moments: moments.map(() => ({ texts: [], changed: 0 })),
        problems: [],
      })),
    );
    await change(call, "<body><style>@keyframes a{to{opacity:1}}</style>");
    caller.beginAnswer();
    expect((await call("aq_check_run")).text).toContain("nothing-moves");
    store.execute({ type: "file.write", params: { path: "scenes/title/index.html", text: "x" } });
    expect((await call("aq_check_run", { run: "none" })).text).not.toContain("nothing-moves");
  });

  it("tells an empty end with what takes it away, which does", async () => {
    const { store } = ProjectStore.open(writeProject(createProject({ name: "短片" })));
    if (!store) throw new Error("no project");
    const { call } = toolsOn(testHost(store));
    const [track] = Object.keys(store.getState().timelines.main?.tracks ?? {});
    const added = await call("aq_edit", {
      operations: [
        {
          op: "clip.add",
          timeline: "main",
          track,
          start: "0",
          duration: "1.8",
          source: { kind: "color", color: "#123456" },
        },
      ],
    });
    expect(added.isError).toBe(false);
    expect(added.text).toMatch(/content ends at 1\.8, the timeline main is \d+ long: [\d.]+ s/);
    const checked = await call("aq_check_run");
    expect(checked.text).toContain("tail-empty");
    expect((await call("aq_timeline_read")).text).toContain("content ends at ");
    const fix = /tail-empty[^\n]*\n\s+fix: (\{.*\})/.exec(checked.text)?.[1] as string;
    const fixed = await call("aq_edit", { operations: [JSON.parse(fix)] });
    expect(fixed.isError).toBe(false);
    expect(fixed.text).not.toContain("content ends at ");
    expect((await call("aq_check_run")).text).not.toContain("tail-empty");
  });
});

describe("the moments a scene runs at", () => {
  it("are its first, middle and last frame", () => {
    const moments = momentsOf({ start: 1, end: 3 }, 30);
    expect(moments.map((seconds) => Math.floor(seconds * 30))).toEqual([30, 60, 89]);
    // Of a clip of one frame there is one.
    expect(momentsOf({ start: 0, end: 1 / 30 }, 30)).toHaveLength(1);
  });
});

describe("files that code loads", () => {
  const state = openSample().getState();
  const missing = (text: string, path = "scenes/title/index.html") =>
    missingFilesOf(state, path, text).map(({ path: at, line }) => `${at}:${line}`);

  it("are told where the project does not have them, with the line", () => {
    expect(
      missing('<body>\n<script type="module">import {x} from "../../code/nope.js";x()</script>'),
    ).toEqual(["code/nope.js:2"]);
    expect(missing('<link rel="stylesheet" href="gone.css">')).toEqual(["scenes/title/gone.css:1"]);
    expect(missing("a{background:url(b.png)}", "scenes/title/a.css")).toEqual([
      "scenes/title/b.png:1",
    ]);
  });

  it("are not guessed at: addresses, packages, comments and what code puts together", () => {
    for (const text of [
      '<img src="data:image/png;base64,AA">',
      '<a href="nope.html">x</a>',
      '<use href="#a"/>',
      "<script type=module>\n// import './nope.js'\n/* import './nope.js' */</script>",
      '<!-- <script src="nope.js"></script> -->',
      '<script type="module">import * as THREE from "three"; import(`./${name}.js`)</script>',
      "<script>const css = `url(${address})`</script>",
    ])
      expect(missing(text), text).toEqual([]);
  });
});

describe("the words of what looking finds", () => {
  it("are there for every code", () => {
    for (const code of PICTURE_PROBLEM_CODES) expect(PROBLEM_TEXTS[code], code).toBeDefined();
    const problem = { params: { text: 'a "b"' } } as unknown as ProjectProblem;
    expect(PROBLEM_TEXTS["text-small"]?.(problem.params)).toContain('"a \\"b\\""');
  });
});
