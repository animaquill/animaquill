import type { Locator, Page } from "@playwright/test";
import { closeSettings, settingsOf } from "./ai-support.ts";
import {
  chooseLayout,
  content,
  expect,
  newAsset,
  openTimelineMenu,
  waitSaved,
  tab,
  test,
  showTab,
  setLength,
} from "./support.ts";

const panel = (page: Page) => content(page, "timeline");
/** The clips, and not the keys that show under them. */
const clips = (page: Page) =>
  panel(page).getByRole("listbox", { name: "时间轴片段", exact: true }).getByRole("option");
const timecode = (page: Page) => content(page, "preview").locator("output");
const playhead = (page: Page) => panel(page).getByRole("slider", { name: "播放头" });
const stage = (page: Page) => panel(page).getByRole("group", { name: "时间轴" });
const trackHeader = (page: Page, name: string) => panel(page).getByText(name, { exact: true });

/** Adds them one after the other: a new one is at the playhead, which goes to its end for the next. */
async function addColor(page: Page, count = 1) {
  const before = await clips(page).count();
  for (let index = 0; index < count; index++) {
    await newAsset(page, "纯色片段");
    await expect(clips(page)).toHaveCount(before + index + 1);
    // The new menu is in the assets: the keys go to the timeline again, as with its old button.
    await showTab(page, "timeline");
    await stage(page).press("ArrowDown");
  }
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Element has no box");
  return box;
}

/** The time a clip is at, as people can read it. */
const labelOf = async (locator: Locator) => (await locator.getAttribute("aria-label")) ?? "";

/** The list follows a moment after a change, so what it says right away can still be the old. */
async function labelAfter(locator: Locator, before: string) {
  await expect(locator).not.toHaveAttribute("aria-label", before);
  return labelOf(locator);
}

const expectLabel = (locator: Locator, text: RegExp | string) =>
  expect(locator).toHaveAttribute("aria-label", text);

/** Presses at one point and moves to another with real mouse events, then lets go. */
async function drag(page: Page, from: [number, number], to: [number, number], steps = 8) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps });
  await page.mouse.up();
}

async function middleOf(locator: Locator): Promise<[number, number]> {
  const { x, y, width, height } = await boxOf(locator);
  return [x + width / 2, y + height / 2];
}

/** Waits until the list of clips has caught up with the view, which it does a moment later. */
async function settle(page: Page) {
  let before: string | undefined;
  await expect
    .poll(
      async () => {
        const now = await clips(page).evaluateAll((items) =>
          JSON.stringify(items.map((item) => [item.ariaLabel, item.getAttribute("style")])),
        );
        const stable = now === before;
        before = now;
        return stable;
      },
      { intervals: [150] },
    )
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await showTab(page, "timeline");
  await expect(panel(page)).toBeVisible();
});

test.describe("an empty timeline", () => {
  test("shows its tracks and says what to do", async ({ page }) => {
    await expect(trackHeader(page, "视频 1")).toBeVisible();
    await expect(trackHeader(page, "音频 1")).toBeVisible();
    await expect(panel(page).getByText("把素材拖到这里")).toBeVisible();
    await expect(timecode(page)).toHaveText("0:00/00");
  });

  test("stops saying so once there is a clip", async ({ page }) => {
    await addColor(page);
    await expect(panel(page).getByText("把素材拖到这里")).toHaveCount(0);
  });
});

test.describe("adding clips", () => {
  test("adds one after the other, and undo takes them back", async ({ page }) => {
    await addColor(page, 2);
    await expectLabel(clips(page).nth(0), /0:00\/00 到 0:05\/00/);
    await expectLabel(clips(page).nth(1), /0:05\/00 到 0:10\/00/);
    await expect(timecode(page)).toHaveText("0:10/00");

    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
    await page.keyboard.press("Control+Shift+z");
    await expect(clips(page)).toHaveCount(2);
  });

  test("puts one at the playhead, which stays at its start, and on a new track where one is", async ({
    page,
  }) => {
    await newAsset(page, "纯色片段");
    await expect(clips(page)).toHaveCount(1);
    await expect(timecode(page)).toHaveText("0:00/00");
    await newAsset(page, "纯色片段");
    await expect(clips(page)).toHaveCount(2);
    await expect(timecode(page)).toHaveText("0:00/00");
    for (const track of ["视频 1", "视频 2"])
      await expect(
        panel(page).locator(`[aria-label="纯色，${track}，0:00/00 到 0:05/00"]`),
      ).toHaveCount(1);
    await stage(page).press("Control+z");
    await expect(clips(page)).toHaveCount(1);
    await expect(trackHeader(page, "视频 2")).toHaveCount(0);
  });

  test("can be done from the menu of a track", async ({ page }) => {
    const [x] = await middleOf(stage(page));
    const header = await boxOf(trackHeader(page, "视频 1"));
    await page.mouse.click(x, header.y + header.height / 2, { button: "right" });
    await page.getByRole("menuitem", { name: "纯色片段" }).click();
    await expect(clips(page)).toHaveCount(1);
  });

  test("can be done from the menu bar", async ({ page }) => {
    const menu = await openTimelineMenu(page, "添加");
    await menu.getByRole("menuitem", { name: "添加纯色片段" }).click();
    await expect(clips(page)).toHaveCount(1);
  });

  test("can be done from the command palette", async ({ page }) => {
    await page.keyboard.press("F1");
    await page.getByRole("combobox", { name: "命令面板" }).fill("纯色");
    await page.keyboard.press("Enter");
    await expect(clips(page)).toHaveCount(1);
  });

  test("survive a reload", async ({ page }) => {
    await addColor(page, 2);
    await page.reload();
    await expect(clips(page)).toHaveCount(2);
  });
});

test.describe("moving clips", () => {
  test.beforeEach(async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
  });

  test("follows the mouse, and undo brings it back", async ({ page }) => {
    const clip = clips(page).first();
    const [x, y] = await middleOf(clip);
    await drag(page, [x, y], [x + 200, y]);
    await expect.poll(() => labelOf(clip)).not.toContain("0:00/00 到");
    await page.keyboard.press("Control+z");
    await expectLabel(clip, /0:00\/00 到 0:05\/00/);
  });

  test("stays where it is on a click", async ({ page }) => {
    const clip = clips(page).first();
    const before = await labelOf(clip);
    await page.mouse.click(...(await middleOf(clip)));
    await expect(clip).toHaveAttribute("aria-selected", "true");
    expect(await labelOf(clip)).toBe(before);
  });

  test("goes back on Escape", async ({ page }) => {
    const clip = clips(page).first();
    const before = await labelOf(clip);
    const [x, y] = await middleOf(clip);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 200, y, { steps: 5 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await settle(page);
    expect(await labelOf(clip)).toBe(before);
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(0);
  });

  test("makes the timeline longer past its end", async ({ page }) => {
    const clip = clips(page).first();
    const [x, y] = await middleOf(clip);
    await drag(page, [x, y], [x + 800, y]);
    await expect.poll(() => labelOf(clip)).toMatch(/到 0:1[1-9]\//);
    await page.keyboard.press("End");
    await expect(timecode(page)).not.toHaveText("0:10/00");
  });

  test("scrolls along when the mouse reaches the edge", async ({ page }) => {
    await panel(page).getByRole("button", { name: "放大" }).click();
    await panel(page).getByRole("button", { name: "放大" }).click();
    await settle(page);
    const clip = clips(page).first();
    const [x, y] = await middleOf(clip);
    const area = await boxOf(stage(page));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width - 4, y, { steps: 5 });
    await page.waitForTimeout(800);
    await page.mouse.up();
    await settle(page);
    const label = await labelOf(clip);
    const seconds = Number(/0:(\d\d)\/\d\d 到/.exec(label)?.[1]);
    expect(seconds).toBeGreaterThan(3);
  });
});

