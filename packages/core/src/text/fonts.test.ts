import {
  CATALOG,
  DEFAULT_FONT,
  EMOJI_FONT,
  builtInFont,
  type CatalogFont,
} from "@animaquill/fonts";
import { TEMPLATES, sceneOfTemplate } from "@animaquill/scene-kit";
import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import type { ProjectState } from "../model.ts";
import { sceneSourceOf } from "../scene-plan.ts";
import { ProjectStore, USER, aiTask, type CommandCall, type CommandResult } from "../store.ts";
import { replica, sync } from "../fuzz-support.ts";
import { usesOf } from "../uses.ts";
import { fontFamilyOf } from "./families.ts";
import { fontAsset, fontCalls, fontsLackedBy, fontsMissing, usesOfFont } from "./fonts.ts";
import { executeWithFonts, fontsBefore } from "./with-fonts.ts";

const font = (name: string) => builtInFont(name) as CatalogFont;
const SMILEY = font("得意黑");
const WENKAI = font("霞鹜文楷");
const none = async () => [];

function ok(result: CommandResult) {
  if (!result.ok) throw new Error(`${result.error.code}: ${JSON.stringify(result.error.params)}`);
  return result;
}

const open = () => ProjectStore.create(createProject({ name: "字体" }));

const sceneWith = (id: string, family: string): CommandCall => ({
  type: "scene.add",
  params: {
    id,
    manifest: { name: id, entry: "index.html", runtime: 1 },
    files: { "index.html": `<style>h1 { font-family: "${family}" }</style><h1>标题</h1>` },
  },
});

/** A state with one timeline of texts, as the parts that say fonts have them. */
function withTexts(parts: {
  readonly clips?: Readonly<Record<string, object>>;
  readonly tracks?: Readonly<Record<string, object>>;
  readonly overrides?: Readonly<Record<string, object>>;
  readonly assets?: ProjectState["assets"];
  readonly locales?: ProjectState["locales"];
}): ProjectState {
  const state = open().getState();
  const [id] = Object.keys(state.timelines) as [string];
  const { clips = {}, tracks = {}, overrides = {}, assets, locales } = parts;
  return {
    ...state,
    ...(assets && { assets }),
    ...(locales && { locales }),
    timelines: {
      [id]: { ...state.timelines[id], clips, tracks, overrides },
    },
  } as unknown as ProjectState;
}

const text = (id: string, words: unknown, properties: object = {}, more: object = {}) => ({
  id,
  track: "t",
  start: "0",
  duration: "2",
  source: { kind: "text", text: words, ...more },
  properties,
});

const empty = withTexts({});
const labels = (fonts: readonly CatalogFont[]) => fonts.map(({ label }) => label);

