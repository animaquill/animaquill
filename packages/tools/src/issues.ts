import { z } from "zod";
import { didYouMean } from "./similar.ts";
import { BUILT_IN_PROPERTIES } from "@animaquill/schema";

/**
 * What zod finds wrong with parameters, in English that says how to write them: the place, what it
 * has to be and, for a name that is almost right, which one was meant. The format writes some of
 * its rules in Chinese for people; they have their English here.
 */

/** What the rules of the format and of the operations say, in English, by their own words. */
const RULES: Readonly<Record<string, string>> = {
  "只能用英文字母、数字、下划线和连字符，不能以符号开头":
    "an id: letters, digits, _ and -, starting with a letter or digit, at most 64 characters",
  "语言要写成 zh-CN 这样的标记": 'a language tag such as "zh-CN"',
  "要写成 blur 或 plugin.effect 这样的名称": 'a name such as "blur" or "fade-linear"',
  "颜色要写成 #rrggbb 或 #rrggbbaa": 'a color such as "#rrggbb" or "#rrggbbaa"',
  "只支持 https 地址": "an https address",
  '时间要写成字符串，单位是秒，比如 "12.5" 或 "1001/30000"':
    'a time: seconds as a string, such as "12.5"',
  '帧率要写成字符串，比如 "30" 或 "30000/1001"':
    'a frame rate as a string, such as "30" or "30000/1001"',
  "帧率要大于 0": "a frame rate above 0",
  时间不能是负数: "a time of 0 or more",
  "时长要大于 0": "a length above 0",
  标签不能重复: "tags without repeats",
  "要写成 sha256-…": 'a hash such as "sha256-…"',
  "要写成 Git 提交的十六进制编号": "a Git commit, in hexadecimal",
  参数名不能有空格和点: "a parameter name without spaces or dots",
  "关键帧要按时间从小到大排列，同一时刻只能有一个":
    "keys in order of their time, at most one at a time",
  "贝塞尔关键帧要有 out 手柄": 'an "out" handle, for a key with interp "bezier"',
  "预设关键帧要写 preset 名称": 'a "preset" name, for a key with interp "preset"',
  "弹簧关键帧要写 spring 参数": 'the "spring" values, for a key with interp "spring"',
  "阶梯预设要写 presetParams.steps":
    'presetParams.steps, a whole number above 0, for a key with preset "stepsStart" or "stepsEnd"',
  "属性路径要写成 transform.x 这样，用点分隔，每一段只能用英文字母、数字、下划线和连字符":
    'a property path such as "transform.x": parts of letters, digits, _ and -, joined by dots',
  "scope 至少要有 language 或 format": "a scope with a language or a format",
  "要写 enter 或 exit": "enter or exit, or both",
  "要写 enabled、start 或 end": "enabled, start or end",
  "scale 不能是 0": "a scale other than 0",
  "from 和 to 要么都是一个属性，要么都以 .* 结尾":
    'from and to both one property, or both ending in ".*"',
  "只能写 scenes、sounds、code 里的代码文件": "a code file under scenes/, sounds/ or code/",
  这个名字的文件不会跟项目走: "no file or folder whose name starts with a dot, nor node_modules",
  文件要放在场景或声音的文件夹里: "a file inside the folder of a scene or a sound",
};

