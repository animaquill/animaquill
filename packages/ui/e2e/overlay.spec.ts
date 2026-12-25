import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import {
  BLACK,
  compositor,
  expectColor,
  field,
  goTo,
  keyButton,
  panel,
  placeImage,
  png,
  typeInto,
} from "./property-helpers.ts";
import {
  canCapture,
  clickFirstClip,
  importFolder,
  needsPlainStage,
  openForScenes,
  projectFolder,
  sceneFrames,
} from "./scene-support.ts";
import { content, expect, test, showTab } from "./support.ts";

/**
 * The handles on the picture. They are drawn on a canvas over the compositor, which also lists
 * them where they are drawn, for whoever reads the page, and for these tests to find them.
 */

interface Place {
  readonly x: number;
  readonly y: number;
}

const list = (page: Page) =>
  content(page, "preview").getByRole("list", { name: "画面上的手柄", exact: true });
const handle = (page: Page, name: string | RegExp) =>
  list(page).getByRole("listitem", { name, exact: typeof name === "string" });

async function middleOf(locator: Locator): Promise<Place> {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on the page");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Drags from a place on the page to others in turn, in steps, as a hand would. */
async function dragAlong(page: Page, from: Place, ...to: Place[]) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const place of to) await page.mouse.move(place.x, place.y, { steps: 6 });
}

async function drag(page: Page, from: Place, ...to: Place[]) {
  await dragAlong(page, from, ...to);
  await page.mouse.up();
}

/** How many world units a pixel of the page is, by the box of the selected clip. */
async function unitsPerPixel(page: Page, worldWidth: number): Promise<number> {
  const box = await handle(page, "片段框").boundingBox();
  if (!box) throw new Error("no box");
  return worldWidth / box.width;
}

/** Where places of a picture of 1920 by 1080 are on the page, and how many units a pixel there is. */
async function onPicture(page: Page) {
  const box = await content(page, "preview").getByLabel("预览画面上的手柄").first().boundingBox();
  if (!box) throw new Error("no picture");
  // It is as wide as it fits, in the middle.
  const per = Math.max(1920 / box.width, 1080 / box.height);
  const at = (x: number, y: number): Place => ({
    x: box.x + box.width / 2 + x / per,
    y: box.y + box.height / 2 + y / per,
  });
  return { at, per };
}

/** The clips that have an outline on the picture now, selected or pointed at. */
const outlined = (page: Page) => content(page, "preview").locator("[data-outlined]").first();

const valueOf = async (page: Page, name: string) =>
  Number((await field(page, name).inputValue()).replace(/[%°]$/u, ""));

/** Waits for a field to come close to a number. */
const expectNear = (page: Page, name: string, wanted: number, within = 1.5) =>
  expect
    .poll(async () => Math.abs((await valueOf(page, name)) - wanted), { message: name })
    .toBeLessThanOrEqual(within);

const RED = [255, 0, 0] as const;

test("shows the box of the selected clip with its handles", async ({ page }) => {
  await placeImage(page);
  await expect(handle(page, "片段框")).toBeAttached();
  for (const name of [
    "缩放（左上）",
    "缩放（上）",
    "缩放（右上）",
    "缩放（右）",
    "缩放（右下）",
    "缩放（下）",
    "缩放（左下）",
    "缩放（左）",
    "旋转",
    "锚点",
  ]) {
    await expect(handle(page, name)).toBeAttached();
  }
  await content(page, "preview").screenshot({ path: test.info().outputPath("box.png") });
});

test("a click selects the clip under it, and one on nothing selects nothing", async ({ page }) => {
  await placeImage(page);
  const box = await handle(page, "片段框").boundingBox();
  if (!box) throw new Error("no box");
  // The picture is contained in the middle: left of it there is nothing.
  await page.mouse.click(box.x - 20, box.y + box.height / 2);
  await expect(handle(page, "片段框")).toHaveCount(0);
  await expect(panel(page)).toContainText("选中时间轴上的片段");
  await page.mouse.click(box.x + 30, box.y + 30);
  await expect(handle(page, "片段框")).toBeAttached();
  await expect(field(page, "位置 X")).toHaveValue("0");
});

test("dragging the picture moves its clip, as one step to undo", async ({ page }) => {
  await placeImage(page);
  const per = await unitsPerPixel(page, 1080);
  const anchor = await middleOf(handle(page, "锚点"));
  const from = { x: anchor.x + 60, y: anchor.y + 40 };
  await dragAlong(page, from, { x: from.x + 100, y: from.y + 50 });
  // On the way the picture moves along, and so do the numbers of it.
  await expectColor(page, 420 + 100 * per - 10, 540, BLACK, 4);
  await expectNear(page, "位置 X", 100 * per);
  await page.mouse.up();
  await expectNear(page, "位置 X", 100 * per);
  await expectNear(page, "位置 Y", 50 * per);
  await expectColor(page, 420 + 100 * per + 10, 540, [...RED], 4);

  await page.keyboard.press("Control+z");
  await expect(field(page, "位置 X")).toHaveValue("0");
  await expect(field(page, "位置 Y")).toHaveValue("0");
  await expectColor(page, 430, 540, [...RED], 4);
  await page.keyboard.press("Control+Shift+z");
  await expectNear(page, "位置 X", 100 * per);
});

