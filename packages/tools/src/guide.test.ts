import { TEXT_STYLE } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { CRAFT_PAGES } from "./guide/craft.ts";
import { HOWTO_PAGES, TYPE_PAGES } from "./guide/pages.ts";
import { NAMED_TOPICS } from "./guide/search-words.ts";
import { HAS_CHINESE, englishRule } from "./issues.ts";
import { AI_OPERATIONS, fieldsOf, operationsParameter } from "./schema.ts";
import { ADVICE, COMMAND, DIRECTIVE_PHRASES, toolsOn } from "./test-support.ts";

type Node = Record<string, unknown>;

/** The text of a page, without the revision line and the topic line before it. */
async function page(topic: string): Promise<string> {
  const { call } = toolsOn();
  const result = await call("aq_guide", { topic });
  expect(result.isError, `${topic}: ${result.text}`).toBe(false);
  return result.text.split("\n").slice(2).join("\n");
}

/** The names of the fields of a shared type, through lists, choices and the types it holds. */
function fieldNames(node: unknown, names = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node) fieldNames(item, names);
    return names;
  }
  if (typeof node !== "object" || node === null) return names;
  const schema = node as Node;
  for (const [key, value] of Object.entries(schema)) {
    if (key === "properties" && typeof value === "object" && value !== null) {
      for (const [name, inner] of Object.entries(value)) {
        names.add(name);
        fieldNames(inner, names);
      }
    } else if (key === "items" || key === "anyOf" || key === "oneOf") {
      fieldNames(value, names);
    }
  }
  return names;
}