test.describe("clips next to each other", () => {
  test.beforeEach(async ({ page }) => {
    await addColor(page, 2);
    await page.keyboard.press("Home");
    await settle(page);
  });

  test("snap together", async ({ page }) => {
    const second = clips(page).nth(1);
    const [x, y] = await middleOf(second);
    await drag(page, [x, y], [x + 120, y]);
    await expect.poll(() => labelOf(second)).not.toContain("0:05/00 到");
    await drag(page, [x + 120, y], [x + 4, y]);
    await expectLabel(second, /0:05\/00 到 0:10\/00/);
  });

  test("stay as they are by default, and the clip goes to a free place", async ({ page }) => {
    const second = clips(page).nth(1);
    const [, y] = await middleOf(second);
    const { x: left, width } = await boxOf(second);
    // Grabbed near its end, so that the mouse stays off the first clip: right on it, the clip
    // would go on a new track.
    const x = left + width * 0.95;
    await drag(page, [x, y], [x - width * 0.8, y]);
    await settle(page);
    await expectLabel(clips(page).first(), /0:00\/00 到 0:05\/00/);
    await expectLabel(second, /0:05\/00 到 0:10\/00/);
  });

  test("are overwritten in overwrite mode, in one step", async ({ page }) => {
    await panel(page).getByRole("button", { name: "覆盖模式" }).click();
    const second = clips(page).nth(1);
    const [x, y] = await middleOf(second);
    const { width } = await boxOf(second);
    await drag(page, [x, y], [x - width / 2, y]);
    await expectLabel(clips(page).first(), /0:00\/00 到 0:02\//);
    await expect(clips(page)).toHaveCount(2);
    await page.keyboard.press("Control+z");
    await expectLabel(clips(page).first(), /0:00\/00 到 0:05\/00/);
    await expectLabel(second, /0:05\/00 到 0:10\/00/);
  });

  test("move together when selected together", async ({ page }) => {
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    const [x, y] = await middleOf(clips(page).first());
    await drag(page, [x, y], [x + 100, y]);
    await expect.poll(() => labelOf(clips(page).first())).not.toContain("0:00/00 到");
    const first = /到 (\S+)/.exec(await labelOf(clips(page).first()))?.[1];
    expect(await labelOf(clips(page).nth(1))).toContain(`${first} 到`);
  });

  test("can be selected by drawing a box", async ({ page }) => {
    const area = await boxOf(stage(page));
    const { y, height } = await boxOf(clips(page).first());
    await drag(page, [area.x + 300, y + height + 40], [area.x + 800, y + height - 10]);
    await expect(clips(page).first()).toHaveAttribute("aria-selected", "true");
    await expect(clips(page).nth(1)).toHaveAttribute("aria-selected", "true");
  });

  test("get selected one more with Shift", async ({ page }) => {
    await page.mouse.click(...(await middleOf(clips(page).first())));
    await page.keyboard.down("Shift");
    await page.mouse.click(...(await middleOf(clips(page).nth(1))));
    await page.keyboard.up("Shift");
    await expect(clips(page).first()).toHaveAttribute("aria-selected", "true");
    await expect(clips(page).nth(1)).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("trimming", () => {
  test.beforeEach(async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
  });

  test("moves the end of a clip", async ({ page }) => {
    const clip = clips(page).first();
    const { x, y, width, height } = await boxOf(clip);
    await drag(page, [x + width - 2, y + height / 2], [x + width / 2, y + height / 2]);
    await expect.poll(() => labelOf(clip)).toMatch(/到 0:02\//);
    await page.keyboard.press("Control+z");
    await expectLabel(clip, /0:00\/00 到 0:05\/00/);
  });

  test("moves the start of a clip", async ({ page }) => {
    const clip = clips(page).first();
    const { x, y, width, height } = await boxOf(clip);
    await drag(page, [x + 2, y + height / 2], [x + width / 2, y + height / 2]);
    await expect.poll(() => labelOf(clip)).toMatch(/0:02\/\d\d 到 0:05\/00/);
  });

  test("shows it can grab an edge", async ({ page }) => {
    const { x, y, width, height } = await boxOf(clips(page).first());
    await page.mouse.move(x + width - 2, y + height / 2);
    await expect(stage(page)).toHaveCSS("cursor", "ew-resize");
    await page.mouse.move(x + width / 2, y + height / 2);
    await expect(stage(page)).toHaveCSS("cursor", "default");
  });
});

test.describe("cutting", () => {
  test.beforeEach(async ({ page }) => {
    await addColor(page);
  });

  test("cuts at the playhead with the keyboard", async ({ page }) => {
    await page.keyboard.press("Home");
    await stage(page).focus();
    for (let step = 0; step < 15; step++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Control+k");
    await expect(clips(page)).toHaveCount(2);
    await expectLabel(clips(page).first(), /0:00\/00 到 0:00\/15/);
    await expectLabel(clips(page).nth(1), /0:00\/15 到 0:05\/00/);
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
  });

  test("cuts everything under the playhead with nothing selected, and says why when it cannot", async ({
    page,
  }) => {
    const said = (text: string) => page.getByRole("status").filter({ hasText: text });
    const area = await boxOf(stage(page));
    await stage(page).focus();
    // At the end of the clip there is nothing inside of it to cut.
    await page.keyboard.press("End");
    await page.keyboard.press("Control+k");
    await expect(said("播放头正好在片段的边上")).toBeVisible();
    await expect(clips(page)).toHaveCount(1);
    await page.keyboard.press("Home");
    for (let step = 0; step < 15; step++) await page.keyboard.press("ArrowRight");
    // A click on nothing takes the selection away.
    await page.mouse.click(area.x + area.width * 0.9, area.y + area.height * 0.8);
    await expect(clips(page).first()).toHaveAttribute("aria-selected", "false");
    await page.keyboard.press("Control+k");
    await expect(clips(page)).toHaveCount(2);
    await expectLabel(clips(page).first(), /0:00\/00 到 0:00\/15/);
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
    // Not on a locked track, and it says so.
    await panel(page).getByRole("button", { name: "锁定 视频 1" }).click();
    await stage(page).focus();
    await page.keyboard.press("Control+k");
    await expect(said("在锁定的轨道上，解锁以后才能切")).toBeVisible();
    await expect(clips(page)).toHaveCount(1);
  });

  test("cuts with the razor, and goes back to the arrow", async ({ page }) => {
    await page.keyboard.press("Home");
    await stage(page).focus();
    await page.keyboard.press("c");
    await page.mouse.click(...(await middleOf(clips(page).first())));
    await expect(clips(page)).toHaveCount(2);
    await page.keyboard.press("v");
    const pressed = panel(page).getByRole("button", { name: "选择工具" });
    await expect(pressed).toHaveAttribute("aria-pressed", "true");
  });
});

test.describe("the playhead", () => {
  // Moments up to ten seconds, whatever is on the timeline.
  test.beforeEach(async ({ page }) => {
    await setLength(page);
  });

  test("jumps to a click on the ruler and follows a drag", async ({ page }) => {
    const area = await boxOf(stage(page));
    await page.mouse.click(area.x + area.width / 2, area.y + 10);
    await expect(timecode(page)).not.toHaveText("0:00/00");
    const after = await timecode(page).textContent();
    await drag(page, [area.x + area.width / 2, area.y + 10], [area.x + 100, area.y + 10]);
    await expect(timecode(page)).not.toHaveText(after ?? "");
  });

  test("steps through frames, also when the key is held", async ({ page }) => {
    await stage(page).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(timecode(page)).toHaveText("0:00/02");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(timecode(page)).toHaveText("0:00/07");
    await page.keyboard.press("ArrowLeft");
    await expect(timecode(page)).toHaveText("0:00/06");
    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("ArrowRight");
    await page.keyboard.up("ArrowRight");
    await expect(timecode(page)).toHaveText("0:00/09");
  });

  test("jumps from edit to edit and to both ends", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Home");
    await expect(timecode(page)).toHaveText("0:00/00");
    await page.keyboard.press("ArrowDown");
    await expect(timecode(page)).toHaveText("0:05/00");
    await page.keyboard.press("ArrowDown");
    await expect(timecode(page)).toHaveText("0:10/00");
    await page.keyboard.press("ArrowUp");
    await expect(timecode(page)).toHaveText("0:05/00");
    await page.keyboard.press("End");
    await expect(timecode(page)).toHaveText("0:10/00");
  });

  test("tells screen readers where it is", async ({ page }) => {
    await stage(page).focus();
    await page.keyboard.press("ArrowRight");
    await expect(playhead(page)).toHaveAttribute("aria-valuetext", "0:00/01");
    await expect(playhead(page)).toHaveAttribute("aria-valuenow", "1");
  });
});

test.describe("zooming and scrolling", () => {
  test.beforeEach(async ({ page }) => {
    await addColor(page, 2);
    await page.keyboard.press("Home");
    await settle(page);
  });

  test("zooms with Ctrl and the wheel, keeping the point under the mouse", async ({ page }) => {
    const clip = clips(page).nth(1);
    const before = await boxOf(clip);
    const pointX = before.x + 20;
    await page.mouse.move(pointX, before.y + 10);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -200);
    await page.keyboard.up("Control");
    await settle(page);
    const after = await boxOf(clip);
    expect(after.width).toBeGreaterThan(before.width);
    const share = (pointX - after.x) / after.width;
    expect(share).toBeCloseTo(20 / before.width, 1);
  });

  test("zooms with the keyboard, and fits everything again", async ({ page }) => {
    await stage(page).focus();
    const before = await boxOf(clips(page).first());
    await page.keyboard.press("=");
    await page.keyboard.press("=");
    await settle(page);
    const closer = await boxOf(clips(page).first());
    expect(closer.width).toBeGreaterThan(before.width);
    await page.keyboard.press("\\");
    await settle(page);
    await expect(clips(page)).toHaveCount(2);
    const area = await boxOf(stage(page));
    const end = await boxOf(clips(page).nth(1));
    expect(end.x + end.width).toBeLessThanOrEqual(area.x + area.width);
  });

  test("scrolls sideways with the wheel while there are few tracks", async ({ page }) => {
    await panel(page).getByRole("button", { name: "放大" }).click();
    await panel(page).getByRole("button", { name: "放大" }).click();
    await settle(page);
    const before = await boxOf(clips(page).first());
    await page.mouse.move(before.x + 10, before.y + 10);
    await page.mouse.wheel(0, 200);
    await settle(page);
    const after = await boxOf(clips(page).first());
    expect(after.width).toBeLessThan(before.width);
  });

  test("scrolls down through many tracks, the headers following along", async ({ page }) => {
    const header = trackHeader(page, "音频 1");
    for (let index = 0; index < 8; index++) {
      await panel(page).getByRole("button", { name: "添加轨道" }).click();
      await page.getByRole("menuitem", { name: "视频轨道" }).click();
    }
    await expect(trackHeader(page, "视频 9")).toBeVisible();
    const before = await boxOf(header);
    await page.mouse.move(...(await middleOf(stage(page))));
    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 300);
    await page.keyboard.up("Shift");
    await settle(page);
    const after = await boxOf(header);
    expect(after.y).toBeLessThan(before.y);
  });

  test("goes up and down with the wheel over the track headers, along over the time", async ({
    page,
  }) => {
    const header = trackHeader(page, "音频 1");
    for (let index = 0; index < 8; index++) {
      await panel(page).getByRole("button", { name: "添加轨道" }).click();
      await page.getByRole("menuitem", { name: "视频轨道" }).click();
    }
    await expect(trackHeader(page, "视频 9")).toBeVisible();
    await panel(page).getByRole("button", { name: "放大" }).click();
    await panel(page).getByRole("button", { name: "放大" }).click();
    await settle(page);
    const sideways = panel(page).getByRole("scrollbar", { name: "时间轴横向滚动条" });
    const before = await boxOf(header);
    const area = await boxOf(stage(page));
    // Over the headers, left of the time.
    await page.mouse.move(area.x - 60, area.y + area.height / 2);
    await page.mouse.wheel(0, 300);
    await settle(page);
    const down = await boxOf(header);
    expect(down.y).toBeLessThan(before.y);
    await expect(sideways).toHaveAttribute("aria-valuenow", "0");
    // Over the time the same wheel goes along.
    await page.mouse.move(...(await middleOf(stage(page))));
    await page.mouse.wheel(0, 300);
    await settle(page);
    await expect(sideways).not.toHaveAttribute("aria-valuenow", "0");
    expect((await boxOf(header)).y).toBe(down.y);
  });

  test("keeps the view through a reload", async ({ page }) => {
    await stage(page).focus();
    await page.keyboard.press("=");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(500);
    const before = await boxOf(clips(page).first());
    await page.reload();
    await expect(clips(page).first()).toBeVisible();
    await settle(page);
    const after = await boxOf(clips(page).first());
    expect(after.width).toBeCloseTo(before.width, 0);
    await expect(timecode(page)).toHaveText("0:00/01");
  });

  test("has a slider that does the same", async ({ page }) => {
    const before = await boxOf(clips(page).first());
    await panel(page).getByRole("slider", { name: "缩放" }).fill("0.5");
    await settle(page);
    const after = await boxOf(clips(page).first());
    expect(after.width).toBeGreaterThan(before.width);
  });
});

test.describe("tracks", () => {
  const openTrackMenu = async (page: Page) =>
    panel(page).getByRole("button", { name: "添加轨道" }).click();

  test("can be added, named and removed, and undo works on all of it", async ({ page }) => {
    await openTrackMenu(page);
    await page.getByRole("menuitem", { name: "字幕轨道" }).click();
    await expect(trackHeader(page, "字幕 1")).toBeVisible();

    await trackHeader(page, "字幕 1").dblclick();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await panel(page).getByRole("textbox", { name: "轨道名称" }).fill("不要这个");
    await page.keyboard.press("Escape");
    await expect(trackHeader(page, "字幕 1")).toBeVisible();

    await trackHeader(page, "字幕 1").click({ button: "right" });
    await page.getByRole("menuitem", { name: "重命名轨道" }).click();
    await panel(page).getByRole("textbox", { name: "轨道名称" }).fill("中文字幕");
    await page.keyboard.press("Enter");
    await expect(trackHeader(page, "中文字幕")).toBeVisible();

    await trackHeader(page, "中文字幕").click({ button: "right" });
    await page.getByRole("menuitem", { name: "删除轨道" }).click();
    await expect(trackHeader(page, "中文字幕")).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(trackHeader(page, "中文字幕")).toBeVisible();
  });

  test("keep their clips safe when locked", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    const lock = panel(page).getByRole("button", { name: "锁定 视频 1" });
    await lock.click();
    await expect(lock).toHaveAttribute("aria-pressed", "true");

    const clip = clips(page).first();
    const before = await labelOf(clip);
    const [x, y] = await middleOf(clip);
    await drag(page, [x, y], [x + 200, y]);
    await settle(page);
    expect(await labelOf(clip)).toBe(before);
    await stage(page).focus();
    await page.keyboard.press("Delete");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);

    // Selected, it is as safe as it was.
    await page.mouse.click(x, y);
    await expect(clip).toHaveAttribute("aria-selected", "true");
    await stage(page).focus();
    await page.keyboard.press("Delete");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);
    await drag(page, [x, y], [x + 200, y]);
    await settle(page);
    expect(await labelOf(clip)).toBe(before);
  });

  test("can be hidden and muted", async ({ page }) => {
    const hide = panel(page).getByRole("button", { name: "隐藏 视频 1" });
    await hide.click();
    await expect(hide).toHaveAttribute("aria-pressed", "true");
    const mute = panel(page).getByRole("button", { name: "静音 音频 1" });
    await mute.click();
    await expect(mute).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Control+z");
    await expect(mute).toHaveAttribute("aria-pressed", "false");
  });

  test("take a clip to another track", async ({ page }) => {
    await openTrackMenu(page);
    await page.getByRole("menuitem", { name: "视频轨道" }).click();
    await expect(trackHeader(page, "视频 2")).toBeVisible();
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    const clip = clips(page).first();
    await expectLabel(clip, /视频 1/);
    const [x, y] = await middleOf(clip);
    const target = await boxOf(trackHeader(page, "视频 2"));
    await drag(page, [x, y], [x, target.y + target.height / 2]);
    // The track it left has nothing on it any more, and goes in the same step: the one it is on
    // now is the only video track, and so the first.
    await expect(trackHeader(page, "视频 2")).toHaveCount(0);
    await expectLabel(clip, /视频 1/);
    await page.keyboard.press("Control+z");
    await expect(trackHeader(page, "视频 2")).toBeVisible();
    await expectLabel(clip, /视频 1/);
  });

  test("ask before going with the clips on them, and come back with one undo", async ({ page }) => {
    await addColor(page);
    await openTrackMenu(page);
    await page.getByRole("menuitem", { name: "视频轨道" }).click();
    await expect(trackHeader(page, "视频 2")).toBeVisible();
    const dialog = page.locator("dialog[open]");
    await trackHeader(page, "视频 1").click({ button: "right" });
    await page.getByRole("menuitem", { name: "删除轨道" }).click();
    await expect(dialog.getByRole("heading")).toHaveText("删除轨道「视频 1」和上面的 1 个片段？");
    await dialog.getByRole("button", { name: "取消" }).click();
    await expect(clips(page)).toHaveCount(1);
    await expect(trackHeader(page, "视频 2")).toBeVisible();

    await trackHeader(page, "视频 1").click({ button: "right" });
    await page.getByRole("menuitem", { name: "删除轨道" }).click();
    await dialog.getByRole("button", { name: "删除", exact: true }).click();
    await expect(clips(page)).toHaveCount(0);
    await expect(trackHeader(page, "视频 2")).toHaveCount(0);
    await stage(page).focus();
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
    await expect(trackHeader(page, "视频 2")).toBeVisible();
    await expectLabel(clips(page).first(), /视频 1/);
  });

  test("change places by dragging their headers, among their kind, and undo puts them back", async ({
    page,
  }) => {
    await addColor(page);
    await openTrackMenu(page);
    await page.getByRole("menuitem", { name: "视频轨道" }).click();
    const clip = clips(page).first();
    await expectLabel(clip, /视频 1/);
    const upper = await boxOf(trackHeader(page, "视频 2"));
    const lower = await boxOf(trackHeader(page, "视频 1"));
    // The empty track on top goes under the one with the clip.
    const from: [number, number] = [upper.x + upper.width / 2, upper.y + upper.height / 2];
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(from[0], lower.y + lower.height * 0.9, { steps: 8 });
    await expect(panel(page).locator("[class*=dropLine]")).toHaveCount(1);
    await page.mouse.up();
    await expect(panel(page).locator("[class*=dropLine]")).toHaveCount(0);
    await expectLabel(clip, /视频 2/);
    await stage(page).focus();
    await page.keyboard.press("Control+z");
    await expectLabel(clip, /视频 1/);
  });
});

