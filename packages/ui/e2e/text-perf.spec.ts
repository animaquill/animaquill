import type { Page } from "@playwright/test";
import { content, devPageOnly, expect, test } from "./support.ts";

/**
 * What texts cost the preview while it plays, at 1080p: ten captions and two titles, standing and
 * moving. The compositor times itself laying them out and drawing them (`FrameTiming.textMs`). It is
 * the work of the processor, which hands the drawing to a graphics card where there is one; without
 * one, as on a server, the canvas draws in software and the numbers say little. With
 * `AQ_PERF_GPU=1`, on a computer with a graphics card, they have to be within 2 ms.
 */

devPageOnly("window.aqExecute");
test.setTimeout(240_000);

const LIMIT_MS = 2;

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

async function addText(page: Page, kind: "video" | "caption", index: number, properties: object) {
  const track = `${kind}-${index}`;
  await run(page, "track.add", { id: track, kind });
  await run(page, "clip.add", {
    track,
    id: `text-${track}`,
    start: "0",
    duration: "10",
    source: { kind: "text", text: `第 ${index} 段，二十来个字的一句话用来量画一帧要多久` },
    properties,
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
  await page.waitForTimeout(6000);
  await page.keyboard.press("Space");
  return page.evaluate(() => (window as unknown as { textTimes: number[] }).textTimes);
}

const quantile = (values: readonly number[], share: number) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length * share)] ?? Number.NaN;
const round = (value: number) => Math.round(value * 100) / 100;

for (const [name, moves] of [
  ["standing", false],
  ["moving", true],
] as const) {
  test(`ten captions and two titles, ${name}`, async ({ page }) => {
    const across = {
      keys: [
        { time: "0", value: -200 },
        { time: "10", value: 200 },
      ],
    };
    for (let index = 0; index < 10; index += 1) {
      await addText(page, "caption", index, {
        "text.size": 40,
        "transform.y": -index * 80,
        ...(moves && { "transform.x": across }),
      });
    }
    for (let index = 0; index < 2; index += 1) {
      await addText(page, "video", index, {
        "text.size": 120,
        "text.stroke.color": "#e0245e",
        "text.stroke.width": 8,
        "text.shadow.color": "#000000",
        ...(moves && {
          "transform.scale": {
            keys: [
              { time: "0", value: 0.5 },
              { time: "10", value: 1 },
            ],
          },
        }),
      });
    }
    await page.waitForTimeout(3000);
    const times = await played(page);
    const found = {
      pictures: times.length,
      median: round(quantile(times, 0.5)),
      p90: round(quantile(times, 0.9)),
      most: round(Math.max(...times)),
    };
    console.log(`texts ${name}: ${JSON.stringify(found)} ms`);
    expect(times.length).toBeGreaterThan(10);
    if (process.env["AQ_PERF_GPU"]) expect(found.p90).toBeLessThanOrEqual(LIMIT_MS);
  });
}
