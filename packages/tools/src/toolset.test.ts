import { readFileSync } from "node:fs";
import { createProject } from "@animaquill/schema";
import { ProjectStore, SCENE_API_CODES, SCENE_LOADER_CODES, aiTask } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { HOWTO_PAGES, TYPE_PAGES } from "./guide/pages.ts";
import { CRAFT_PAGES } from "./guide/craft.ts";
import { KIT_GUIDE, PROJECT_FORMAT, SCENE_RUNTIME } from "./guide/texts.ts";
import { HAS_CHINESE } from "./issues.ts";
import { PROBLEM_TEXTS, STATIC_PROBLEM_CODES } from "./problems-en.ts";
import { AI_OPERATIONS } from "./schema.ts";
import { ALTERNATIVES } from "./texts/eval/alternatives.ts";
import { DIRECTIVE_OVERRIDES, DIRECTIVE_TEXTS } from "./texts/eval/directive.ts";
import { DEFAULT_TEXTS, editExamples, operationExamples } from "./texts/index.ts";
import {
  ADVICE,
  COMMAND,
  DIRECTIVE_PHRASES,
  openSample,
  testHost,
  toolsOn,
} from "./test-support.ts";
import { fromTemplates } from "./templates.ts";
import { TOOLSET_VERSION } from "./toolset.ts";
import type { Tool } from "./types.ts";

/**
 * How many characters the list of tools takes, as services get it: names, descriptions and the
 * schemas of parameters. Measured 52 088 (2026-11-12, toolset 2026.3: aq_edit names its operations
 * and each branch of its schema says what the operation does; 2026.2 took 52 874, 2026.1 54 191);
 * the 48 tools before took 67 322. 2026.5 added seven operations of the project properties
 * (project.setDescription to timeline.setDefault) and took 55 334 (2026-11-15); 2026.6 gave
 * aq_selection_read at and messages_back, to read what the editor showed as a message was sent, and
 * took 56 248 (2026-11-15); 2026.7 added aq_render_frames, which renders frames and says what is on
 * them, and took 60 635 (2026-11-15); 2026.8 added aq_audio_analyze, which mixes and measures the sound, and
 * took 63 245 (2026-11-15); 2026.9 gave aq_propose kind "plan", the plan the user asked for first, and
 * took 64 308 (2026-11-16); 2026.10 added section.split and section.moveBoundary, gave section.update
 * and marker.update clear, and section.remove gives the time of a section to the one before it,
 * and took 65 626 (2026-11-17); 2026.11 added clip.link and clip.unlink, and aq_edit says that it
 * changes only the clips it lists, and took 66 656 (2026-11-17); 2026.12 added timeline.closeGap
 * and timeline.removeRange and gave clip.remove ripple and rippleTracks, and took 68 485
 * (2026-11-17); 2026.13 added timeline.openGap, gave clip.add and clip.move overlap "insert" with
 * rippleTracks, and clip.trim together, ripple and rippleTracks, and took 70 037 (2026-11-17);
 * 2026.14 added clip.slip, clip.slide and clip.roll, and took 72 022 (2026-11-17); 2026.15 gave
 * keys presetParams, and took 72 208 (2026-11-17); 2026.16 gave setInterp springs and presets, and
 * took 72 819 (2026-11-17); 2026.17 added setExtend and setNoise to property.edit, and took 73 673
 * (2026-11-17); 2026.18 added retimeKeys, and took 74 466 (2026-11-17); 2026.19 gave
 * property.edit owners that are tracks of sound (PropertyOwner), and took 74 573 (2026-11-18);
 * 2026.20 gave the operations of effects tracks and the master, and property.edit the master, and
 * took 75 475 (2026-11-18); 2026.21 says in aq_edit that a track the batch leaves without clips goes
 * with it, and took 75 721 (2026-11-26); 2026.22 added aq_agents_list, aq_send and aq_agents_notify,
 * for the other conversations of the project, and took 77 297 (2026-11-28); 2026.23 left out what the
 * format has no more, such as libraries, buses and beats, and what it keeps and nothing follows
 * yet, such as versions of clips, added clip.setSpeed and clip.freeze, gave aq_render_frames
 * motion and safe, which says what it finds wrong, gave aq_check_run run, as it runs the code, and
 * has it say how the timeline played, found assets by their tags, gave scene.add template and params,
 * made titles and captions one kind of clip with ten operations of their own, says when tools are
 * of use, how times are given, and that AGENTS.md holds the notes of the project, added aq_export,
 * which exports the video and looks it over, has twelve templates for scenes, gave clips
 * sourceEnd, gave sound.add template and params, and gave caption.fromScript bilingual. It took
 * 87 240 (2026-12-23). It is a ceiling, so that the list does not grow unnoticed.
 */