test.describe("dropped right on another clip", () => {
  const status = (page: Page) => panel(page).locator("[role=status][data-drop]");

  test.beforeEach(async ({ page }) => {
    await addColor(page, 2);
    await page.keyboard.press("Home");
    await settle(page);
  });

  for (const [half, side, place] of [
    [0.25, "上面", "above"],
    [0.75, "下面", "below"],
  ] as const) {
    test(`goes on a new track ${place} it, shown first, and one undo takes it back`, async ({
      page,
    }) => {
      const first = clips(page).first();
      const second = clips(page).nth(1);
      const [x, y] = await middleOf(second);
      const target = await boxOf(first);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(target.x + target.width / 2, target.y + target.height * half, {
        steps: 8,
      });
      await expect(status(page)).toHaveText(new RegExp(`^松手放到「视频 1」${side}的新轨道，`));
      await expect(panel(page).getByText("新轨道", { exact: true })).toBeVisible();
      await page.mouse.up();
      await expect(status(page)).toHaveCount(0);
      await expect(trackHeader(page, "视频 2")).toBeVisible();
      // Both clips are at the start now, the one dropped on the new track above or below.
      const at = (track: string) =>
        panel(page).locator(`[aria-label^="纯色，${track}，0:00/00 到"]`);
      await expect(at("视频 1")).toHaveCount(1);
      await expect(at("视频 2")).toHaveCount(1);
      await stage(page).focus();
      await page.keyboard.press("Control+z");
      await expect(trackHeader(page, "视频 2")).toHaveCount(0);
      await expect(
        panel(page).locator('[aria-label^="纯色，视频 1，0:05/00 到 0:10/00"]'),
      ).toHaveCount(1);
    });
  }
});

