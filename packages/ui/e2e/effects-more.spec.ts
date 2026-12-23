import type { Download, Locator, Page } from "@playwright/test";
import { importClips } from "./project-files.ts";
import { canCapture } from "./scene-support.ts";
import { content, expect, findCompositor, showTab, test } from "./support.ts";

/**
 * The transitions and effects that came later, in the editor: on scenes and pictures of a project,
 * with a color table, held over the timeline before they go on, marked in their tabs, and where the
 * browser cannot draw them. What each looks like is in looks.spec.ts.
 */

test.use({ withProject: false });

const shot = (name: string) => ({ path: test.info().outputPath(name) });
const clips = (page: Page) =>
  content(page, "timeline")
    .getByRole("listbox", { name: "时间轴片段", exact: true })
    .getByRole("option");
const properties = (page: Page) => content(page, "properties");
type List = "effects" | "transitions";
/** Where people find them: a panel of their own, or what comes with the editor in the assets. */
interface Place {
  readonly panel: (page: Page, list: List) => Locator;
  readonly show: (page: Page, list: List) => Promise<void>;
}
const ownPanel: Place = { panel: content, show: showTab };
const inAssets: Place = {
  panel: (page) => content(page, "assets"),
  async show(page, list) {
    await showTab(page, "assets");
    const panel = content(page, "assets");
    await panel.getByRole("tab", { name: "内置" }).click();
    const kind = list === "effects" ? "效果" : "转场";
    await panel.getByRole("radio", { name: kind, exact: true }).check();
  },
};
const PLACES = [
  ["in panels of their own", ownPanel],
  ["in the assets", inAssets],
] as const;
const item = (page: Page, list: List, name: string, { panel } = ownPanel) =>
  panel(page, list).getByRole("option", { name, exact: true }).first();

async function compositorOf(page: Page) {
  const frame = await (
    await content(page, "preview").locator("iframe").elementHandle()
  )?.contentFrame();
  if (!frame) throw new Error("No compositor");
  return frame;
}

/** The colors of the preview at places of it, as shares of its width and height. */
async function colorsAt(page: Page, places: readonly (readonly [number, number])[]) {
  return (await compositorOf(page)).evaluate((given) => {
    const canvas = document.querySelector("canvas");
    // Not there yet, for whoever asks again.
    if (!canvas) return [];
    const context = canvas.getContext("2d");
    return given.map(([x, y]) => [
      ...(context?.getImageData(canvas.width * x, canvas.height * y, 1, 1).data ?? []),
    ]);
  }, places);
}

async function goTo(page: Page, time: string) {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "当前时间" }).fill(time);
  await page.keyboard.press("Enter");
}

async function bytesOf(download: Download): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on screen");
  return box;
}

/** Selects a clip on the timeline, whose canvas is what the pointer is on. */
async function choose(page: Page, index: number) {
  const box = await boxOf(clips(page).nth(index));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + 6);
  await expect(clips(page).nth(index)).toHaveAttribute("aria-selected", "true");
}

