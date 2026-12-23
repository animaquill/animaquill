import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { OpenScene } from "../../scene/e2e/harness/messages.ts";
import { CRAFT_PAGES } from "../../tools/src/guide/craft.ts";
import { openKit, pageAsText, problemsOf, SHAPES } from "./support.ts";

/** Every scene that the manual shows, as AI copies it: it has to be right as it stands there. */

interface Shown {
  readonly name: string;
  readonly html: string;
  readonly params: NonNullable<OpenScene["params"]>;
}

interface Operation {
  readonly op: string;
  readonly id: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly manifest?: { readonly params?: Shown["params"] };
}

const guide = readFileSync(new URL("../src/kit/GUIDE.md", import.meta.url), "utf8");
const inGuide = [...guide.matchAll(/```html\n([\s\S]*?)```/g)].map(([, html = ""], index) => ({
  name: `the guide of the kit, ${index + 1}`,
  html,
  params: [
    { id: "title", type: "text", default: "为什么天空是蓝色的？" },
    { id: "sub", type: "text", default: "一分钟看懂瑞利散射" },
  ] as const,
}));

const inPages = CRAFT_PAGES.flatMap(({ topic, text }) =>
  text
    .split("\n")
    .filter((line) => line.startsWith('[{"op":'))
    .flatMap((line) => JSON.parse(line) as Operation[])
    .flatMap(({ id, files, manifest }): Shown[] => {
      const html = files?.["index.html"];
      return html ? [{ name: `${topic}, ${id}`, html, params: manifest?.params ?? [] }] : [];
    }),
);

const SHOWN: readonly Shown[] = [...inGuide, ...inPages];

test("the manual has scenes to look at", () => {
  expect(inGuide).toHaveLength(2);
  expect(inPages.length).toBeGreaterThanOrEqual(4);
});

for (const { name, html, params } of SHOWN) {
  test(`${name}: works as it stands, wide, square and upright`, async ({ page }) => {
    for (const [shape, view] of Object.entries(SHAPES)) {
      const scene = await openKit(page, html, { params, view, duration: 5 });
      const looks = new Set<string>();
      for (const at of [0, 12, 40, 100, 146]) {
        await scene.seek(at);
        looks.add(await scene.read(pageAsText));
      }
      expect(looks.size, `${shape}: it moves in, holds and goes out`).toBeGreaterThanOrEqual(4);
      await scene.seek(100);
      const wrong = await scene.read(() => {
        const found: string[] = [];
        const boxes: { readonly words: string; readonly box: DOMRect }[] = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const words = node.textContent?.trim() ?? "";
          if (words === "" || node.parentElement?.closest("script, style")) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          const box = range.getBoundingClientRect();
          if (box.width === 0) continue;
          const { left, top, right, bottom } = box;
          if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) {
            found.push(`"${words}" is out of the picture`);
          }
          // Lines of type are higher than their letters, so a few pixels of both may meet.
          const over = boxes.find(
            ({ box: other }) =>
              Math.min(right, other.right) - Math.max(left, other.left) > 4 &&
              Math.min(bottom, other.bottom) - Math.max(top, other.top) >
                Math.min(box.height, other.height) * 0.35,
          );
          if (over) found.push(`"${words}" is over "${over.words}"`);
          boxes.push({ words, box });
        }
        const stage = document.querySelector(".k-stage");
        if (stage && stage.scrollHeight > stage.clientHeight + 1) found.push("too full");
        return found;
      });
      expect(wrong, shape).toEqual([]);
      expect(await problemsOf(scene), shape).toEqual([]);
    }
  });
}
