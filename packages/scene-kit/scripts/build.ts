import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";
import { LIBRARIES, THREE_ADDONS, type SceneLibrary } from "../src/libraries.ts";
import { PAGE_STYLES } from "../src/names.ts";
import { withDependencies } from "./packages.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);

/** What the editor serves for scenes. */
export interface BuiltKit {
  /** Of everything in it, for an address that can be kept for ever. */
  readonly hash: string;
  /** The files of each library and font, by its id. */
  readonly files: ReadonlyMap<string, ReadonlyMap<string, Uint8Array>>;
  /** The files it was made from, for who lists the packages in a build: see `bundledFrom`. */
  readonly sources: readonly string[];
}

/** The modules each library is made from: `index` is what its name alone means. */
function entriesOf({ name }: SceneLibrary): Record<string, string> {
  if (name === "aq/kit") return { index: join(root, "src/kit/index.ts") };
  const index = join(root, `src/entries/${name}.js`);
  if (name !== "three") return { index };
  const examples = join(dirname(require.resolve("three")), "../examples/jsm");
  return {
    index,
    ...Object.fromEntries(
      THREE_ADDONS.map((path) => [`addons/${path.replace(/\.js$/, "")}`, join(examples, path)]),
    ),
  };
}

const bytesOf = (content: string | Uint8Array) =>
  typeof content === "string" ? new TextEncoder().encode(content) : content;

/** One library as modules that need nothing but each other, and what they were made from. */
async function bundle(library: SceneLibrary) {
  const output = (await build({
    configFile: false,
    root,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      minify: true,
      target: "esnext",
      emptyOutDir: false,
      modulePreload: false,
      rolldownOptions: {
        input: entriesOf(library),
        // Everything a library exports is there for scenes, which nothing here can see.
        preserveEntrySignatures: "strict",
        output: {
          format: "es",
          entryFileNames: "[name].js",
          chunkFileNames: "shared/[name].js",
          // One stylesheet, which goes to the start of the page of the scene.
          assetFileNames: (asset) =>
            asset.names.some((name) => name.endsWith(".css")) ? PAGE_STYLES : "[name][extname]",
        },
      },
    },
  })) as Rolldown.RolldownOutput;
  const files = new Map<string, Uint8Array>();
  const sources: string[] = [];
  for (const file of output.output) {
    if (file.type === "chunk") {
      files.set(file.fileName, bytesOf(file.code));
      const own = file.moduleIds.filter((id) => !id.startsWith("\0"));
      // Without what comes after the name, such as `?inline`.
      sources.push(...own.map((id) => id.split("?")[0] as string));
    } else files.set(file.fileName, bytesOf(file.source));
  }
  return { files, sources };
}

/** The styles of KaTeX with its fonts, only as WOFF2, which every browser that runs this has. */
function katexStyles(): ReadonlyMap<string, Uint8Array> {
  const folder = dirname(require.resolve("katex/package.json"));
  const files = new Map<string, Uint8Array>();
  const css = readFileSync(join(folder, "dist/katex.min.css"), "utf8").replaceAll(
    /src:url\(fonts\/([\w-]+\.woff2)\)[^;}]*/g,
    (_, font: string) => {
      files.set(`fonts/${font}`, readFileSync(join(folder, "dist/fonts", font)));
      return `src:url(fonts/${font}) format("woff2")`;
    },
  );
  files.set(PAGE_STYLES, bytesOf(css));
  return files;
}

const filesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .toSorted();