/** Holds something of a tab over a place, does `meanwhile`, and lets go there or gives up. */
async function hold(
  page: Page,
  what: Locator,
  to: { x: number; y: number },
  meanwhile: () => Promise<void>,
  drop: boolean,
) {
  await what.scrollIntoViewIfNeeded();
  const from = await boxOf(what);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2 + 10, { steps: 3 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.move(to.x + 1, to.y, { steps: 2 });
  await meanwhile();
  if (!drop) await page.keyboard.press("Escape");
  await page.mouse.up();
}

const SCENE = {
  "scenes/card/scene.json": JSON.stringify({ name: "卡片", entry: "index.html", runtime: 1 }),
  "scenes/card/index.html": `<!doctype html><style>
    body { margin: 0; background: linear-gradient(120deg, #17624f, #f7c948); }
    div { position: absolute; left: 30%; top: 30%; width: 40%; height: 40%; background: #d1495b; }
  </style><div></div>`,
};
const color = (value: string) => ({ kind: "color", color: value });

test("an exported frame is the preview, with a scene, mixed, cut and with many of them", async ({
  page,
}) => {
  test.skip(!canCapture, "needs a browser that can capture");
  const effects = [
    { id: "k", type: "crop" },
    { id: "t", type: "tones" },
    { id: "g", type: "grain" },
    { id: "r", type: "round" },
    { id: "s", type: "shadow" },
    { id: "a", type: "aberration" },
  ];
  await importClips(
    page,
    6,
    [
      {
        id: "a",
        name: "卡片",
        start: "0",
        duration: "3",
        source: { kind: "scene", scene: "card" },
        enter: { type: "pop", duration: "0.6", curve: [0.34, 1.56, 0.64, 1] },
        effects,
        properties: {
          "transform.scale": 0.7,
          "transform.rotation": 8,
          blend: "hardLight",
          "effect.k.left": 0.1,
          "effect.t.shadows": 0.6,
          "effect.g.amount": 0.4,
          "effect.r.radius": 90,
          "effect.s.opacity": {
            keys: [
              { time: "0", value: 0 },
              { time: "2", value: 1 },
            ],
          },
          "effect.a.amount": 14,
        },
      },
      { id: "b", name: "蓝", start: "3", duration: "3", source: color("#3070c0") },
    ],
    [],
    undefined,
    SCENE,
  );
  const frame = await compositorOf(page);
  // The scene is there once its red is.
  await goTo(page, "0:01/15");
  await expect
    .poll(async () => (await colorsAt(page, [[0.5, 0.5]]))[0]?.[0] ?? 0, { timeout: 30_000 })
    .toBeGreaterThan(120);
  for (const time of ["0:00/05", "0:01/15", "0:02/20"]) {
    await goTo(page, time);
    await page.waitForTimeout(500);
    const download = page.waitForEvent("download");
    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "导出当前画面（PNG）", exact: true })
      .click();
    const png = await bytesOf(await download);
    const apart = await frame.evaluate(async (base64) => {
      const canvas = document.querySelector("canvas") as HTMLCanvasElement;
      const { width, height } = canvas;
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const file = await createImageBitmap(new Blob([bytes]));
      const other = new OffscreenCanvas(width, height);
      const context = other.getContext("2d");
      context?.drawImage(file, 0, 0, width, height);
      const a = context?.getImageData(0, 0, width, height).data;
      const b = canvas.getContext("2d")?.getImageData(0, 0, width, height).data;
      if (!a || !b || file.width !== width) return 255;
      let sum = 0;
      for (let index = 0; index < a.length; index += 1)
        sum += Math.abs((a[index] ?? 0) - (b[index] ?? 0));
      return sum / a.length;
    }, png.toString("base64"));
    expect(apart, time).toBeLessThan(0.5);
  }
  await content(page, "preview").screenshot(shot("scene.png"));
});

test("a color table comes from a file, changes the picture, and is an asset of the project", async ({
  page,
}) => {
  await importClips(page, 3, [
    {
      id: "a",
      name: "红",
      start: "0",
      duration: "3",
      source: color("#ff0000"),
      effects: [{ id: "l", type: "lut" }],
    },
  ]);
  await choose(page, 0);
  await showTab(page, "properties");
  const chooser = page.waitForEvent("filechooser");
  await properties(page).getByRole("button", { name: /导入/ }).click();
  // Red and blue change places.
  const lines = ["LUT_3D_SIZE 2"];
  for (const b of [0, 1])
    for (const g of [0, 1]) for (const r of [0, 1]) lines.push(`${b} ${g} ${r}`);
  await (
    await chooser
  ).setFiles({
    name: "swap.cube",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(lines.join("\n")),
  });
  await expect
    .poll(async () => (await colorsAt(page, [[0.5, 0.5]]))[0]?.slice(0, 3))
    .toEqual([0, 0, 255]);
  await expect(properties(page).locator("option:checked", { hasText: "swap" })).toHaveCount(1);
  await properties(page).screenshot(shot("lut.png"));
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Control+z");
  await expect
    .poll(async () => (await colorsAt(page, [[0.5, 0.5]]))[0]?.slice(0, 3))
    .toEqual([255, 0, 0]);
});

/** Red and green one after the other, blue after a gap. */
const three = [
  { id: "a", name: "红", start: "0", duration: "3", source: color("#ff0000") },
  { id: "b", name: "绿", start: "3", duration: "3", source: color("#00ff00") },
  { id: "c", name: "蓝", start: "7", duration: "3", source: color("#0000ff") },
];

