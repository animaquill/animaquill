import type { Page } from "@playwright/test";
import { emulatedCard, loseGraphics } from "./graphics-support.ts";
import {
  canCapture,
  compositor,
  expect,
  importFolder,
  previewButton,
  projectFolder,
  sceneFrames,
  test,
} from "./scene-support.ts";
import { chooseFromMenu, type HearsFirst } from "./support.ts";

/**
 * What happens to a scene once its clip is over. The browser ends the process of a page as it goes,
 * and with it the pictures that are still on their way to the compositor, which then loses all that
 * it has on the graphics card.
 */

test.use({ launchOptions: emulatedCard });
test.skip(!canCapture, "Only scenes that get captured send pictures");

interface Seen {
  /** How often canvases of the page lost what they held. */
  lost: number;
  /** The frames that pictures of scenes were of, in the order they came. */
  readonly pictures: number[];
  /** The longest it stood still, in milliseconds: says how busy the machine was. */
  stood: number;
}

/** Notes in the compositor what comes from scenes, and when its canvas loses what is on it. */
const watchCompositors = (page: Page) =>
  page.context().addInitScript(() => {
    if (!location.pathname.endsWith("compositor.html")) return;
    const seen: Seen = { lost: 0, pictures: [], stood: 0 };
    let last = performance.now();
    setInterval(() => {
      seen.stood = Math.max(seen.stood, performance.now() - last);
      last = performance.now();
    }, 50);
    Object.assign(window, { seen });
    const { getContext } = HTMLCanvasElement.prototype;
    const known = new WeakSet<HTMLCanvasElement>();
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...all: unknown[]) {
      if (!known.has(this)) {
        known.add(this);
        this.addEventListener("contextlost", () => (seen.lost += 1));
      }
      return (getContext as (...rest: unknown[]) => unknown).apply(this, all);
    } as never;
    addEventListener("message", ({ source, data }) => {
      if (source !== parent && data?.type === "frame") seen.pictures.push(data.frame);
    });
  });

const seenIn = async (page: Page): Promise<Seen> =>
  (await compositor(page)).evaluate(() => (window as unknown as { seen: Seen }).seen);

/** Draws a lot on each frame, and counts how often it does. */
const BUSY = (color: string, curves = 12) => `<!doctype html><style>
  html, body { margin: 0; background: ${color}; } canvas { width: 100%; height: 100%; }
</style><canvas width="1920" height="1080"></canvas><script>
  window.drew = 0;
  const context = document.querySelector("canvas").getContext("2d");
  aq.frame((seconds) => {
    window.drew += 1;
    context.clearRect(0, 0, 1920, 1080);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 3;
    for (let index = 0; index < ${curves}; index += 1) {
      const at = index * 6 + seconds * 200;
      context.beginPath();
      context.moveTo(at % 1920, 0);
      context.bezierCurveTo(1920 - (at % 1920), 300, at % 1920, 700, (at * 3) % 1920, 1080);
      context.stroke();
    }
  });
</script>`;

const FPS = 30;
/**
 * As much as a graphics card that is none keeps up with. With seconds of work waiting in front of it,
 * no picture is there two seconds after it was sent, which no real one takes.
 */
const SMALL = { id: "small", name: "小屏", width: 640, height: 360, fps: String(FPS) };

test("closing one scene after the other takes nothing from the compositor", async ({ page }) => {
  test.setTimeout(90_000);
  await watchCompositors(page);
  await page.reload();
  const lengths = Array.from({ length: 12 }, (_, index) => (index % 2 === 0 ? 0.4 : 0.5));
  let start = 0;
  const clips = lengths.map((length, index) => {
    const clip = { scene: `s${index}`, start: start.toFixed(1), duration: String(length) };
    start += length;
    return clip;
  });
  const colors = ["#a00000", "#00a000", "#0000a0"];
  const scenes = Object.fromEntries(
    clips.map(({ scene }, index) => [scene, { "index.html": BUSY(colors[index % 3] as string) }]),
  );
  await importFolder(page, projectFolder(scenes, clips, SMALL));
  await expect.poll(async () => (await seenIn(page)).pictures.length).toBeGreaterThan(0);
  // Opening it all takes long anywhere.
  await (
    await compositor(page)
  ).evaluate(() => {
    (window as unknown as { seen: Seen }).seen.stood = 0;
  });
  await previewButton(page, "播放").click();
  // All of them opened, showed and went.
  await page.waitForTimeout(start * 1000);
  await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 30_000 }).toBe(0);
  const { lost, pictures, stood } = await seenIn(page);
  const late = pictures.filter((frame) => frame >= Math.ceil(0.5 * FPS)).length;
  const seen = `lost ${lost} times, ${pictures.length} pictures, ${late} of them past the end of their clip, stood still for ${Math.round(stood)} ms`;
  test.info().annotations.push({ type: "seen", description: seen });
  console.log(seen);
  expect(pictures.length).toBeGreaterThan(10);
  expect(lost).toBe(0);
});

