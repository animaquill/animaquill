import { GENERAL_FAILURES, type Operation } from "@animaquill/core";
import { z } from "zod";
import { answer, failed, fitted, type Call } from "../context.ts";
import { aiCode } from "../failures-en.ts";
import { HOWTO_PAGES, TYPE_PAGES, type ManualPage } from "../guide/pages.ts";
import { namedIn, notThere } from "../guide/search-words.ts";
import { AI_OPERATIONS, DEFS_AT, fieldsOf, signatureOf, type Field } from "../schema.ts";
import { mostLike } from "../similar.ts";
import {
  PARAM,
  operationExamples,
  paramText,
  sentenceOf,
  textIn,
  textOf,
  type TextTable,
} from "../texts/index.ts";
import type { ToolDefinition } from "../tool.ts";
import { GROUPS } from "./edit.ts";

/**
 * The manual: a page for each operation of aq_edit, made from the registry and the table of texts;
 * pages on the types that operations share and on how the editor does a kind of thing, which people
 * write (guide/pages.ts); and the project format and the scene runtime, one page for each section of
 * the two public documents (the format in Chinese, as it is written). First come pages on how a video
 * is made (guide/craft.ts). Craft and documents load only when the manual is read.
 */

interface Page {
  readonly topic: string;
  /** Other topics that find the page. */
  readonly also?: readonly string[];
  readonly title: string;
  /** On how a video is made, for the first part of the table of contents. */
  readonly craft?: boolean;
  readonly text: () => Promise<string> | string;
}

/** A topic of a heading: its words, in lower case, joined by -. */
const slugOf = (heading: string) =>
  heading.replaceAll("`", "").trim().toLowerCase().replaceAll(/\s+/g, "-");

