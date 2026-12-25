import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LICENSES_FILE, isAllowed, refused, thirdPartyLicenses } from "./licenses.ts";
import { webApp } from "./vite.ts";

const PACKAGES = fileURLToPath(new URL("../..", import.meta.url));

type Output = Rolldown.RolldownOutput["output"];

const outputOf = (built: unknown) =>
  (Array.isArray(built) ? built[0] : (built as Rolldown.RolldownOutput)).output as Output;

const textOf = (output: Output) => {
  const file = output.find(({ fileName }) => fileName === LICENSES_FILE);
  return file?.type === "asset" ? String(file.source) : "";
};

describe("which licenses are allowed", () => {
  it.each(["MIT", "(MPL-2.0 OR Apache-2.0)", "GPL-3.0 OR MIT", "MIT AND (ISC OR GPL-3.0)"])(
    "%s is",
    (license) => expect(isAllowed(license)).toBe(true),
  );

  it.each([
    "GPL-3.0",
    "UNKNOWN",
    "",
    "SEE LICENSE IN LICENSE.txt",
    "MIT AND GPL-3.0",
    "MIT OR",
    "(MIT",
    "MIT ISC",
    "CC-BY-NC-4.0",
  ])("%s is not", (license) => expect(isAllowed(license)).toBe(false));

  it("says of each package that may not be in it which it is", () => {
    const ok = { name: "ok", version: "1.0.0", license: "MIT", source: "", texts: [] };
    const bad = { name: "@some/bad", version: "2.1.0", license: "GPL-3.0", source: "", texts: [] };
    expect(refused([ok])).toBeUndefined();
    expect(refused([ok, bad])).toContain("@some/bad@2.1.0: GPL-3.0");
    expect(refused([ok, bad])).not.toContain("ok@");
  });
});

describe("a build with packages in its worker", () => {
  let root: string;
  const addPackage = (name: string, license: string) => {
    const folder = join(root, "node_modules", name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "package.json"),
      JSON.stringify({ name, version: "1.0.0", license, main: "index.js", type: "module" }),
    );
    writeFileSync(join(folder, "index.js"), `export const it = ${JSON.stringify(name)};`);
    writeFileSync(join(folder, "LICENSE"), `The notice of ${name}`);
  };
  const buildIt = () => {
    const licenses = thirdPartyLicenses({ adapted: false });
    return build({
      configFile: false,
      root,
      logLevel: "silent",
      plugins: [licenses.main],
      worker: { format: "es", plugins: () => [licenses.workers()] },
      build: { write: false, rolldownOptions: { input: join(root, "main.js") } },
    });
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "animaquill-licenses-"));
    writeFileSync(
      join(root, "main.js"),
      `import { it } from "in-page"; console.log(it);
       new Worker(new URL("./worker.js", import.meta.url), { type: "module" });`,
    );
    writeFileSync(join(root, "worker.js"), `import { it } from "in-worker"; postMessage(it);`);
    addPackage("in-page", "MIT");
    // A copy of others' code in a package, with its notice only next to the sources.
    const copied = (path: string) => join(root, "node_modules/in-page", path);
    mkdirSync(copied("vendor/other"), { recursive: true });
    mkdirSync(copied("src/vendor/other"), { recursive: true });
    mkdirSync(copied("src/vendor/unused"), { recursive: true });
    writeFileSync(
      copied("index.js"),
      `import { other } from "./vendor/other/index.js"; export const it = other;`,
    );
    writeFileSync(copied("vendor/other/index.js"), `export const other = "other";`);
    writeFileSync(copied("vendor/other/license.js"), "export const code = 1;");
    writeFileSync(copied("src/vendor/other/LICENSE.md"), "The notice of other");
    writeFileSync(copied("src/vendor/unused/LICENSE"), "The notice of unused");
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("lists those of the page and those of the worker", async () => {
    addPackage("in-worker", "ISC");
    const text = textOf(outputOf(await buildIt()));
    expect(text).toContain("in-page@1.0.0 (MIT)");
    expect(text).toContain("The notice of in-page");
    expect(text).toContain("--- src/vendor/other/LICENSE.md ---\nThe notice of other");
    expect(text).not.toContain("The notice of unused");
    expect(text).not.toContain("license.js");
    expect(text).toContain("in-worker@1.0.0 (ISC)");
    expect(text).toContain("The notice of in-worker");
  });

  it("stops at one under another license, and names it", async () => {
    addPackage("in-worker", "GPL-3.0-only");
    await expect(buildIt()).rejects.toThrow(/in-worker@1\.0\.0: GPL-3\.0-only/);
  });
});

