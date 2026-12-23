import { entryOf, type ProjectState } from "@animaquill/core";

/**
 * The files a piece of code loads by a relative path that the project does not have: the page only
 * says that something did not load once it runs, and not always which, so a write tells it at once.
 * Only what stands there as a plain string: what code puts together is not known before it runs.
 */

export interface MissingFile {
  /** As the code writes it. */
  readonly reference: string;
  /** Where the project would have it. */
  readonly path: string;
  readonly line: number;
}

const MODULES = [
  /\bfrom\s*["']([^"'\n]+)["']/g,
  /\bimport\s*["']([^"'\n]+)["']/g,
  /\bimport\s*\(\s*["']([^"'\n]+)["']\s*\)/g,
];
const TAGS =
  /<(?:script|link|img|video|audio|source|image)\b[^>]*?\s(?:src|href)\s*=\s*["']([^"'\n]+)["']/gi;
const STYLES = [/\burl\(\s*["']?([^"')\s]+)["']?\s*\)/g, /@import\s+["']([^"'\n]+)["']/g];

/** Comments as blanks, so that the lines stay: what is in them loads nothing. */
function withoutComments(text: string, page: boolean): string {
  const blank = (comment: string) => comment.replace(/[^\n]/g, " ");
  const code = text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/^[ \t]*\/\/.*$/gm, blank);
  return page ? code.replace(/<!--[\s\S]*?-->/g, blank) : code;
}

/** Where a reference of a file points, or `undefined` when it is no relative path. */
function resolved(path: string, reference: string, bare: boolean): string | undefined {
  if (/^[a-z][a-z\d+.-]*:|^\/|^#|^\$|[{}<>]/i.test(reference)) return undefined;
  // In a module "name" is a package, and only "./name" is a file.
  if (!bare && !/^\.\.?\//.test(reference)) return undefined;
  const clean = reference.replace(/[?#].*$/, "");
  if (clean === "") return undefined;
  const parts = path.split("/").slice(0, -1);
  for (const part of clean.split("/")) {
    if (part === "..") {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

export function missingFilesOf(
  state: ProjectState,
  path: string,
  text: string,
): readonly MissingFile[] {
  const page = /\.html?$/i.test(path);
  const script = /\.m?js$/i.test(path);
  const style = /\.css$/i.test(path);
  if (!page && !script && !style) return [];
  const code = withoutComments(text, page);
  const found = new Map<string, MissingFile>();
  const look = (pattern: RegExp, bare: boolean) => {
    for (const match of code.matchAll(pattern)) {
      const reference = match[1] ?? "";
      const at = resolved(path, reference, bare);
      if (at === undefined || entryOf(state.files, at) !== undefined || found.has(reference))
        continue;
      const line = code.slice(0, (match.index ?? 0) + match[0].lastIndexOf(reference)).split("\n");
      found.set(reference, { reference, path: at, line: line.length });
    }
  };
  if (page || script) for (const pattern of MODULES) look(pattern, false);
  if (page) look(TAGS, true);
  if (page || style) for (const pattern of STYLES) look(pattern, true);
  return [...found.values()];
}

/** So many of them are told of one file. */
const MOST_MISSING = 5;

/** What a file loads that the project does not have, a line each. */
export const missingLines = (state: ProjectState, path: string, text: string): readonly string[] =>
  missingFilesOf(state, path, text)
    .slice(0, MOST_MISSING)
    .map(
      ({ reference, path: at, line }) =>
        `missing file: ${path}:${line} loads ${JSON.stringify(reference)}, and the project has no ${at} yet`,
    );
