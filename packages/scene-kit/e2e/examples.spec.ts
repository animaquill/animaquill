import { expect, test } from "@playwright/test";
import { EXAMPLES, example, openKit, pageAsText, SHAPES, shuffled, TEMPLATES } from "./support.ts";

const FRAMES = [0, 4, 9, 15, 22, 30, 41, 55, 75, 100, 139];

for (const id of [...EXAMPLES, ...TEMPLATES]) {
  test(`${id}: any order of frames gives the same pictures`, async ({ page }) => {
    // Every style of every element in 44 frames: a long look on a busy machine.
    test.slow();
    const { html, params } = example(id);
    const scene = await openKit(page, html, { params });
    const frame = await scene.frame();
    const looks = new Map<number, string>();
    for (const at of FRAMES) {
      expect(await scene.seek(at)).toBe(true);
      looks.set(at, await frame.evaluate(pageAsText));
    }
    // It has to do something, or this would pass with nothing at all.
    expect(new Set(looks.values()).size).toBeGreaterThan(6);
    for (const order of [FRAMES.toReversed(), shuffled(FRAMES), shuffled(FRAMES.toReversed())]) {
      for (const at of order) {
        await scene.seek(at);
        expect(await frame.evaluate(pageAsText), `frame ${at}`).toBe(looks.get(at));
      }
    }
    // The same page still: none of that opened the scene again.
    expect(await scene.frame()).toBe(frame);
    const { problems, failures } = await scene.info();
    expect(problems).toEqual([]);
    expect(failures).toEqual([]);
  });

  for (const [shape, view] of Object.entries(SHAPES)) {
    test(`${id}: everything is in the picture, ${shape}`, async ({ page }) => {
      const { html, params } = example(id);
      const scene = await openKit(page, html, { params, view });
      await scene.seek(135);
      const out = await scene.read(() => {
        const stage = document.querySelector(".k-stage");
        const found: string[] = [];
        // Letters are a little higher than a line that is set tight, which is no line too many.
        const foot = (stage?.getBoundingClientRect().bottom ?? 0) + 1;
        const isUnder = (element: Element) => {
          const { display, fontSize } = getComputedStyle(element);
          if (display !== "inline" && element.getBoundingClientRect().bottom > foot) return true;
          const range = document.createRange();
          return [...element.childNodes].some((node) => {
            if (!(node instanceof Text)) return false;
            range.selectNodeContents(node);
            return range.getBoundingClientRect().bottom > foot + Number.parseFloat(fontSize) / 4;
          });
        };
        if (
          stage &&
          stage.scrollHeight > stage.clientHeight + 1 &&
          [...stage.querySelectorAll("*:not(svg *)")].some(isUnder)
        )
          found.push("the stage is too full");
        for (const element of document.querySelectorAll(".k-stage *:not(svg *)")) {
          const { left, right, top, bottom, width } = element.getBoundingClientRect();
          if (width === 0 || element.closest(".k-link")) continue;
          if (left < -1 || top < -1 || right > innerWidth + 1 || bottom > innerHeight + 1) {
            found.push(
              `${element.localName}.${element.className} ${left} ${top} ${right} ${bottom}`,
            );
          }
        }
        return found;
      });
      expect(out).toEqual([]);
    });
  }
}
