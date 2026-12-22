import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { LIBRARIES } from "./index.ts";
import { buildKit, type BuiltKit } from "../scripts/build.ts";

describe("the files of the built-in libraries", () => {
  let kit: BuiltKit;
  // Bundling them all takes a while where nothing is cached yet.
  beforeAll(async () => {
    kit = await buildKit();
  }, 300_000);

  it("are there for every library and every part of one", () => {
    const paths = new Set(
      [...kit.files].flatMap(([id, files]) => [...files.keys()].map((name) => `${id}/${name}`)),
    );
    for (const { id, parts } of LIBRARIES) {
      for (const file of ["index.js", ...Object.values(parts ?? {})]) {
        expect(paths, id).toContain(`${id}/${file}`);
      }
    }
    expect(paths).toContain(`${LIBRARIES.find(({ name }) => name === "katex")?.id}/page.css`);
  });

  it("name nothing outside of their own folder", () => {
    for (const [id, files] of kit.files) {
      for (const [name, content] of files) {
        if (!name.endsWith(".js")) continue;
        const text = new TextDecoder().decode(content);
        const imports = [...text.matchAll(/(?:from|import)\s*"([^"]+)"/g)].map(([, to]) => to);
        for (const to of imports) expect(to, `${id}/${name}`).toMatch(/^\.\.?\//);
      }
    }
  });

  it("say what they were made from, also what a package has bundled, for its licenses", () => {
    const packages = new Set(
      kit.sources.map((file) => /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1]),
    );
    // The last three are in the files of d3 already.
    const parts = ["animejs", "d3-array", "katex", "lottie-web", "three"];
    for (const part of [...parts, "internmap", "delaunator", "robust-predicates"]) {
      expect(packages).toContain(part);
    }
    for (const file of kit.sources) expect(existsSync(file), file).toBe(true);
  });
});