test.describe("empty tracks", () => {
  test.beforeEach(async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    await panel(page).getByRole("button", { name: "添加轨道" }).click();
    await page.getByRole("menuitem", { name: "视频轨道" }).click();
    await expect(trackHeader(page, "视频 2")).toBeVisible();
  });

  const toUpper = async (page: Page) => {
    const [x, y] = await middleOf(clips(page).first());
    const target = await boxOf(trackHeader(page, "视频 2"));
    await drag(page, [x, y], [x, target.y + target.height / 2]);
  };

  test("go when their last clip is deleted, apart from the last of their kind", async ({
    page,
  }) => {
    await toUpper(page);
    await expect(trackHeader(page, "视频 2")).toHaveCount(0);
    // The only video track left keeps its place when its last clip goes, as in Premiere.
    await page.mouse.click(...(await middleOf(clips(page).first())));
    await page.keyboard.press("Delete");
    await expect(clips(page)).toHaveCount(0);
    await expect(trackHeader(page, "视频 1")).toBeVisible();
    await expect(trackHeader(page, "音频 1")).toBeVisible();
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
    await expectLabel(clips(page).first(), /视频 1/);
  });

  test("stay when people named them", async ({ page }) => {
    await trackHeader(page, "视频 1").click({ button: "right" });
    await page.getByRole("menuitem", { name: "重命名轨道" }).click();
    await panel(page).getByRole("textbox", { name: "轨道名称" }).fill("主画面");
    await page.keyboard.press("Enter");
    await expect(trackHeader(page, "主画面")).toBeVisible();
    await toUpper(page);
    await expectLabel(clips(page).first(), /视频 2/);
    await expect(trackHeader(page, "主画面")).toBeVisible();
  });

  test("stay with the switch in the settings off, which stays off", async ({ page }) => {
    await page.keyboard.press("Control+Comma");
    const settings = settingsOf(page);
    await settings.getByRole("searchbox", { name: "搜索设置" }).fill("空轨道");
    await settings.getByTestId("settings-result").first().click();
    const toggle = settings.getByRole("switch", { name: "自动删除空轨道" });
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await closeSettings(page);
    await toUpper(page);
    await expectLabel(clips(page).first(), /视频 2/);
    await expect(trackHeader(page, "视频 1")).toBeVisible();
    await waitSaved(page);
    await page.reload();
    await showTab(page, "timeline");
    await page.keyboard.press("Control+Comma");
    await settings.getByRole("searchbox", { name: "搜索设置" }).fill("空轨道");
    await settings.getByTestId("settings-result").first().click();
    await expect(settings.getByRole("switch", { name: "自动删除空轨道" })).not.toBeChecked();
  });
});

test.describe("deleting", () => {
  test("removes what is selected, and only with the timeline in use", async ({ page }) => {
    await addColor(page, 2);
    await page.keyboard.press("Home");
    await settle(page);
    await page.mouse.click(...(await middleOf(clips(page).first())));
    await page.keyboard.press("Delete");
    await expect(clips(page)).toHaveCount(1);
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(2);
  });

  test("leaves a text box alone", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("F1");
    const box = page.getByRole("combobox", { name: "命令面板" });
    await box.fill("abc");
    await page.keyboard.press("Backspace");
    await expect(box).toHaveValue("ab");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);
  });

  test("leaves the command palette alone, also with a shortcut that works there", async ({
    page,
  }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await stage(page).focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("F1");
    await page.keyboard.press("Control+k");
    await page.keyboard.press("Escape");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);
  });

  test("works right after clicking the tab of the timeline", async ({ page }) => {
    await addColor(page);
    await content(page, "preview").click();
    await showTab(page, "timeline");
    await page.keyboard.press("Home");
    await expect(timecode(page)).toHaveText("0:00/00");
  });

  test("stays out of other panels", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    await content(page, "preview").click();
    await page.keyboard.press("Delete");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);
  });

  test("still reaches the timeline after using a menu", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    await page.getByRole("button", { name: "编辑", exact: true }).click();
    await page.getByRole("menuitem", { name: "全选片段" }).click();
    await page.getByRole("button", { name: "编辑", exact: true }).click();
    await page.getByRole("menuitem", { name: "取消选择" }).click();
    await expect(clips(page).first()).toHaveAttribute("aria-selected", "false");
    await page.getByRole("button", { name: "编辑", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "取消选择" })).toBeDisabled();
    await page.getByRole("menuitem", { name: "全选片段" }).click();
    await page.keyboard.press("Delete");
    await expect(clips(page)).toHaveCount(0);
  });

  test("can be done from the menu of a clip", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    await page.mouse.click(...(await middleOf(clips(page).first())), { button: "right" });
    await page.getByRole("menuitem", { name: "删除", exact: true }).click();
    await expect(clips(page)).toHaveCount(0);
  });
});