describe("fontsMissing", () => {
  it("finds the fonts of clips, tracks and versions, and the default one", () => {
    expect(labels(fontsMissing(empty, withTexts({ clips: { a: text("a", "你好") } })))).toEqual([
      "思源黑体",
    ]);
    const own = { "text.font": "Smiley Sans", "text.second.font": "霞鹜文楷" };
    expect(
      labels(fontsMissing(empty, withTexts({ clips: { a: text("a", "你好", own) } }))),
    ).toEqual(["得意黑", "霞鹜文楷"]);
    const track = { t: { kind: "caption", properties: { "text.font": "得意黑" } } };
    expect(
      labels(fontsMissing(empty, withTexts({ clips: { a: text("a", "你好") }, tracks: track }))),
    ).toEqual(["得意黑"]);
    const before = withTexts({ clips: { a: text("a", "你好", own) } });
    const version = {
      en: { clips: { a: { properties: { "text.font": { value: "站酷快乐体" } } } } },
    };
    const after = withTexts({ clips: { a: text("a", "你好", own) }, overrides: version });
    expect(labels(fontsMissing(before, after))).toEqual(["站酷快乐体"]);
  });

  it("finds emoji in either text, in every language and in versions", () => {
    const styled = { "text.font": "得意黑" };
    const missing = (parts: Parameters<typeof withTexts>[0]) =>
      fontsMissing(empty, withTexts(parts)).includes(EMOJI_FONT);
    expect(missing({ clips: { a: text("a", "好😀", styled) } })).toBe(true);
    expect(missing({ clips: { a: text("a", "好", styled) } })).toBe(false);
    expect(missing({ clips: { a: text("a", "好", styled, { second: "ok 👍" }) } })).toBe(true);
    const named = { a: text("a", { string: "hi" }, styled) };
    expect(missing({ clips: named, locales: { "zh-CN": { hi: { text: "好" } } } })).toBe(false);
    const both = { "zh-CN": { hi: { text: "好" } }, en: { hi: { text: "hi 👋" } } };
    expect(missing({ clips: named, locales: both })).toBe(true);
    const version = { en: { clips: { a: { source: { value: { kind: "text", text: "🎉" } } } } } };
    expect(missing({ clips: { a: text("a", "好", styled) }, overrides: version })).toBe(true);
  });

  it("leaves alone what was used before, what the project has, and names nobody knows", () => {
    const one = withTexts({ clips: { a: text("a", "你好", { "text.font": "得意黑" }) } });
    const two = withTexts({
      clips: {
        a: one.timelines[Object.keys(one.timelines)[0] as string]?.clips.a as object,
        b: text("b", "再见", { "text.font": "得意黑" }),
      },
    });
    expect(fontsMissing(one, two)).toEqual([]);
    expect(
      fontsMissing(
        empty,
        withTexts({ clips: { a: text("a", "你好", { "text.font": "微软雅黑" }) } }),
      ),
    ).toEqual([]);
    const clips = { a: text("a", "你好", { "text.font": "得意黑" }) };
    expect(fontsMissing(empty, withTexts({ clips, assets: { x: fontAsset(SMILEY) } }))).toEqual([]);
    // The font of the person of that name is the one that counts.
    const mine = {
      ...fontAsset(SMILEY),
      hash: "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=",
    };
    expect(fontsMissing(empty, withTexts({ clips, assets: { x: mine } }))).toEqual([]);
  });

  it("finds the names in code of scenes, as words of their own, and not in other files", () => {
    const store = open();
    const before = store.getState();
    ok(store.executeBatch([sceneWith("title", "得意黑")]));
    expect(labels(fontsMissing(before, store.getState()))).toEqual(["得意黑"]);
    const named = store.getState();
    ok(
      store.executeBatch([
        { type: "file.write", params: { path: "AGENTS.md", text: "字幕用霞鹜文楷。" } },
        {
          type: "file.write",
          params: { path: "scenes/title/a.css", text: "b { font: 12px LXGW WenKai LiteX }" },
        },
      ]),
    );
    expect(labels(fontsMissing(named, store.getState()))).toEqual(["霞鹜文楷"]);
    // "LXGW WenKai" stands there as words of its own, although "LXGW WenKai Lite" does not.
    ok(
      store.execute({
        type: "file.write",
        params: { path: "scenes/title/a.css", text: "b { font: 12px XLXGW_WenKai }" },
      }),
    );
    expect(fontsMissing(named, store.getState())).toEqual([]);
  });
});

describe("fontsLackedBy", () => {
  const lackedBy = (state: ProjectState, clip: string) =>
    labels(fontsLackedBy(state, Object.keys(state.timelines)[0] as string, clip));

  it("finds those of one text, by itself or as its track has it, and of no other", () => {
    const clips = {
      a: text("a", "你好"),
      b: text("b", "你好", { "text.font": "得意黑" }),
    };
    expect(lackedBy(withTexts({ clips }), "a")).toEqual(["思源黑体"]);
    expect(lackedBy(withTexts({ clips }), "b")).toEqual(["得意黑"]);
    const tracks = { t: { kind: "caption", properties: { "text.font": "霞鹜文楷" } } };
    expect(lackedBy(withTexts({ clips, tracks }), "a")).toEqual(["霞鹜文楷"]);
    expect(lackedBy(withTexts({ clips, tracks }), "b")).toEqual(["得意黑"]);
    expect(lackedBy(withTexts({ clips }), "gone")).toEqual([]);
  });

  it("leaves out those that the project has", () => {
    const store = open();
    ok(store.executeBatch(fontCalls(store.getState(), [SMILEY])));
    const clips = { b: text("b", "你好", { "text.font": "得意黑" }) };
    const { assets } = store.getState();
    expect(lackedBy(withTexts({ clips, ...(assets && { assets }) }), "b")).toEqual([]);
  });
});

