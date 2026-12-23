import { ProjectStore, aiTask, withId, type RenderLayer } from "@animaquill/core";
import { createProject, writeProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { frameFacts, planOf } from "./look-facts.ts";
import { testHost, toolsOn } from "./test-support.ts";
import { factLines, type LookData } from "./tools/look.ts";
import type { LookAnswer, LookRequest, LookedShot, ToolHost } from "./types.ts";

/**
 * aq_render_frames with a renderer that pretends: the moments it asks for, the boxes it draws, what
 * the list says is on a frame, comparisons, failures and models that cannot see.
 */

/** A 1920×1080 project with a background, a title past the right edge, a logo and a picture. */
function project(): ProjectStore {
  const files = writeProject(createProject({ name: "看" }));
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string) as {
    sections: { duration: string }[];
    tracks: { id: string; kind: string; clips: unknown[] }[];
  };
  timeline.sections = timeline.sections.map((section) => ({ ...section, duration: "30" }));
  (timeline.tracks[0] as { clips: unknown[] }).clips = [
    {
      id: "clip_bg",
      name: "背景",
      start: "0",
      duration: "30",
      source: { kind: "color", color: "#202020" },
    },
    {
      id: "clip_photo",
      name: "照片",
      start: "20",
      duration: "10",
      source: { kind: "image", media: { asset: "pic" } },
      properties: { fit: "cover" },
    },
  ];
  timeline.tracks.push({
    id: "track_top",
    kind: "video",
    clips: [
      {
        id: "clip_title",
        name: "标题",
        start: "0",
        duration: "10",
        source: { kind: "color", color: "#ffffff" },
        // 700 to 1100 across: 140 past the right edge, which is at 960.
        properties: { "transform.width": 400, "transform.height": 200, "transform.x": 900 },
      },
      {
        id: "clip_logo",
        name: "Logo",
        start: "0",
        duration: "10",
        source: { kind: "color", color: "#3366ff" },
        // 650 to 850 across and -150 to 50 down: it overlaps the title.
        properties: {
          "transform.width": 200,
          "transform.height": 200,
          "transform.x": 750,
          "transform.y": -50,
        },
      },
    ],
  });
  files.set(path, JSON.stringify(timeline));
  const assets = JSON.parse(files.get("assets.json") ?? '{"assets":{}}') as {
    assets: Record<string, unknown>;
  };
  assets.assets.pic = {
    name: "海边",
    kind: "image",
    path: "assets/pic.png",

    hash: "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=",
    info: { width: 1000, height: 1000 },
  };
  files.set("assets.json", JSON.stringify(assets));
  const { store } = ProjectStore.open(files);
  if (!store) throw new Error("the project did not open");
  return store;
}

const picture = (name: string, width = 1024, height = 576) => ({
  image: `sha256:${name.padEnd(64, "0").slice(0, 64)}`,
  type: "image/jpeg",
  width,
  height,
  bytes: 1000,
});

/** An answer to a request, with nothing wrong on its frames but what `with_` says. */
const seen = (request: LookRequest, with_: Partial<Extract<LookAnswer, { ok: true }>> = {}) =>
  ({
    ok: true,
    sees: true,
    width: 1024,
    height: 576,
    shots: request.shots.map((_, index) => ({ picture: picture(String(index)) })),
    moments: request.shots.map(() => ({ texts: [] })),
    problems: [],
    ran: 0,
    ...with_,
  }) satisfies LookAnswer;

/** A renderer that keeps what it was asked and answers with pictures, or with what `answer` says. */
function renderer(answer?: (request: LookRequest) => LookAnswer) {
  const asked: LookRequest[] = [];
  const look = async (request: LookRequest): Promise<LookAnswer> => {
    asked.push(request);
    if (answer) return answer(request);
    const perPicture = request.sheet?.perPicture ?? 1;
    const shots: LookedShot[] =
      request.kind === "sheet"
        ? Array.from({ length: Math.ceil(request.shots.length / perPicture) }, (_, index) => ({
            picture: picture(`a${index}`),
          }))
        : request.shots.map((shot, index) => ({
            picture: picture(String(index)),
            ...(shot.marks.length > 0 && { clean: picture(`c${index}`) }),
            ...(request.before && {
              before: picture(`b${index}`),
              diff: picture(`d${index}`),
              changed: { ratio: 0.0625, box: { x: 0, y: 288, width: 512, height: 288 } },
            }),
          }));
    return seen(request, { shots });
  };
  return { asked, look };
}