test("dragging the middle of the picture moves it, and working with the anchor takes that", async ({
  page,
}) => {
  await placeImage(page);
  const per = await unitsPerPixel(page, 1080);
  const middle = await middleOf(handle(page, "锚点"));
  await drag(page, middle, { x: middle.x + 60, y: middle.y + 30 });
  await expectNear(page, "位置 X", 60 * per);
  await expect(field(page, "锚点 X")).toHaveValue("50%");
  // With the keyboard in the row of the anchor, the same drag takes the anchor.
  await field(page, "锚点 X").click();
  const anchor = await middleOf(handle(page, "锚点"));
  await drag(page, anchor, { x: anchor.x + 30, y: anchor.y + 20 });
  await expect(field(page, "锚点 X")).not.toHaveValue("50%");
  // Out of that row again, whatever people did there, the picture moves.
  await typeInto(field(page, "锚点 X"), "50");
  await typeInto(field(page, "锚点 Y"), "50");
  await typeInto(field(page, "位置 X"), "0");
  await field(page, "锚点 X").click();
  await page.keyboard.press("Escape");
  const again = await middleOf(handle(page, "锚点"));
  await drag(page, again, { x: again.x + 60, y: again.y + 30 });
  await expectNear(page, "位置 X", 60 * per);
  await expect(field(page, "锚点 X")).toHaveValue("50%");
  // The same from the timeline, a while after typing in it.
  await typeInto(field(page, "锚点 X"), "40");
  await showTab(page, "timeline");
  await goTo(page, "0:01/00");
  const later = await middleOf(handle(page, "锚点"));
  const before = await valueOf(page, "位置 X");
  await drag(page, later, { x: later.x + 60, y: later.y + 30 });
  await expectNear(page, "位置 X", before + 60 * per);
  await expect(field(page, "锚点 X")).toHaveValue("40%");
});

test("Shift keeps a move to one direction, and Escape takes a drag back", async ({ page }) => {
  await placeImage(page);
  const anchor = await middleOf(handle(page, "锚点"));
  const from = { x: anchor.x + 60, y: anchor.y + 40 };
  await page.keyboard.down("Shift");
  await drag(page, from, { x: from.x + 120, y: from.y + 30 });
  await page.keyboard.up("Shift");
  await expect.poll(() => valueOf(page, "位置 X")).toBeGreaterThan(100);
  await expect(field(page, "位置 Y")).toHaveValue("0");

  await dragAlong(page, from, { x: from.x - 80, y: from.y - 200 });
  await expectColor(page, 1200, 900, BLACK, 4);
  await expect.poll(() => valueOf(page, "位置 Y")).toBeLessThan(-100);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expectColor(page, 1200, 900, [...RED], 4);
  await expect(field(page, "位置 Y")).toHaveValue("0");
  await page.keyboard.press("Control+z");
  await expect(field(page, "位置 X")).toHaveValue("0");
});

test("a scale handle scales around the anchor, and keeps the shape", async ({ page }) => {
  await placeImage(page);
  const anchor = await middleOf(handle(page, "锚点"));
  const side = await middleOf(handle(page, "缩放（右）"));
  const reach = side.x - anchor.x;
  await drag(page, side, { x: side.x - reach / 2, y: side.y + 15 });
  await expectNear(page, "缩放", 50, 1);
  // Half as large around the middle, which stays where it was.
  await expectColor(page, 960, 540, [...RED], 4);
  await expectColor(page, 960 - 300, 540, BLACK, 4);
  await expectColor(page, 960 - 250, 540, [...RED], 4);
  await expect(field(page, "位置 X")).toHaveValue("0");

  const corner = await middleOf(handle(page, "缩放（左上）"));
  await drag(page, corner, {
    x: corner.x - (anchor.x - corner.x),
    y: corner.y - (anchor.y - corner.y),
  });
  await expectNear(page, "缩放", 100, 1.5);
  await page.keyboard.press("Control+z");
  await expectNear(page, "缩放", 50, 1);
});

test("a picture that stretches gets wider by its side, out of its shape, as one step to undo", async ({
  page,
}) => {
  await placeImage(page, {
    name: "四比三.png",
    mimeType: "image/png",
    buffer: png(400, 300, () => [255, 0, 0]),
  });
  const fit = panel(page).getByRole("combobox", { name: "适应方式" });
  await expect(fit.getByRole("option")).toHaveText(["完整显示", "铺满", "拉伸铺满", "固定大小"]);
  await fit.selectOption("拉伸铺满");
  for (const side of ["上", "右", "下", "左"]) {
    await expect(handle(page, `拉伸（${side}）`)).toBeAttached();
    await expect(handle(page, `缩放（${side}）`)).toHaveCount(0);
  }
  await expect(handle(page, "缩放（右上）")).toBeAttached();
  // All of the picture, which it did not fill before.
  await expectColor(page, 10, 540, [...RED], 4);
  const per = await unitsPerPixel(page, 1920);
  // Its side is at the edge of the preview, and a hand grabs it from inside.
  const side = await middleOf(handle(page, "拉伸（右）"));
  await drag(page, { x: side.x - 3, y: side.y }, { x: side.x - 103, y: side.y + 20 });
  await expectNear(page, "大小 宽", 1920 - 100 * per, 2);
  await expect(field(page, "大小 高")).toHaveValue("1080");
  await expectNear(page, "缩放", 100, 0.01);
  // The left side stays where it was, the right one came in.
  await expectColor(page, 10, 540, [...RED], 4);
  await expectColor(page, 1920 - 100 * per + 10, 540, BLACK, 4);
  await expectColor(page, 1920 - 100 * per - 10, 540, [...RED], 4);
  await page.keyboard.press("Control+z");
  await expect(field(page, "大小 宽")).toHaveValue("自动");
  await expect(field(page, "大小 高")).toHaveValue("自动");
  await expectColor(page, 1910, 540, [...RED], 4);
});

test("the rotate handle turns around the anchor, in steps of 15 degrees with Shift", async ({
  page,
}) => {
  await placeImage(page);
  await typeInto(field(page, "缩放"), "50");
  const anchor = await middleOf(handle(page, "锚点"));
  const knob = await middleOf(handle(page, "旋转"));
  const reach = anchor.y - knob.y;
  expect(reach).toBeGreaterThan(50);
  // A quarter turn clockwise, around the anchor.
  await drag(
    page,
    knob,
    { x: anchor.x + reach * Math.SQRT1_2, y: anchor.y - reach * Math.SQRT1_2 },
    { x: anchor.x + reach, y: anchor.y },
  );
  await expectNear(page, "旋转", 90, 1);

  const turned = await middleOf(handle(page, "旋转"));
  await page.keyboard.down("Shift");
  await drag(page, turned, {
    x: anchor.x + reach * Math.cos(Math.PI / 5),
    y: anchor.y + reach * Math.sin(Math.PI / 5),
  });
  await page.keyboard.up("Shift");
  await expect.poll(() => valueOf(page, "旋转")).toBeGreaterThan(100);
  expect((await valueOf(page, "旋转")) % 15).toBe(0);
});