test.describe("menus", () => {
  test("keep keys to themselves while they are open", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    await page.mouse.click(...(await middleOf(clips(page).first())), { button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Delete");
    await page.keyboard.press("=");
    await page.keyboard.press("ArrowDown");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);
    await expect(timecode(page)).toHaveText("0:00/00");
    await page.keyboard.press("Escape");
  });

  test("run an item with Enter", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    await page.mouse.click(...(await middleOf(clips(page).first())), { button: "right" });
    // Down to the first, then past the two for AI, cutting out and copying.
    const remove = page.getByRole("menuitem", { name: "删除", exact: true });
    for (let step = 0; step < 5; step++) await page.keyboard.press("ArrowDown");
    await expect(remove).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(clips(page)).toHaveCount(0);
  });

  test("close on Escape and give the keys back to the timeline", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    await page.mouse.click(...(await middleOf(clips(page).first())), { button: "right" });
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(clips(page).first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Delete");
    await expect(clips(page)).toHaveCount(0);
  });

  test("close on Escape, a press elsewhere, another tab, the wheel and another window, wherever the keyboard is", async ({
    page,
  }) => {
    await addColor(page);
    const menu = page.getByRole("menu");
    const elsewhere = await boxOf(content(page, "preview"));
    const ways: Record<string, () => Promise<unknown>> = {
      escape: () => page.keyboard.press("Escape"),
      press: () => page.mouse.click(elsewhere.x + 5, elsewhere.y + elsewhere.height - 5),
      tab: () => tab(page, "assets").click(),
      wheel: async () => {
        await page.mouse.move(elsewhere.x + 5, elsewhere.y + elsewhere.height - 5);
        await page.mouse.wheel(0, 100);
      },
      window: () => page.evaluate(() => void window.dispatchEvent(new FocusEvent("blur"))),
    };
    for (const [name, close] of Object.entries(ways)) {
      for (const focused of [true, false]) {
        await showTab(page, "timeline");
        await page.mouse.click(...(await middleOf(clips(page).first())), { button: "right" });
        await expect(menu).toBeVisible();
        // The keyboard can be somewhere else than in the menu, which must not keep it open.
        if (!focused) {
          await page.evaluate(() => {
            const at = document.activeElement as HTMLElement;
            at.addEventListener("focusout", (event) => event.stopImmediatePropagation(), {
              capture: true,
              once: true,
            });
            at.blur();
          });
        }
        await close();
        await expect(menu, `${name}, focused: ${focused}`).toHaveCount(0);
      }
    }
  });

  test("close as Tab goes on from them, to something else or past the end of the page", async ({
    page,
  }) => {
    await addColor(page);
    const menu = page.getByRole("menu");
    for (const key of ["Tab", "Shift+Tab"]) {
      await page.mouse.click(...(await middleOf(clips(page).first())), { button: "right" });
      await expect(menu).toBeFocused();
      await page.keyboard.press(key);
      await expect(menu, key).toHaveCount(0);
    }
  });

  test("offer to paste once there is something to", async ({ page }) => {
    const header = await boxOf(trackHeader(page, "音频 1"));
    const area = await boxOf(stage(page));
    const y = header.y + header.height / 2;
    await page.mouse.click(area.x + area.width / 2, y, { button: "right" });
    await expect(page.getByRole("menuitem", { name: "新建声音" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "粘贴到这里" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await addColor(page);
    await page.mouse.click(...(await middleOf(clips(page).first())));
    await page.keyboard.press("Control+c");
    await page.mouse.click(area.x + area.width / 2, y, { button: "right" });
    await expect(page.getByRole("menuitem", { name: "粘贴到这里" })).toBeVisible();
  });

  test("stay inside the window", async ({ page }) => {
    await addColor(page);
    const area = await boxOf(stage(page));
    await page.mouse.click(area.x + area.width - 4, area.y + 50, { button: "right" });
    const menu = page.getByRole("menu");
    if ((await menu.count()) > 0) {
      const box = await boxOf(menu);
      expect(box.x + box.width).toBeLessThanOrEqual(1440);
    }
  });
});

test.describe("the end of the timeline", () => {
  const total = (page: Page) =>
    page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });
  /** Where the end is in the ruler, which is that of the only clip. */
  const endOf = async (page: Page, index = 0): Promise<[number, number]> => {
    await settle(page);
    const { x, width } = await boxOf(clips(page).nth(index));
    return [x + width, (await boxOf(stage(page))).y + 10];
  };

  test("follows the clips of a new project until it is dragged, and again when asked", async ({
    page,
  }) => {
    await expect(total(page)).toContainText("| 0:00/00");
    await addColor(page);
    await expect(total(page)).toContainText("| 0:05/00");
    // A shorter clip makes it shorter, and the playhead stops there.
    await page.keyboard.press("Home");
    await settle(page);
    const { x, y, width, height } = await boxOf(clips(page).first());
    await drag(page, [x + width - 2, y + height / 2], [x + width / 2, y + height / 2]);
    await expect(total(page)).not.toContainText("| 0:05/00");
    const shorter = (await total(page).innerText()).split("|")[1]?.trim() ?? "";
    await stage(page).focus();
    await page.keyboard.press("End");
    await expect(timecode(page)).toHaveText(shorter);
    await page.keyboard.press("Home");

    // Dragged past the clip it is a length of its own, which no clip changes.
    const [endX, endY] = await endOf(page);
    await drag(page, [endX, endY], [endX + 150, endY]);
    await expect(total(page)).not.toContainText(shorter);
    const fixed = (await total(page).innerText()).split("|")[1]?.trim() ?? "";
    // A double click on it goes back to following.
    await page.mouse.dblclick(endX + 150, endY);
    await expect(total(page)).toContainText(`| ${shorter}`);
    await page.keyboard.press("Control+z");
    await expect(total(page)).toContainText(`| ${fixed}`);

    // So does its menu, which says which of the two it is.
    const follow = page.getByRole("menuitemcheckbox", { name: "结尾跟着最后一个片段" });
    await page.mouse.click(endX + 150, endY, { button: "right" });
    await expect(follow).toHaveAttribute("aria-checked", "false");
    await follow.click();
    await expect(total(page)).toContainText(`| ${shorter}`);
    await page.mouse.click(endX, endY, { button: "right" });
    await expect(follow).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("Escape");
  });

  test("stops playing at the end of the last clip, on its last frame", async ({ page }) => {
    await addColor(page);
    await page.mouse.click(...(await endOf(page)));
    await page.keyboard.press("Home");
    for (let jump = 0; jump < 4; jump++) await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Space");
    await expect(timecode(page)).toHaveText("0:05/00", { timeout: 20_000 });
    await expect(
      content(page, "preview").getByRole("button", { name: "播放", exact: true }),
    ).toBeVisible();
  });

  test("gives its last frame as the cover", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("End");
    await expect(timecode(page)).toHaveText("0:05/00");
    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await page.getByRole("menu").getByRole("menuitem", { name: "项目属性…", exact: true }).click();
    const props = page.getByTestId("project-properties");
    await props
      .getByRole("navigation", { name: "项目属性的分组" })
      .getByRole("button", { name: "封面", exact: true })
      .click();
    const chosen = props.getByRole("radio", { name: "选定的一帧" });
    await chosen.click();
    await expect(chosen).toBeChecked();
    await expect(props.getByRole("textbox", { name: "时间（秒）" })).toHaveValue("4.967");
  });

  test("zooms out past a short clip, for room to put the next ones", async ({ page }) => {
    await addColor(page);
    await panel(page).getByRole("button", { name: "显示全部" }).click();
    await settle(page);
    const { width } = await boxOf(clips(page).first());
    for (let step = 0; step < 3; step++) {
      await panel(page).getByRole("button", { name: "缩小" }).click();
    }
    await settle(page);
    const { width: view } = await boxOf(stage(page));
    const { width: small } = await boxOf(clips(page).first());
    expect(small).toBeLessThan(width);
    expect(small).toBeLessThan(view * 0.5);
  });

  test("can be dragged, and stops at the last clip", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    const { x, width } = await boxOf(clips(page).first());
    const area = await boxOf(stage(page));
    const end = x + width * 2;
    await drag(page, [end, area.y + 24], [x + 10, area.y + 24]);
    await stage(page).focus();
    await page.keyboard.press("End");
    await expect(timecode(page)).toHaveText("0:05/00");
  });
});

