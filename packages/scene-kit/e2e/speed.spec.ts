import { expect, test, type Page } from "@playwright/test";
import { openKit } from "./support.ts";

/** What leaves has its end in sight. */
const CLIP = { duration: 3 };

/**
 * What a frame takes in scripts, all of them together, in milliseconds. The profiler of the browser
 * says so: the clocks of a scene stand still while its code runs. `getAnimations` counts for itself:
 * the runtime asks for the animations of the page, which is when the browser works out the styles of
 * the frame, as it would have to anyway.
 */
async function costOf(tab: Page, html: string) {
  const scene = await openKit(tab, html, CLIP);
  // The first ones include everything that only happens once.
  for (let at = 0; at < 10; at += 1) await scene.seek(at);
  const session = await tab.context().newCDPSession(await scene.frame());
  await session.send("Profiler.enable");
  await session.send("Profiler.setSamplingInterval", { interval: 500 });
  await session.send("Profiler.start");
  const frames = 60;
  for (let at = 10; at < 10 + frames; at += 1) await scene.seek(at);
  const { profile } = await session.send("Profiler.stop");
  const idle = new Set(
    profile.nodes
      .filter(({ callFrame }) =>
        /^(\((idle|program|root)\)|getAnimations)$/.test(callFrame.functionName),
      )
      .map(({ id }) => id),
  );
  const { samples = [], timeDeltas = [] } = profile;
  let spent = 0;
  for (const [index, id] of samples.entries()) {
    // How long it was from this sample to the next.
    if (!idle.has(id)) spent += timeDeltas[index + 1] ?? 0;
  }
  return spent / 1000 / frames;
}

// What Playwright records for its traces takes several times as long as the scene itself.
test.use({ trace: "off" });

const LETTERS = "天空为什么是蓝色的因为光会散射".repeat(67).slice(0, 1000);
const text = (step: number, duration: number) =>
  `<!doctype html><body><p id="p">${LETTERS}</p><script type="module">
    import { splitText, timeline, stagger } from "aq/kit";
    const { chars } = splitText("#p");
    timeline().add(chars, { y: [40, 0], opacity: [0, 1], duration: ${duration}, delay: stagger(${step}) }, 0);
  </script></body>`;
const DOTS = `<!doctype html><body><canvas class="k-fill"></canvas><script type="module">
    import { particles } from "aq/kit";
    particles("canvas", { count: 500 });
  </script></body>`;

/** How often the browser works out the styles of the page for one frame. */
async function stylesOf(tab: Page, html: string) {
  const scene = await openKit(tab, html, CLIP);
  const session = await tab.context().newCDPSession(await scene.frame());
  await session.send("Performance.enable");
  const read = async () => {
    const { metrics } = await session.send("Performance.getMetrics");
    return metrics.find(({ name }) => name === "RecalcStyleCount")?.value ?? 0;
  };
  for (let at = 0; at < 10; at += 1) await scene.seek(at);
  const before = await read();
  for (let at = 10; at < 30; at += 1) await scene.seek(at);
  return ((await read()) - before) / 20;
}

/** Something on that many characters. */
const moving = (count: number, script: string) =>
  `<!doctype html><body><p id="p">${LETTERS.slice(0, count)}</p><script type="module">
    import { leave, splitText, sway } from "aq/kit";
    const { chars } = splitText("#p");
    ${script}
  </script></body>`;
const LEAVE = `leave(chars, { before: 2.9, stagger: 0.001 });`;
const SWAY = `sway(chars, { x: 4, y: 6, rotate: 5 });`;

test("what leaves or sways has the styles worked out once, however many there are", async ({
  page,
}) => {
  for (const [name, script] of Object.entries({ leave: LEAVE, sway: SWAY })) {
    const styles = await stylesOf(page, moving(300, script));
    // Most of it is the browser working out those styles, which this counts as well. How long that
    // takes says more about the machine, so what is held to is how often.
    const cost = await costOf(page, moving(60, script));
    console.log(
      `${name}: styles ${styles} times per frame, ${cost.toFixed(2)} ms for 60 characters`,
    );
    // One element after the other it was twice for each: 600.
    expect(styles, name).toBeLessThan(8);
  }
});

test("a thousand characters and five hundred particles take little time", async ({ page }) => {
  // One after the other for three seconds, each for the usual 0.8 s.
  const chars = await costOf(page, text(0.003, 0.8));
  // The worst there is: every one of them moves on every frame.
  const together = await costOf(page, text(0, 4));
  const dots = await costOf(page, DOTS);
  const said = Object.entries({ chars, together, dots }).map(
    ([name, ms]) => `${name} ${ms.toFixed(2)}`,
  );
  console.log(`ms of scripts per frame: ${said.join(", ")}`);
  // The aim is 4 for the first and the last. A busy machine measures more, and this is about the
  // order of magnitude.
  expect(chars).toBeLessThan(16);
  expect(dots).toBeLessThan(16);
});