test("the anchor moves without the picture, and things turn around it then", async ({ page }) => {
  await placeImage(page);
  await typeInto(field(page, "缩放"), "50");
  await expectColor(page, 960 - 260, 540 - 260, [...RED], 4);
  // To the top left corner, where it stops.
  const corner = await middleOf(handle(page, "缩放（左上）"));
  // Alt takes the anchor, which lets the pointer through to the picture otherwise.
  await page.keyboard.down("Alt");
  await drag(page, await middleOf(handle(page, "锚点")), { x: corner.x + 3, y: corner.y + 2 });
  await page.keyboard.up("Alt");
  // The anchor is a share of the clip box, which is the stage for a picture without a size.
  await expect(field(page, "锚点 X")).toHaveValue("21.88%");
  await expect(field(page, "锚点 Y")).toHaveValue("0%");
  await expect(field(page, "位置 X")).toHaveValue("-270");
  await expect(field(page, "位置 Y")).toHaveValue("-270");
  // The picture did not move.
  for (const [x, y, color] of [
    [960 - 260, 540 - 260, RED],
    [960 + 260, 540 + 260, RED],
    [960 - 290, 540, BLACK],
    [960 + 290, 540, BLACK],
  ] as const) {
    await expectColor(page, x, y, [...color], 4);
  }
  // A quarter turn now goes around that corner.
  await typeInto(field(page, "旋转"), "90");
  await expectColor(page, 960 - 540, 540, [...RED], 4);
  await expectColor(page, 960, 540 + 100, BLACK, 4);
  // One step to undo the anchor, with what kept the picture still.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  await expect(field(page, "锚点 X")).toHaveValue("50%");
  await expect(field(page, "位置 X")).toHaveValue("0");
});

/** How red the middle row of the picture is, every few pixels, as the compositor drew it. */
async function middleRow(page: Page): Promise<readonly number[]> {
  const frame = await compositor(page);
  return frame.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const data = canvas?.getContext("2d")?.getImageData(0, 540, 1920, 1).data;
    return data ? Array.from({ length: 480 }, (_, index) => data[index * 16] ?? 0) : [];
  });
}

/** How many places differ by more than a little, which is where something moved. */
const moved = (a: readonly number[], b: readonly number[]) =>
  a.filter((value, index) => Math.abs(value - (b[index] ?? -999)) > 60).length;

test("the anchor with keys of its own moves without moving the picture on any frame", async ({
  page,
}) => {
  await placeImage(page);
  await typeInto(field(page, "缩放"), "50");
  await typeInto(field(page, "锚点 X"), "30");
  await keyButton(page, "锚点 X").click();
  await goTo(page, "0:02/00");
  await typeInto(field(page, "锚点 X"), "70");
  const frames = ["0:00/00", "0:00/15", "0:01/00", "0:01/20", "0:02/00", "0:03/00"];
  const before: (readonly number[])[] = [];
  for (const frame of frames) {
    await goTo(page, frame);
    await expect.poll(async () => (await middleRow(page)).length).toBe(480);
    // The picture has to have got there: it is still if it reads the same twice.
    let row = await middleRow(page);
    await expect.poll(async () => moved((row = await middleRow(page)), row)).toBe(0);
    before.push(row);
  }
  expect(moved(before[0] as number[], before[4] as number[])).toBeGreaterThan(10);
  await goTo(page, "0:01/00");
  const anchor = await middleOf(handle(page, "锚点"));
  await page.keyboard.down("Alt");
  await drag(page, anchor, { x: anchor.x - 40, y: anchor.y - 20 });
  await page.keyboard.up("Alt");
  await expect(field(page, "锚点 X")).not.toHaveValue("50%");
  for (const [index, frame] of frames.entries()) {
    await goTo(page, frame);
    await expect
      .poll(async () => moved(await middleRow(page), before[index] as number[]), { message: frame })
      .toBeLessThanOrEqual(2);
  }
});

test("keys on the position make a path, and dragging a key on it changes that key", async ({
  page,
}) => {
  await placeImage(page);
  await typeInto(field(page, "缩放"), "25");
  await typeInto(field(page, "位置 X"), "-500");
  await keyButton(page, "位置 X").click();
  await goTo(page, "0:02/00");
  await typeInto(field(page, "位置 X"), "500");
  await goTo(page, "0:01/00");
  await expect(handle(page, /^位置关键帧/)).toHaveCount(2);
  const first = await middleOf(handle(page, "位置关键帧 0"));
  const last = await middleOf(handle(page, "位置关键帧 2"));
  expect(last.x - first.x).toBeGreaterThan(100);
  expect(Math.abs(last.y - first.y)).toBeLessThan(1);
  await content(page, "preview").screenshot({ path: test.info().outputPath("path.png") });

  const per = await unitsPerPixel(page, 270);
  // Y has no keys, and gets them along the path: only this end of it goes down.
  await drag(page, last, { x: last.x - 100, y: last.y + 40 });
  await goTo(page, "0:02/00");
  await expectNear(page, "位置 X", 500 - 100 * per, 2);
  await expectNear(page, "位置 Y", 40 * per, 2);
  await goTo(page, "0:00/00");
  await expect(field(page, "位置 X")).toHaveValue("-500");
  await expect(field(page, "位置 Y")).toHaveValue("0");
  await page.keyboard.press("Control+z");
  await goTo(page, "0:02/00");
  await expect(field(page, "位置 X")).toHaveValue("500");
});