test.describe("several windows", () => {
  async function secondWindow(page: Page) {
    const other = await page.context().newPage();
    await other.goto(page.url());
    await showTab(other, "timeline");
    await expect(panel(other)).toBeVisible();
    return other;
  }

  test("see each other's changes, but not each other's playhead", async ({ page }) => {
    const other = await secondWindow(page);
    await addColor(page);
    await expect(clips(other)).toHaveCount(1);
    await expect(timecode(page)).toHaveText("0:05/00");
    await expect(timecode(other)).toHaveText("0:00/00");
  });

  test("keep what the other one changed, and say so when undo cannot go on", async ({ page }) => {
    await addColor(page);
    const first = clips(page).first();
    const other = await secondWindow(page);
    await expect(clips(other)).toHaveCount(1);
    await settle(other);
    await settle(page);
    const [x, y] = await middleOf(first);
    const start = await labelOf(first);
    await drag(page, [x, y], [x + 80, y]);
    const moved = await labelAfter(first, start);
    await expect(clips(other).first()).toHaveAttribute("aria-label", moved);
    await settle(other);
    const [otherX, otherY] = await middleOf(clips(other).first());
    await drag(other, [otherX, otherY], [otherX + 80, otherY]);
    const movedAgain = await labelAfter(clips(other).first(), moved);
    await expect(first).toHaveAttribute("aria-label", movedAgain);

    await page.keyboard.press("Control+z");
    await expect(page.getByRole("status").getByText("这一步之后别人改过，已跳过")).toBeVisible();
    await settle(page);
    await expect(first).toHaveAttribute("aria-label", movedAgain);
    await expect(clips(other).first()).toHaveAttribute("aria-label", movedAgain);
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
  });

  test("do not lose a selection to a change elsewhere", async ({ page }) => {
    await addColor(page, 2);
    const other = await secondWindow(page);
    await expect(clips(other)).toHaveCount(2);
    await settle(other);
    await other.mouse.click(...(await middleOf(clips(other).first())));
    await expect(clips(other).first()).toHaveAttribute("aria-selected", "true");
    await addColor(page);
    await expect(clips(other)).toHaveCount(3);
    await expect(clips(other).first()).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("behind another tab", () => {
  // On the ruler, a place left of the first timecode: its letters have coloured edges, which reach
  // a pixel further on some machines than on others.
  const pixelAt = (page: Page, x: number, y: number) =>
    panel(page)
      .locator("canvas")
      .evaluate(
        (canvas, [left, top]) =>
          [
            ...((canvas as HTMLCanvasElement)
              .getContext("2d")
              ?.getImageData(left as number, top as number, 1, 1).data ?? []),
          ].slice(0, 3),
        [x, y],
      );

  const newProject = async (page: Page, name: string) => {
    await page.getByRole("banner").getByRole("button", { name: "文件" }).click();
    await page.getByRole("menuitem", { name: "新建项目" }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill(name);
    await page.keyboard.press("Enter");
    await expect(tab(page, "preview")).toBeVisible();
  };

  test("a new project opens, and draws once its tab is shown", async ({ page }) => {
    await showTab(page, "problems");
    await page.waitForTimeout(700);
    await newProject(page, "另一个");
    await expect(content(page, "problems")).toBeVisible();
    await showTab(page, "timeline");
    await expect(stage(page)).toBeVisible();
    await expect.poll(() => pixelAt(page, 2, 5)).toEqual([37, 37, 37]);
    await expect.poll(() => pixelAt(page, 400, 250)).toEqual([23, 23, 23]);
  });

  test("a reload does not stop anything, and it draws its real colours", async ({ page }) => {
    await addColor(page);
    await showTab(page, "problems");
    await page.waitForTimeout(700);
    await page.reload();
    await expect(content(page, "problems")).toBeVisible();
    await showTab(page, "timeline");
    await expect(clips(page)).toHaveCount(1);
    await expect.poll(() => pixelAt(page, 2, 5)).toEqual([37, 37, 37]);
  });

  test("zooming with its tab closed does no harm", async ({ page }) => {
    await tab(page, "timeline").click({ button: "middle" });
    await expect(tab(page, "timeline")).toHaveCount(0);
    const menu = await openTimelineMenu(page, "缩放和跟随");
    await menu.getByRole("menuitem", { name: "放大" }).click();
    await page.getByRole("button", { name: "视图" }).click();
    await page.getByRole("menuitem", { name: "时间轴" }).click();
    await expect(stage(page)).toBeVisible();
    await addColor(page);
  });

  test("a drag that was left behind does not come back with the next click", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    const clip = clips(page).first();
    const before = await labelOf(clip);
    const [x, y] = await middleOf(clip);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 200, y, { steps: 5 });
    await page.keyboard.press("Control+Shift+KeyM");
    await expect(content(page, "problems")).toBeVisible();
    await page.mouse.up();
    await showTab(page, "timeline");
    await settle(page);
    const area = await boxOf(stage(page));
    await page.mouse.click(area.x + area.width - 40, y);
    await settle(page);
    expect(await labelOf(clip)).toBe(before);
  });

  test("keeps where it was scrolled to", async ({ page }) => {
    await addColor(page, 2);
    await stage(page).focus();
    for (let step = 0; step < 4; step++) await page.keyboard.press("=");
    await page.keyboard.press("End");
    await settle(page);
    const before = await boxOf(clips(page).first());
    await showTab(page, "problems");
    await showTab(page, "timeline");
    await settle(page);
    const after = await boxOf(clips(page).first());
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.width).toBeCloseTo(before.width, 0);
  });
});

test.describe("the bars with handles", () => {
  const handle = (page: Page, axis: string, edge: string) =>
    panel(page).locator(`[data-bar="${axis}"] [data-handle="${edge}"]`);

  test("the bottom one scrolls, and zooms from either end", async ({ page }) => {
    await addColor(page, 2);
    await page.keyboard.press("Home");
    await settle(page);
    const before = await boxOf(clips(page).first());
    const [x, y] = await middleOf(handle(page, "x", "end"));
    await drag(page, [x, y], [x - 500, y]);
    await settle(page);
    const closer = await boxOf(clips(page).first());
    expect(closer.width).toBeGreaterThan(before.width);
    expect(closer.x).toBeCloseTo(before.x, 0);

    const [left, top] = await middleOf(handle(page, "x", "start"));
    await drag(page, [left, top], [left + 100, top]);
    await settle(page);
    await expect(
      panel(page).getByRole("scrollbar", { name: "时间轴横向滚动条" }),
    ).not.toHaveAttribute("aria-valuenow", "0");
  });

  test("the right one changes the height of tracks", async ({ page }) => {
    const before = await boxOf(trackHeader(page, "视频 1").locator(".."));
    const [x, y] = await middleOf(handle(page, "y", "end"));
    await drag(page, [x, y], [x, y - 120]);
    await settle(page);
    const after = await boxOf(trackHeader(page, "视频 1").locator(".."));
    expect(after.height).toBeGreaterThan(before.height);
  });

  test("Ctrl, Shift and the wheel change the height of tracks too", async ({ page }) => {
    const before = await boxOf(trackHeader(page, "视频 1").locator(".."));
    await page.mouse.move(...(await middleOf(stage(page))));
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, -200);
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
    await expect
      .poll(async () => (await boxOf(trackHeader(page, "视频 1").locator(".."))).height)
      .toBeGreaterThan(before.height);
  });
});

test.describe("copying", () => {
  test("Ctrl and a drag leaves the clip and makes a copy", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    const [x, y] = await middleOf(clips(page).first());
    await page.keyboard.down("Control");
    await drag(page, [x, y], [x + 400, y]);
    await page.keyboard.up("Control");
    await expect(clips(page)).toHaveCount(2);
    await expectLabel(clips(page).first(), /0:00\/00 到 0:05\/00/);
    await page.keyboard.press("Control+z");
    await expect(clips(page)).toHaveCount(1);
  });

  test("Ctrl+C and Ctrl+V put a copy at the playhead", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+c");
    await page.keyboard.press("Control+v");
    await expect(clips(page)).toHaveCount(2);
    await expectLabel(clips(page).nth(1), /0:05\/00 到 0:10\/00/);
    await expect(timecode(page)).toHaveText("0:05/00");
  });

  test("Ctrl+X keeps the clip until Ctrl+V, in one step to undo", async ({ page }) => {
    await setLength(page);
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+x");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Control+v");
    await expectLabel(clips(page).first(), /0:05\/01 到 0:10\/01/);
    await expect(clips(page)).toHaveCount(1);
    await page.keyboard.press("Control+z");
    await expectLabel(clips(page).first(), /0:00\/00 到 0:05\/00/);
  });

  test("Escape takes a cut back", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+x");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+v");
    await settle(page);
    await expect(clips(page)).toHaveCount(1);
    await expectLabel(clips(page).first(), /0:00\/00 到 0:05\/00/);
  });
});

test.describe("reordering tracks", () => {
  test("a track header can be dragged to another place, and undone", async ({ page }) => {
    await panel(page).getByRole("button", { name: "添加轨道" }).click();
    await page.getByRole("menuitem", { name: "视频轨道" }).click();
    await expect(trackHeader(page, "视频 2")).toBeVisible();
    await addColor(page);
    await settle(page);
    await expectLabel(clips(page).first(), /视频 1/);
    const upper = await boxOf(trackHeader(page, "视频 2"));
    const lower = await boxOf(trackHeader(page, "视频 1"));
    const x = lower.x + 10;
    await drag(page, [x, upper.y + upper.height / 2], [x, lower.y + lower.height + 10]);
    // The clip stays on its track, which is now the back one of the two and gets a new number.
    await expectLabel(clips(page).first(), /视频 2/);
    await page.keyboard.press("Control+z");
    await expectLabel(clips(page).first(), /视频 1/);
  });
});

test.describe("explaining itself", () => {
  test("every button says what it is and how to use it", async ({ page }) => {
    for (const name of ["切割工具", "在播放头切割", "吸附", "覆盖模式", "显示全部", "添加轨道"]) {
      await panel(page).getByRole("button", { name, exact: true }).hover();
      const tip = page.getByRole("tooltip");
      await expect(tip).toContainText(name);
      await expect(tip).toContainText("。");
      await page.mouse.move(0, 0);
      await expect(tip).toHaveCount(0);
    }
  });

  test("the button for cutting at the playhead cuts", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await panel(page).getByRole("button", { name: "在播放头切割" }).click();
    await expect(clips(page)).toHaveCount(2);
  });

  test("the line of the playhead starts at its handle, under the timecodes of the ruler", async ({
    page,
  }) => {
    /** Where the line of the playhead of a view and its handle are, from the top of the view. */
    const measure = async (where: Locator, name: string) => {
      const area = await boxOf(where.getByRole("group", { name, exact: true }));
      const line = where.getByRole("slider", { name: "播放头" });
      const box = await boxOf(line);
      const handle = await line.evaluate((element) => {
        const style = getComputedStyle(element, "::before");
        return { top: parseFloat(style.top), height: parseFloat(style.height) };
      });
      // The handle is in the lower part of the ruler, and the line goes down from it to the end.
      expect(box.y - area.y).toBeCloseTo(16, 0);
      expect(box.y + box.height).toBeCloseTo(area.y + area.height, 0);
      // Its dark edge is a pixel outside of it.
      expect(handle.top).toBe(-1);
      expect(16 + handle.top + handle.height).toBeLessThanOrEqual(29);
    };
    await addColor(page);
    await settle(page);
    await stage(page).focus();
    for (const key of ["", "=", "=", "-", "-", "-"]) {
      if (key) await page.keyboard.press(key);
      await measure(panel(page), "时间轴");
    }
    await panel(page).screenshot({ path: test.info().outputPath("playhead.png") });
    await showTab(page, "keyframes");
    await measure(content(page, "keyframes"), "关键帧");
  });

  test("the playhead turns into the snap line when a clip sticks to it", async ({ page }) => {
    await addColor(page);
    await stage(page).focus();
    await page.keyboard.press("Home");
    for (let step = 0; step < 3; step++) await page.keyboard.press("Shift+ArrowRight");
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    const area = await boxOf(stage(page));
    await page.mouse.click(area.x + 600, area.y + 10);
    const line = await boxOf(playhead(page));
    const clip = clips(page).nth(1);
    const box = await boxOf(clip);
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 40, y);
    await page.mouse.down();
    await page.mouse.move(line.x + 40 + 3, y, { steps: 8 });
    await expect(playhead(page)).toHaveCSS("background-color", "rgb(247, 247, 247)");
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });
});