function setUp(answer?: (request: LookRequest) => LookAnswer, extra: Partial<ToolHost> = {}) {
  const store = project();
  const { asked, look } = renderer(answer);
  const host = { ...testHost(store), look, ...extra };
  return { store, asked, ...toolsOn(host) };
}

const lookOf = (data: unknown) => (data as { look: LookData }).look;

describe("aq_render_frames", () => {
  it("renders each moment on its frame, the pictures first, with what is on it", async () => {
    const { call, asked } = setUp();
    const result = await call("aq_render_frames", { times: ["2", "4.51"] });
    expect(result.isError).toBe(false);
    // 4.51 is in frame 135 at 30 frames a second, which starts at 4.5.
    expect(asked[0]?.shots.map(({ seconds }) => seconds)).toEqual([2, 4.5]);
    expect(asked[0]).toMatchObject({
      kind: "frames",
      timeline: "main",
      format: "landscape",
      texts: true,
    });
    expect(result.images?.map(({ role, note }) => [role, note])).toEqual([
      ["frame", '[image 1: timeline main "主线" in format landscape (1920×1080) at t=2, 1024×576]'],
      [
        "frame",
        '[image 2: timeline main "主线" in format landscape (1920×1080) at t=4.5, 1024×576]',
      ],
    ]);
    expect(result.text).toContain(
      "2 pictures of 1024×576 come before this text, about 1574 tokens in all",
    );
    expect(result.text).toContain("world units: the picture is x -960..960, y -540..540");
    expect(result.text).toContain("clips, back to front (3):");
    expect(result.text).toContain(
      '- clip_title "标题" color=#ffffff box 700,-100 400×200; 2.5% of the picture; opacity 1; past the edge: right 140; overlaps clip_logo "Logo"',
    );
    expect(result.text).toContain(
      '- clip_bg "背景" color=#202020 box -960,-540 1920×1080; 100% of the picture; opacity 1',
    );
    const look = lookOf(result.data);
    expect(look.kind).toBe("frames");
    expect(look.tokens).toBe(1574);
    expect(look.shots[0]?.findings).toEqual([
      { kind: "overlap", id: "clip_logo", name: "Logo", other: "clip_title", otherName: "标题" },
      { kind: "past", id: "clip_title", name: "标题", side: "right", by: 140 },
    ]);
  });

  it("says how far a picture is out of its shape, and not when it keeps it", () => {
    const store = project();
    const state = store.getState();
    const plan = planOf(state, "main", undefined);
    if (!plan) throw new Error("no plan");
    const photo = (fit: RenderLayer["fit"]) =>
      frameFacts(
        state,
        "main",
        { ...plan, layers: plan.layers.map((layer) => ({ ...layer, fit })) },
        21,
      ).clips.find(({ id }) => id === "clip_photo");
    // The picture is 1000 by 1000, in a box as large as the picture.
    expect(photo("stretch")).toMatchObject({
      cropped: false,
      stretched: { fit: "stretch", across: 1.92, down: 1.08 },
    });
    expect(photo("stretch")?.stretched?.wider).toBeCloseTo(1.92 / 1.08, 9);
    const said = (fit: RenderLayer["fit"]) => {
      const facts = frameFacts(
        state,
        "main",
        { ...plan, layers: plan.layers.map((layer) => ({ ...layer, fit })) },
        21,
      );
      return factLines(facts).find((line) => line.includes("clip_photo"));
    };
    expect(said("stretch")).toContain(
      "media stretched out of shape: 1.778× wider than its own proportions (fit stretch)",
    );
    for (const fit of ["contain", "cover", "fixed"] as const) {
      expect(photo(fit)?.stretched, fit).toBeUndefined();
    }
  });

  it("says when a picture cuts its media to its box, and what the scenes say of their text", async () => {
    const store = project();
    const state = store.getState();
    const plan = planOf(state, "main", undefined);
    if (!plan) throw new Error("no plan");
    const facts = frameFacts(state, "main", plan, 21);
    expect(facts.clips.find(({ id }) => id === "clip_photo")).toMatchObject({
      cropped: true,
      outside: false,
    });
    expect(facts.clips.find(({ id }) => id === "clip_photo")?.stretched).toBeUndefined();
    // Text of a scene is in the CSS pixels of its page, which is its clip box: the world, here.
    const withText = frameFacts(
      state,
      "main",
      {
        ...plan,
        layers: plan.layers.map((layer) =>
          layer.id === "clip_bg"
            ? {
                ...layer,
                source: {
                  kind: "scene" as const,
                  scene: "s",
                  revision: "r",
                  entry: "index.html",
                  runtime: 1,
                  seed: 0,
                  params: {},
                } as never,
              }
            : layer,
        ),
      },
      2,
      [
        {
          layer: "clip_bg",
          texts: [{ text: "夏日限定", x: 1800, y: 500, width: 200, height: 80 }],
        },
      ],
    );
    const bg = withText.clips.find(({ id }) => id === "clip_bg");
    expect(bg?.texts).toEqual([
      { text: "夏日限定", box: { x: 840, y: -40, width: 200, height: 80 }, past: { right: 80 } },
    ]);
  });

  it("draws boxes where the list has them, red where they go past an edge, and keeps a picture without", async () => {
    const { call, asked } = setUp();
    const result = await call("aq_render_frames", {
      times: ["2"],
      annotate: ["clip_title", "clip_gone"],
    });
    expect(asked[0]?.shots[0]?.marks).toEqual([
      {
        box: { x: 700, y: -100, width: 400, height: 200 },
        label: "clip_title 标题",
        problem: true,
      },
    ]);
    expect(result.text).toContain("annotate: not on these frames: clip_gone");
    expect(result.images?.map(({ role, forPeople }) => [role, forPeople])).toEqual([
      ["frame", undefined],
      ["clean", true],
    ]);
    const all = await call("aq_render_frames", { times: ["2"], annotate: true });
    expect(all.isError).toBe(false);
    expect(asked[1]?.shots[0]?.marks.map(({ label, problem }) => [label, problem])).toEqual([
      ["clip_bg 背景", false],
      ["clip_logo Logo", false],
      ["clip_title 标题", true],
    ]);
  });

  it("gives an overview of a range in one picture, each cell a frame of its own", async () => {
    const { call, asked } = setUp();
    const result = await call("aq_render_frames", { range: { from: "0", to: "30" }, count: 6 });
    expect(asked[0]?.kind).toBe("sheet");
    expect(asked[0]?.shots.map(({ label }) => label)).toEqual(["0", "5", "10", "15", "20", "25"]);
    expect(asked[0]?.sheet).toEqual({ cell: 384, columns: 3, perPicture: 12 });
    expect(asked[0]?.texts).toBe(true);
    expect(result.images?.map(({ role }) => role)).toEqual(["sheet"]);
    expect(result.text).toContain(
      't=0: clip_bg "背景", clip_logo "Logo", clip_title "标题" (past right 140)',
    );
    expect(result.text).toContain('t=20: clip_bg "背景", clip_photo "照片"');
    expect(lookOf(result.data).shots).toHaveLength(6);
  });

  it("renders a region, which has to be on the picture", async () => {
    const { call, asked } = setUp();
    const off = await call("aq_render_frames", {
      times: ["2"],
      region: { x: 2000, y: 0, width: 100, height: 100 },
    });
    expect(off.text).toMatch(/^error invalid-params: region 2000,0 100×100 is not on the picture/);
    expect(asked).toHaveLength(0);
    const result = await call("aq_render_frames", {
      times: ["2"],
      region: { x: 480, y: -270, width: 480, height: 270 },
    });
    expect(asked[0]?.region).toEqual({ x: 480, y: -270, width: 480, height: 270 });
    expect(lookOf(result.data).kind).toBe("zoom");
    // Only what is in the region is listed.
    expect(result.text).toContain("clips, back to front (3):");
    expect(result.text).toContain(", only region 480,-270 480×270");
  });

  it("compares with the project as the task started: three pictures, and the share and place of the change", async () => {
    const store = project();
    const start = store.getState();
    const { asked, look } = renderer();
    const { call } = toolsOn({ ...testHost(store), look, taskStart: () => start });
    store.executeBatch(
      [{ type: "clip.move", params: { timeline: "main", clips: ["clip_logo"], by: "1" } }],
      { origin: aiTask("t1") },
    );
    const result = await call("aq_render_frames", { times: ["2"], compare: "task_start" });
    expect(result.isError).toBe(false);
    expect(asked[0]?.before).toBe(start);
    expect(result.images?.map(({ role }) => role)).toEqual(["before", "after", "diff"]);
    // The bottom left quarter of the picture.
    expect(result.text).toContain(
      "changed since task_start: 6.3% of the pixels, within box -960,0 960×540",
    );
    expect(lookOf(result.data).shots[0]?.changed).toEqual({
      ratio: 0.0625,
      box: { x: -960, y: 0, width: 960, height: 540 },
    });
    // A revision a result started with is kept too, and one that is not is said.
    const status = await call("aq_project_status");
    const revision = /^rev (\S+)/.exec(status.text)?.[1] as string;
    expect((await call("aq_render_frames", { times: ["2"], compare: revision })).isError).toBe(
      false,
    );
    expect(asked[1]?.before).toBe(store.getState());
    expect((await call("aq_render_frames", { times: ["2"], compare: "zz:1" })).text).toMatch(
      /^error not-found: revision "zz:1"/,
    );
  });

  it("without a state of the start of the task, says so", async () => {
    const { call } = setUp();
    expect((await call("aq_render_frames", { times: ["2"], compare: "task_start" })).text).toMatch(
      /^error not-available: this place keeps no state/,
    );
  });

  it("gives no picture with something missing, and says why as the user sees it", async () => {
    const { call } = setUp(() => ({
      ok: false,
      shot: 0,
      failure: { reason: "missing-file", layer: "clip_photo", file: "sha" },
    }));
    const result = await call("aq_render_frames", { times: ["21"] });
    expect(result.isError).toBe(true);
    expect(result.images).toBeUndefined();
    expect(result.text).toBe(
      'error render-failed: t=21 cannot be rendered: clip clip_photo "照片" shows asset pic "海边", whose file is not on this computer. A picture with something missing would not be what the export renders, so nothing was rendered.',
    );
    expect(lookOf(result.data).failure).toMatchObject({
      reason: "missing-file",
      t: "21",
      clipName: "照片",
      assetName: "海边",
    });
  });

  it("gives a model that cannot see pictures the list only, and says so", async () => {
    const { call } = setUp((request) =>
      seen(request, { sees: false, shots: request.shots.map(() => ({})) }),
    );
    const result = await call("aq_render_frames", { times: ["2"] });
    expect(result.images).toBeUndefined();
    expect(result.text).toContain(
      "pictures not attached: this model cannot see pictures; this is what the frames have",
    );
    expect(result.text).toContain('clip_title "标题"');
    expect(lookOf(result.data)).toMatchObject({ sees: false, tokens: 0 });
  });

  it("checks what goes together, and says where it cannot render", async () => {
    const { tools, call } = setUp();
    const tool = tools.get("aq_render_frames");
    expect(tool?.validate({})?.text).toContain(
      "give one of times (moments), range (an overview) and motion",
    );
    expect(tool?.validate({ times: ["1"], count: 3 })?.text).toContain(
      "count goes only with range",
    );
    expect(
      tool?.validate({ range: { from: "0", to: "5" }, region: { x: 0, y: 0, width: 1, height: 1 } })
        ?.text,
    ).toContain("range and motion take neither compare nor region");
    expect(
      tool?.validate({ times: ["1", "2", "3", "4", "5"], compare: "task_start" })?.text,
    ).toContain("compare takes at most 4 times");
    expect((await call("aq_render_frames", { times: ["30"] })).text).toMatch(
      /^error out-of-range: t=30 is not before the end/,
    );
    expect((await call("aq_render_frames", { times: ["1"], version: "square" })).text).toMatch(
      /^error not-found: no picture format "square"/,
    );
    const { call: without } = toolsOn(testHost(project()));
    expect((await without("aq_render_frames", { times: ["1"] })).text).toMatch(
      /^error not-available/,
    );
  });

  it("shares a long overview out over pictures wide enough to see, also upright", async () => {
    const { call, asked } = setUp();
    const result = await call("aq_render_frames", { range: { from: "0", to: "30" }, count: 24 });
    expect(asked[0]?.sheet).toEqual({ cell: 384, columns: 3, perPicture: 12 });
    expect(result.images?.map(({ role }) => role)).toEqual(["sheet", "sheet"]);
    const upright = project();
    const { asked: uprightAsked, look } = renderer();
    const done = upright.execute({
      type: "project.setFormats",
      params: {
        formats: [{ id: "landscape", name: "竖屏", width: 1080, height: 1920, fps: "30" }],
      },
    });
    expect(done.ok).toBe(true);
    const { call: callUpright } = toolsOn({ ...testHost(upright), look });
    await callUpright("aq_render_frames", { range: { from: "0", to: "30" }, count: 12 });
    const sheet = uprightAsked[0]?.sheet;
    expect(sheet).toEqual({ cell: 384, columns: 3, perPicture: 6 });
    // No picture is longer than a model takes without making it smaller.
    expect(Math.ceil(6 / 3) * ((384 * 1920) / 1080 + 26)).toBeLessThan(1568);
  });

  it("gives every time with at most three places, and takes them back to the same frame", async () => {
    const { call, asked } = setUp();
    const overview = await call("aq_render_frames", { range: { from: "0", to: "1" }, count: 7 });
    expect(overview.text).toContain("t=0.133: ");
    expect(overview.text).not.toMatch(/t=\d+\/\d+/);
    expect(overview.images?.[0]?.note).not.toMatch(/\d+\/\d+/);
    // 0.133 is a little before the fourth frame, which starts at 2/15.
    await call("aq_render_frames", { times: ["0.133", "0.1", "0.12"] });
    expect(asked[1]?.shots.map(({ seconds }) => Math.round(seconds * 30))).toEqual([4, 3, 3]);
  });

  it("puts what the code did wrong first, and counts a picture as a picture all the same", async () => {
    const problem = withId({
      source: "runtime",
      severity: "error",
      code: "scene-error",
      params: {},
      subject: { kind: "clip", id: "clip_bg", timeline: "main" },
      file: "scenes/scatter/index.html",
      line: 19,
      column: 3,
      detail: "ReferenceError: drawEye is not defined",
    });
    const { call } = setUp((request) =>
      seen(request, { ran: 1, problems: [{ problem, seconds: 8 }] }),
    );
    const result = await call("aq_render_frames", { times: ["8"] });
    expect(result.isError).toBe(false);
    expect(result.images).toHaveLength(1);
    const lines = result.text.split("\n");
    const at = lines.findIndex((line) => line.startsWith("code problems"));
    expect(lines[at + 1]).toMatch(
      /^E scene-error .*scenes\/scatter\/index\.html:19:3: .*\(at t=8\) \| said: "ReferenceError: drawEye is not defined"$/,
    );
    expect(at).toBeLessThan(lines.findIndex((line) => line.startsWith("clips,")));
    expect(lookOf(result.data).found).toMatchObject([{ code: "scene-error", line: 19 }]);
    // Without a picture, the code still says why.
    const { call: failing } = setUp(() => ({
      ok: false,
      shot: 0,
      failure: { reason: "scene", layer: "clip_bg", state: "stopped" },
      problems: [{ problem }],
    }));
    const stopped = await failing("aq_render_frames", { times: ["8"] });
    expect(stopped.isError).toBe(true);
    expect(stopped.text).toContain("ReferenceError: drawEye is not defined");
  });

  it("says in one line each that nothing is wrong", async () => {
    const { call } = setUp((request) => seen(request, { ran: 2 }));
    const { text } = await call("aq_render_frames", { times: ["2"] });
    expect(text).toContain("\ncode problems: none\n");
    expect(text).toContain("\npicture issues: none\n");
  });

  it("says how things move, frame by frame, and when nothing does", async () => {
    const { call, asked } = setUp((request) =>
      seen(request, {
        moments: request.shots.map((_, index) => ({ texts: [], changed: index * 0.01 })),
      }),
    );
    const result = await call("aq_render_frames", { motion: { from: "2", to: "2.5" } });
    // Half a second at 30 frames a second has more frames than one picture takes.
    expect(asked[0]?.shots).toHaveLength(12);
    expect(asked[0]).toMatchObject({ kind: "sheet", motion: true });
    expect(asked[0]?.sheet?.perPicture).toBe(12);
    expect(result.text).toContain("changed since the frame before, % of the picture: 1 2 3");
    await call("aq_render_frames", { motion: { from: "2", to: "2.2" } });
    expect(asked[1]?.shots.map(({ seconds }) => Math.round(seconds * 30))).toEqual([
      60, 61, 62, 63, 64, 65,
    ]);
    const { call: still } = setUp();
    expect((await still("aq_render_frames", { motion: { from: "2", to: "3" } })).text).toContain(
      "nothing moves: every frame here is the same picture",
    );
    const { tools } = setUp();
    expect(
      tools.get("aq_render_frames")?.validate({ motion: { from: "0", to: "3" } })?.text,
    ).toContain("motion takes at most 2 seconds");
  });

  it("measures against the margin a call asks for, else that of the project", async () => {
    const { call, asked } = setUp();
    await call("aq_render_frames", { times: ["2"] });
    await call("aq_render_frames", { times: ["2"], safe: "title" });
    await call("aq_render_frames", { times: ["2"], safe: "none" });
    expect(asked[0]?.check?.strict).toBeUndefined();
    expect(asked[0]?.check?.safe).toBeDefined();
    expect(asked[1]?.check?.strict).toBe(true);
    expect(asked[2]?.check).toEqual({});
  });
});

