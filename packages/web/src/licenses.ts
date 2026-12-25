import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/**
 * What a build has of other people's code, with their licenses. MIT, Apache-2.0 and the like ask
 * that their notices go along with every copy, and a build is one: the site of the editor (its
 * pages, every worker and worklet, the runtimes of scenes and sounds), and the command line of the
 * npm package. Each has THIRD_PARTY_LICENSES.txt next to its files. A package under a license that
 * is not in `ALLOWED` stops the build.
 */

export const LICENSES_FILE = "THIRD_PARTY_LICENSES.txt";

/**
 * The licenses, by their SPDX names, that code of others may come under. They all let the editor
 * stay under AGPL-3.0, and ask for no more than a notice.
 */
const ALLOWED: ReadonlySet<string> = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "BSL-1.0",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  "MPL-2.0",
  "OFL-1.1",
  "Unlicense",
  "Zlib",
]);

/**
 * Whether what a package.json says of its license lets the code in: one name of `ALLOWED`, or an
 * expression of them, where "OR" leaves the choice and "AND" does not.
 */
export function isAllowed(license: string): boolean {
  const parts = license.match(/[()]|[^\s()]+/g) ?? [];
  let at = 0;
  // One name, or an expression in brackets. Nothing else is read: it is not allowed then.
  const one = (): boolean => {
    const part = parts[at++];
    if (part !== "(") return part !== undefined && ALLOWED.has(part);
    const inside = either();
    return parts[at++] === ")" && inside;
  };
  const all = (): boolean => {
    let result = one();
    while (parts[at] === "AND") {
      at++;
      result = one() && result;
    }
    return result;
  };
  function either(): boolean {
    let result = all();
    while (parts[at] === "OR") {
      at++;
      result = all() || result;
    }
    return result;
  }
  const result = either();
  return at === parts.length && result;
}

/** A package that went into the bundle. */
export interface BundledPackage {
  readonly name: string;
  readonly version: string;
  /** As its package.json says. */
  readonly license: string;
  /** Where its source is, as its package.json says: MPL-2.0 asks that people are told. */
  readonly source: string;
  /** Its LICENSE, NOTICE and the like, by file name. */
  readonly texts: readonly { readonly file: string; readonly text: string }[];
}

const NOTICE_FILE =
  /^(licen[cs]e|copying|notice|third[-_]?party[-_]?(notices?|licen[cs]es?))([.-].*)?$/i;
/** Next to the modules of a package, a file of such a name may be code: license.js. */
const CODE_FILE = /\.([cm]?[jt]sx?|json|map)$/i;

/**
 * Notices kept in this repository, in LICENSES: of code that was adapted into it, and what packages
 * leave out (`<package>.txt`, with "__" for the "/" of a scope): their own license, or that of
 * others' code they have a copy of.
 */
const KEPT = fileURLToPath(new URL("../../../LICENSES", import.meta.url));

const keptFor = (name: string) => `${name.replace("/", "__")}.txt`;

/** The package a module is of, from its file up: undefined for code of this workspace. */
function packageOf(module: string, known: Map<string, string | undefined>): string | undefined {
  if (!module.includes("/node_modules/")) return undefined;
  let folder = dirname(module);
  const seen: string[] = [];
  for (;;) {
    const cached = known.get(folder);
    if (cached !== undefined || known.has(folder)) {
      for (const each of seen) known.set(each, cached);
      return cached;
    }
    seen.push(folder);
    const manifest = join(folder, "package.json");
    if (existsSync(manifest)) {
      const { name, version } = JSON.parse(readFileSync(manifest, "utf8")) as Record<
        string,
        unknown
      >;
      if (typeof name === "string" && typeof version === "string") {
        for (const each of seen) known.set(each, folder);
        return folder;
      }
    }
    const up = dirname(folder);
    if (up === folder || folder.endsWith("/node_modules")) {
      for (const each of seen) known.set(each, undefined);
      return undefined;
    }
    folder = up;
  }
}

