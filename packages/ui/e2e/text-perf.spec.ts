import type { Page } from "@playwright/test";
import { content, devPageOnly, expect, test } from "./support.ts";

/**
 * What texts cost the preview while it plays, at 1080p: ten captions and two titles, standing and
 * moving, and with all of their characters coming in one after another: faded, and blurred, which is
 * the dearest, or a word of each popping at any moment. And in 4K, a title of 22 characters with an outline and a shadow. The compositor
 * times itself laying them out and drawing them (`FrameTiming.textMs`). It is
 * the work of the processor, which hands the drawing to a graphics card where there is one; without
 * one, as on a server, the canvas draws in software and the numbers say little. With
 * `AQ_PERF_GPU=1`, on a computer with a graphics card, they have to be within 2 ms, and within a
 * frame while characters come in, as none of what is drawn then can be kept. The ones in 4K only
 * run there: in software a single picture can take longer than all there is time for.
 */

devPageOnly("window.aqExecute");
test.setTimeout(240_000);

const LIMIT_MS = 2;
const LIMIT_COMING_MS = 16;

const run = (page: Page, type: string, params: object) =>
  page.evaluate(
    (call) => {
      const { ok, error } = (
        window as unknown as { aqExecute(sent: unknown): { ok: boolean; error?: unknown } }
      ).aqExecute(call);
      if (!ok) throw new Error(JSON.stringify(error));
    },
    { type, params: { timeline: "main", ...params } },
  );

async function addText(page: Page, kind: "video" | "caption", index: number, more: object) {
  const track = `${kind}-${index}`;
  await run(page, "track.add", { id: track, kind });
  await run(page, "clip.add", {
    track,
    id: `text-${track}`,
    start: "0",
    duration: "10",
    source: { kind: "text", text: `第 ${index} 段，二十来个字的一句话用来量画一帧要多久` },
    ...more,
  });
}

/** Plays for a while, and gives how long the texts of each picture took. */
async function played(page: Page): Promise<readonly number[]> {
  const preview = content(page, "preview");
  await preview.locator("iframe").evaluate((element: HTMLIFrameElement) => {
    const times: number[] = [];
    Object.assign(window, { textTimes: times });
    addEventListener("message", ({ data }: MessageEvent) => {
      const said = data as { type?: string; frames?: { textMs?: number }[] };
      if (said?.type !== "frames") return;
      for (const { textMs } of said.frames ?? []) if (textMs !== undefined) times.push(textMs);
    });
    element.contentWindow?.postMessage({ type: "record", on: true }, "*");
  });
  await preview.getByRole("button", { name: "播放", exact: true }).click();
  // Without a graphics card, a picture can take longer than a second, and the first one much longer.
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { textTimes: number[] }).textTimes.length),
    )
    .toBeGreaterThan(0);
  await page.waitForTimeout(6000);
  await page.keyboard.press("Space");
  return page.evaluate(() => (window as unknown as { textTimes: number[] }).textTimes);
}

const quantile = (values: readonly number[], share: number) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length * share)] ?? Number.NaN;
const round = (value: number) => Math.round(value * 100) / 100;

/** What a preview at its full size says about the texts it drew. */
async function measure(page: Page, name: string, limit: number) {
  await page.waitForTimeout(3000);
  const times = await played(page);
  const found = {
    pictures: times.length,
    median: round(quantile(times, 0.5)),
    p90: round(quantile(times, 0.9)),
    most: round(Math.max(...times)),
  };
  console.log(`texts ${name}: ${JSON.stringify(found)} ms`);
  const isMeasured = Boolean(process.env["AQ_PERF_GPU"]);
  // Drawn in software, characters that come in can take a good part of a second.
  expect(times.length).toBeGreaterThan(isMeasured || limit === LIMIT_MS ? 10 : 0);
  if (isMeasured) expect(found.p90).toBeLessThanOrEqual(limit);
}

const BLUR = { type: "text-blur", duration: "10" };

/** A word every 0.3 seconds, which is how long one pops. */
const POPPING = Array.from(
  "一个接一个说出来的字用来量弹起来时每一帧要画多久呢这里还要再长一点",
  (text, index) => ({
    text,
    time: String(index * 0.3),
  }),
);

for (const [name, { moves = false, pops = false, enter }] of [
  ["standing", {}],
  ["moving", { moves: true }],
  ["with words that pop", { pops: true }],
  ["coming in", { enter: { type: "text-fade", duration: "10" } }],
  ["coming into focus", { enter: BLUR }],
] as readonly (readonly [string, { moves?: boolean; pops?: boolean; enter?: object }])[]) {
  test(`ten captions and two titles, ${name}`, async ({ page }) => {
    const across = {
      keys: [
        { time: "0", value: -200 },
        { time: "10", value: 200 },
      ],
    };
    const text = POPPING.map((word) => word.text).join("");
    const source = pops && { source: { kind: "text", text, words: POPPING } };
    const popping = pops && { "text.speaking.color": "#facc15", "text.speaking.pop": 0.1 };
    for (let index = 0; index < 10; index += 1) {
      const properties = {
        "text.size": 40,
        "transform.y": -index * 80,
        ...popping,
        ...(moves && { "transform.x": across }),
      };
      await addText(page, "caption", index, { properties, ...source, ...(enter && { enter }) });
    }
    for (let index = 0; index < 2; index += 1) {
      const properties = {
        "text.size": 120,
        "text.stroke.color": "#e0245e",
        "text.stroke.width": 8,
        "text.shadow.color": "#000000",
        ...popping,
        ...(moves && {
          "transform.scale": {
            keys: [
              { time: "0", value: 0.5 },
              { time: "10", value: 1 },
            ],
          },
        }),
      };
      await addText(page, "video", index, { properties, ...source, ...(enter && { enter }) });
    }
    await measure(page, name, enter || pops ? LIMIT_COMING_MS : LIMIT_MS);
  });
}

for (const type of ["text-fade", "text-pop", "text-blur"]) {
  test(`a title of 22 characters in 4K, ${type}`, async ({ page }) => {
    test.skip(!process.env["AQ_PERF_GPU"], "needs a graphics card: AQ_PERF_GPU=1");
    await page.evaluate(() => {
      const { aqExecute, aqState } = window as unknown as {
        aqExecute(sent: unknown): { ok: boolean; error?: unknown };
        aqState(): { manifest: { formats: object[] } };
      };
      const [format] = aqState().manifest.formats;
      const formats = [{ ...format, width: 3840, height: 2160 }];
      const { ok, error } = aqExecute({ type: "project.setFormats", params: { formats } });
      if (!ok) throw new Error(JSON.stringify(error));
    });
    await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
    await page.getByRole("radio", { name: /^全分辨率/ }).click();
    await addText(page, "video", 0, {
      source: { kind: "text", text: "一二三四五六七八九十甲\n乙丙丁戊己庚辛壬癸子丑" },
      properties: {
        "text.size": 140,
        "text.stroke.color": "#e0245e",
        "text.stroke.width": 10,
        "text.shadow.color": "#00000080",
        "text.shadow.y": 10,
        "text.shadow.blur": 18,
      },
      enter: { ...BLUR, type },
    });
    const canvas = content(page, "preview").locator("iframe").contentFrame().locator("canvas");
    await expect
      .poll(() => canvas.evaluate((element) => (element as HTMLCanvasElement).width))
      .toBe(3840);
    await measure(page, `in 4K, ${type}`, LIMIT_COMING_MS);
  });
}