describe("scenes the editor does not run", () => {
  const failing = (extra: { readonly skipped?: true }) =>
    setUp(() => ({
      ok: false,
      shot: 0,
      failure: { reason: "scene", layer: "clip_title", state: "off", ...extra },
    }));

  it("says of one held back that its code has to change, and that trying again is no use", async () => {
    const { text } = await failing({ skipped: true }).call("aq_render_frames", { times: ["2"] });
    expect(text).toContain("the page hung with this code");
    expect(text).toContain("Rendering again gives the same");
    expect(text).toContain("fix the code of the scene");
    expect(text).toContain("If nothing in the code can hang, leave it as it is");
  });

  it("says of all of them that only the user runs them again", async () => {
    const { text } = await failing({}).call("aq_render_frames", { times: ["2"] });
    expect(text).toContain("only the user turns them on again");
  });

  it("are in the overview of the project, and nothing is where all run", async () => {
    const status = async (extra: Partial<ToolHost>) =>
      (await setUp(undefined, extra).call("aq_project_status")).text;
    expect(await status({})).not.toContain("not running");
    const none = { all: false, held: [] };
    expect(await status({ scenesOff: () => none })).not.toContain("not running");
    const held = await status({ scenesOff: () => ({ all: false, held: ["star-sky"] }) });
    expect(held).toMatch(/scenes not running, the page hung with them .*\(1\): star-sky\./);
    expect(held).toContain("runs again by itself once its code changes");
    expect(held).toContain("If nothing in the code can hang, leave it as it is");
    expect(await status({ scenesOff: () => ({ all: true, held: [] }) })).toContain(
      "scenes not running: all.",
    );
  });
});
