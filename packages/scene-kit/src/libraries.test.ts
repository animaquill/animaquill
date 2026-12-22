import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { fontsNamedIn } from "./fonts.ts";
import {
  LIBRARIES,
  THREE_ADDONS,
  builtInInstead,
  isMissingAddon,
  librariesNamedIn,
  libraryFileOf,
} from "./libraries.ts";
import { builtInPath, isBuiltInPath, pageStylesIn } from "./names.ts";

describe("the built-in libraries", () => {
  it("keep the version that a name alone means, whatever comes later", () => {
    // Projects have scenes made with these. A newer version is an entry with `pinned`.
    expect(LIBRARIES.filter(({ pinned }) => !pinned).map(({ id }) => id)).toEqual([
      "aq/kit@1",
      "animejs@5.1.0",
      "d3@7.9.2",
      "three@0.188.0",
      "katex@0.19.1",
      "lottie-web@5.13.0",
    ]);
  });

  it("are the versions that are installed", () => {
    const { dependencies } = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { readonly dependencies: Readonly<Record<string, string>> };
    const theirs = LIBRARIES.filter(({ name }) => !name.startsWith("aq/"));
    expect(Object.fromEntries(theirs.map(({ name, version }) => [name, version]))).toEqual(
      dependencies,
    );
  });

  it("each show how they are imported, which finds them", () => {
    for (const { id, example } of LIBRARIES) {
      expect(librariesNamedIn(example), example).toEqual([id]);
    }
  });

  it("go by their name, or with the version", () => {
    expect(libraryFileOf("aq/kit")).toEqual(libraryFileOf("aq/kit@1"));
    expect(libraryFileOf("aq/kit@2")).toBeUndefined();
    expect(libraryFileOf("three")?.path).toBe("aq-lib/three@0.188.0/index.js");
    expect(libraryFileOf("three@0.150.0")).toBeUndefined();
    expect(libraryFileOf("constructor")).toBeUndefined();
    expect(libraryFileOf("three/constructor")).toBeUndefined();
  });

  it("have the addons of three under both of their names", () => {
    const path = "aq-lib/three@0.188.0/addons/postprocessing/EffectComposer.js";
    expect(libraryFileOf("three/addons/postprocessing/EffectComposer.js")?.path).toBe(path);
    expect(libraryFileOf("three/examples/jsm/postprocessing/EffectComposer.js")?.path).toBe(path);
    expect(libraryFileOf("three/addons/nothing.js")).toBeUndefined();
  });
});

describe("what a scene uses", () => {
  it("is what its code imports, in every way there is to write it", () => {
    const code = `
      import * as THREE from "three";
      import{timeline}from'aq/kit';
      import "katex";
      export { scaleLinear } from "d3";
      const lottie = await import("lottie-web");
      import { RenderPass } from "three/addons/postprocessing/RenderPass.js";`;
    expect(librariesNamedIn(code).map((id) => id.replace(/@[\d.]+$/, ""))).toEqual([
      "aq/kit",
      "d3",
      "katex",
      "lottie-web",
      "three",
    ]);
    expect(librariesNamedIn(`import x from "./three"; const three = "three"`)).toEqual([]);
  });

  it("is a font for its name anywhere", () => {
    const font = { id: "x@1", family: "Noto Sans SC", license: "OFL-1.1" };
    expect(fontsNamedIn(`h1 { font-family: "Noto Sans SC" }`, [font])).toEqual(["x@1"]);
    expect(fontsNamedIn("h1 { font-family: serif }", [font])).toEqual([]);
  });

  it("has its files in a folder no project can have", () => {
    expect(isBuiltInPath(builtInPath("d3@7.9.2", "index.js"))).toBe(true);
    expect(isBuiltInPath("code/aq-lib/a.js")).toBe(false);
    expect(pageStylesIn(["aq-lib/b@1/page.css", "aq-lib/a@1/page.css", "code/page.css"])).toEqual([
      "aq-lib/a@1/page.css",
      "aq-lib/b@1/page.css",
    ]);
  });
});

describe("what there is instead", () => {
  it.each([
    ["gsap", "timeline"],
    ["gsap/ScrollTrigger", "timeline"],
    ["https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js", "timeline"],
    ["//unpkg.com/three@0.160.0/build/three.module.js", '"three"'],
    ["https://cdn.jsdelivr.net/npm/d3@7", '"d3"'],
    ["d3-scale", '"d3"'],
    ["chart.js", '"d3"'],
    ["https://cdn.jsdelivr.net/npm/katex@0.16/dist/katex.min.css", '"katex"'],
    ["pixi.js", "<canvas>"],
  ])("answers %s", (target, instead) => {
    expect(builtInInstead(target)).toContain(instead);
  });

  it.each([
    "three/addons/environments/RoomEnvironment",
    "three/examples/jsm/environments/RoomEnvironment.js?module",
    "https://unpkg.com/three@0.160.0/examples/jsm/environments/RoomEnvironment.js",
    "https://esm.sh/three@0.160.0/addons/environments/RoomEnvironment.js",
    "https://threejs.org/examples/jsm/environments/RoomEnvironment.js",
  ])("has the part of three itself for %s", (target) => {
    expect(builtInInstead(target)).toBe(
      'import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"',
    );
    expect(isMissingAddon(target)).toBe(false);
  });

  it("names what each part of three exports", () => {
    const three = createRequire(import.meta.url).resolve("three");
    for (const path of THREE_ADDONS) {
      const code = readFileSync(join(dirname(three), "../examples/jsm", path), "utf8");
      const name = /import \{ (\w+) \}/.exec(builtInInstead(`three/addons/${path}`) ?? "")?.[1];
      if (name === undefined) expect(path).toBe("utils/BufferGeometryUtils.js");
      else
        expect(code, path).toMatch(new RegExp(`export (class ${name}\\b|\\{[^}]*\\b${name}\\b)`));
    }
  });

  it.each([
    "three/addons/controls/OrbitControls.js",
    "three/examples/jsm/loaders/GLTFLoader.js",
    "https://cdn.jsdelivr.net/gh/mrdoob/three.js@r128/examples/js/controls/OrbitControls.js",
  ])("has nothing in place of %s, a part of three that is not there", (target) => {
    expect(isMissingAddon(target)).toBe(true);
    expect(builtInInstead(target)).toBeUndefined();
  });

  it("says nothing for what it does not know, and for pictures", () => {
    expect(builtInInstead("left-pad")).toBeUndefined();
    expect(builtInInstead("https://example.com/three.png")).toBeUndefined();
    expect(builtInInstead("https://unpkg.com/left-pad/index.js")).toBeUndefined();
  });
});
