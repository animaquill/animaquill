import type { Locator, Page } from "@playwright/test";
import { addAnthropic, closeSettings } from "./ai-support.ts";
import { content, expect, group, tab, test, showTab } from "./support.ts";

// Where panels go from the view menu, and what the menu says about them.

const viewMenu = (page: Page) => page.getByRole("menu", { name: "视图" });
const viewItem = (page: Page, name: string) =>
  viewMenu(page).getByRole("menuitem", { name, exact: true });

async function chooseFromView(page: Page, name: string) {
  await page.getByRole("button", { name: "视图", exact: true }).click();
  await viewItem(page, name).click();
  await expect(viewMenu(page)).toHaveCount(0);
}

async function close(page: Page, ...types: string[]) {
  for (const type of types) {
    await tab(page, type).click({ button: "middle" });
    await expect(tab(page, type)).toHaveCount(0);
  }
}

async function box(locator: Locator) {
  const value = await locator.boundingBox();
  if (!value) throw new Error("Element has no box");
  return value;
}

/**
 * The layout of the first rows of the table: preview; assets, text, files; timeline, keyframes;
 * properties, chat.
 */
async function tableLayout(page: Page) {
  await close(page, "problems");
  // The files come from the view menu, to the other lists.
  await showTab(page, "assets");
  await chooseFromView(page, "文件");
  await expect(group(page, "files").locator("[data-tab]")).toHaveCount(3);
  await expect(group(page, "timeline").locator("[data-tab]")).toHaveCount(2);
  await expect(group(page, "properties").locator("[data-tab]")).toHaveCount(2);
}

test("the view menu ticks the panels that are open, and says so", async ({ page }) => {
  await page.getByRole("button", { name: "视图", exact: true }).click();
  // Behind another tab is open too.
  for (const name of ["预览", "问题", "聊天"]) {
    await expect(viewItem(page, name)).toHaveAccessibleDescription("已打开");
    await expect(viewItem(page, name).locator("svg")).toHaveCount(1);
  }
  await expect(viewItem(page, "运行情况")).not.toHaveAccessibleDescription("已打开");
  await expect(viewItem(page, "运行情况").locator("svg")).toHaveCount(0);
  // Only says how things are: it is no checkbox.
  await expect(viewMenu(page).getByRole("menuitemcheckbox")).toHaveCount(0);
  await page.keyboard.press("Escape");

  await close(page, "preview");
  await page.getByRole("button", { name: "视图", exact: true }).click();
  await expect(viewItem(page, "预览")).not.toHaveAccessibleDescription("已打开");
  await viewItem(page, "运行情况").click();
  await page.getByRole("button", { name: "视图", exact: true }).click();
  await expect(viewItem(page, "运行情况")).toHaveAccessibleDescription("已打开");
});

test("fades, the transitions of sound, open from the view menu and the palette next to transitions", async ({
  page,
}) => {
  await page.getByRole("button", { name: "视图", exact: true }).click();
  // In the menu right after transitions, and in no layout before people open it.
  const names = await viewMenu(page).getByRole("menuitem").allTextContents();
  expect(names.indexOf("声音淡化")).toBe(names.indexOf("转场") + 1);
  await expect(viewItem(page, "声音淡化")).not.toHaveAccessibleDescription("已打开");
  await viewMenu(page).screenshot({ path: test.info().outputPath("view-menu.png") });
  await page.keyboard.press("Escape");
  // It goes where transitions go, which are made for the same room.
  await chooseFromView(page, "转场");
  await chooseFromView(page, "声音淡化");
  await expect(group(page, "transitions").locator('[data-tab="fades"]')).toHaveCount(1);
  await expect(content(page, "fades")).toBeVisible();
  // And from the palette.
  await close(page, "fades");
  await page.locator("header").getByRole("button", { name: "命令面板" }).click();
  const input = page.getByRole("combobox", { name: "命令面板" });
  await input.fill("声音淡化");
  await expect(
    page.getByRole("dialog", { name: "命令面板" }).getByRole("option").first(),
  ).toContainText("打开选项卡：声音淡化");
  await page.keyboard.press("Enter");
  await expect(content(page, "fades")).toBeVisible();
  await expect(group(page, "transitions").locator('[data-tab="fades"]')).toHaveCount(1);
});

test("the view menu ends with the settings and the keys", async ({ page }) => {
  await page.getByRole("button", { name: "视图", exact: true }).click();
  await expect(viewMenu(page).getByRole("menuitem").last()).toHaveText("快捷键…");
  await viewItem(page, "快捷键…").click();
  await expect(page.getByTestId("settings-keys")).toBeVisible();
});

test("14: a ticked panel behind another tab comes to the front with the keyboard in it", async ({
  page,
}) => {
  // With a service, the chat has its box to put the keyboard in.
  await addAnthropic(page, "sk-ant-test-0123456789abcdefSECRET", "claude-test");
  await closeSettings(page);
  await showTab(page, "properties");
  await expect(content(page, "chat")).toBeHidden();
  await chooseFromView(page, "聊天");
  await expect(tab(page, "chat")).toHaveCount(1);
  await expect(content(page, "chat")).toBeVisible();
  await expect(group(page, "properties").locator('[data-tab="chat"]')).toHaveCount(1);
  await expect(page.getByTestId("chat-input")).toBeFocused();
  // Again, while it is in front: still there, still focused.
  await showTab(page, "properties");
  await chooseFromView(page, "聊天");
  await chooseFromView(page, "聊天");
  await expect(content(page, "chat")).toBeVisible();
  await expect(page.getByTestId("chat-input")).toBeFocused();
});