describe("executeWithFonts", () => {
  it("adds the font in the same step, takes it back with it and gives it again", async () => {
    const store = open();
    const before = store.getState();
    const brought: string[] = [];
    const result = await executeWithFonts(
      store,
      [sceneWith("title", "得意黑")],
      {},
      async (fonts) => {
        brought.push(...fonts.map(({ id }) => id));
        return [];
      },
    );
    expect(result.ok && result.results).toEqual([{ id: "title" }]);
    expect(labels(result.fonts)).toEqual(["得意黑"]);
    expect(brought).toEqual(["smiley-sans@1"]);
    expect(store.getState().assets).toEqual({ "font-smiley-sans": fontAsset(SMILEY) });
    expect(store.getState().assets?.["font-smiley-sans"]?.path).toBe(
      "assets/fonts/smiley-sans@1.woff2",
    );
    store.undo();
    expect(store.getState().scenes).toEqual(before.scenes);
    expect(store.getState().assets ?? {}).toEqual({});
    store.redo();
    expect(Object.keys(store.getState().assets ?? {})).toEqual(["font-smiley-sans"]);
    expect(Object.keys(store.getState().scenes)).toEqual(["title"]);
  });

  it("is done at once without a font to get, and gets each only once", async () => {
    const store = open();
    const bring = async () => {
      throw new Error("nothing to get");
    };
    void executeWithFonts(store, [{ type: "project.rename", params: { name: "一" } }], {}, bring);
    expect(store.getState().manifest.name).toBe("一");
    ok(await executeWithFonts(store, [sceneWith("one", "得意黑")], {}, none));
    ok(await executeWithFonts(store, [sceneWith("two", "Smiley Sans")], {}, bring));
    expect(Object.keys(store.getState().assets ?? {})).toEqual(["font-smiley-sans"]);
  });

  it("writes nothing where a font cannot be had", async () => {
    const store = open();
    const { revision } = store;
    const result = await executeWithFonts(
      store,
      [sceneWith("title", "得意黑")],
      {},
      async (fonts) => fonts.map((one) => ({ font: one, reason: "download" })),
    );
    expect(result).toEqual({
      ok: false,
      error: {
        code: "font-unavailable",
        params: {
          reason: "download",
          fonts: ["得意黑"],
          paths: ["assets/fonts/smiley-sans@1.woff2"],
        },
      },
      fonts: [],
    });
    expect(store.revision).toBe(revision);
  });

  it("finds as a dry run what it then writes, and says which command failed as they were given", async () => {
    const store = open();
    const calls = [sceneWith("title", "得意黑")];
    const dry = ok(await executeWithFonts(store, calls, { dryRun: true }, none));
    expect(store.getState().scenes).toEqual({});
    const done = ok(await executeWithFonts(store, calls, {}, none));
    expect(done.patches).toEqual(dry.patches);
    // Another title came while the files did.
    const late = open();
    const failed = await executeWithFonts(
      late,
      [{ type: "project.rename", params: { name: "二" } }, sceneWith("title", "得意黑")],
      { origin: aiTask("t") },
      async () => {
        ok(late.execute(sceneWith("title", "霞鹜文楷"), { origin: USER }));
        return [];
      },
    );
    expect(failed).toMatchObject({ ok: false, error: { code: "id-taken", index: 1 } });
  });

  it("does not write over what others changed while the files came", async () => {
    const store = open();
    ok(store.executeBatch([sceneWith("title", "sans-serif")]));
    const path = "scenes/title/index.html";
    const write = (words: string) => ({ type: "file.write", params: { path, text: words } });
    const result = await executeWithFonts(
      store,
      [write("<b style='font-family:得意黑'>")],
      { origin: aiTask("t") },
      async () => {
        ok(store.execute(write("用户改的"), { origin: USER }));
        return [];
      },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "conflict" } });
    expect(store.getState().files[path]).toBe("用户改的");
    expect(store.getState().assets ?? {}).toEqual({});
  });

  it("keeps both fonts where two people each add one, and one where they add the same", async () => {
    const one = open();
    const two = replica(one);
    ok(await executeWithFonts(one, [sceneWith("a", "得意黑")], {}, none));
    ok(await executeWithFonts(two, [sceneWith("b", "霞鹜文楷")], {}, none));
    sync(one, two);
    expect(Object.keys(one.getState().assets ?? {}).toSorted()).toEqual([
      "font-lxgw-wenkai-lite",
      "font-smiley-sans",
    ]);
    ok(await executeWithFonts(one, [sceneWith("c", "站酷快乐体")], {}, none));
    ok(await executeWithFonts(two, [sceneWith("d", "站酷快乐体")], {}, none));
    sync(one, two);
    expect(two.getState()).toEqual(one.getState());
    expect(Object.keys(one.getState().assets ?? {})).toHaveLength(3);
  });

  it("gives another id to a font whose id something else has", () => {
    const store = open();
    const other = { kind: "image", path: "assets/a.png" };
    ok(store.execute({ type: "asset.add", params: { id: "font-smiley-sans", asset: other } }));
    const [call] = fontCalls(store.getState(), [SMILEY]);
    expect(call?.params).toMatchObject({ id: "font-smiley-sans-v2" });
    ok(store.executeBatch(fontCalls(store.getState(), [SMILEY])));
    expect(fontCalls(store.getState(), [SMILEY, WENKAI])).toHaveLength(1);
  });
});