test.describe("code objects", () => {
  test.use({ withProject: false });
  needsPlainStage();

  /** A box that a code object moves, with a handle at its middle, and that says where it is. */
  const arm = `<!doctype html>
<style>body { margin: 0; background: #000 }</style>
<script>
  const arm = aq.object("arm", {
    name: "手臂",
    properties: {
      x: { type: "number", unit: "world", default: 0 },
      turn: { type: "angle", default: 0 },
    },
    bounds: (v) => [v.x - 50, -50, 100, 100],
    handles: (v) => [
      { kind: "move", id: "tip", at: [v.x, 0], bind: { x: "x" } },
      { kind: "move", id: "base", at: [v.x, 200], bind: { x: "x" } },
      { kind: "rotate", id: "spin", at: [v.x, 0], radius: 200, bind: "turn" },
      { kind: "move", id: "sneaky", at: [0, 300], bind: { x: "transform.x" } },
    ],
  });
  aq.frame((seconds) => {
    const { x, turn } = arm.at(seconds);
    document.body.dataset.x = String(x);
    document.body.dataset.turn = String(turn);
  });
</script>`;

  const said = (page: Page, key: string) =>
    sceneFrames(page)
      .at(-1)
      ?.evaluate((name) => document.body.dataset[name], key)
      .catch(() => undefined);

  test("a point handle of a code object changes what it binds, as one step to undo", async ({
    page,
  }) => {
    await openForScenes(page);
    await importFolder(page, projectFolder({ a: { "index.html": arm } }, [{}]));
    await clickFirstClip(page);
    await showTab(page, "properties");
    const tip = handle(page, "移动“手臂”（tip）");
    await expect(tip).toBeAttached();
    // What would reach outside of the object itself is left out.
    await expect(handle(page, "移动“手臂”（sneaky）")).toHaveCount(0);
    await expect(handle(page, "旋转“手臂”")).toBeAttached();
    await content(page, "preview").screenshot({ path: test.info().outputPath("object.png") });
    const per = await unitsPerPixel(page, 1920);
    const from = await middleOf(tip);
    await drag(page, from, { x: from.x + 80, y: from.y + 30 });
    await expect
      .poll(async () => Math.abs(Number(await said(page, "x")) - 80 * per))
      .toBeLessThanOrEqual(1.5);
    // The handle came along.
    await expect.poll(async () => (await middleOf(tip)).x - from.x).toBeGreaterThan(70);
    await expect(field(page, "位置 X")).toHaveValue("0");

    await page.keyboard.press("Control+z");
    await expect.poll(() => said(page, "x")).toBe("0");

    // From its menu, AI is asked about it and not about the whole clip; beside it, about the clip.
    await expect.poll(async () => Math.abs((await middleOf(tip)).x - from.x)).toBeLessThan(2);
    const block = page.getByTestId("ask-box").getByRole("listitem");
    await page.mouse.click(from.x + 12, from.y + 8, { button: "right" });
    await page.getByRole("menuitem", { name: /AI/ }).first().click();
    await expect(block).toHaveText([/手臂/]);
    await page.keyboard.press("Escape");
    await page.mouse.click(from.x + 150, from.y + 80, { button: "right" });
    await page.getByRole("menuitem", { name: /AI/ }).first().click();
    await expect(block).toHaveCount(1);
    await expect(block).not.toHaveText(/手臂/);
  });

  /** Ten people in two rows, each a color that moves with its object. */
  const people = `<!doctype html>
<style>
  body { margin: 0; background: #000 }
  i { position: absolute; left: 860px; top: 440px; width: 200px; height: 200px; background: #f00 }
</style>
<script>
  const people = Array.from({ length: 10 }, (_, index) => {
    const home = [(index % 5) * 340 - 680, index < 5 ? -220 : 220];
    const person = aq.object("p" + index, {
      name: "人物 " + index,
      properties: {
        x: { type: "number", unit: "world", default: home[0] },
        y: { type: "number", unit: "world", default: home[1] },
        size: { type: "number", default: 1 },
        turn: { type: "angle", default: 0 },
      },
      bounds: (v) => [v.x - 100, v.y - 100, 200, 200],
      handles: (v) => [{ kind: "move", id: "place", at: [v.x, v.y], bind: { x: "x", y: "y" } }],
    });
    const box = document.createElement("i");
    addEventListener("DOMContentLoaded", () => document.body.append(box));
    return { person, box };
  });
  aq.frame((seconds) => {
    for (const [index, { person, box }] of people.entries()) {
      const { x, y } = person.at(seconds);
      box.style.transform = "translate(" + x + "px, " + y + "px)";
      document.body.dataset["p" + index] = Math.round(x) + " " + Math.round(y);
    }
  });
</script>`;

  test("a press anywhere on something takes hold of it, also before the clip is selected", async ({
    page,
  }) => {
    await openForScenes(page);
    await importFolder(page, projectFolder({ a: { "index.html": people } }, [{}]));
    await showTab(page, "properties");
    await expect.poll(() => said(page, "p7")).toBe("0 220");
    const picture = content(page, "preview").getByLabel("预览画面上的手柄").first();
    const box = await picture.boundingBox();
    if (!box) throw new Error("no picture");
    // The picture is as wide as it fits, in the middle.
    const per = Math.max(1920 / box.width, 1080 / box.height);
    const at = (x: number, y: number) => ({
      x: box.x + box.width / 2 + x / per,
      y: box.y + box.height / 2 + y / per,
    });
    // Nothing is selected yet. On the edge of somebody, far from the handle in the middle.
    const from = at(70, 290);
    await page.mouse.move(from.x, from.y);
    await expect(picture).toHaveCSS("cursor", "default");
    await page.mouse.move(from.x + 1, from.y);
    await expect
      .poll(async () => {
        await page.mouse.move(from.x + 2, from.y);
        await page.mouse.move(from.x, from.y);
        return picture.evaluate((element) => (element as HTMLElement).style.cursor);
      })
      .toBe("move");
    await content(page, "preview").screenshot({ path: test.info().outputPath("named.png") });
    await drag(page, from, { x: from.x + 40, y: from.y - 30 });
    await expect(handle(page, "人物 7 的框")).toBeAttached();
    const place = async () => ((await said(page, "p7")) ?? "").split(" ").map(Number);
    await expect.poll(async () => Math.abs(((await place())[0] ?? 0) - 40 * per)).toBeLessThan(2);
    await expect
      .poll(async () => Math.abs(((await place())[1] ?? 0) - (220 - 30 * per)))
      .toBeLessThan(2);
    expect(await said(page, "p6")).toBe("-340 220");
    await content(page, "preview").screenshot({ path: test.info().outputPath("selected.png") });

    // A click brings its properties up, which are far down, and folded up they open.
    const group = panel(page).getByRole("region", { name: "人物 9", exact: true });
    const heading = group.getByRole("button", { name: "人物 9", exact: true });
    await expect(heading).not.toBeInViewport();
    const last = at(680, 280);
    await page.mouse.click(last.x, last.y);
    await expect(heading).toBeInViewport();
    await expect(group.getByRole("spinbutton").first()).toBeInViewport();
    await heading.click();
    await expect(heading).toHaveAttribute("aria-expanded", "false");
    await page.mouse.click(last.x, last.y);
    await expect(heading).toHaveAttribute("aria-expanded", "true");
    expect(await said(page, "p9")).toBe("680 220");

    // Between them the whole clip moves.
    const free = at(170, 0);
    const clip = await middleOf(handle(page, "片段框"));
    await drag(page, free, { x: free.x + 30, y: free.y });
    await expect
      .poll(async () => (await middleOf(handle(page, "片段框"))).x - clip.x)
      .toBeCloseTo(30, 0);
    expect(await said(page, "p9")).toBe("680 220");
  });

  test("somebody who was clicked goes with the keys, and Delete only takes back what changed", async ({
    page,
  }) => {
    await openForScenes(page);
    await importFolder(page, projectFolder({ a: { "index.html": people } }, [{}]));
    await showTab(page, "properties");
    await expect.poll(() => said(page, "p7")).toBe("0 220");
    const { at } = await onPicture(page);
    const he = handle(page, "人物 7 的框");
    const click = async () => {
      const place = at(70, 290);
      await page.mouse.click(place.x, place.y);
      await expect(he).toHaveAttribute("aria-current", "true");
    };
    /** Of all of the clip. The panel only has the rows that people can see. */
    const expectClipAt = async (x: string) => {
      await panel(page).getByRole("button", { name: "变换", exact: true }).scrollIntoViewIfNeeded();
      await expect(field(page, "位置 X")).toHaveValue(x);
    };
    await click();
    await content(page, "preview").screenshot({ path: test.info().outputPath("person.png") });
    await page.keyboard.press("Control+ArrowRight");
    await page.keyboard.press("Control+ArrowRight");
    await page.keyboard.press("Control+Shift+ArrowUp");
    await expect.poll(() => said(page, "p7")).toBe("2 210");
    await expectClipAt("0");
    // One step to undo, which leaves him selected.
    await expect(page.getByRole("contentinfo")).toContainText("改了“人物 7”的位置");
    await page.keyboard.press("Control+z");
    await expect.poll(() => said(page, "p7")).toBe("0 220");
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(() => said(page, "p7")).toBe("2 210");
    await expect(he).toHaveAttribute("aria-current", "true");

    // With Escape all of the clip is what the keys move again.
    await page.keyboard.press("Escape");
    await expect(he).not.toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Control+ArrowRight");
    await expectClipAt("1");
    expect(await said(page, "p7")).toBe("2 210");

    // Delete has him where his scene puts him. The clip stays, also with nothing left to take back.
    const clips = content(page, "timeline")
      .getByRole("listbox", { name: "时间轴片段", exact: true })
      .getByRole("option");
    await click();
    await page.keyboard.press("Delete");
    await expect.poll(() => said(page, "p7")).toBe("0 220");
    await page.keyboard.press("Delete");
    await expectClipAt("1");
    await expect(clips).toHaveCount(1);
    // So it does from the timeline, where the clip itself has to be clicked for that to delete it.
    await page.keyboard.press("Control+z");
    await expect.poll(() => said(page, "p7")).toBe("2 210");
    const time = content(page, "timeline").getByRole("group", { name: "时间轴" });
    await time.focus();
    await page.keyboard.press("Delete");
    await expect.poll(() => said(page, "p7")).toBe("0 220");
    await expect(clips).toHaveCount(1);
    // Escape goes one step back at a time there too: to all of the clip, then to nothing.
    await expect(he).toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Escape");
    await expect(he).not.toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Escape");
    await expect(handle(page, "片段框")).toHaveCount(0);
    await click();
    await clickFirstClip(page);
    await expect(he).not.toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Delete");
    await expect(clips).toHaveCount(0);
  });

  test("all of a clip is selected again where somebody in it does not show, and on the timeline", async ({
    page,
  }) => {
    const scenes = { a: { "index.html": people }, b: { "index.html": "<p>别的</p>" } };
    const clips = [{ duration: "3" }, { id: "next", scene: "b", start: "3" }];
    await openForScenes(page);
    await importFolder(page, projectFolder(scenes, clips));
    await showTab(page, "properties");
    await expect.poll(() => said(page, "p7")).toBe("0 220");
    const { at } = await onPicture(page);
    const he = handle(page, "人物 7 的框");
    const click = async () => {
      const place = at(70, 290);
      await page.mouse.click(place.x, place.y);
      await expect(he).toHaveAttribute("aria-current", "true");
    };
    const onTimeline = content(page, "timeline")
      .getByRole("listbox", { name: "时间轴片段", exact: true })
      .getByRole("option");
    const time = content(page, "timeline").getByRole("group", { name: "时间轴" });
    /** Delete takes all of the clip then, which one step brings back. */
    const expectWholeClip = async () => {
      await expect(onTimeline).toHaveCount(1);
      await page.keyboard.press("Control+z");
      await expect(onTimeline).toHaveCount(2);
      await expect.poll(() => said(page, "p7")).toBe("0 220");
    };
    const middleOfClip = () => middleOf(onTimeline.first());

    // With the playhead on another clip there is nobody to see, and he is back where he shows.
    await click();
    await goTo(page, "0:04/00");
    await expect(he).toHaveCount(0);
    await goTo(page, "0:01/00");
    await expect(he).toHaveAttribute("aria-current", "true");
    await goTo(page, "0:04/00");
    await time.focus();
    await page.keyboard.press("Delete");
    await goTo(page, "0:01/00");
    await expectWholeClip();

    // So it is once people take hold of the clip on the timeline, by a drag or for its menu.
    await click();
    const from = await middleOfClip();
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 12, from.y, { steps: 3 });
    await page.mouse.move(from.x, from.y, { steps: 3 });
    await page.mouse.up();
    await expect(he).not.toHaveAttribute("aria-current", "true");
    await page.keyboard.press("Delete");
    await expectWholeClip();
    await click();
    const on = await middleOfClip();
    await page.mouse.click(on.x, on.y, { button: "right" });
    await expect(he).not.toHaveAttribute("aria-current", "true");
    await page.getByRole("menuitem", { name: /^删除/u }).click();
    await expectWholeClip();

    // Shift takes the clip out of what is selected, also by the handle in the middle of him.
    await click();
    const his = await middleOf(handle(page, "移动“人物 7”"));
    await page.keyboard.down("Shift");
    await page.mouse.click(his.x, his.y);
    await page.keyboard.up("Shift");
    await expect(handle(page, "片段框")).toHaveCount(0);
  });

  test("several selected clips go together from any of them, and Shift takes one out again", async ({
    page,
  }) => {
    const colored = (color: string) => ({
      "index.html": `<!doctype html><style>body { margin: 0; background: ${color} }</style>`,
    });
    const small = (x: number) => ({ "transform.scale": 0.25, "transform.x": x });
    await openForScenes(page);
    await importFolder(
      page,
      projectFolder({ a: colored("#e33"), b: colored("#39f") }, [
        { id: "left", properties: small(-600) },
        { id: "right", scene: "b", above: true, properties: small(600) },
      ]),
    );
    await showTab(page, "properties");
    const { at, per } = await onPicture(page);
    const click = async (x: number, y: number) => {
      const place = at(x, y);
      await page.mouse.click(place.x, place.y);
    };
    const shiftClick = async (x: number, y: number) => {
      await page.keyboard.down("Shift");
      await click(x, y);
      await page.keyboard.up("Shift");
    };
    const expectSelected = (...ids: string[]) =>
      expect(outlined(page)).toHaveAttribute("data-outlined", ids.join(" "));
    // The pointer finds them once their scenes have drawn something.
    for (const [x, name] of [
      [600, "场景 b 的框"],
      [-600, "场景 a 的框"],
    ] as const) {
      const place = at(x, 0);
      await expect(async () => {
        await page.mouse.move(place.x + 2, place.y);
        await page.mouse.move(place.x, place.y);
        await expect(handle(page, name)).toBeAttached({ timeout: 1000 });
      }).toPass();
    }
    await click(-600, 0);
    await expectSelected("left");
    await shiftClick(600, 0);
    await expectSelected("left", "right");

    // From the second one, off its middle.
    const from = at(700, 60);
    await dragAlong(page, from, { x: from.x + 40, y: from.y + 20 });
    await content(page, "preview").screenshot({ path: test.info().outputPath("together.png") });
    await page.mouse.up();
    await expectSelected("left", "right");
    const [dx, dy] = [40 * per, 20 * per];
    await click(-600 + dx, dy);
    await expectSelected("left");
    await expectNear(page, "位置 X", -600 + dx);
    await expectNear(page, "位置 Y", dy);
    await click(600 + dx, dy);
    await expectSelected("right");
    await expectNear(page, "位置 X", 600 + dx);
    await expectNear(page, "位置 Y", dy);
    // One step for both.
    await page.keyboard.press("Control+z");
    await expect(field(page, "位置 X")).toHaveValue("600");
    await click(-600, 0);
    await expect(field(page, "位置 X")).toHaveValue("-600");
    await expect(field(page, "位置 Y")).toHaveValue("0");

    // With Shift the second one comes and goes, and a miss changes nothing.
    await shiftClick(600, 0);
    await expectSelected("left", "right");
    await shiftClick(0, 400);
    await expectSelected("left", "right");
    await shiftClick(600, 0);
    await expectSelected("left");
    await expect(handle(page, "缩放（右下）")).toBeAttached();
    await click(0, 400);
    await expectSelected();
  });

  test("a frame dragged over a background takes the small things on it, which move, scale and turn as one", async ({
    page,
  }) => {
    const colored = (color: string) => ({
      "index.html": `<!doctype html><style>body { margin: 0; background: ${color} }</style>`,
    });
    const small = (x: number) => ({ "transform.scale": 0.15, "transform.x": x });
    await openForScenes(page);
    const scenes = {
      back: colored("#234"),
      a: colored("#e33"),
      b: colored("#39f"),
      c: colored("#3b6"),
    };
    await importFolder(
      page,
      projectFolder(scenes, [
        { id: "back", scene: "back" },
        { id: "a", scene: "a", above: 1, properties: small(-500) },
        { id: "b", scene: "b", above: 2, properties: small(0) },
        { id: "c", scene: "c", above: 3, properties: small(500) },
      ]),
    );
    await showTab(page, "properties");
    const { at, per } = await onPicture(page);
    const expectSelected = (...ids: string[]) =>
      expect(outlined(page)).toHaveAttribute("data-outlined", ids.join(" "));
    const shot = (name: string) =>
      content(page, "preview").screenshot({ path: test.info().outputPath(`${name}.png`) });
    // The pointer finds them once their scenes have drawn something.
    for (const [x, name] of [
      [-500, "场景 a 的框"],
      [0, "场景 b 的框"],
      [500, "场景 c 的框"],
    ] as const) {
      const place = at(x, 0);
      await expect(async () => {
        await page.mouse.move(place.x + 2, place.y);
        await page.mouse.move(place.x, place.y);
        await expect(handle(page, name)).toBeAttached({ timeout: 1000 });
      }).toPass();
    }

    // From the background, which stays where it is and is not selected.
    await dragAlong(page, at(-800, -300), at(700, 200));
    await expect
      .poll(async () => (await outlined(page).getAttribute("data-outlined"))?.split(" ").toSorted())
      .toEqual(["a", "b", "c"]);
    await expect(handle(page, "总框")).toHaveCount(0);
    await shot("marquee");
    await page.mouse.up();
    await expectSelected("a", "b", "c");

    const frame = async () => {
      const box = await handle(page, "总框").boundingBox();
      if (!box) throw new Error("no frame");
      return [box.x + box.width / 2, box.y + box.height / 2, box.width, box.height] as const;
    };
    const expectFrame = async (wanted: readonly number[]) => {
      await expect
        .poll(async () => {
          const now = await frame();
          return Math.max(...now.map((value, index) => Math.abs(value - (wanted[index] ?? 0))));
        })
        .toBeLessThan(1.5);
    };
    const [x, y, width, height] = await frame();
    expect(Math.abs(width - (1000 + 288) / per)).toBeLessThan(1.5);
    const undo = async () => {
      await page.keyboard.press("Control+z");
      await expectFrame([x, y, width, height]);
    };

    // By one of them, off its middle: each of these is one step.
    const on = at(40, 20);
    await drag(page, on, { x: on.x + 40, y: on.y + 24 });
    await expectFrame([x + 40, y + 24, width, height]);
    await undo();
    const corner = await middleOf(handle(page, "一起缩放（右下）"));
    await dragAlong(page, corner, { x: (corner.x + x) / 2, y: (corner.y + y) / 2 });
    await shot("scaling");
    await page.mouse.up();
    await expectFrame([x, y, width / 2, height / 2]);
    await undo();
    const knob = await middleOf(handle(page, "一起旋转"));
    await dragAlong(page, knob, { x: x + 60, y: y - 60 });
    await shot("turning");
    await page.mouse.move(x + 80, y, { steps: 4 });
    await page.mouse.up();
    await expectFrame([x, y, height, width]);
    await expectSelected("a", "b", "c");
    await undo();

    // A click on the background selects it, and Escape is how to let go of that.
    const beside = at(-250, 300);
    await page.mouse.click(beside.x, beside.y);
    await expectSelected("back");
    await expect(field(page, "位置 X")).toHaveValue("0");
    // Now it moves.
    await drag(page, beside, { x: beside.x + 30, y: beside.y });
    await expectNear(page, "位置 X", 30 * per);
    // Back to where it fills the picture, without which it would light up, and move.
    await page.keyboard.press("Control+z");
    await expect(field(page, "位置 X")).toHaveValue("0");
    await page.keyboard.press("Escape");
    await expectSelected();
    // A frame that Escape takes back selects nothing.
    await dragAlong(page, at(-800, -300), at(700, 200));
    await page.keyboard.press("Escape");
    await expectSelected();
    await page.mouse.up();
    await expectSelected();
  });

  /** Somebody behind a phone, with a cake that it hides, and a balloon in front of a box. */
  const party = `<!doctype html>
<style>body { margin: 0; background: #000 }</style>
<script>
  // From the back to the front: where each has its middle, its size, whether it is round.
  const things = [
    ["person", "他", -400, 0, 500, 900, true],
    ["cake", "蛋糕", -400, 300, 100, 100, false],
    ["phone", "手机", -400, 200, 300, 500, false],
    ["cup", "杯子", -400, -300, 80, 80, true],
    ["box", "盒子", 400, 0, 600, 600, false],
    ["balloon", "气球", 600, 0, 400, 400, true],
  ];
  const all = things.map(([id, name, x, y, width, height, isRound], index) => {
    const thing = aq.object(id, {
      name,
      properties: { x: { type: "number", default: x }, y: { type: "number", default: y } },
      zIndex: index,
      bounds: (v) => {
        const place = [v.x - width / 2, v.y - height / 2, width, height];
        return isRound ? [...place, Math.min(width, height) / 2] : place;
      },
      handles: (v) => [{ kind: "move", id: "place", at: [v.x, v.y], bind: { x: "x", y: "y" } }],
    });
    const mark = document.createElement("i");
    mark.style.cssText = "position: absolute; left: 50%; top: 50%; width: " + width + "px; height: "
      + height + "px; margin: " + -height / 2 + "px " + -width / 2 + "px; background: hsl("
      + index * 60 + " 70% 50%); border-radius: " + (isRound ? 999 : 0) + "px";
    addEventListener("DOMContentLoaded", () => document.body.append(mark));
    return { id, thing, mark };
  });
  aq.frame((seconds) => {
    for (const { id, thing, mark } of all) {
      const { x, y } = thing.at(seconds);
      mark.style.transform = "translate(" + x + "px, " + y + "px)";
      document.body.dataset[id] = Math.round(x) + " " + Math.round(y);
    }
  });
</script>`;

  test("what is round leaves its corners to what is behind, and nothing hidden gets in the way", async ({
    page,
  }) => {
    await openForScenes(page);
    await importFolder(page, projectFolder({ a: { "index.html": party } }, [{}]));
    await showTab(page, "properties");
    await expect.poll(() => said(page, "phone")).toBe("-400 200");
    const picture = content(page, "preview").getByLabel("预览画面上的手柄").first();
    const box = await picture.boundingBox();
    if (!box) throw new Error("no picture");
    const per = Math.max(1920 / box.width, 1080 / box.height);
    const at = (x: number, y: number) => ({
      x: box.x + box.width / 2 + x / per,
      y: box.y + box.height / 2 + y / per,
    });
    const lit = handle(page, / 的框$/).last();
    const over = async (x: number, y: number, name: string) => {
      const place = at(x, y);
      await expect(async () => {
        await page.mouse.move(place.x + 1, place.y);
        await page.mouse.move(place.x, place.y);
        await expect(lit).toHaveAccessibleName(`${name} 的框`, { timeout: 1000 });
      }).toPass();
    };
    // All of what is square, out to its corners, and not what it hides.
    await over(-265, 435, "手机");
    await over(-400, 310, "手机");
    await over(-535, -30, "手机");
    // Something small in front, and who it is in front of in the corners it does not fill.
    await over(-400, -300, "杯子");
    await over(-366, -334, "他");
    await over(600, 0, "气球");
    await over(415, -185, "盒子");
    await content(page, "preview").screenshot({ path: test.info().outputPath("corner.png") });

    // The menu asks about the same, and a drag from there moves the same.
    const corner = at(-265, 435);
    await page.mouse.click(corner.x, corner.y, { button: "right" });
    await page.getByRole("menuitem", { name: /AI/ }).first().click();
    const block = page.getByTestId("ask-box").getByRole("listitem");
    await expect(block).toHaveText([/手机/]);
    await page.keyboard.press("Escape");
    await drag(page, corner, { x: corner.x - 40, y: corner.y });
    await expect(page.getByRole("contentinfo")).toContainText("改了“手机”的位置");
    await expect.poll(async () => (await said(page, "phone"))?.split(" ")[1]).toBe("200");
    expect(await said(page, "cake")).toBe("-400 300");
    const gap = at(415, -185);
    await drag(page, gap, { x: gap.x, y: gap.y + 30 });
    await expect(page.getByRole("contentinfo")).toContainText("改了“盒子”的位置");
    expect(await said(page, "balloon")).toBe("600 0");
  });

  /** The people, with a small scene and a title in front of them, the title over somebody. */
  function peopleBehind(
    small: Readonly<Record<string, unknown>> = {
      "transform.scale": 0.1,
      "transform.x": 780,
      "transform.y": -460,
    },
    pen = arm,
  ): string {
    const folder = projectFolder({ a: { "index.html": people }, pen: { "index.html": pen } }, [
      { id: "crowd" },
      { id: "pen", scene: "pen", above: true, properties: small },
    ]);
    const path = join(folder, "timelines/main/timeline.json");
    const timeline = JSON.parse(readFileSync(path, "utf8")) as { tracks: object[] };
    const title = {
      id: "title",
      name: "片名",
      start: "0",
      duration: "10",
      source: { kind: "text", text: "生日" },
      properties: { "text.size": 100, "text.place": "center", "transform.y": 220 },
    };
    timeline.tracks.push({ id: "words", kind: "video", clips: [title] });
    writeFileSync(path, JSON.stringify(timeline));
    return folder;
  }

  test("what the pointer is on lights up and is what moves, whatever is selected", async ({
    page,
  }) => {
    await openForScenes(page);
    await importFolder(page, peopleBehind());
    await showTab(page, "properties");
    const placeOf = async (person: string) => {
      for (const frame of sceneFrames(page)) {
        const place = await frame
          .evaluate((name) => document.body.dataset[name], person)
          .catch(() => undefined);
        if (place !== undefined) return place.split(" ").map(Number);
      }
      return undefined;
    };
    await expect.poll(() => placeOf("p7")).toEqual([0, 220]);
    const picture = content(page, "preview").getByLabel("预览画面上的手柄").first();
    const box = await picture.boundingBox();
    if (!box) throw new Error("no picture");
    const per = Math.max(1920 / box.width, 1080 / box.height);
    const at = (x: number, y: number) => ({
      x: box.x + box.width / 2 + x / per,
      y: box.y + box.height / 2 + y / per,
    });
    const over = async (place: Place, name: string) => {
      await page.mouse.move(place.x + 1, place.y);
      await page.mouse.move(place.x, place.y);
      await expect(handle(page, `${name} 的框`)).toBeAttached();
    };

    // The small scene is selected, and somebody in the one behind it is dragged.
    const pen = at(780, -460);
    await page.mouse.click(pen.x, pen.y);
    await expect(handle(page, "旋转“手臂”")).toBeAttached();
    const from = at(-300, 220);
    await over(from, "人物 6");
    await expect(handle(page, "旋转“手臂”")).toBeAttached();
    await content(page, "preview").screenshot({ path: test.info().outputPath("other.png") });
    await drag(page, from, { x: from.x, y: from.y + 30 });
    await expect
      .poll(async () => Math.abs(((await placeOf("p6"))?.[1] ?? 0) - (220 + 30 * per)))
      .toBeLessThan(2);
    await expect(field(page, "位置 Y")).toHaveValue("0");
    await expect(page.getByRole("contentinfo")).toContainText("改了“人物 6”的位置");

    // Now the scene that covers the picture is, and the title in front of somebody is dragged.
    // Not on the handle of who is behind it: handles go first.
    const title = at(70, 230);
    await over(title, "片名");
    await content(page, "preview").screenshot({ path: test.info().outputPath("title.png") });
    await drag(page, title, { x: title.x, y: title.y - 40 });
    await expectNear(page, "位置 Y", 220 - 40 * per);
    expect(await placeOf("p7")).toEqual([0, 220]);
  });

  for (const { backing, isClear } of [
    { backing: "nothing", isClear: true },
    { backing: "a black page", isClear: false },
  ])
    test(`with ${backing} around it, a scene in front ${isClear ? "lets through to somebody" : "is what lights up"}`, async ({
      page,
    }) => {
      test.skip(isClear && !canCapture, "needs a browser that can capture");
      await openForScenes(page);
      // In front in the middle, half as large as the picture, with a small thing in its middle.
      const pen = isClear ? arm.replace("background: #000", "") : arm;
      await importFolder(page, peopleBehind({ "transform.scale": 0.5 }, pen));
      await showTab(page, "properties");
      const picture = content(page, "preview").getByLabel("预览画面上的手柄").first();
      const box = await picture.boundingBox();
      if (!box) throw new Error("no picture");
      const per = Math.max(1920 / box.width, 1080 / box.height);
      const at = (x: number, y: number) => ({
        x: box.x + box.width / 2 + x / per,
        y: box.y + box.height / 2 + y / per,
      });
      const beside = at(850, 0);
      await page.mouse.click(beside.x, beside.y);
      await expect(handle(page, "人物 6 的框")).toBeAttached();
      const from = at(-400, 240);
      await page.mouse.move(from.x + 1, from.y);
      await page.mouse.move(from.x, from.y);
      const front = handle(page, "场景 pen 的框");
      if (!isClear) {
        // Nobody can see who is behind it there, though it said nothing of having something there.
        await expect(front).toBeAttached();
        await page.mouse.click(from.x, from.y);
        await expect(handle(page, "旋转“手臂”")).toBeAttached();
        return;
      }
      // Until the picture of the one in front is known, all of it lights up.
      await expect(front).toHaveCount(0);
      await drag(page, from, { x: from.x, y: from.y + 30 });
      await expect(page.getByRole("contentinfo")).toContainText("改了“人物 6”的位置");
      await expect(field(page, "位置 Y")).toHaveValue("0");
    });
});