test.describe("a trackpad", () => {
  const swipe = (page: Page, deltaX: number, deltaY: number, ctrlKey = false) =>
    stage(page).evaluate(
      (element, init) => {
        for (let step = 0; step < 6; step++) {
          const event = new WheelEvent("wheel", { ...init, bubbles: true, cancelable: true });
          element.dispatchEvent(event);
        }
      },
      { deltaX, deltaY, ctrlKey },
    );

  test.beforeEach(async ({ page }) => {
    for (let index = 0; index < 6; index++) {
      await panel(page).getByRole("button", { name: "添加轨道" }).click();
      await page.getByRole("menuitem", { name: "音频轨道" }).click();
    }
    await addColor(page, 2);
    await page.keyboard.press("Home");
    await settle(page);
  });

  test("moves up and down with two fingers, where a wheel goes sideways", async ({ page }) => {
    const header = trackHeader(page, "音频 1");
    const before = await boxOf(header);
    await swipe(page, 0, 9);
    await expect.poll(async () => (await boxOf(header)).y).toBeLessThan(before.y);
  });

  test("moves both ways at once, in any direction, without keeping to an axis", async ({
    page,
  }) => {
    await panel(page).getByRole("button", { name: "放大" }).click();
    await panel(page).getByRole("button", { name: "放大" }).click();
    await settle(page);
    const header = trackHeader(page, "音频 1");
    const sideways = panel(page).getByRole("scrollbar", { name: "时间轴横向滚动条" });
    const before = await boxOf(header);
    // Slanted steps that are not whole, as fingers take them.
    await swipe(page, 6.5, 4.5);
    await expect.poll(async () => (await boxOf(header)).y).toBeLessThan(before.y);
    await expect(sideways).not.toHaveAttribute("aria-valuenow", "0");
    const across = Number(await sideways.getAttribute("aria-valuenow"));
    const down = (await boxOf(header)).y;
    // And back the other way, straight away.
    await swipe(page, -3.5, -2.5);
    await expect.poll(async () => (await boxOf(header)).y).toBeGreaterThan(down);
    await expect
      .poll(async () => Number(await sideways.getAttribute("aria-valuenow")))
      .toBeLessThan(across);
  });

  test("zooms with a pinch", async ({ page }) => {
    const before = await boxOf(clips(page).first());
    await swipe(page, 0, -9, true);
    await settle(page);
    const after = await boxOf(clips(page).first());
    expect(after.width).toBeGreaterThan(before.width);
  });
});

test.describe("a touch screen", () => {
  test.use({ hasTouch: true });

  async function touch(page: Page, points: readonly (readonly [number, number])[]) {
    const client = await page.context().newCDPSession(page);
    const [first, ...rest] = points as [[number, number], ...[number, number][]];
    const at = ([x, y]: readonly [number, number]) => ({ x, y });
    await client.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [at(first)],
    });
    for (const point of rest) {
      await client.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [at(point)],
      });
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  test.beforeEach(async ({ page }) => {
    // Longer than its clip, for something to scroll to.
    await setLength(page);
    await addColor(page);
    await page.keyboard.press("Home");
    await panel(page).getByRole("button", { name: "放大" }).click();
    await settle(page);
  });

  test("selects with a tap, and a swipe moves the view and not the clip", async ({ page }) => {
    const clip = clips(page).first();
    await page.keyboard.press("Escape");
    await stage(page).focus();
    await page.keyboard.press("Escape");
    await expect(clip).toHaveAttribute("aria-selected", "false");
    const [x, y] = await middleOf(clip);
    await touch(page, [[x, y]]);
    await expect(clip).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    const label = await labelOf(clip);
    await touch(page, [
      [x, y],
      [x - 100, y],
      [x - 200, y],
    ]);
    await expect(
      panel(page).getByRole("scrollbar", { name: "时间轴横向滚动条" }),
    ).not.toHaveAttribute("aria-valuenow", "0");
    expect(await labelOf(clip)).toBe(label);
  });

  test("moves a clip that is selected", async ({ page }) => {
    const clip = clips(page).first();
    const [x, y] = await middleOf(clip);
    await touch(page, [
      [x, y],
      [x + 100, y],
      [x + 200, y],
    ]);
    await expect.poll(() => labelOf(clip)).not.toContain("0:00/00 到");
  });
});