/** What the format says about values, as `specValueProblem` and the checks of documents word it. */
const PATTERNS: readonly (readonly [RegExp, (match: RegExpMatchArray) => string])[] = [
  [/^不是有效的 JSON：(.+)$/s, ([, why]) => `is no valid JSON: ${why}`],
  [/^不能用 __proto__ 作为名字$/, () => "__proto__ cannot be a name"],
  [/^没有这条时间轴：(.+)$/, ([, id]) => `there is no timeline ${id}`],
  [/^代码文件不能超过 8 MiB$/, () => "a code file cannot be larger than 8 MiB"],
  [
    /^没有这个属性：(.+?)。场景参数写成 param\.名称$/,
    ([, path = ""]) => {
      const meant = didYouMean(path, Object.keys(BUILT_IN_PROPERTIES));
      return (
        `${path} is no property` +
        (meant ? `; did you mean ${meant}?` : "") +
        (path.startsWith("text.") ? ' (topic "types/TextProperties" lists those of texts)' : "")
      );
    },
  ],
  [/^(.+) 要写成数字$/, ([, path]) => `${path} has to be a number`],
  [/^(.+) 不能小于 (.+)$/, ([, path, min]) => `${path} cannot be less than ${min}`],
  [/^(.+) 不能大于 (.+)$/, ([, path, max]) => `${path} cannot be more than ${max}`],
  [/^(.+) 要写成 true 或 false$/, ([, path]) => `${path} has to be true or false`],
  [
    /^(.+) 只能是：(.+)$/,
    ([, path, options]) => `${path} has to be one of ${options?.replaceAll("、", ", ")}`,
  ],
  [/^(.+) 要写成文字$/, ([, path]) => `${path} has to be a string`],
  [/^(.+) 要写成素材引用$/, ([, path]) => `${path} has to be an asset reference`],
  [/^(.+) 要写成 #rrggbb 或 #rrggbbaa$/, ([, path]) => `${path} has to be a color "#rrggbb"`],
  [/^(.+) 要写成 (\d+) 个数字$/, ([, path, count]) => `${path} has to be ${count} numbers`],
  [/^(.+) 要写成 一组 个数字$/, ([, path]) => `${path} has to be an array of numbers`],
  [/^(.+) 不能打关键帧$/, ([, path]) => `${path} cannot have keys`],
  [/^(?:效果 )?ID 重复：(.+)$/, ([, id]) => `the id ${id} is there twice`],
  [
    /^(\w+) 轨道不能放 (.+) 片段$/,
    ([, track, kind]) => `a ${track} track cannot hold a ${kind} clip`,
  ],
];

/** Chinese, which no text for AI should have but what the project itself holds. */
export const HAS_CHINESE = /[㐀-鿿　-〿＀-￯]/;

/** A rule of the format in English, or an English word for it when there is none. */
export function englishRule(message: string): string {
  const known = RULES[message];
  if (known !== undefined) return `has to be ${known}`;
  for (const [pattern, word] of PATTERNS) {
    const match = message.match(pattern);
    if (match) return word(match);
  }
  return HAS_CHINESE.test(message) ? "does not fit the project format" : message;
}

/** Parameters that are times, which have to be strings. */
const TIMES = new Set([
  "start",
  "end",
  "at",
  "duration",
  "time",
  "offset",
  "sourceEnd",
  "from",
  "to",
]);

/** What zod keeps of a schema, as far as it is looked into here. */
interface Definition {
  readonly type?: string;
  readonly innerType?: z.ZodType;
  readonly in?: z.ZodType;
  readonly out?: z.ZodType;
  readonly options?: readonly z.ZodType[];
  readonly discriminator?: string;
}

const definitionOf = (schema: z.ZodType | undefined): Definition | undefined =>
  (schema as { readonly def?: Definition } | undefined)?.def;

/** A schema, and what the input says that makes it this one: `kind "sound"`. */
interface Chosen {
  readonly schema: z.ZodType;
  readonly by?: string;
}

/** An object of parameters, by the fields it takes. */
interface ObjectShape {
  readonly shape: Readonly<Record<string, z.ZodType>>;
  readonly by: string | undefined;
}

/**
 * The object at a place of parameters, where one can be told, for the names that fit there. Where
 * it is one of several, the input says which.
 */
function objectAt(
  schema: z.ZodType,
  path: readonly PropertyKey[],
  input: unknown,
): ObjectShape | undefined {
  let found = chosen(schema, input);
  let value = input;
  for (const key of path) {
    const node = found?.schema;
    value = valueAt(value, [key]);
    if (node instanceof z.ZodObject)
      found = chosen((node.shape as Record<string, z.ZodType>)[String(key)], value);
    else if (node instanceof z.ZodArray) found = chosen(node.element as z.ZodType, value);
    else if (node instanceof z.ZodRecord) found = chosen(node.valueType as z.ZodType, value);
    else return undefined;
  }
  if (!(found?.schema instanceof z.ZodObject)) return undefined;
  return { shape: found.schema.shape as Record<string, z.ZodType>, by: found.by };
}

function unwrap(schema: z.ZodType | undefined): z.ZodType | undefined {
  let node = schema;
  for (let depth = 0; node && depth < 10; depth += 1) {
    const def = definitionOf(node);
    if (def?.innerType) node = def.innerType;
    // What only makes the input ready says nothing of what it has to be.
    else if (def?.type === "pipe" && def.in)
      node = definitionOf(def.in)?.type === "transform" ? def.out : def.in;
    else break;
  }
  return node;
}

/** The one of several kinds of objects that a value says it is, by the field that tells them apart. */
function chosen(schema: z.ZodType | undefined, value: unknown): Chosen | undefined {
  const node = unwrap(schema);
  const { options, discriminator } = definitionOf(node) ?? {};
  if (!node || !options) return node && { schema: node };
  if (typeof value !== "object" || value === null) return undefined;
  for (const option of options) {
    if (discriminator === undefined) {
      const inner = definitionOf(unwrap(option))?.options && chosen(option, value);
      if (inner) return inner;
      continue;
    }
    const literal = option instanceof z.ZodObject && option.shape[discriminator];
    const says = (value as Record<string, unknown>)[discriminator];
    if (literal instanceof z.ZodLiteral && literal.values.has(says as string)) {
      return { schema: option, by: `${discriminator} ${JSON.stringify(says)}` };
    }
  }
  return undefined;
}

/** What an object that goes by its kind takes, such as `With kind "sound" it takes: kind, sound, output?.` */
const fieldsBy = ({ shape, by }: ObjectShape): string =>
  `With ${by} it takes: ${Object.entries(shape)
    .map(([name, field]) => (field.safeParse(undefined).success ? `${name}?` : name))
    .join(", ")}.`;

/** The type of a value, as an error says what came instead. */
function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  if (typeof value === "number") return `the number ${value}`;
  if (typeof value === "string") return `the string ${JSON.stringify(value.slice(0, 40))}`;
  return typeof value === "object" ? "an object" : `a ${typeof value}`;
}