/** The sections of a document, by their second-level headings. */
function sectionsOf(
  document: string,
  prefix: string,
): readonly { topic: string; title: string; body: string }[] {
  const parts = document.split(/^## /m).slice(1);
  return parts.map((part) => {
    const title = part.slice(0, part.indexOf("\n")).trim();
    return { topic: `${prefix}/${slugOf(title)}`, title, body: `## ${part.trim()}` };
  });
}

type Node = Record<string, unknown>;

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** What a parameter is, in a few words: its JSON type, its choices, or the shared type it is. */
function kindOf(schema: Node): string {
  if (typeof schema.$ref === "string") {
    const name = schema.$ref.slice(DEFS_AT.length);
    return `${name}, topic "types/${name}"`;
  }
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (Array.isArray(schema.enum))
    return schema.enum.map((each) => JSON.stringify(each)).join(" | ");
  const choices = [...((schema.anyOf ?? []) as Node[]), ...((schema.oneOf ?? []) as Node[])];
  if (choices.length > 0) {
    const kinds = choices.map((choice) => (choice.type === "null" ? "null" : kindOf(choice)));
    return [...new Set(kinds)].join(" or ");
  }
  if (schema.type === "array") {
    const items = isNode(schema.items) ? kindOf(schema.items) : "value";
    return `list of ${items === "object" ? "objects" : items}`;
  }
  if (schema.type === "integer") return "whole number";
  return typeof schema.type === "string" ? schema.type : "value";
}

/** The words for a parameter, or a field inside one, on the page of its operation. */
function fieldText(texts: TextTable, op: string, field: Field): string {
  const manual = textIn(texts, `ops.${op}.fields.${field.path}`);
  const leaf = field.path.split(".").at(-1) ?? field.path;
  const schema = field.depth === 0 ? (field.schema.description as string | undefined) : undefined;
  const words = schema ?? paramText(texts, op, leaf) ?? "";
  if (manual === undefined) return words;
  // Words of the manual that go on from those of the schema say it all.
  const repeats = words === "" || manual.startsWith(words.replace(/\.$/, ""));
  return field.depth === 0 && !repeats ? `${words} ${manual}` : manual;
}

/** The page of one operation: what it does, takes, gives back and can fail with, and examples. */
function operationPage(op: Operation, texts: TextTable): string {
  const fields = fieldsOf(op.name, texts).map((field) => {
    const required = field.required ? "required" : "optional";
    const kind = kindOf(field.schema as Node);
    return `${"  ".repeat(field.depth)}- ${field.path} (${kind}, ${required}): ${fieldText(texts, op.name, field)}`;
  });
  const made = z.toJSONSchema(op.result, { io: "output", unrepresentable: "any" }) as Node;
  const makes = isNode(made.properties) && "id" in made.properties;
  const general: ReadonlySet<string> = new Set(GENERAL_FAILURES);
  const own = op.failures.filter((code) => !general.has(code));
  return [
    `# ${op.name}`,
    "",
    sentenceOf(textOf(texts, `ops.${op.name}.summary`)),
    "",
    textOf(texts, `ops.${op.name}.description`),
    "",
    `Shape: ${signatureOf(op.name)}`,
    "",
    "Parameters:",
    ...fields,
    "",
    makes
      ? 'Result: "created:" has the id it makes, and "changed:" a line for each object it changed.'
      : 'Result: "changed:" has a line for each object it changed.',
    "",
    own.length > 0 ? "Errors of its own:" : "Errors of its own: none.",
    ...own.map((code) => `- ${aiCode(code)}: ${textOf(texts, `ops.${op.name}.errors.${code}`)}`),
    'Errors that any batch can give, such as conflict, not-read and invalid-params: topic "howto/batches".',
    "",
    "Examples (illustrative; their ids come from a sample project, not from the open one):",
    ...operationExamples(texts, op.name).map(
      ({ title, params: example }) => `- ${title}: ${JSON.stringify({ op: op.name, ...example })}`,
    ),
  ].join("\n");
}

/** What the sections of the project format are about, in English, for the table of contents and search. */
const ENGLISH: Readonly<Record<string, string>> = {
  "format/目录结构": "folder layout",
  "format/通用规则": "general rules: times, ids, world coordinates",
  "format/animaquill.json": "the project manifest",
  "format/时间轴":
    "timelines: sections, tracks, clips, transitions, joins, effects, properties and keyframes",
  "format/场景和声音": "scenes and sounds",
  "format/agents.md": "AGENTS.md: the instructions for AI that a project keeps",
  "format/素材": "assets",
  "format/校验和问题": "checks and problems",
  "format/导出和导入": "export and import",
};

/** What the sections of the scene runtime are about, where their headings do not say all. */
const RUNTIME: Readonly<Record<string, string>> = {
  "scene-runtime/aq": "the aq object of scene code: frame, param, duration, asset, view",
  "scene-runtime/built-in-libraries": "libraries that scenes import by name, and parts of three",
  "scene-runtime/styles-of-the-whole-page":
    "fading the whole picture, and what opacity, filters and transforms do on html and body",
  "scene-runtime/canvas": "canvases behind and in front of the page",
  "scene-runtime/objects-with-keyframes":
    "params, elements and objects of code that have keyframes, and handles on the picture",
  "scene-runtime/time": "which clocks follow the timeline, and going back",
  "scene-runtime/sound": "sound code",
};

/**
 * Sections of the project format that AI does not get: what the format keeps and nothing follows
 * yet, and what it had once. Whatever AI writes by this manual does something.
 */
const NOT_FOR_AI: ReadonlySet<string> = new Set([
  "format/保留的字段",
  "format/版本和迁移",
  "format/批注",
]);

/** What other sections say of notes (批注), which the editor does not show yet: AI does not get it. */
const ABOUT_NOTES = /^notes\.json .*\n|[^。\n]*批注[^。\n]*。/gm;

/** How many pages a search lists. */
const MAX_FOUND = 10;

/** How many pages it lists at least, where not that many have every word. */
const LEAST_FOUND = 5;

const made = new WeakMap<TextTable, readonly Page[]>();

/** The operations in the order of the description of aq_edit: by group. */
const BY_GROUP: readonly Operation[] = AI_OPERATIONS.toSorted(
  (a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group),
);

/** Every page: how-to pages first, then operations, types and the two documents. */
async function allPages(texts: TextTable): Promise<readonly Page[]> {
  const known = made.get(texts);
  if (known) return known;
  const { PROJECT_FORMAT, SCENE_RUNTIME } = await import("../guide/texts.ts");
  const { CRAFT_PAGES } = await import("../guide/craft.ts");
  const written = (page: ManualPage): Page => ({ ...page, text: () => page.text });
  const pages = [
    ...CRAFT_PAGES.map((page) => ({ ...written(page), craft: true })),
    ...HOWTO_PAGES.map(written),
    ...BY_GROUP.map((op) => ({
      topic: `ops/${op.name}`,
      title: textOf(texts, `ops.${op.name}.summary`),
      text: () => operationPage(op, texts),
    })),
    ...TYPE_PAGES.map(written),
    ...sectionsOf(PROJECT_FORMAT, "format")
      .filter(({ topic }) => !NOT_FOR_AI.has(topic))
      .map(({ topic, title, body }) => ({
        topic,
        title: `${ENGLISH[topic] ?? ""} (${title})`,
        text: () => body.replaceAll(ABOUT_NOTES, ""),
      })),
    ...sectionsOf(SCENE_RUNTIME, "scene-runtime").map(({ topic, title, body }) => ({
      topic,
      title: RUNTIME[topic] ?? title,
      text: () => body,
    })),
  ];
  made.set(texts, pages);
  return pages;
}

interface Found {
  readonly page: Page;
  /** How much the query calls it by a name of what it is about, see `namedIn`. */
  readonly named: number;
  /** How many of the words it has, in its title or its text. */
  readonly hits: number;
  /** How many of them its title has. */
  readonly titled: number;
  /** The first line with the most of them. */
  readonly text: string;
}

/**
 * The pages a query finds: those it calls by a name of what they are about first, then those with
 * more of its words, then with more of them in the title.
 */
async function search(
  pages: readonly Page[],
  query: string,
  words: readonly string[],
): Promise<readonly Found[]> {
  const count = (text: string) => {
    const lower = text.toLowerCase();
    return words.filter((word) => lower.includes(word)).length;
  };
  const found = await Promise.all(
    pages.map(async (page): Promise<Found> => {
      const title = `${page.topic} ${(page.also ?? []).join(" ")} ${page.title}`;
      const text = await page.text();
      let best = { text: page.title, count: 0 };
      for (const line of text.split("\n")) {
        const has = count(line);
        if (has > best.count) best = { text: line, count: has };
      }
      return {
        page,
        named: namedIn(query, page.topic),
        hits: count(`${title}\n${text}`),
        titled: count(title),
        text: best.text,
      };
    }),
  );
  return found
    .filter(({ named, hits }) => named > 0 || hits > 0)
    .toSorted((a, b) => b.named - a.named || b.hits - a.hits || b.titled - a.titled);
}

/** The table of contents: the pages by part, one line each, with what each part has. */
function contents(pages: readonly Page[]): readonly string[] {
  const part = (prefix: string) => pages.filter(({ topic }) => topic.startsWith(prefix));
  const line = ({ topic, also, title }: Page) =>
    `${topic}${also ? ` (also ${also.join(", ")})` : ""} — ${title}`;
  return [
    'The manual of AnimaQuill. A topic is one page; topic "<topic>:2" is the next part of a long one; query searches titles and pages.',
    "",
    "Making a video and its scenes, from the first step to what makes it good:",
    ...pages.filter(({ craft }) => craft).map(line),
    "",
    "How the editor does things (short pages):",
    ...part("howto/")
      .filter(({ craft }) => !craft)
      .map(line),
    "",
    "Operations of aq_edit (each page: what it does, parameters and the fields inside them, result, errors, examples):",
    ...part("ops/").map(line),
    "",
    "Types that operations share (fields and examples):",
    ...part("types/").map(line),
    "",
    "The project format (in Chinese; Chinese words find them too, such as 关键帧 for keyframe):",
    ...part("format/").map(line),
    "",
    "The scene runtime: what scene and sound code can use:",
    ...part("scene-runtime/").map(line),
  ];
}

/** A page in parts that fit in one result: `topic`, `topic:2` and on. */
function partOf(
  text: string,
  topic: string,
  part: number,
  max: number,
): { text: string; more: boolean } {
  const size = max - 1000;
  const parts: string[] = [];
  let rest = text;
  while (rest.length > size) {
    const cut = rest.lastIndexOf("\n", size);
    const at = cut > size / 2 ? cut : size;
    parts.push(rest.slice(0, at));
    rest = rest.slice(at + 1);
  }
  parts.push(rest);
  return { text: parts[part - 1] ?? "", more: part < parts.length };
}

const GuideParams = z.strictObject({
  topic: z.string().optional().describe(PARAM),
  query: z.string().optional().describe(PARAM),
});

export const guide: ToolDefinition<z.output<typeof GuideParams>> = {
  name: "aq_guide",
  title: "Read the manual",
  params: GuideParams,
  run: async (call: Call, args) => {
    const all = await allPages(call.texts);
    if (args.topic !== undefined) {
      const [topic = "", number = "1"] = args.topic.split(":");
      const page = all.find((each) => each.topic === topic || each.also?.includes(topic));
      if (!page) {
        const similar = mostLike(
          topic,
          all.flatMap((each) => [each.topic, ...(each.also ?? [])]),
        );
        const hint = similar.length > 0 ? ` Similar: ${similar.join(", ")}.` : "";
        return failed(
          `error not-found: no topic ${JSON.stringify(topic)}.${hint} aq_guide without arguments lists them.`,
        );
      }
      const part = Math.max(1, Number.parseInt(number, 10) || 1);
      const { text, more } = partOf(await page.text(), topic, part, call.limits.result);
      return answer(call, [
        `topic ${topic}${part > 1 ? ` part ${part}` : ""}`,
        text,
        ...(more ? [`more: aq_guide topic "${topic}:${part + 1}"`] : []),
      ]);
    }
    if (args.query !== undefined) {
      const query = args.query.toLowerCase().trim();
      const words = [...new Set(query.split(/\s+/).filter(Boolean))];
      const found = await search(all, query, words);
      const fits = ({ named, hits }: Found) => named > 0 || hits === words.length;
      const whole = found.filter(fits);
      // Few pages have every word of a long question: those with most of them fill up the list.
      const listed = [
        ...whole.slice(0, MAX_FOUND),
        ...found
          .filter((each) => !fits(each))
          .slice(0, Math.max(0, LEAST_FOUND - Math.min(whole.length, MAX_FOUND))),
      ];
      const missing = notThere(query);
      if (listed.length + missing.length === 0) return answer(call, ["nothing found"]);
      const line = ({ page, text, hits }: Found) => {
        const part = hits > 0 && hits < words.length ? ` (${hits} of ${words.length} words)` : "";
        return `${page.topic}${part}: ${text.trim().slice(0, 160)}`;
      };
      const more =
        whole.length > MAX_FOUND
          ? [`and ${whole.length - MAX_FOUND} more pages; more words narrow the search`]
          : [];
      return answer(call, [...missing, ...listed.map(line), ...more]);
    }
    return answer(call, [fitted(contents(all), undefined, call.limits.result)]);
  },
};