describe("the fonts of a scene with themes", () => {
  const kit = (param: object): CommandCall => ({
    type: "scene.add",
    params: {
      id: "s",
      manifest: {
        name: "s",
        entry: "index.html",
        runtime: 1,
        params: [
          {
            id: "theme",
            name: "主题",
            type: "choice",
            options: ["ink", "paper", "candy"],
            ...param,
          },
        ],
      },
      files: {
        "index.html":
          '<script type="module">import "aq/kit"; document.documentElement.dataset.theme = aq.param("theme")</script>',
      },
    },
  });

  it("are those of the theme it starts with, and of those its clips have", () => {
    const store = open();
    const missing = (call: CommandCall) => {
      const before = store.getState();
      ok(store.execute(call));
      return labels(fontsMissing(before, store.getState()));
    };
    expect(missing(kit({ default: "ink" }))).toEqual([DEFAULT_FONT.label]);
    const [timeline] = Object.keys(store.getState().timelines) as [string];
    const [track] = Object.keys(store.getState().timelines[timeline]?.tracks ?? {}) as [string];
    const source = { kind: "scene", scene: "s" };
    const clip = { timeline, track, id: "c", start: "0", duration: "2", source };
    expect(missing({ type: "clip.add", params: clip })).toEqual([]);
    const themed = (value: unknown): CommandCall => ({
      type: "property.edit",
      params: {
        timeline,
        edits: [{ owner: { clip: "c" }, path: "param.theme", op: "set", value }],
      },
    });
    expect(missing(themed("paper"))).toEqual(["思源宋体"]);
    expect(missing(themed("candy"))).toEqual(["站酷快乐体"]);
  });

  it("are those of the first theme without one to start with", () => {
    const store = open();
    const before = store.getState();
    ok(store.execute(kit({ options: ["paper", "ink"] })));
    const fonts = labels(fontsMissing(before, store.getState()));
    expect(new Set(fonts)).toEqual(new Set([DEFAULT_FONT.label, "思源宋体"]));
  });

  it("come one theme at a time with the templates of the editor", async () => {
    const OWN: Readonly<Record<string, string>> = {
      paper: "思源宋体",
      candy: "站酷快乐体",
      blueprint: "得意黑",
    };
    for (const template of TEMPLATES) {
      const made = await sceneOfTemplate(template);
      if (!made.ok) throw new Error(template.id);
      const store = open();
      const before = store.getState();
      const { manifest, files } = made;
      ok(store.execute({ type: "scene.add", params: { id: "s", manifest, files } }));
      const start = template.manifest.params.find(({ id }) => id === "theme")?.default;
      const own = OWN[String(start)];
      const fonts = labels(fontsMissing(before, store.getState()));
      const wanted = [DEFAULT_FONT.label, ...(own ? [own] : [])];
      expect(new Set(fonts), template.id).toEqual(new Set(wanted));
    }
  });
});