function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  let node = input;
  for (const key of path) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<PropertyKey, unknown>)[key];
  }
  return node;
}

/** Where in parameters, as JSON paths read: `clips[0].start`. */
export function placeOf(path: readonly PropertyKey[], prefix = ""): string {
  let place = prefix;
  for (const key of path) {
    place += typeof key === "number" ? `[${key}]` : place === "" ? String(key) : `.${String(key)}`;
  }
  return place;
}

/** One thing wrong with parameters, as one line. */
/** What a parameter that is missing looks like, for the ones most often left out. */
const SUCH_AS: Readonly<Record<string, string>> = {
  source: '{"kind":"color","color":"#3366ff"}',
  start: '"0"',
  duration: '"2.5"',
  time: '"1.5"',
  timeline: '"main"',
};

/** Where in the parameters an issue is, as zod paths have it. */
type Where = readonly PropertyKey[];

/** Whether a branch of a union is not for a value at all, because of what the value says it is. */
const isOtherKind = (branch: readonly z.core.$ZodIssue[]) =>
  branch.some((issue) => listsKinds(issue) || issue.path.join(".") === "kind");

const listsKinds = (issue: z.core.$ZodIssue) =>
  (issue as { readonly discriminator?: string }).discriminator !== undefined;

/**
 * Of the branches of a union that all failed, the one the parameters were most likely meant for:
 * one for the kind they say they are, else the one that lists the kinds there are. Among those left,
 * the one that got furthest into them, then the one with the fewest faults.
 */
function likeliest(all: readonly (readonly z.core.$ZodIssue[])[]): readonly z.core.$ZodIssue[] {
  const ofKind = all.filter((branch) => !isOtherKind(branch));
  const listing = all.filter((branch) => branch.some(listsKinds));
  const errors = [ofKind, listing].find(({ length }) => length > 0) ?? all;
  let best: readonly z.core.$ZodIssue[] = [];
  let bestDepth = -1;
  for (const branch of errors) {
    const depth = Math.max(...branch.map((issue) => issue.path.length));
    if (depth > bestDepth || (depth === bestDepth && branch.length < best.length)) {
      best = branch;
      bestDepth = depth;
    }
  }
  return best;
}