for (const [where, place] of PLACES) {
  test.describe(where, () => {
    test("held over a clip or a cut, one shows in the preview before it goes on", async ({
      page,
    }) => {
      await importClips(page, 10, three);
      const corner = [0.003, 0.005] as const;
      const red = [255, 0, 0, 255];
      await expect.poll(() => colorsAt(page, [corner])).toEqual([red]);

      await place.show(page, "effects");
      const first = await boxOf(clips(page).first());
      const onFirst = { x: first.x + first.width / 2, y: first.y + first.height / 2 + 6 };
      const round = item(page, "effects", "圆角", place);
      await hold(
        page,
        round,
        onFirst,
        async () => {
          await expect.poll(() => colorsAt(page, [corner])).toEqual([[0, 0, 0, 255]]);
          await content(page, "preview").screenshot(shot("held-effect.png"));
          await expect(clips(page).first()).not.toHaveAttribute("data-effects");
        },
        false,
      );
      // Given up: nothing went on, and the picture is what it was.
      await expect.poll(() => colorsAt(page, [corner])).toEqual([red]);
      await expect(clips(page).first()).not.toHaveAttribute("data-effects");
      await hold(page, round, onFirst, async () => {}, true);
      await expect(clips(page).first()).toHaveAttribute("data-effects", "1");
      await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
      await page.keyboard.press("Control+z");

      await place.show(page, "transitions");
      const onCut = { x: first.x + first.width - 2, y: onFirst.y };
      await hold(
        page,
        item(page, "transitions", "滑动叠入", place),
        onCut,
        async () => {
          // Halfway through, green covers the right side of what the playhead shows as red.
          await expect
            .poll(async () => (await colorsAt(page, [[0.95, 0.5]]))[0]?.[1] ?? 0)
            .toBeGreaterThan(150);
          await page.screenshot(shot("held-transition.png"));
        },
        false,
      );
      await expect.poll(() => colorsAt(page, [[0.95, 0.5]])).toEqual([red]);
    });

    test("their tabs show the clip people are at, and what they marked first", async ({ page }) => {
      await importClips(page, 10, three);
      for (const tab of ["transitions", "effects"] as const) {
        await place.show(page, tab);
        const panel = place.panel(page, tab);
        const name = tab === "effects" ? "暗角" : "叠化";
        const middleOf = () =>
          item(page, tab, name, place)
            .locator("canvas")
            .evaluate((element: HTMLCanvasElement) => {
              const { width, height } = element;
              const data = element.getContext("2d")?.getImageData(width / 2, height / 2, 1, 1).data;
              return [...(data ?? [])].slice(0, 3);
            });
        // Red, or on its way from red to green: none of it is the blue of the samples.
        await expect.poll(async () => (await middleOf())[2], { timeout: 20_000 }).toBeLessThan(12);
        await choose(page, 2);
        await expect
          .poll(async () => (await middleOf())[2], { timeout: 20_000 })
          .toBeGreaterThan(80);
        await choose(page, 0);
        await panel.screenshot(shot(`${tab}.png`));

        await item(page, tab, name, place).hover();
        await item(page, tab, name, place).getByRole("button", { name: "收藏" }).click();
        await expect(panel.getByRole("group").first()).toHaveAccessibleName("收藏");
        // It did nothing else: a click on the mark is not one on the resource.
        await expect(clips(page).first()).not.toHaveAttribute("data-effects");
        await page.reload();
        await place.show(page, tab);
        await expect(panel.getByRole("group").first()).toHaveAccessibleName("收藏");
        // The menu takes it away, which the keyboard gets to.
        await item(page, tab, name, place).focus();
        await page.keyboard.press("Shift+F10");
        await page.getByRole("menuitem", { name: "取消收藏" }).click();
        await expect(panel.getByRole("group").first()).not.toHaveAccessibleName("收藏");
      }
    });
  });
}

test("the color of a screen is picked from the picture", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { EyeDropper: unknown }).EyeDropper = class {
      open = async () => ({ sRGBHex: "#00ff00" });
    };
  });
  await page.reload();
  await importClips(page, 10, three);
  await choose(page, 1);
  await goTo(page, "0:04/00");
  await showTab(page, "effects");
  await item(page, "effects", "抠绿幕").click();
  await showTab(page, "properties");
  await properties(page).getByRole("button", { name: /吸管$/ }).first().click();
  // Its green is gone, and the background shows.
  await expect
    .poll(async () => (await colorsAt(page, [[0.5, 0.5]]))[0]?.slice(0, 3))
    .toEqual([0, 0, 0]);
});

test("where the browser has no WebGL 2, what needs it says so and is not offered", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = OffscreenCanvas.prototype.getContext;
    OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, ...given: unknown[]) {
      if (given[0] === "webgl2") return null;
      return (original as (...args: unknown[]) => unknown).apply(this, given);
    } as typeof original;
  });
  await page.reload();
  await importClips(page, 10, [
    { ...three[0], effects: [{ id: "g", type: "glow" }], properties: { "effect.g.amount": 1 } },
    ...three.slice(1),
  ]);
  await expect.poll(async () => (await findCompositor(page)) !== undefined).toBe(true);
  // The preview goes on without it.
  await expect.poll(() => colorsAt(page, [[0.5, 0.5]])).toEqual([[255, 0, 0, 255]]);
  await choose(page, 0);
  await showTab(page, "properties");
  await expect(
    properties(page).getByText("这个浏览器没有打开图形加速", { exact: false }),
  ).toBeVisible();
  await showTab(page, "effects");
  await expect(item(page, "effects", "发光")).toHaveAttribute("aria-disabled", "true");
  await expect(item(page, "effects", "圆角")).not.toHaveAttribute("aria-disabled");
  await showTab(page, "transitions");
  await expect(item(page, "transitions", "甩镜头")).toHaveAttribute("aria-disabled", "true");
  await content(page, "transitions").screenshot(shot("no-graphics.png"));
});