test("a scene stops with its clip, and goes on where people go back to it", async ({ page }) => {
  test.setTimeout(90_000);
  await importFolder(
    page,
    projectFolder(
      { a: { "index.html": BUSY("#a00000", 5) } },
      [{ start: "0", duration: "2" }],
      SMALL,
    ),
  );
  await expect.poll(async () => (await sceneFrames(page)).length).toBe(1);
  const [frame] = await sceneFrames(page);
  const drew = () => frame?.evaluate(() => (window as unknown as { drew: number }).drew);
  await expect.poll(drew).toBeGreaterThan(0);
  const time = page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });
  await page.keyboard.press("Space");
  // It stays for three seconds after its clip, and all of this has to fit in there: looking only
  // once a second would take one of them, and on a slow computer so does a click.
  await expect
    .poll(() => time.innerText(), { intervals: [100], timeout: 20_000 })
    .toMatch(/0:0[2-9]\//u);
  // The picture it was at may still come.
  await page.waitForTimeout(400);
  const before = (await drew()) ?? 0;
  expect(before).toBeGreaterThan(2);
  await page.waitForTimeout(800);
  expect(await drew()).toBe(before);

  await page.keyboard.press("Space");
  await page.keyboard.press("Home");
  await expect.poll(drew).toBeGreaterThan(before);
  const back = (await drew()) ?? 0;
  await page.keyboard.press("Space");
  await expect.poll(drew).toBeGreaterThan(back + 2);
  // It never went: this is the page it was in all along.
  expect(await sceneFrames(page)).toEqual([frame]);
});

interface Away {
  /** What became of the preview there was, in order. */
  readonly steps: string[];
  /** Where it was in the window, and where the one after it is. */
  readonly before: readonly number[];
  readonly after: () => readonly number[] | undefined;
}

/** Notes from here on what becomes of the preview there is. */
const watchPreview = (page: Page) =>
  page.evaluate(() => {
    const find = () => document.querySelector<HTMLIFrameElement>('[data-compositor="preview"]');
    const boxOf = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    };
    const old = find() as HTMLIFrameElement;
    const { contentWindow } = old;
    const steps: string[] = [];
    const after = () => {
      const now = find();
      return now && now !== old ? boxOf(now) : undefined;
    };
    (window as HearsFirst).hears = ({ source, data }) => {
      if (source !== contentWindow || data?.type !== "left") return;
      // It stays as large as it was, so that nothing in it has to be laid out again.
      const [, , width, height] = boxOf(old);
      const { visibility } = getComputedStyle(old);
      steps.push(`left ${visibility} ${width}x${height}`);
    };
    Object.assign(window, { away: { steps, before: boxOf(old), after } });
    new MutationObserver((records) => {
      for (const { type, target, removedNodes } of records) {
        if (type === "attributes" && target === old) steps.push("leaving");
        else if ([...removedNodes].includes(old) && !old.isConnected) steps.push("gone");
      }
    }).observe(document, { subtree: true, childList: true, attributeFilter: ["data-leaving"] });
  });

const away = (page: Page) =>
  page.evaluate(() => {
    const { steps, before, after } = (window as unknown as { away: Away }).away;
    return { steps, before, after: after() };
  });

async function openBusy(page: Page): Promise<void> {
  const clips = [{ start: "0", duration: "20" }];
  await importFolder(
    page,
    projectFolder({ a: { "index.html": BUSY("#a00000", 5) } }, clips, SMALL),
  );
  await expect.poll(async () => (await sceneFrames(page)).length).toBe(1);
  await previewButton(page, "播放").click();
  await page.waitForTimeout(1000);
}

test("a preview that lost the graphics card leaves with its scenes, and the next one is where it was", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openBusy(page);
  await watchPreview(page);
  await loseGraphics(page);
  await expect.poll(async () => (await away(page)).steps, { timeout: 60_000 }).toContain("gone");
  const { steps, before, after } = await away(page);
  const [, , width, height] = before;
  expect(steps).toEqual(["leaving", `left hidden ${width}x${height}`, "gone"]);
  expect(after).toEqual(before);
  await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 30_000 }).toBe(1);
});

test("a preview leaves with its scenes when its project closes", async ({ page }) => {
  test.setTimeout(120_000);
  await openBusy(page);
  await watchPreview(page);
  await chooseFromMenu(page, "文件", "关闭项目");
  await expect.poll(async () => (await away(page)).steps, { timeout: 60_000 }).toContain("gone");
  const { steps, before } = await away(page);
  const [, , width, height] = before;
  expect(steps).toEqual(["leaving", `left hidden ${width}x${height}`, "gone"]);
});