/** Changes with everything the files are made from: this package, and the versions it takes. */
function keyOfSources(): string {
  const hash = createHash("sha256");
  const sources = ["src", "scripts"].flatMap((name) => filesIn(join(root, name)));
  for (const file of sources) {
    if (file.endsWith(".test.ts")) continue;
    hash
      .update(`${file.slice(root.length)}\n`)
      .update(readFileSync(file))
      .update("\n");
  }
  for (const name of ["animejs", "d3", "three", "katex", "lottie-web", "vite"]) {
    let folder = dirname(require.resolve(name));
    while (!existsSync(join(folder, "package.json"))) folder = dirname(folder);
    // Some have a package.json of their own for a part, without a version.
    const versionOf = (at: string) =>
      existsSync(join(at, "package.json"))
        ? (JSON.parse(readFileSync(join(at, "package.json"), "utf8")) as { version?: string })
            .version
        : undefined;
    while (versionOf(folder) === undefined) folder = dirname(folder);
    hash.update(`${name}@${versionOf(folder)}\n`);
  }
  return hash.digest("hex").slice(0, 20);
}

async function make(): Promise<Omit<BuiltKit, "hash">> {
  const made = await Promise.all(
    LIBRARIES.map(async (library) => {
      const { files, sources } = await bundle(library);
      if (library.name === "katex") for (const [name, file] of katexStyles()) files.set(name, file);
      return { id: library.id, files, sources };
    }),
  );
  return {
    files: new Map(made.map(({ id, files }) => [id, files])),
    sources: withDependencies(new Set(made.flatMap(({ sources }) => sources))),
  };
}

const CACHE = join(root, "node_modules/.cache/aq-kit");
/** What is in a folder of it, and what that was made from. */
const LIST = "made.json";

/** What was made from the same sources before, which takes a few seconds to make. */
function readCache(key: string): Omit<BuiltKit, "hash"> | undefined {
  const folder = join(CACHE, key);
  if (!existsSync(folder)) return undefined;
  const { files, sources } = JSON.parse(readFileSync(join(folder, LIST), "utf8")) as {
    readonly files: Readonly<Record<string, readonly string[]>>;
    readonly sources: readonly string[];
  };
  return {
    files: new Map(
      Object.entries(files).map(([id, names]) => [
        id,
        new Map(names.map((name) => [name, readFileSync(join(folder, id, name))])),
      ]),
    ),
    sources: sources.map((path) => join(root, path)),
  };
}

function writeCache(key: string, { files, sources }: Omit<BuiltKit, "hash">): void {
  // Only whole ones get their name: two builds can do this at the same time.
  const folder = join(CACHE, `${key}.${process.pid}.${Date.now()}`);
  mkdirSync(folder, { recursive: true });
  for (const [id, own] of files) {
    for (const [name, content] of own) {
      const file = join(folder, id, name);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  }
  const list = {
    files: Object.fromEntries([...files].map(([id, own]) => [id, [...own.keys()]])),
    // The folder of the repository may have another name the next time.
    sources: sources.map((path) => relative(root, path)),
  };
  writeFileSync(join(folder, LIST), JSON.stringify(list));
  try {
    renameSync(folder, join(CACHE, key));
  } catch {
    rmSync(folder, { recursive: true, force: true });
  }
  // What earlier sources made, but not what another build is writing right now.
  for (const name of readdirSync(CACHE)) {
    const old = join(CACHE, name);
    if (name === key || Date.now() - (statSync(old, { throwIfNoEntry: false })?.mtimeMs ?? 0) < 6e5)
      continue;
    rmSync(old, { recursive: true, force: true });
  }
}

let latest: { readonly key: string; readonly kit: Promise<BuiltKit> } | undefined;

async function makeOrRead(key: string): Promise<BuiltKit> {
  let kit = readCache(key);
  if (!kit) {
    kit = await make();
    try {
      writeCache(key, kit);
    } catch {
      // A place that cannot be written to only makes the next build take as long again.
    }
  }
  const hash = createHash("sha256");
  for (const [id, own] of kit.files) {
    for (const [name, content] of own) hash.update(`${id}/${name}\n`).update(content);
  }
  return { hash: hash.digest("hex").slice(0, 12), ...kit };
}

/** Everything scenes can import, made from the packages, or taken from the last time. */
export function buildKit(): Promise<BuiltKit> {
  const key = keyOfSources();
  if (latest?.key !== key) latest = { key, kit: makeOrRead(key) };
  return latest.kit;
}
