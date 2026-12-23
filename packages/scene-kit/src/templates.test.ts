import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { callsOf, guideWithCalls } from "../scripts/calls.ts";
import { MOST_BYTES, PICTURE_FILES, templateSources } from "../scripts/templates.ts";
import { THEMES } from "./themes.ts";
import { TEMPLATES, sceneOfTemplate, templateOf } from "./templates.ts";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

describe("what is made from other files", () => {
  it("is as those files are now", () => {
    // Run `pnpm --filter @animaquill/scene-kit templates`, or `guide`, when one of them changed.
    for (const [name, text] of Object.entries(templateSources())) {
      expect(read(`./templates/${name}`), name).toBe(text);
    }
    expect(guideWithCalls()).toBe(read("./kit/GUIDE.md"));
  });

  it("has the pictures that people choose a template by, small enough to load on the way", () => {
    // Run `pnpm --filter @animaquill/scene-kit pictures` for a template that is new or changed.
    const missing: string[] = [];
    for (const { id } of TEMPLATES) {
      for (const file of Object.values(PICTURE_FILES).flatMap(Object.values) as string[]) {
        const path = new URL(`../templates/${id}/${file}`, import.meta.url);
        if (!existsSync(path)) missing.push(`${id}/${file}`);
        else expect(statSync(path).size, `${id}/${file}`).toBeLessThanOrEqual(MOST_BYTES);
      }
    }
    expect(missing).toEqual([]);
  });

  it("shows the themes in the colours they have", () => {
    const css = read("./kit/kit.css");
    const ids = [...css.matchAll(/^ {2}:root\[data-theme="([\w-]+)"\] \{/gm)].map(([, id]) => id);
    expect(THEMES.map(({ id }) => id)).toEqual(ids);
    for (const { id, ...colors } of THEMES) {
      const own = css.slice(css.indexOf(`:root[data-theme="${id}"] {`));
      for (const [name, value] of Object.entries(colors)) {
        expect(new RegExp(`--${name}: (#\\w+);`).exec(own)?.[1], `${id} ${name}`).toBe(value);
      }
    }
  });

  it("has every call of the types in the guide", () => {
    const types = read("./kit/kit.d.ts");
    const names = [...types.matchAll(/export function (\w+)/g)].map(([, name]) => name);
    const calls = callsOf(types);
    expect(names.length).toBeGreaterThan(15);
    for (const name of names) expect(calls).toContain(`- \`${name}(`);
  });
});

describe("a scene from a template", () => {
  const hero = templateOf("title-hero");
  if (!hero) throw new Error("no template");

  it("has the values it is given as defaults, and the name of its words", async () => {
    const scene = await sceneOfTemplate(hero, { title: "黑洞\n是什么？", theme: "paper" });
    if (!scene.ok) throw new Error("not made");
    const defaults = Object.fromEntries(scene.manifest.params.map((one) => [one.id, one.default]));
    expect(defaults).toMatchObject({
      title: "黑洞\n是什么？",
      theme: "paper",
      eyebrow: "一分钟科普",
    });
    expect(scene.manifest.name).toBe("黑洞 是什么？");
    // Another look for it finds what it was made from.
    expect(scene.manifest.template).toBe("title-hero");
    expect(Object.keys(scene.files)).toEqual(hero.files);
    expect(hero.manifest.name).toBe("标题开场");
  });

  it("says what a param takes when a value does not fit", async () => {
    expect(await sceneOfTemplate(hero, { theme: "dark", tittle: "x", title: 3 })).toEqual({
      ok: false,
      issues: [
        { param: "theme", takes: '"ink", "paper", "mono", "mint", "candy", "blueprint"' },
        { param: "tittle", takes: expect.stringContaining("title, subtitle, eyebrow, theme") },
        { param: "title", takes: "text, as a string" },
      ],
    });
  });

  it("is told apart by its words, in English and Chinese", () => {
    for (const { id, about, name, duration, cover } of TEMPLATES) {
      expect(about, id).toMatch(/^[ -~’]+$/);
      expect(name, id).toMatch(/[一-鿿]/);
      expect(cover, id).toBeLessThan(duration);
    }
  });
});
