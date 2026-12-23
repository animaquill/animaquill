/**
 * The table of calls in src/kit/GUIDE.md, made from src/kit/kit.d.ts, so that what AI reads is what
 * the types say: the names, what each takes with its defaults, and the first sentence about it. Run
 * it with `pnpm --filter @animaquill/scene-kit guide`; a test says when they differ. The types also go to
 * packages/local/types, for the npm package.
 */
import { readFileSync, writeFileSync } from "node:fs";

const at = (name: string) => new URL(`../src/kit/${name}`, import.meta.url);
const read = (name: string) => readFileSync(at(name), "utf8");

const MARK = /(<!-- calls -->)[\s\S]*?(<!-- \/calls -->)/;

const wordsOf = (comment = "") =>
  comment
    .replaceAll(/^\s*\*? ?/gm, "")
    .replaceAll(/\s+/g, " ")
    .trim();
/** The first sentence, which has to say it all. */
const firstOf = (comment: string) =>
  /^.*?[.:](?= |$)/.exec(wordsOf(comment))?.[0].replace(/:$/, ".") ?? "";
const defaultOf = (comment: string) => /Default ("[^"]*"|-?[\d.]*\d)/.exec(wordsOf(comment))?.[1];

/** The text between a bracket and the one that closes it. */
function inside(text: string, from: number, open: string, close: string): string {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    if (text[index] === open) depth += 1;
    if (text[index] === close && (depth -= 1) === 0) return text.slice(from + 1, index);
  }
  throw new Error(`${open} at ${from} never closes`);
}

const FIELD = /(?:\/\*\*([\s\S]*?)\*\/\s*)?readonly (\w+)\??:([^;]*);/g;
/** A choice of words, such as `"dust" | "snow"`. */
const CHOICE = /^\s*(?:\|\s*)?"[^"]*"(?:\s*\|\s*"[^"]*")+\s*$/;

function fieldsIn(types: string, body: string): string[] {
  const fields: string[] = [];
  let depth = 0;
  let own = "";
  // Only its own fields, and not those of what they hold.
  for (const character of body) {
    if (character === "{" || character === "(") depth += 1;
    if (depth === 0) own += character;
    if (character === "}" || character === ")") depth -= 1;
  }
  for (const [, comment = "", name, type = ""] of own.matchAll(FIELD)) {
    const words = CHOICE.test(type) ? [...type.matchAll(/"[^"]*"/g)].map(String) : [];
    const plain = defaultOf(comment);
    const value =
      words.length > 0
        ? [plain, ...words.filter((word) => word !== plain)].filter(Boolean).join("|")
        : plain;
    fields.push(value === undefined ? (name as string) : `${name} = ${value}`);
  }
  return fields;
}

function interfaceOf(types: string, name: string): string[] {
  const found = new RegExp(`export interface ${name}(?: extends (\\w+))? \\{`).exec(types);
  if (!found) return [];
  const body = inside(types, found.index + found[0].length - 1, "{", "}");
  return [...(found[1] ? interfaceOf(types, found[1]) : []), ...fieldsIn(types, body)];
}

/** `path: Target, options?: PathOptions & { … }` as `path, { at = 0, … }`. */
function shortParams(types: string, params: string): string {
  const parts: string[] = [];
  let depth = 0;
  let part = "";
  for (const character of `${params},`) {
    if ("({[".includes(character)) depth += 1;
    if (")}]".includes(character)) depth -= 1;
    if (character === "," && depth === 0) {
      if (part.trim() !== "") parts.push(part.trim());
      part = "";
    } else part += character;
  }
  return parts
    .map((one) => {
      const [, name = "", type = ""] = /^(\w+)\??:\s*([\s\S]*)$/.exec(one) ?? [];
      const fields = [...type.matchAll(/\b[A-Z]\w+(?:Options|Defaults|Move|View)\b/g)].flatMap(
        ([other]) => interfaceOf(types, other),
      );
      const open = type.indexOf("{");
      if (open >= 0) fields.push(...fieldsIn(types, inside(type, open, "{", "}")));
      return fields.length > 0 ? `{ ${fields.join(", ")} }` : name;
    })
    .join(", ");
}

const line = (name: string, params: string, comment: string) =>
  `- \`${name}(${params})\` ${firstOf(comment)}`;

/** Every call of the kit, one line each, with those of a timeline and a camera below theirs. */
export function callsOf(types: string): string {
  const lines: string[] = [];
  const FUNCTION = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export function (\w+)\(/g;
  for (const found of types.matchAll(FUNCTION)) {
    const [whole, comment = "", name = ""] = found;
    const params = inside(types, found.index + whole.length - 1, "(", ")");
    lines.push(line(name, shortParams(types, params), comment));
    const holder = /^\): (Timeline|Camera);/.exec(
      types.slice(found.index + whole.length + params.length),
    )?.[1];
    if (!holder) continue;
    const start = types.indexOf(`export interface ${holder} {`);
    const body = inside(types, types.indexOf("{", start), "{", "}");
    for (const method of body.matchAll(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*(\w+)\(/g)) {
      const own = inside(body, method.index + method[0].length - 1, "(", ")");
      lines.push(`  ${line(`.${method[2]}`, shortParams(types, own), method[1] ?? "")}`);
    }
  }
  return lines.join("\n");
}

export const guideWithCalls = (guide = read("GUIDE.md"), types = read("kit.d.ts")) =>
  guide.replace(MARK, (_, open: string, close: string) => `${open}\n${callsOf(types)}\n${close}`);

if (process.argv[1] === import.meta.filename) {
  writeFileSync(at("GUIDE.md"), guideWithCalls());
  writeFileSync(new URL("../../local/types/kit.d.ts", import.meta.url), read("kit.d.ts"));
}