const MOST_CHARACTERS = 87_250;

const listOf = (tools: Iterable<Tool>) =>
  [...tools].map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));

type Node = Record<string, unknown>;

/** Every place in a schema, with its JSON pointer. */
function* walk(node: unknown, pointer = "#"): Generator<[string, Node]> {
  if (typeof node !== "object" || node === null) return;
  if (Array.isArray(node)) {
    for (const [index, item] of node.entries()) yield* walk(item, `${pointer}/${index}`);
    return;
  }
  yield [pointer, node as Node];
  for (const [key, item] of Object.entries(node)) yield* walk(item, `${pointer}/${key}`);
}

function resolve(root: unknown, ref: string): unknown {
  let node = root;
  for (const part of ref.replace(/^#\//, "").split("/")) {
    node = (node as Node | undefined)?.[part];
  }
  return node;
}

/** The text of a result, without the epoch of the revision, which is new for every store. */
const plain = (text: string) => text.replace(/^rev [a-z0-9]+:/, "rev <epoch>:");

describe("the toolset", () => {
  it("is eighteen tools, in a fixed order", () => {
    const { tools } = toolsOn();
    expect([...tools.keys()]).toEqual([
      "aq_project_status",
      "aq_timeline_read",
      "aq_object_read",
      "aq_search",
      "aq_file_read",
      "aq_selection_read",
      "aq_guide",
      "aq_edit",
      "aq_file_edit",
      "aq_file_write",
      "aq_propose",
      "aq_render_frames",
      "aq_audio_analyze",
      "aq_export",
      "aq_check_run",
      "aq_agents_list",
      "aq_send",
      "aq_agents_notify",
    ]);
  });

  it("as the comparison table has it, is toolset 2026.1 to the byte, with the operations and parameters since", async () => {
    const list = JSON.stringify(
      listOf(toolsOn(testHost(), undefined, DIRECTIVE_TEXTS).tools.values()),
      null,
      1,
    );
    expect(list).toBe(
      readFileSync(new URL("__snapshots__/toolset-2026.1.json", import.meta.url), "utf8"),
    );
  });

  it("is the same to the byte within a version, and no larger than it was", async () => {
    const { tools } = toolsOn();
    const list = JSON.stringify(listOf(tools.values()));
    expect(JSON.stringify(listOf(toolsOn().tools.values()))).toBe(list);
    expect(list.length).toBeLessThanOrEqual(MOST_CHARACTERS);
    await expect(JSON.stringify(listOf(tools.values()), null, 1)).toMatchFileSnapshot(
      `__snapshots__/toolset-${TOOLSET_VERSION}-default.json`,
    );
  });

  it("describes every parameter, also of every operation", () => {
    const missing: string[] = [];
    for (const tool of toolsOn().tools.values()) {
      const properties = (tool.inputSchema.properties ?? {}) as Record<string, Node>;
      for (const [name, schema] of Object.entries(properties)) {
        if (typeof schema.description !== "string") missing.push(`${tool.name}.${name}`);
      }
      if (tool.name !== "aq_edit") continue;
      const operations = properties.operations as Node;
      for (const branch of (operations.items as Node).anyOf as Node[]) {
        const op = ((branch.properties as Node).op as Node).const;
        for (const [name, schema] of Object.entries(branch.properties as Record<string, Node>)) {
          if (name !== "op" && typeof schema.description !== "string")
            missing.push(`${String(op)}.${name}`);
        }
      }
      for (const [name, schema] of Object.entries(operations.$defs as Record<string, Node>)) {
        if (typeof schema.description !== "string") missing.push(`$defs.${name}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps the types that operations share where every reference finds them", () => {
    for (const tool of toolsOn().tools.values()) {
      expect(tool.inputSchema.$defs, tool.name).toBeUndefined();
      for (const [pointer, node] of walk(tool.inputSchema)) {
        if (typeof node.$ref !== "string") continue;
        expect(node.$ref, pointer).toMatch(/^#\/properties\/operations\/\$defs\//);
        expect(resolve(tool.inputSchema, node.$ref), `${tool.name} ${pointer}`).toBeDefined();
      }
    }
  });

  it("speaks English to AI, plainly", () => {
    const list = JSON.stringify(listOf(toolsOn().tools.values()));
    expect(list).not.toMatch(HAS_CHINESE);
    expect(list).not.toMatch(/\b(IMPORTANT|MUST|NEVER|ALWAYS|CRITICAL)\b/);
    for (const code of STATIC_PROBLEM_CODES) {
      expect(PROBLEM_TEXTS[code], code).toBeDefined();
      expect(PROBLEM_TEXTS[code]?.({}) ?? "", code).not.toMatch(HAS_CHINESE);
      for (const advice of ADVICE)
        expect(PROBLEM_TEXTS[code]?.({}) ?? "", code).not.toMatch(advice);
    }
  });

  it("says for everything a scene can do wrong what happened, and what works instead", () => {
    const tables = [
      ["scene-loader", SCENE_LOADER_CODES],
      ["scene-api", SCENE_API_CODES],
    ] as const;
    for (const [problem, codes] of tables) {
      for (const code of codes) {
        const text = PROBLEM_TEXTS[problem]?.({ code, target: "logo" }) ?? "";
        // Two halves: a cause, and after the first ";" or ":" or "," how it does work.
        expect(text, code).toMatch(/^.{15,}?[;:,] .{15,}$/s);
        expect(text, code).not.toMatch(HAS_CHINESE);
        for (const advice of ADVICE) expect(text, code).not.toMatch(advice);
      }
    }
  });

  it("names what is built in where a scene wants a library that is not", () => {
    const say = (code: string, target: string) =>
      PROBLEM_TEXTS["scene-loader"]?.({ code, target }) ?? "";
    expect(say("bare-import", "gsap")).toContain('import { timeline } from "aq/kit"');
    const cdn = "https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js";
    expect(say("external-url", cdn)).toContain('import { timeline } from "aq/kit"');
    expect(say("bare-import", "left-pad")).toContain("aq/kit, animejs, d3, three");
    const jsm = "https://unpkg.com/three@0.160.0/examples/jsm/";
    expect(say("external-url", `${jsm}environments/RoomEnvironment.js`)).toContain(
      'import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"',
    );
    for (const missing of [
      say("external-url", `${jsm}controls/OrbitControls.js`),
      say("bare-import", "three/addons/controls/OrbitControls.js"),
    ]) {
      expect(missing).toContain("this part of three is not built in");
      expect(missing).toContain("single ES module file in code/");
      expect(missing).not.toContain("what does this here");
    }
  });

  it("says what tools are and do, and does not tell AI when to call them", () => {
    // What tells a model what to do, or always to do it, makes new models call tools for that
    // even where they need not: the words of the tools only say what is so. How to work is for
    // the system prompt, once. Each of these phrases is a command in every context they can be in.
    const found = [...DIRECTIVE_PHRASES, ...ADVICE, COMMAND].flatMap((phrase) =>
      Object.entries(DEFAULT_TEXTS)
        .filter(([key, value]) => !key.startsWith("system.") && phrase.test(JSON.stringify(value)))
        .map(([key]) => `${key}: ${String(phrase)}`),
    );
    expect(found).toEqual([]);
    // The table they replaced had them, which the check finds.
    const before = DIRECTIVE_PHRASES.filter((phrase) =>
      Object.values(DIRECTIVE_OVERRIDES).some((value) => phrase.test(JSON.stringify(value))),
    );
    expect(before.length).toBeGreaterThan(5);
  });

  // aq_export leaves the project alone, but makes a file: clients that ask before a tool does
  // something are to ask before that too.
  it("says which tools change something, and that none of them does what cannot be taken back", () => {
    const tools = [...toolsOn().tools.values()];
    expect(
      tools.filter(({ annotations }) => !annotations.readOnlyHint).map(({ name }) => name),
    ).toEqual(["aq_edit", "aq_file_edit", "aq_file_write", "aq_export"]);
    for (const { name, annotations } of tools) {
      expect(annotations.destructiveHint ?? false, name).toBe(false);
      expect(annotations.openWorldHint, name).toBe(false);
    }
  });

  it("lists every operation AI can use in the description of aq_edit, and no other", () => {
    const tool = toolsOn().tools.get("aq_edit") as Tool;
    const listed = tool.description
      .split("\n")
      .filter((line) => /^[a-z]+: [a-z]+\.[a-zA-Z]+/.test(line));
    const names = listed.flatMap((line) => line.slice(line.indexOf(": ") + 2).split(", "));
    expect(names.toSorted()).toEqual(AI_OPERATIONS.map(({ name }) => name).toSorted());
    expect(tool.description).not.toContain("clip.setProperty");
    expect(tool.description).not.toContain("asset.add");
    // What each one does is in its branch of the schema.
    const operations = (tool.inputSchema.properties as Node).operations as Node;
    for (const branch of (operations.items as Node).anyOf as Node[]) {
      expect(branch.description, JSON.stringify(branch.properties)).toMatch(/^[A-Z].+\.$/);
    }
  });

  it("keeps each description within what clients load: 4,000 characters", () => {
    // Claude Code cuts a description loaded directly at 4,096 characters, and its tool search
    // reads the first 4,096 only (the audit of MCP, 2026-11-12).
    for (const tool of toolsOn().tools.values()) {
      expect(tool.description.length, tool.name).toBeLessThanOrEqual(4_000);
    }
  });

  it("keeps each text of the table within the limits of a model pack", () => {
    // The limits of model packs: the default pack keeps them too.
    const limit = (key: string): number => {
      if (key.startsWith("system.")) return 4_000;
      if (/^tools\.[a-z_]+\.description$/.test(key)) return 4_000;
      if (/^ops\.[^.]+\.[^.]+\.summary$/.test(key)) return 200;
      if (/^ops\.[^.]+\.[^.]+\.description$/.test(key)) return 2_000;
      return 500;
    };
    const over = Object.entries(DEFAULT_TEXTS).flatMap(([key, value]) => {
      if (typeof value === "string") return value.length > limit(key) ? [key] : [];
      return value.filter((example) => JSON.stringify(example).length > 2_000).map(() => key);
    });
    expect(over).toEqual([]);
  });

  it("has examples that fit and run on the sample project", async () => {
    const store = openSample();
    const edit = toolsOn(testHost(store)).tools.get("aq_edit") as Tool;
    // The batches of the pages that people write, one line each.
    const written = [...CRAFT_PAGES, ...HOWTO_PAGES, ...TYPE_PAGES].flatMap(({ text }) =>
      text
        .split("\n")
        .filter((line) => line.startsWith('[{"op":'))
        .map((line) => JSON.parse(line) as Record<string, unknown>[]),
    );
    expect(written.length).toBeGreaterThanOrEqual(HOWTO_PAGES.length + TYPE_PAGES.length);
    // The sample has one caption, from the string tables: the examples of captions have these too.
    const captions = [
      { id: "caption_small", start: "21", text: "Atoms are very small, too small to see" },
      { id: "caption_empty", start: "23", text: "and mostly empty" },
    ];
    for (const { id, start, text } of captions) {
      const params = {
        timeline: "main",
        track: "track_captions",
        id,
        start,
        duration: "2",
        source: { kind: "text", text },
      };
      expect(store.execute({ type: "clip.add", params }).ok).toBe(true);
    }
    const batches = [
      ...AI_OPERATIONS.flatMap(({ name: op }) =>
        operationExamples(DEFAULT_TEXTS, op).map(({ params }) => [{ op, ...params }]),
      ),
      ...editExamples(DEFAULT_TEXTS),
      ...editExamples(DIRECTIVE_TEXTS),
      ...Object.values(ALTERNATIVES).flatMap(({ texts }) =>
        editExamples({ ...DEFAULT_TEXTS, ...texts }),
      ),
      ...written,
    ];
    for (const operations of batches) {
      expect(edit.validate({ operations }), JSON.stringify(operations)).toBeUndefined();
      const templates = await fromTemplates(operations);
      if ("error" in templates) throw new Error(templates.error.text);
      const calls = templates.operations.map(({ op, ...params }) => ({ type: String(op), params }));
      const result = store.executeBatch(calls, { origin: aiTask("t"), dryRun: true });
      expect(result.ok, `${JSON.stringify(operations)} ${JSON.stringify(result)}`).toBe(true);
    }
  });

  it("gives the manual from the documents as they are", () => {
    const read = (name: string) =>
      readFileSync(new URL(`../../../docs/${name}`, import.meta.url), "utf8");
    // Run `pnpm --filter @animaquill/tools guide-texts` when one of them changed.
    expect(PROJECT_FORMAT).toBe(read("project-format.md"));
    expect(SCENE_RUNTIME).toBe(read("scene-runtime.en.md"));
    expect(KIT_GUIDE).toBe(read("../packages/scene-kit/src/kit/GUIDE.md"));
  });
});

describe("results", () => {
  /** What AI reads of the sample project: the compact lines are its view of a project. */
  it.each([
    ["aq_project_status", {}],
    ["aq_timeline_read", {}],
    [
      "aq_object_read",
      { ids: ["clip_interview", "track_voice", "project"], response_format: "concise" },
    ],
    ["aq_search", { query: "logo" }],
    ["aq_check_run", { limit: 5 }],
    ["aq_guide", { topic: "ops/property.edit" }],
    ["aq_guide", {}],
  ])("of %s read as they did", async (name, args) => {
    const { call } = toolsOn();
    const result = await call(name, args);
    expect(result.isError).toBe(false);
    expect(plain(result.text)).toMatchSnapshot();
  });

  it("go on with a cursor, which a change of the project makes out of date", async () => {
    const project = createProject({ name: "长" });
    const main = project.timelines.get("main")?.document as Node;
    const clips = Array.from({ length: 300 }, (_, index) => ({
      id: `c${index}`,
      start: String(index),
      duration: "1",
      source: { kind: "color", color: "#000000" },
    }));
    const store = ProjectStore.create({
      ...project,
      timelines: new Map([
        [
          "main",
          {
            document: { ...main, tracks: [{ id: "v", kind: "video", clips }] } as never,
            overrides: new Map(),
          },
        ],
      ]),
    });
    const { call, caller } = toolsOn(testHost(store));
    const first = await call("aq_timeline_read", { limit: 120 });
    expect(first.text).toContain("clips 1-120 of 300, by start:");
    expect(first.text).toContain('180 more; cursor "c1" gives the next ones.');
    const next = await call("aq_timeline_read", { limit: 120, cursor: "c1" });
    expect(next.text).toContain("clips 121-240 of 300");
    expect(next.text).toContain("c120 track=v 120..121");
    caller.beginAnswer();
    await call("aq_edit", { operations: [{ op: "project.rename", name: "改了" }] });
    const late = await call("aq_timeline_read", { limit: 120, cursor: "c2" });
    expect(late.text).toMatch(/^error cursor-expired/);
    const other = await call("aq_timeline_read", { limit: 50, cursor: "c1" });
    expect(other.text).toMatch(/^error cursor-expired/);
  });

  it("stay within 40 000 characters, cut at a line that says how to go on", async () => {
    const project = createProject({ name: "长" });
    const main = project.timelines.get("main")?.document as Node;
    const clips = Array.from({ length: 500 }, (_, index) => ({
      id: `c${index}`,
      name: "x".repeat(200),
      start: String(index),
      duration: "1",
      source: { kind: "color", color: "#000000" },
    }));
    const store = ProjectStore.create({
      ...project,
      timelines: new Map([
        [
          "main",
          {
            document: { ...main, tracks: [{ id: "v", kind: "video", clips }] } as never,
            overrides: new Map(),
          },
        ],
      ]),
    });
    const { call } = toolsOn(testHost(store));
    const result = await call("aq_timeline_read", { limit: 500 });
    expect(result.text.length).toBeLessThanOrEqual(40_000);
    expect(result.text).toMatch(/\d+ more; cursor "c1"/);
  });

  it("say when there is no project, and check parameters before anything", async () => {
    const host = testHost();
    const { tools, call } = toolsOn(host);
    expect(tools.get("aq_timeline_read")?.validate({ limit: 0 })?.text).toMatch(
      /^error invalid-params/,
    );
    expect(tools.get("aq_timeline_read")?.validate({ limit: 5 })).toBeUndefined();
    host.open(undefined);
    expect((await call("aq_project_status")).text).toMatch(/^error no-project/);
  });
});