/** What says what something is and is none of the kinds there are: which those are, and the closest. */
export function kindLine(where: string, kinds: readonly string[], value: unknown): string {
  const listed = kinds.map((kind) => JSON.stringify(kind)).join(", ");
  if (value === undefined) return `${where}: missing; one of ${listed}`;
  const meant = typeof value === "string" ? didYouMean(value, kinds) : undefined;
  const hint = meant ? `; did you mean "${meant}"?` : "";
  return `${where}: expected one of ${listed}, got ${typeOf(value)}${hint}`;
}

/**
 * One thing wrong with parameters, as one line or a few: where, and how it should be. `hidden`
 * names parameters AI does not see, by their dotted paths, which no hint offers.
 */
export function issueLine(
  issue: z.core.$ZodIssue,
  schema: z.ZodType,
  input: unknown,
  prefix = "",
  hidden: readonly string[] = [],
  base: Where = [],
): string {
  const path: Where = [...base, ...issue.path];
  const place = placeOf(path, prefix) || "the parameters";
  if (issue.code === "unrecognized_keys") {
    const at = path.map(String).join(".");
    const object = objectAt(schema, path, input);
    const names = Object.keys(object?.shape ?? {}).filter(
      (name) => !hidden.includes(at === "" ? name : `${at}.${name}`),
    );
    const around = path.length > 0 ? objectAt(schema, path.slice(0, -1), input) : undefined;
    return issue.keys
      .map((key) => {
        const meant = didYouMean(key, names);
        const hint = meant
          ? `; did you mean "${meant}"?`
          : around && Object.hasOwn(around.shape, key)
            ? `, which goes next to ${String(path.at(-1))}, not in it.`
            : "";
        const listed =
          object?.by !== undefined
            ? ` ${fieldsBy(object)}`
            : names.length > 0
              ? ` Parameters here: ${names.join(", ")}.`
              : "";
        return `${place}: unknown parameter "${key}"${hint || (listed && ".")}${listed}`;
      })
      .join("\n  ");
  }
  const given = valueAt(input, path);
  const last = path.at(-1);
  const { discriminator, options = [] } = issue as {
    readonly discriminator?: string;
    readonly options?: readonly unknown[];
  };
  if (discriminator !== undefined && options.length > 0) {
    // Zod puts the discriminator at the end of the path, or not, by version: take either.
    const at = last === discriminator ? path : [...path, discriminator];
    return kindLine(placeOf(at, prefix), options.map(String), valueAt(input, at));
  }
  if (given === undefined) {
    const example = typeof last === "string" ? SUCH_AS[last] : undefined;
    const object = path.length > 0 ? objectAt(schema, path.slice(0, -1), input) : undefined;
    const listed = object?.by === undefined ? "" : `. ${fieldsBy(object)}`;
    return `${place}: missing${example && listed === "" ? `; such as ${example}` : listed}`;
  }
  if (issue.code === "invalid_type") {
    const isTime = typeof last === "string" && TIMES.has(last) && issue.expected === "string";
    const expected = isTime ? 'a time: seconds as a string, such as "12.5"' : issue.expected;
    return `${place}: expected ${expected}, got ${typeOf(given)}`;
  }
  if (issue.code === "invalid_value") {
    const values = issue.values.map((value) => JSON.stringify(value)).join(" or ");
    return `${place}: expected ${values}, got ${typeOf(given)}`;
  }
  if (issue.code === "too_small" || issue.code === "too_big") {
    return `${place}: ${issue.message.replace(/^Too (small|big): /, "")}`;
  }
  if (issue.code === "invalid_union") {
    const branch = likeliest(issue.errors);
    if (branch.length === 0) return `${place}: does not fit any of the shapes it can have`;
    return branch
      .slice(0, 3)
      .map((inner) => issueLine(inner, schema, input, prefix, hidden, path))
      .join("\n  ");
  }
  return `${place}: ${englishRule(issue.message)}`;
}