const MIT = (holder: string) => `MIT License

Copyright (c) ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/**
 * The license of a package that brings no file of it, written out from what its package.json says:
 * MIT with its author, the text of Apache-2.0 (licenses/Apache-2.0.txt). Others stay as they are
 * said.
 */
function writtenOut(license: string, author: unknown, name: string) {
  const holder =
    typeof author === "string"
      ? author
      : typeof (author as { name?: unknown } | undefined)?.name === "string"
        ? (author as { name: string }).name
        : `the authors of ${name}`;
  const file = "LICENSE (as its package.json says; the package has no file of it)";
  if (license === "MIT") return [{ file, text: MIT(holder) }];
  if (license === "Apache-2.0")
    return [
      {
        file,
        text: readFileSync(new URL("../licenses/Apache-2.0.txt", import.meta.url), "utf8").trim(),
      },
    ];
  return [];
}

/** Where the source of a package is: the repository or the page its package.json names. */
function sourceOf(manifest: { name: string; version: string; repository?: unknown }): string {
  const { repository } = manifest;
  const given =
    typeof repository === "string"
      ? repository
      : (repository as { url?: unknown } | undefined | null)?.url;
  const url =
    typeof given === "string"
      ? given
          .replace(/^git\+/, "")
          .replace(/^(github:)?([\w.-]+\/[\w.-]+)$/, "https://github.com/$2")
          .replace(/^git:/, "https:")
      : "";
  return /^https?:/.test(url)
    ? url
    : `https://www.npmjs.com/package/${manifest.name}/v/${manifest.version}`;
}

/** The LICENSE, NOTICE and the like in a folder, `prefix` before their names. */
const noticesIn = (folder: string, prefix = "") =>
  readdirSync(folder, { withFileTypes: true })
    .filter((each) => each.isFile() && NOTICE_FILE.test(each.name) && !CODE_FILE.test(each.name))
    .map(({ name }) => name)
    .toSorted()
    .map((file) => ({
      file: `${prefix}${file}`,
      text: readFileSync(join(folder, file), "utf8").trim(),
    }));

/**
 * The notices of others' code that a package has a copy of: those in its folder of them (LICENSES,
 * or THIRD_PARTY_NOTICES), and those in the folders its modules are in. A package that is built often has the latter only next to its
 * sources, in the same folder under src.
 */
function noticesWithin(folder: string, modules: ReadonlySet<string>) {
  const listed = ["LICENSES", "THIRD_PARTY_NOTICES"].flatMap((name) => {
    const kept = join(folder, name);
    if (!existsSync(kept) || !statSync(kept).isDirectory()) return [];
    return readdirSync(kept)
      .toSorted()
      .map((file) => ({
        file: `${name}/${file}`,
        text: readFileSync(join(kept, file), "utf8").trim(),
      }));
  });
  const inside = new Set<string>();
  for (const module of modules)
    for (let at = relative(folder, dirname(module)); at !== "" && at !== "."; at = dirname(at))
      inside.add(at).add(join("src", at));
  const beside = [...inside]
    .toSorted()
    .filter((at) => existsSync(join(folder, at)))
    .flatMap((at) => noticesIn(join(folder, at), `${at}/`));
  return [...listed, ...beside];
}

/** The packages of these modules, with their licenses, by name. */
export function bundledPackages(modules: Iterable<string>): BundledPackage[] {
  const known = new Map<string, string | undefined>();
  const folders = new Map<string, Set<string>>();
  for (const module of modules) {
    if (module.startsWith("\0")) continue;
    const file = module.split("?")[0] as string;
    const folder = packageOf(file, known);
    if (folder) folders.set(folder, (folders.get(folder) ?? new Set()).add(file));
  }
  const packages = [...folders].map(([folder, files]) => {
    const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
      name: string;
      version: string;
      license?: unknown;
      author?: unknown;
      repository?: unknown;
    };
    const found = noticesIn(folder);
    const license = typeof manifest.license === "string" ? manifest.license : "UNKNOWN";
    const kept = join(KEPT, keptFor(manifest.name));
    if (existsSync(kept))
      found.push({
        file: found.length > 0 ? "Not in the files of the package" : "LICENSE",
        text: readFileSync(kept, "utf8").trim(),
      });
    const own = found.length > 0 ? found : writtenOut(license, manifest.author, manifest.name);
    const texts = [...own, ...noticesWithin(folder, files)];
    return {
      name: manifest.name,
      version: manifest.version,
      license,
      source: sourceOf(manifest),
      texts,
    };
  });
  const unique = new Map(packages.map((each) => [`${each.name}@${each.version}`, each]));
  return [...unique.values()].toSorted((a, b) =>
    a.name === b.name ? (a.version < b.version ? -1 : 1) : a.name < b.name ? -1 : 1,
  );
}

const RULE = "=".repeat(78);

