import { readFileSync } from "node:fs";
import type { OpenScene } from "../../scene/e2e/harness/messages.ts";
import { CRAFT_PAGES } from "../../tools/src/guide/craft.ts";
import { HOWTO_PAGES } from "../../tools/src/guide/pages.ts";

/** Every scene that the manual shows, as AI copies it. */

export interface Shown {
  readonly name: string;
  readonly html: string;
  readonly params: NonNullable<OpenScene["params"]>;
}

export interface Operation {
  readonly op: string;
  readonly id: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly manifest?: { readonly params?: Shown["params"] };
}

const guide = readFileSync(new URL("../src/kit/GUIDE.md", import.meta.url), "utf8");

/** A few lines of a scene, in the place they are for. */
const inScene = (lines: string) =>
  lines.startsWith("<!doctype")
    ? lines
    : `<!doctype html><html data-theme="ink"><head></head><body><div class="k-stage" data-out="fade">${lines}</div><script type="module">import "aq/kit";</script></body></html>`;

export const IN_GUIDE: readonly Shown[] = [...guide.matchAll(/```html\n([\s\S]*?)```/g)].map(
  ([, html = ""], index) => ({
    name: `the guide of the kit, ${index + 1}`,
    html: inScene(html),
    params: [
      { id: "title", type: "text", default: "为什么天空是蓝色的？" },
      { id: "sub", type: "text", default: "一分钟看懂瑞利散射" },
    ],
  }),
);

const operationsIn = (text: string) =>
  text
    .split("\n")
    .filter((line) => line.startsWith('[{"op":'))
    .flatMap((line) => JSON.parse(line) as Operation[]);

export const IN_PAGES: readonly Shown[] = CRAFT_PAGES.flatMap(({ topic, text }) =>
  operationsIn(text).flatMap(({ id, files, manifest }): Shown[] => {
    const html = files?.["index.html"];
    return html ? [{ name: `${topic}, ${id}`, html, params: manifest?.params ?? [] }] : [];
  }),
);

/** The one of howto/scene-code, which shows how the files of a scene go together, without the kit. */
export const HEADLINE = HOWTO_PAGES.flatMap(({ text }) => operationsIn(text)).find(
  ({ id }) => id === "headline",
);