describe("fontsBefore", () => {
  it("gets the fonts first, and says what goes before a change that is worked out after", async () => {
    const store = open();
    const asked: string[] = [];
    const scene = sceneWith("one", "得意黑");
    const got = await fontsBefore(store, [scene], async (fonts) => {
      asked.push(...fonts.map(({ id }) => id));
      return [];
    });
    expect(asked).toEqual([SMILEY.id]);
    expect(store.getState().scenes).toEqual({});
    if (!got.ok) throw new Error(got.error.code);
    ok(store.executeBatch([...got.calls, scene]));
    expect(Object.values(store.getState().assets ?? {}).map(({ path }) => path)).toEqual([
      `assets/fonts/${SMILEY.file}`,
    ]);
    // It is there now, so another scene needs nothing.
    expect(await fontsBefore(store, [sceneWith("two", "得意黑")], none)).toEqual({
      ok: true,
      calls: [],
    });
  });

  it("says why nothing may be written", async () => {
    const got = await fontsBefore(open(), [sceneWith("one", "得意黑")], async ([one]) =>
      one ? [{ font: one, reason: "download" }] : [],
    );
    expect(got).toMatchObject({
      ok: false,
      error: { code: "font-unavailable", params: { reason: "download", fonts: [SMILEY.label] } },
    });
  });
});

describe("a font in use", () => {
  it("stays while code names it, by any of its names", async () => {
    const store = open();
    ok(await executeWithFonts(store, [sceneWith("title", "Smiley Sans")], {}, none));
    const remove = { type: "asset.remove", params: { asset: "font-smiley-sans", withUses: true } };
    expect(store.execute(remove)).toMatchObject({
      ok: false,
      error: { code: "asset-in-use", params: { by: "code", file: "scenes/title/index.html" } },
    });
    ok(store.execute({ type: "scene.remove", params: { scene: "title" } }));
    ok(store.execute(remove));
  });

  it("is used by the text that names it, and by emoji", () => {
    const assets = {
      s: fontAsset(SMILEY),
      d: fontAsset(DEFAULT_FONT),
      e: fontAsset(EMOJI_FONT),
      w: fontAsset(WENKAI),
    };
    const state = withTexts({
      assets,
      clips: {
        a: text("a", "你好", { "text.font": "Smiley Sans" }),
        b: text("b", "好😀"),
      },
    });
    const clips = (asset: string) => usesOfFont(state, asset).map(({ clip }) => clip);
    expect(clips("s")).toEqual(["a"]);
    expect(clips("d")).toEqual(["b"]);
    expect(clips("e")).toEqual(["b"]);
    expect(clips("w")).toEqual([]);
    expect(usesOf(state, { kind: "asset", id: "s" })).toHaveLength(1);
  });
});

describe("fontFamilyOf", () => {
  it("takes the project's before the editor's, and joins the files of one family", () => {
    const hash = "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=";
    const other = "sha256-LCa0a2j_xo_5m0U8HTBBNBNCLXBkg7-g-YpeiGJm564=";
    const mine = (weight: [number, number], of: string) => ({
      kind: "font" as const,
      path: `assets/${of}.woff2`,
      hash: of,
      font: { family: "品牌体", weight, style: "normal" as const },
    });
    const state = { assets: { a: mine([400, 400], hash), b: mine([700, 700], other) } };
    expect(fontFamilyOf(state, "品牌体")?.files.map(({ asset }) => asset)).toEqual(["a", "b"]);
    expect(fontFamilyOf(state, "品牌体")?.builtIn).toBeUndefined();
    expect(fontFamilyOf({}, "NOTO SANS SC")?.builtIn).toBe(DEFAULT_FONT);
    expect(fontFamilyOf({}, "品牌体")).toBeUndefined();
    // The file of the editor is known by what is in it, whatever its asset says.
    const renamed = { ...fontAsset(SMILEY), font: undefined };
    expect(fontFamilyOf({ assets: { x: renamed } } as never, "Smiley Sans")?.files[0]?.asset).toBe(
      "x",
    );
    expect(CATALOG).toHaveLength(9);
  });
});