test.describe("the input mode", () => {
  test("shows in the status bar and can be chosen, or left to the editor", async ({ page }) => {
    await addColor(page);
    const button = page.getByRole("button", { name: /^输入方式/ });
    await expect(button).toHaveAccessibleName("输入方式：鼠标");
    await button.click();
    await page.getByRole("radio", { name: /^触控板/ }).click();
    await expect(button).toHaveAccessibleName("输入方式：触控板");
    await button.click();
    await expect(page.getByRole("radio", { name: /^触控板/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.getByRole("radio", { name: /^自动识别/ }).click();
    await expect(button).toHaveAccessibleName("输入方式：鼠标");
  });
});

test.describe("the toolbar", () => {
  test("starts its tools where the timeline starts", async ({ page }) => {
    const tools = await boxOf(panel(page).getByRole("group", { name: "工具", exact: true }));
    const area = await boxOf(stage(page));
    expect(Math.abs(tools.x - area.x)).toBeLessThanOrEqual(1);
  });

  test("keeps them there when the track headers get wider", async ({ page }) => {
    const divider = panel(page).getByRole("separator", { name: "调整轨道头宽度" });
    const [x, y] = await middleOf(divider);
    await drag(page, [x, y], [x + 80, y]);
    await settle(page);
    const tools = await boxOf(panel(page).getByRole("group", { name: "工具", exact: true }));
    const area = await boxOf(stage(page));
    expect(Math.abs(tools.x - area.x)).toBeLessThanOrEqual(1);
  });

  test("the track headers can get wider", async ({ page }) => {
    const divider = panel(page).getByRole("separator", { name: "调整轨道头宽度" });
    const before = await boxOf(stage(page));
    const [x, y] = await middleOf(divider);
    await drag(page, [x, y], [x + 80, y]);
    await expect.poll(async () => (await boxOf(stage(page))).x).toBeGreaterThan(before.x + 60);
  });

  test("keeps tools, switches and actions apart", async ({ page }) => {
    const zone = (name: string) => panel(page).getByRole("group", { name, exact: true });
    // Two tools, and the four that trim behind one button with an arrow.
    await expect(zone("工具").getByRole("button")).toHaveCount(4);
    await expect(zone("开关").getByRole("button")).toHaveCount(4);
    await expect(zone("操作").getByRole("button", { name: "在播放头切割" })).toBeVisible();
  });

  test("showing everything twice goes back to the zoom from before", async ({ page }) => {
    await addColor(page, 2);
    await page.keyboard.press("Home");
    await panel(page).getByRole("slider", { name: "缩放" }).fill("0.4");
    await settle(page);
    const before = await boxOf(clips(page).first());
    const fit = panel(page).getByRole("button", { name: "显示全部" });
    await fit.click();
    await settle(page);
    expect((await boxOf(clips(page).first())).width).toBeLessThan(before.width);
    await fit.click();
    await settle(page);
    expect((await boxOf(clips(page).first())).width).toBeCloseTo(before.width, 0);
  });
});

test.describe("the preview", () => {
  const preview = (page: Page) => content(page, "preview");

  // Moments up to ten seconds, whatever is on the timeline.
  test.beforeEach(async ({ page }) => {
    await setLength(page);
  });

  test("plays, pauses and steps through frames", async ({ page }) => {
    await preview(page).getByRole("button", { name: "下一帧" }).click();
    await expect(timecode(page)).toHaveText("0:00/01");
    await preview(page).getByRole("button", { name: "上一帧" }).click();
    await expect(timecode(page)).toHaveText("0:00/00");
    await preview(page).getByRole("button", { name: "播放" }).click();
    await expect(timecode(page)).not.toHaveText("0:00/00");
    await preview(page).getByRole("button", { name: "暂停" }).click();
    const stopped = await timecode(page).textContent();
    await page.waitForTimeout(200);
    await expect(timecode(page)).toHaveText(stopped ?? "");
    await expect(preview(page).getByText("| 0:10/00")).toBeVisible();
  });

  test("Space plays from the timeline, and goes on with the timeline tab hidden", async ({
    page,
  }) => {
    await stage(page).focus();
    await page.keyboard.press("Space");
    await showTab(page, "problems");
    await expect(timecode(page)).not.toHaveText("0:00/00");
    const running = await timecode(page).textContent();
    await expect(timecode(page)).not.toHaveText(running ?? "");
  });

  test("the arrow keys step through frames there too", async ({ page }) => {
    await content(page, "preview").click();
    await page.keyboard.press("ArrowRight");
    await expect(timecode(page)).toHaveText("0:00/01");
  });
});

test.describe("the status bar", () => {
  const bar = (page: Page) => page.getByRole("contentinfo");

  test("changes the frame rate from a list, and the ruler follows", async ({ page }) => {
    await setLength(page);
    await bar(page).getByRole("button", { name: "项目帧率" }).click();
    await page.getByRole("dialog").getByRole("radio", { name: "24", exact: true }).click();
    // What changing it comes to is asked first, as in the project properties.
    await page.locator("dialog[open]").getByRole("button", { name: "改成 24" }).click();
    await expect(bar(page).getByRole("button", { name: "项目帧率" })).toHaveText("24 帧");
    await stage(page).focus();
    await page.keyboard.press("End");
    await expect(timecode(page)).toHaveText("0:10/00");
    await page.keyboard.press("ArrowLeft");
    await expect(timecode(page)).toHaveText("0:09/23");
  });

  test("takes a frame rate of one's own, and says so when it is no rate", async ({ page }) => {
    await bar(page).getByRole("button", { name: "项目帧率" }).click();
    const bubble = page.getByRole("dialog", { name: "项目帧率" });
    await bubble.getByLabel("自定义").fill("快");
    await page.keyboard.press("Enter");
    await expect(bubble.getByText("帧率要写成大于 0 的数字")).toBeVisible();
    await bubble.getByLabel("自定义").fill("48");
    await bubble.getByRole("button", { name: "应用" }).click();
    await expect(bubble).toHaveCount(0);
    await page.locator("dialog[open]").getByRole("button", { name: "改成 48" }).click();
    await expect(bar(page).getByRole("button", { name: "项目帧率" })).toHaveText("48 帧");
  });

  test("changes the time and the length in a bubble", async ({ page }) => {
    await bar(page).getByRole("button", { name: "当前时间和总时长" }).click();
    await page.getByRole("textbox", { name: "总时长" }).fill("20");
    await page.getByRole("textbox", { name: "当前时间" }).fill("0:02/00");
    await page.keyboard.press("Enter");
    await expect(timecode(page)).toHaveText("0:02/00");
    await expect(bar(page).getByRole("button", { name: "当前时间和总时长" })).toHaveText(
      "0:02/00 | 0:20/00",
    );
  });

  test("says so when a time makes no sense, and Escape leaves it", async ({ page }) => {
    await bar(page).getByRole("button", { name: "当前时间和总时长" }).click();
    await page.getByRole("textbox", { name: "当前时间" }).fill("很快");
    await page.keyboard.press("Enter");
    await expect(page.getByText("时间要写成")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("textbox", { name: "当前时间" })).toHaveCount(0);
    await expect(timecode(page)).toHaveText("0:00/00");
  });

  test("a bubble goes away with Escape and with a click elsewhere", async ({ page }) => {
    const opener = bar(page).getByRole("button", { name: "项目帧率" });
    await opener.click();
    await expect(page.getByRole("dialog", { name: "项目帧率" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    await page.mouse.click(700, 200);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("leaves the version to the about box", async ({ page, devPage }) => {
    // The site has a version of its own, which only the release knows.
    const version = devPage ? "dev" : String.raw`\d+\.\d+\.\d+`;
    // The title bar has it only on the start page: beside a project it is about the project.
    await expect(bar(page).getByText(new RegExp(version))).toHaveCount(0);
    await expect(page.getByRole("banner").getByText(new RegExp(version))).toHaveCount(0);
    await page.getByRole("button", { name: "帮助" }).click();
    await page.getByRole("menuitem", { name: "关于 AnimaQuill" }).click();
    // The group "关于" of the settings.
    const settings = page.getByTestId("settings");
    await expect(settings.getByTestId("settings-version")).toHaveText(new RegExp(`^${version}$`));
    await settings.getByRole("button", { name: "关闭设置" }).click();
    await expect(settings).toBeHidden();
  });
});

test.describe("the zoom slider", () => {
  test("gives the keys back after it was used with the mouse", async ({ page }) => {
    await addColor(page);
    await page.keyboard.press("Home");
    await settle(page);
    await page.mouse.click(...(await middleOf(clips(page).first())));
    await panel(page).getByRole("slider", { name: "缩放" }).click();
    await page.keyboard.press("ArrowRight");
    await expect(timecode(page)).toHaveText("0:00/01");
    await page.keyboard.press("Delete");
    await expect(clips(page)).toHaveCount(0);
  });

  test("moves with the arrow keys when the keyboard got there", async ({ page }) => {
    const slider = panel(page).getByRole("slider", { name: "缩放" });
    await slider.focus();
    const before = await slider.inputValue();
    await page.keyboard.press("ArrowRight");
    await expect(slider).not.toHaveValue(before);
    await expect(timecode(page)).toHaveText("0:00/00");
  });
});

test.describe("as part of the editor", () => {
  test("keeps its state when the tab moves to another group", async ({ page }) => {
    await addColor(page);
    await expect(timecode(page)).toHaveText("0:05/00");
    const from = await middleOf(tab(page, "timeline"));
    const target = await middleOf(tab(page, "preview"));
    await drag(page, from, target, 12);
    await expect(clips(page)).toHaveCount(1);
    await expect(timecode(page)).toHaveText("0:05/00");
  });

  test("comes back when its tab is shown again", async ({ page }) => {
    await addColor(page);
    await showTab(page, "problems");
    await showTab(page, "timeline");
    await expect(clips(page)).toHaveCount(1);
    await expect(timecode(page)).toHaveText("0:05/00");
  });

  test("fits when the window changes", async ({ page }) => {
    await addColor(page);
    await page.setViewportSize({ width: 900, height: 600 });
    await settle(page);
    const area = await boxOf(stage(page));
    const size = await panel(page)
      .locator("canvas")
      .evaluate((canvas) => {
        const element = canvas as HTMLCanvasElement;
        return { width: element.width, height: element.height };
      });
    expect(size.width).toBe(Math.round(area.width));
    expect(size.height).toBe(Math.round(area.height));
    expect(area.x + area.width).toBeLessThanOrEqual(900);
  });

  test("is shown in every layout with what it has", async ({ page }) => {
    await addColor(page);
    await chooseLayout(page, "音频");
    await expect(panel(page)).toBeVisible();
    await expect(clips(page)).toHaveCount(1);
  });

  test("shows the clips of the project that is open", async ({ page }) => {
    await addColor(page);
    await page.getByRole("banner").getByRole("button", { name: "文件" }).click();
    await page.getByRole("menuitem", { name: "新建项目" }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("另一个");
    await page.keyboard.press("Enter");
    await waitSaved(page);
    await showTab(page, "timeline");
    await expect(clips(page)).toHaveCount(0);
    await expect(timecode(page)).toHaveText("0:00/00");
  });

  test("lists its shortcuts with the others", async ({ page }) => {
    await page.keyboard.press("F1");
    await page.getByRole("combobox", { name: "命令面板" }).fill("快捷键");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-action="timeline.split"]').getByText("Ctrl+K")).toBeVisible();
  });
});

test.describe("on a high density screen", () => {
  test.use({ deviceScaleFactor: 2 });

  test("draws with all the pixels the screen has", async ({ page }) => {
    await addColor(page);
    await settle(page);
    const canvas = panel(page).locator("canvas");
    const area = await boxOf(canvas);
    const width = await canvas.evaluate((element) => (element as HTMLCanvasElement).width);
    expect(width).toBe(Math.round(area.width * 2));
  });
});

test.describe("the time format", () => {
  test("is explained when the mouse rests on it", async ({ page }) => {
    await content(page, "preview").locator("output").hover();
    await expect(page.getByText("格式：(小时):分:秒/帧")).toBeVisible();
  });
});