describe("the site of the editor", { timeout: 300_000 }, () => {
  let output: Output;
  let text: string;

  beforeAll(async () => {
    const built = await build({
      configFile: false,
      root: fileURLToPath(new URL("..", import.meta.url)),
      logLevel: "silent",
      plugins: [webApp({ main: "src/site.ts", minify: false })],
      build: { write: false, minify: false },
    });
    output = outputOf(built);
    text = textOf(output);
  }, 300_000);

  /** What the file says of a package, from its heading to the next. */
  const sectionOf = (name: string) => {
    const at = text.search(new RegExp(`^${name.replaceAll("/", "\\/")}@\\S+ \\(`, "m"));
    return at < 0 ? "" : (text.slice(at).split(/\n={78}\n/)[1] ?? "");
  };

  it.each([
    "react",
    "react-dom",
    "lucide-react",
    "monaco-editor",
    "dockview-core",
    "yjs",
    "mediabunny",
    // Only in worklets, and in the runtimes of scenes and sounds.
    "signalsmith-stretch",
    "parse5",
    "es-module-lexer",
    "@earendil-works/pi-ai",
    "@earendil-works/pi-agent-core",
    // Of what scenes can import, which are files of their own. The last is in the files of d3.
    "animejs",
    "d3-array",
    "three",
    "katex",
    "internmap",
  ])("has the notice of %s", (name) => {
    expect(sectionOf(name).length, name).toBeGreaterThan(400);
  });

  it("has the notice of onnxruntime-web from when the editor uses it", () => {
    const used = readdirSync(PACKAGES).some((name) =>
      readFileSync(join(PACKAGES, name, "package.json"), "utf8").includes('"onnxruntime-web"'),
    );
    expect(sectionOf("onnxruntime-web") !== "").toBe(used);
  });

  it("has what Monaco has of others, and code adapted into the editor", () => {
    expect(sectionOf("monaco-editor")).toContain("--- ThirdPartyNotices.txt ---");
    expect(text).toContain("pi-web (adapted into the code of AnimaQuill)");
    expect(text).toContain("Copyright (c) 2026 agegr");
    // The fonts and songs are files, which nobody adapted.
    expect(text).toContain("Fonts of the example projects");
    expect(text).not.toContain("example-fonts");
    expect(text).toContain("Songs of the example projects");
    expect(text).not.toContain("example-songs");
    expect(sectionOf("signalsmith-stretch")).toContain("Copyright (c) 2022 Geraint Luff");
  });

  it("has the notices of the code that packages have a copy of", () => {
    const monaco = sectionOf("monaco-editor");
    // As the copy says of itself: a newer one in Monaco means LICENSES/monaco-editor.txt needs a look.
    const purify = readFileSync(
      join(PACKAGES, "ui/node_modules/monaco-editor/esm/vs/base/browser/dompurify/dompurify.js"),
      "utf8",
    );
    expect(monaco).toContain(/@license (.+?) \*\//.exec(purify)?.[1]);
    expect(monaco).toContain("TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION");
    expect(sectionOf("@anthropic-ai/sdk")).toContain("Copyright (c) 2014, Nathan LaFreniere");
    expect(sectionOf("@anthropic-ai/sdk")).toContain("Copyright (c) 2017 indgov");
    expect(sectionOf("openai")).toContain("Copyright (c) 2014, Nathan LaFreniere");
    expect(sectionOf("openai")).toContain("Copyright (c) 2023 Promplate Dev Team");
    // This one has a folder of them, and no license file of its own.
    expect(sectionOf("@earendil-works/pi-schema")).toContain("Copyright (c) Earendil Works");
    expect(sectionOf("@earendil-works/pi-schema")).toContain("Copyright (c) 2017-2026 Haydn");
    expect(text).not.toContain("monaco-editor (adapted");
  });

  it("has what the libraries of scenes have of others", () => {
    expect(sectionOf("katex")).toContain("SIL OPEN FONT LICENSE");
    expect(sectionOf("lottie-web")).toContain("BezierEasing");
    expect(sectionOf("lottie-web")).toContain("David Bau");
  });

  it("says where the source of each is, as MPL-2.0 asks", () => {
    expect(sectionOf("mediabunny")).toMatch(/^Source: https:\/\/\S+mediabunny/m);
  });

  it("has every package whose code is in the pages", () => {
    const bundled = new Set(
      output
        .flatMap((file) => (file.type === "chunk" ? file.moduleIds : []))
        .flatMap((id) => /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id)?.[1] ?? []),
    );
    expect(bundled.size).toBeGreaterThan(30);
    for (const name of bundled) expect(sectionOf(name), name).not.toBe("");
  });
});