describe("the source of a scene", () => {
  /** A scene that takes its font from a parameter, with a clip that gives it one. */
  const withClip = (given: string) => {
    const store = open();
    const [timeline] = Object.keys(store.getState().timelines) as [string];
    ok(store.executeBatch([sceneWith("title", "sans-serif"), sceneWith("other", "sans-serif")]));
    const track = Object.values(store.getState().timelines[timeline]?.tracks ?? {}).find(
      ({ kind }) => kind === "video",
    )?.id as string;
    const clip = {
      type: "clip.add",
      params: {
        timeline,
        track,
        id: "c",
        start: "0",
        duration: "2",
        source: { kind: "scene", scene: "title" },
        properties: { "param.font": given, "param.size": 3 },
      },
    };
    return { store, clip };
  };

  it("has the fonts that clips give its parameters, which come into the project too", async () => {
    const { store, clip } = withClip("得意黑, sans-serif");
    const before = sceneSourceOf(store.getState(), "title");
    expect(before?.fonts).toEqual([]);
    const result = await executeWithFonts(store, [clip], {}, none);
    ok(result);
    expect(labels(result.fonts)).toEqual(["得意黑"]);
    const state = store.getState();
    const source = sceneSourceOf(state, "title");
    expect(source?.fonts.map(({ family }) => family)).toEqual([DEFAULT_FONT.family, "得意黑"]);
    expect(source?.revision).not.toBe(before?.revision);
    expect(sceneSourceOf(state, "other")?.fonts).toEqual([]);
    // It is in use there, so it stays.
    expect(usesOfFont(state, "font-smiley-sans").map(({ clip: id }) => id)).toEqual(["c"]);
    expect(
      store.execute({ type: "asset.remove", params: { asset: "font-smiley-sans" } }),
    ).toMatchObject({ ok: false, error: { code: "asset-in-use" } });
  });

  it("has those a version gives, and stays what it is where values name none", () => {
    const { store, clip } = withClip("红色");
    const before = sceneSourceOf(store.getState(), "title");
    ok(store.executeBatch([clip]));
    const state = store.getState();
    expect(sceneSourceOf(state, "title")).toBe(before);
    const [id, timeline] = Object.entries(state.timelines)[0] as [string, object];
    const changes = { c: { properties: { "param.font": { value: "霞鹜文楷" } } } };
    const version = {
      ...state,
      timelines: { [id]: { ...timeline, overrides: { en: { clips: changes } } } },
    } as unknown as ProjectState;
    expect(sceneSourceOf(version, "title")?.fonts.map(({ family }) => family)).toContain(
      "霞鹜文楷",
    );
    expect(labels(fontsMissing(state, version))).toEqual(["霞鹜文楷"]);
  });

  it("has the fonts it names, the same whether the project has the file or not", async () => {
    const store = open();
    ok(store.executeBatch([sceneWith("title", "得意黑")]));
    const alone = sceneSourceOf(store.getState(), "title");
    expect(alone?.fonts).toEqual([
      expect.objectContaining({ family: DEFAULT_FONT.family }),
      {
        family: "得意黑",
        names: ["得意黑", "Smiley Sans"],
        files: [{ hash: SMILEY.hash, weight: [400, 400], style: "normal" }],
      },
    ]);
    ok(store.executeBatch(fontCalls(store.getState(), [SMILEY])));
    expect(sceneSourceOf(store.getState(), "title")?.revision).toBe(alone?.revision);
    ok(store.executeBatch([sceneWith("plain", "sans-serif")]));
    expect(sceneSourceOf(store.getState(), "plain")?.fonts).toEqual([]);
  });
});