/** What the words of a page say, as sentences: without list marks, headings, batches and code. */
const prose = (text: string) =>
  text
    .replaceAll(/^```[\s\S]*?^```$/gm, "")
    .split("\n")
    .filter((line) => !line.startsWith('[{"op":'))
    .map((line) => line.replace(/^\s*(?:- |# )/, ""))
    .join("\n");

describe("the manual", () => {
  it("has a page for every operation, with every parameter and field, and why it fails", async () => {
    for (const op of AI_OPERATIONS) {
      const text = await page(`ops/${op.name}`);
      for (const { path } of fieldsOf(op.name)) {
        const line = text.split("\n").find((each) => each.trimStart().startsWith(`- ${path} (`));
        expect(line, `${op.name} ${path}`).toBeDefined();
        // Every one has words of its own, not only a type.
        expect(line, `${op.name} ${path}`).toMatch(/\): \S/);
      }
      expect(text, op.name).toContain("Errors of its own");
      expect(text, op.name).toMatch(/Examples[^\n]*\n- \S/);
    }
  });

  it("has a page for every type that operations share, which names every field of it", async () => {
    const defs = (operationsParameter() as Node).$defs as Record<string, Node>;
    for (const [name, schema] of Object.entries(defs)) {
      const text = await page(`types/${name}`);
      for (const field of fieldNames(schema)) {
        expect(text, `${name}.${field}`).toMatch(new RegExp(`\\b${field}\\b`));
      }
    }
  });

  it("names every property of texts, with its default or what it goes by without one", async () => {
    const text = (await page("types/TextProperties")).split("\n");
    for (const { path } of TEXT_STYLE.properties) {
      const line = text.find((each) => each.startsWith(`- ${path}: `));
      expect(line, path).toMatch(/, default /);
    }
  });

  it("is where a property of texts that is not there leads", () => {
    const wrong = "没有这个属性：text.shadowBlur。场景参数写成 param.名称";
    expect(englishRule(wrong)).toBe(
      'text.shadowBlur is no property; did you mean text.shadow.blur? (topic "types/TextProperties" lists those of texts)',
    );
    expect(englishRule(wrong.replace("text.shadowBlur", "nonsense"))).toBe(
      "nonsense is no property",
    );
  });

  it("says what is so, in English, in the pages it has of its own", async () => {
    const { call } = toolsOn();
    const contents = (await call("aq_guide")).text;
    const topics = contents
      .split("\n")
      .map((line) => line.split(" ")[0] ?? "")
      .filter((topic) => /^(ops|types|howto)\//.test(topic));
    expect(topics.length).toBe(
      AI_OPERATIONS.length + TYPE_PAGES.length + HOWTO_PAGES.length + CRAFT_PAGES.length,
    );
    const found: string[] = [];
    // How a good video is made is advice, and these pages are there to give it; and the texts and
    // choices that templates come with are for people.
    const craft = new Set(CRAFT_PAGES.map(({ topic }) => topic));
    const templates = new Set(["howto/templates", "howto/make-sound"]);
    for (const topic of topics) {
      const text = prose(await page(topic));
      if (HAS_CHINESE.test(text) && !templates.has(topic)) found.push(`${topic}: Chinese`);
      if (craft.has(topic)) continue;
      if (/\b(IMPORTANT|MUST|NEVER|ALWAYS|CRITICAL)\b/.test(text)) found.push(`${topic}: capitals`);
      for (const phrase of [...DIRECTIVE_PHRASES, ...ADVICE, COMMAND]) {
        const match = phrase.exec(text);
        if (match)
          found.push(
            `${topic}: ${String(phrase)} at "${text.slice(match.index, match.index + 60)}"`,
          );
      }
    }
    const english = contents
      .split("\n")
      .filter((line) => !line.startsWith("format/") && !line.startsWith("The project format"))
      .join("\n");
    for (const phrase of [...DIRECTIVE_PHRASES, ...ADVICE, COMMAND]) {
      if (phrase.test(prose(english))) found.push(`contents: ${String(phrase)}`);
    }
    expect(found).toEqual([]);
  });

  it("finds a page by any type it is about, and pages by their titles first", async () => {
    expect(await page("types/Key")).toBe(await page("types/PropertyValue"));
    const { call } = toolsOn();
    const found = (await call("aq_guide", { query: "keyframe" })).text.split("\n").slice(1);
    expect(found[0]).toMatch(/^howto\/keyframes: /);
    expect(found.join("\n")).toContain("format/时间轴");
    const missing = await call("aq_guide", { topic: "types/Keys" });
    expect(missing.text).toMatch(
      /^error not-found: no topic "types\/Keys"\. Similar: [^\n]*types\/Key/,
    );
  });

  it("lists the pages with the most of the words when none has all of them", async () => {
    const { call } = toolsOn();
    const search = async (query: string) =>
      (await call("aq_guide", { query })).text.split("\n").slice(1);
    const topics = (found: readonly string[]) => found.map((line) => line.split(/[ :]/)[0]);
    const long = await search("sound code aq.sound audio synthesis oscillators frames sampleRate");
    expect(long.length).toBeGreaterThanOrEqual(3);
    expect(long[0]).toMatch(/ \(\d of 8 words\): /);
    expect(topics(long)).toContain("scene-runtime/sound");
    expect(await search("zzzz qqqq")).toEqual(["nothing found"]);
  });

  it.each([
    "music",
    "background music",
    "sound effect",
    "sound effects",
    "音效",
    "配乐",
    "背景音乐",
  ])("finds the sounds that are ready by %s", async (query) => {
    const { call } = toolsOn();
    const found = (await call("aq_guide", { query })).text.split("\n").slice(1, 4);
    expect(found.join("\n")).toContain("howto/make-sound: ");
  });

  it("gives the sounds that are ready in one short part, without their code", async () => {
    const text = await page("howto/make-sound");
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(4 * 1024);
    expect(text).not.toContain("aq.sound(");
    expect(text).toContain("转场呼啸");
  });

  it("gives a table of contents that one result holds", async () => {
    const { call } = toolsOn();
    const contents = (await call("aq_guide")).text;
    expect(contents.length).toBeLessThan(12_000);
    expect(contents).not.toContain("more lines left out");
  });
});

/**
 * What the format has no more, and what it keeps and nothing follows yet: whatever AI writes by its
 * tools and its manual does something, so neither names any of it. The libraries that scenes import are
 * something else than those a project was once linked to.
 */
const DOES_NOTHING =
  /sectionFit|section fit|overrides|locales\/|字符串表|差异文件|string table|\{\s*"string"|beatGrid|"?\bsends\b"?:|\bbuses\b|libraries\.(lock\.)?json|\blibrary\.\w|asset librar(y|ies)|素材库|"music" clip|music\/|transitions\/|"resource"|"presets"/i;

describe("what does nothing", () => {
  it("is in no page of the manual, and in no tool", async () => {
    const { call, tools } = toolsOn();
    const topics = [
      ...(await call("aq_guide")).text.matchAll(/^(\S+\/\S+?)(?: \(also .*\))? — /gm),
    ];
    expect(topics.length).toBeGreaterThan(80);
    const found: string[] = [];
    const check = (where: string, text: string) => {
      const match = DOES_NOTHING.exec(text);
      if (match) found.push(`${where}: ${text.slice(match.index - 40, match.index + 60)}`);
    };
    for (const [, topic] of topics) {
      let part: string | undefined = topic as string;
      for (let number = 2; part !== undefined; number += 1) {
        const { text, isError }: { text: string; isError: boolean } = await call("aq_guide", {
          topic: part,
        });
        if (isError) break;
        check(part, text);
        part = number < 20 ? `${topic}:${number}` : undefined;
      }
    }
    for (const { name, description, inputSchema } of tools.values()) {
      check(name, description);
      check(name, JSON.stringify(inputSchema));
    }
    expect(found).toEqual([]);
  });

  it("is in no reading of a timeline and its clips, and stays in the project", async () => {
    const { call, host } = toolsOn();
    const timeline = await call("aq_timeline_read", { timeline: "main" });
    const clip = await call("aq_object_read", { ids: ["clip_title"] });
    expect(timeline.isError || clip.isError).toBe(false);
    expect(timeline.text).not.toMatch(/version|sectionFit/);
    expect(clip.text).not.toContain("sectionFit");
    const change = { op: "clip.update", timeline: "main", clip: "clip_title" };
    const set = await call("aq_edit", {
      summary: "试一下",
      operations: [{ ...change, changes: { sectionFit: "hold" } }],
    });
    expect(set.text).toContain("changes.sectionFit: not a parameter of clip.update here");
    const cleared = await call("aq_edit", {
      summary: "试一下",
      operations: [{ ...change, changes: {}, clear: ["sectionFit"] }],
    });
    expect(cleared.text).toContain('clear: "sectionFit" is not one of the choices here');
    expect(host.store()?.getState().timelines["main"]?.clips["clip_title"]?.sectionFit).toBe(
      "stretch",
    );
  });
});

describe("the table of contents", () => {
  it("says in English what every section of the two documents is about", async () => {
    const { call } = toolsOn();
    const { text } = await call("aq_guide", {});
    const sections = text.split("\n").filter((line) => /^(format|scene-runtime)\//.test(line));
    expect(sections.length).toBeGreaterThan(10);
    for (const line of sections) expect(line, line).not.toMatch(/ — \s*\(/);
  });
});

/** What people and models type, and the page that answers it. */
const QUERIES: readonly (readonly [query: string, topic: string])[] = [
  ["caption.style", "ops/text.style"],
  ["字幕位置", "howto/captions"],
  ["字幕", "howto/captions"],
  ["把字幕往上挪一点", "howto/captions"],
  ["双语字幕", "howto/captions"],
  ["subtitle position", "howto/captions"],
  ["caption safe area tiktok", "howto/captions"],
  ["导入字幕 srt", "ops/caption.import"],
  ["import srt", "ops/caption.import"],
  ["字幕对不上", "ops/caption.shift"],
  ["transcribe", "howto/captions"],
  ["speech", "howto/captions"],
  ["speech to text", "howto/captions"],
  ["语音识别", "howto/captions"],
  ["自动字幕", "howto/captions"],
  ["配音", "howto/captions"],
  ["text to speech voiceover", "howto/captions"],
  ["背景音乐", "howto/make-sound"],
  ["bgm", "howto/make-sound"],
  ["加一个转场音效", "howto/make-sound"],
  ["竖屏", "howto/portrait"],
  ["横屏改竖屏", "howto/portrait"],
  ["vertical 9:16", "howto/portrait"],
  ["透明度", "types/PropertyEdit"],
  ["opacity", "types/PropertyEdit"],
  ["blend mode", "types/PropertyEdit"],
  ["淡入", "howto/transitions"],
  ["fade in", "howto/transitions"],
  ["crossfade between two clips", "howto/transitions"],
  ["交叉淡化", "ops/join.add"],
  ["慢动作", "howto/speed"],
  ["slow motion", "howto/speed"],
  ["倒放", "howto/speed"],
  ["定格", "ops/clip.freeze"],
  ["画中画", "howto/effects"],
  ["picture in picture", "ops/clip.add"],
  ["绿幕抠像", "howto/effects"],
  ["马赛克", "howto/effects"],
  ["rounded corners", "howto/effects"],
  ["color grading", "howto/effects"],
  ["转成 mp4", "howto/export"],
  ["render to mp4", "howto/export"],
  ["导出 4k 视频", "howto/export"],
  ["字体", "types/TextProperties"],
  ["font size", "types/TextProperties"],
  ["描边颜色", "types/TextProperties"],
  ["karaoke", "types/TextProperties"],
  ["关键帧", "howto/keyframes"],
  ["ken burns zoom", "howto/keyframes"],
  ["easing", "types/PropertyValue"],
  ["抖动", "types/PropertyValue"],
  ["音量太小", "howto/sound"],
  ["lufs", "howto/sound"],
  ["ducking", "howto/mixing"],
  ["混响", "howto/mixing"],
  ["卡顿", "howto/scene-performance"],
  ["截图看一下画面", "howto/frames"],
  ["撤销", "howto/batches"],
  ["undo", "howto/batches"],
  ["图层顺序", "ops/track.move"],
  ["z-index", "ops/track.move"],
  ["静音", "ops/track.update"],
  ["split clip", "ops/clip.split"],
  ["分割片段", "ops/clip.split"],
  ["分离音频", "ops/clip.unlink"],
  ["柱状图", "howto/scene-kit"],
  ["片头模板", "howto/templates"],
  ["去掉停顿", "howto/cut-video"],
  ["three.js", "howto/scene-code"],
  ["循环播放", "howto/loop"],
  ["水印", "howto/text"],
  ["lower third", "howto/text"],
  ["frame rate", "ops/project.setFrameRate"],
  ["上传图片", "howto/assets"],
];

describe("the search of the manual", () => {
  const search = async (query: string) =>
    (await toolsOn().call("aq_guide", { query })).text.split("\n").slice(1);
  const pagesOf = (lines: readonly string[]) =>
    lines.filter((line) => !line.startsWith("not there: ")).map((line) => line.split(/[ :]/)[0]);

  it("finds the page that answers it among the first three", async () => {
    const wrong: string[] = [];
    for (const [query, topic] of QUERIES) {
      const first = pagesOf(await search(query)).slice(0, 3);
      if (!first.includes(topic)) wrong.push(`${query}: ${first.join(", ")}, not ${topic}`);
    }
    expect(QUERIES.length).toBeGreaterThanOrEqual(60);
    expect(wrong).toEqual([]);
  });

  it.each([
    ["语音识别", "speech recognition"],
    ["transcribe the video", "speech recognition"],
    ["whisper", "speech recognition"],
    ["tts", "a voice that reads text"],
    ["给视频配音", "a voice that reads text"],
    ["text to speech", "a voice that reads text"],
    ["翻译字幕", "a translation service"],
    ["generate image", "pictures or footage"],
  ])("says first what is not there and what does instead: %s", async (query, what) => {
    const [first] = await search(query);
    expect(first).toMatch(new RegExp(`^not there: ${what}.*topic "howto/`));
  });

  it("says nothing of that for what is there", async () => {
    for (const query of ["字幕", "fade in", "音乐", "caption.fromScript", "image"])
      expect((await search(query))[0], query).not.toMatch(/^not there/);
  });

  it("knows only pages there are", async () => {
    const { call } = toolsOn();
    for (const topic of NAMED_TOPICS)
      expect((await call("aq_guide", { topic })).isError, topic).toBe(false);
  });
});