const section = (heading: string, body: readonly string[]) =>
  [RULE, heading, RULE, ...body].join("\n");

/** The file itself: the packages, then what of others is in the code of this repository. */
export function licensesText(
  packages: readonly BundledPackage[],
  own: readonly { readonly heading: string; readonly text: string }[] = [],
): string {
  const head = [
    "These files hold the following works of others, each under its own license.",
    "AnimaQuill itself is under AGPL-3.0-only: https://www.gnu.org/licenses/agpl-3.0.html",
    "",
  ];
  const parts = packages.map(({ name, version, license, source, texts }) =>
    section(`${name}@${version} (${license})`, [
      `Source: ${source}`,
      "",
      ...(texts.length === 0
        ? [`No license file comes with this package; its package.json says ${license}.`, ""]
        : texts.flatMap(({ file, text }) => [`--- ${file} ---`, text, ""])),
    ]),
  );
  const others = own.map(({ heading, text }) => section(heading, [text, ""]));
  return `${[...head, ...parts, ...others].join("\n")}\n`;
}

/** What is said over the notices in LICENSES that are not of code. */
const HEADINGS: Readonly<Record<string, string>> = {
  "example-fonts": "Fonts of the example projects",
  "example-songs": "Songs of the example projects",
};

/**
 * The notices of LICENSES that are of none of the packages: of code adapted into this repository, and
 * of files in it.
 */
function ownNotices(packages: readonly BundledPackage[]) {
  const ofPackages = new Set(packages.map(({ name }) => keptFor(name)));
  return readdirSync(KEPT)
    .filter((file) => file.endsWith(".txt") && !ofPackages.has(file))
    .toSorted()
    .map((file) => {
      const name = basename(file, ".txt");
      return {
        heading: HEADINGS[name] ?? `${name} (adapted into the code of AnimaQuill)`,
        text: readFileSync(join(KEPT, file), "utf8").trim(),
      };
    });
}

/** The packages that may not be in a build, as a message, or undefined where all may. */
export function refused(packages: readonly BundledPackage[]): string | undefined {
  const bad = packages.filter(({ license }) => !isAllowed(license));
  if (bad.length === 0) return undefined;
  return [
    "The build has code under licenses that are not allowed (see ALLOWED in packages/web/src/licenses.ts):",
    ...bad.map(({ name, version, license }) => `  ${name}@${version}: ${license}`),
  ].join("\n");
}

/** What a plugin says of a module that is itself a bundle: the files that went into it. */
export interface BundledFrom {
  readonly bundledFrom?: readonly string[];
}

/** The parts of the context of a plugin that tell what a bundle is made from. */
interface Modules {
  getModuleIds(): IterableIterator<string>;
  getModuleInfo(id: string): { readonly meta: object } | null;
}

/**
 * Writes THIRD_PARTY_LICENSES.txt for a build. Workers are builds of their own, with plugins of
 * their own: `workers` goes among those, and what it finds comes into the same file. Vite makes the
 * workers as it reads the modules that start them, so all are there when the main build is written.
 */
export function thirdPartyLicenses(options: { readonly adapted: boolean }): {
  readonly main: Plugin;
  readonly workers: () => Plugin;
} {
  const modules = new Set<string>();
  const collect = (
    context: Modules,
    bundle: Record<string, { readonly type: string; readonly moduleIds?: readonly string[] }>,
  ) => {
    for (const output of Object.values(bundle))
      for (const id of output.moduleIds ?? []) {
        modules.add(id);
        const { bundledFrom = [] }: BundledFrom = context.getModuleInfo(id)?.meta ?? {};
        for (const file of bundledFrom) modules.add(file);
      }
    // Styles, and the fonts and pictures they bring, are in no chunk: they are files of their own.
    for (const id of context.getModuleIds()) if (/\.css(\?|$)/.test(id)) modules.add(id);
  };
  return {
    main: {
      name: "animaquill-third-party-licenses",
      apply: "build",
      generateBundle(_options, bundle) {
        collect(this, bundle);
        const packages = bundledPackages(modules);
        const problem = refused(packages);
        if (problem) this.error(problem);
        this.emitFile({
          type: "asset",
          fileName: LICENSES_FILE,
          source: licensesText(packages, options.adapted ? ownNotices(packages) : []),
        });
      },
    },
    workers: () => ({
      name: "animaquill-third-party-licenses-of-workers",
      generateBundle(_options, bundle) {
        collect(this, bundle);
      },
    }),
  };
}