test("1: what people pick from opens with the assets, and the preview stays in sight", async ({
  page,
}) => {
  await tableLayout(page);
  // Also what a layout has from the start, once it was closed.
  await close(page, "text");
  // Used last or not.
  await showTab(page, "preview");
  for (const [name, type] of [
    ["文字", "text"],
    ["转场", "transitions"],
    ["声音淡化", "fades"],
    ["效果", "effects"],
    ["声音效果", "soundEffects"],
  ] as const) {
    await chooseFromView(page, name);
    await expect(group(page, "assets").locator(`[data-tab="${type}"]`)).toHaveCount(1);
    await expect(content(page, type)).toBeVisible();
    await expect(content(page, "preview")).toBeVisible();
  }
});

test("1b: no panel of the view menu covers the preview, in any layout", async ({ page }) => {
  test.setTimeout(120_000);
  const named = [
    ["文件", "files"],
    ["素材", "assets"],
    ["文字", "text"],
    ["转场", "transitions"],
    ["声音淡化", "fades"],
    ["效果", "effects"],
    ["声音效果", "soundEffects"],
    ["代码", "code"],
    ["属性", "properties"],
    ["混音器", "mixer"],
    ["聊天", "chat"],
    ["时间轴", "timeline"],
    ["关键帧", "keyframes"],
    ["问题", "problems"],
    ["导出", "exports"],
    ["运行情况", "performance"],
  ] as const;
  const layouts = page.getByRole("radiogroup", { name: "布局" }).getByRole("radio");
  const count = await layouts.count();
  for (let at = 0; at < count; at++) {
    await layouts.nth(at).click();
    await showTab(page, "preview");
    for (const [name, type] of named) {
      if ((await tab(page, type).count()) > 0) continue;
      await chooseFromView(page, name);
      await expect(content(page, type), `${at} ${type}`).toBeVisible();
      await expect(content(page, "preview"), `${at} ${type}`).toBeVisible();
    }
  }
});

test("2: the mixer goes into the tall group used last", async ({ page }) => {
  await tableLayout(page);
  await showTab(page, "files");
  await showTab(page, "chat");
  await chooseFromView(page, "混音器");
  await expect(group(page, "chat").locator('[data-tab="mixer"]')).toHaveCount(1);
  await expect(content(page, "mixer")).toBeVisible();
  // And the other way round, which is row 3.
  await close(page, "mixer");
  await showTab(page, "files");
  await chooseFromView(page, "混音器");
  await expect(group(page, "files").locator('[data-tab="mixer"]')).toHaveCount(1);
});

test("7: without a group below, the timeline opens a new one there", async ({ page }) => {
  await close(page, "timeline", "keyframes", "problems");
  await chooseFromView(page, "时间轴");
  const timeline = await box(group(page, "timeline"));
  const preview = await box(group(page, "preview"));
  const left = await box(group(page, "assets"));
  expect(timeline.y).toBeGreaterThanOrEqual(preview.y + preview.height - 1);
  expect(timeline.y).toBeGreaterThanOrEqual(left.y + left.height - 1);
  await expect(group(page, "timeline").locator("[data-tab]")).toHaveCount(1);
});

test("8: assets open on the left again, also when the chat shares the group of the preview", async ({
  page,
}) => {
  await close(page, "assets", "text");
  // The chat into the group of the preview.
  const strip = await box(group(page, "preview").locator(".dv-tabs-container"));
  const from = await box(tab(page, "chat"));
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y + 10, { steps: 3 });
  await page.mouse.move(strip.x + strip.width / 2 + 5, strip.y + strip.height / 2 + 5, {
    steps: 10,
  });
  await page.mouse.up();
  await expect(group(page, "preview").locator('[data-tab="chat"]')).toHaveCount(1);

  await chooseFromView(page, "素材");
  await expect(group(page, "assets").locator("[data-tab]")).toHaveCount(1);
  const assets = await box(group(page, "assets"));
  expect(assets.x + assets.width).toBeLessThanOrEqual((await box(group(page, "preview"))).x + 1);
  await expect(content(page, "assets")).toBeVisible();
  await expect(content(page, "chat")).toBeVisible();
});

test("12: code opens in a column of its own to the right of the preview", async ({ page }) => {
  await chooseFromView(page, "代码");
  await expect(group(page, "preview").locator('[data-tab="code"]')).toHaveCount(0);
  const preview = await box(group(page, "preview"));
  const code = await box(group(page, "code"));
  expect(code.x).toBeGreaterThanOrEqual(preview.x + preview.width - 1);
  await expect(content(page, "preview")).toBeVisible();
  await expect(content(page, "code")).toBeVisible();
});
