import { expect, test } from "@playwright/test";
import { HEADLINE, IN_GUIDE, IN_PAGES } from "./shown.ts";
import { openKit, pageAsText, problemsOf, SHAPES } from "./support.ts";

/** Every scene that the manual shows has to be right as it stands there. */

test("the manual has scenes to look at", () => {
  expect(IN_GUIDE).toHaveLength(3);
  expect(IN_PAGES.length).toBeGreaterThanOrEqual(4);
});

for (const { name, html, params } of [...IN_GUIDE, ...IN_PAGES]) {
  test(`${name}: works as it stands, wide, square and upright`, async ({ page }) => {
    for (const [shape, view] of Object.entries(SHAPES)) {
      const scene = await openKit(page, html, { params, view, duration: 5 });
      const looks = new Set<string>();
      for (const at of [0, 12, 40, 100, 146]) {
        await scene.seek(at);
        looks.add(await scene.read(pageAsText));
      }
      expect(looks.size, `${shape}: it moves in, holds and goes out`).toBeGreaterThanOrEqual(4);
      // Once everything is there, and right before it goes.
      for (const at of [90, 100, 130]) {
        await scene.seek(at);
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
        expect(wrong, `${shape}, frame ${at}`).toEqual([]);
      }
      expect(await problemsOf(scene), shape).toEqual([]);
    }
  });
}

test("howto/scene-code: the files of a scene work together as they stand there", async ({
  page,
}) => {
  const files = HEADLINE?.files ?? {};
  const scene = await openKit(page, files["index.html"] ?? "", {
    params: HEADLINE?.manifest?.params ?? [],
    values: { "param.text": "Chapter 2" },
    files: {
      "scenes/test/main.js": files["main.js"] ?? "",
      // The sample project has this one already.
      "code/animate.js": "export const ease = (t) => t * t * (3 - 2 * t);",
    },
  });
  const line = () =>
    scene.read(() => {
      const element = document.querySelector("#line")!;
      return `${element.textContent} ${getComputedStyle(element).opacity}`;
    });
  await scene.seek(45);
  expect(await line()).toBe("Chapter 2 1");
  await scene.seek(15);
  expect(await line()).toBe("Chapter 2 0.5");
  expect(await problemsOf(scene)).toEqual([]);
});
