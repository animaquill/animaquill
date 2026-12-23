import type { Locator } from "@playwright/test";
import { clickFirstClip } from "./scene-support.ts";
import {
  chooseFromMenu,
  content,
  createProject,
  expect,
  group,
  layoutMenu,
  newAsset,
  tab,
  test,
} from "./support.ts";

/**
 * What somebody new gets, "创作": assets on the left, the picture in the middle, the chat with AI all
 * the way down the right, the timeline below. How it gives way in a narrow window, how the
 * properties come up with a clip, and what people hear who arranged layouts before there was this.
 */

test.use({ withProject: false, layout: "first" });

async function box(locator: Locator) {
  const value = await locator.boundingBox();
  if (!value) throw new Error("Element has no box");
  return value;
}

for (const [width, chatWidth] of [
  [1440, 340],
  [1280, 340],
  [1100, 300],
  [900, 300],
] as const) {
  test(`at ${width} wide there is room for everything`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await createProject(page);
    await expect(layoutMenu(page, "创作")).toBeVisible();
    const chat = await box(group(page, "chat"));
    expect(chat.x + chat.width).toBeGreaterThan(width - 4);
    // What the chat itself gets, its strip of icons aside, which stays one under the pointer.
    expect((await box(content(page, "chat"))).width).toBeGreaterThanOrEqual(chatWidth - 1);
    const icon = tab(page, "chat");
    const strip = (await box(icon)).width;
    await icon.hover();
    await page.waitForTimeout(900);
    expect((await box(icon)).width).toBeCloseTo(strip, 0);
    await page.mouse.move(width / 2, 300);
    // Folded up to its icons in a narrow window, where one click opens it.
    const assets = content(page, "assets");
    if (width < 1280) {
      await expect(assets).toBeHidden();
      await tab(page, "assets").click();
      await expect(assets).toBeVisible();
      await tab(page, "assets").click();
    }
    await expect(content(page, "timeline")).toBeVisible();
    const preview = await box(content(page, "preview"));
    expect(preview.width).toBeGreaterThan(280);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}

test("gives way as the window gets narrow, and comes back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await createProject(page);
  const assets = content(page, "assets");
  await expect(assets).toBeVisible();
  const before = [(await box(group(page, "chat"))).width, (await box(assets)).width];
  for (const width of [1100, 900]) await page.setViewportSize({ width, height: 800 });
  await expect(assets).toBeHidden();
  // The tools of the timeline give way to each other too.
  const toolbar = content(page, "timeline").getByRole("toolbar", { name: "时间轴工具" });
  const zoom = await box(toolbar.getByRole("group", { name: "缩放" }));
  const tools = await box(toolbar.getByRole("group", { name: "操作" }));
  expect(tools.x + tools.width).toBeLessThanOrEqual(zoom.x);
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(assets).toBeVisible();
  const isAsBefore = async () => {
    const now = [(await box(group(page, "chat"))).width, (await box(assets)).width];
    for (const [index, width] of now.entries())
      expect(Math.abs(width - (before[index] ?? 0))).toBeLessThanOrEqual(3);
  };
  await isAsBefore();
  // And so it is with the next project.
  await chooseFromMenu(page, "文件", "关闭项目");
  await createProject(page, "下一个");
  await expect(assets).toBeVisible();
  await isAsBefore();
});

test("the properties come up with a clip people pick, and nothing covers the chat", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await createProject(page);
  await newAsset(page, "纯色片段");
  // It comes in selected while people are at the assets, which stay until they click it.
  await expect(content(page, "timeline").getByRole("option").first()).toBeVisible();
  await expect(content(page, "assets")).toBeVisible();
  await clickFirstClip(page);
  await expect(content(page, "properties")).toBeVisible();
  await expect(content(page, "chat")).toBeVisible();
  // The keys stay with the timeline.
  await page.keyboard.press("Escape");
  await expect(content(page, "assets")).toBeVisible();
  // Whatever people open, the chat keeps its column.
  for (const [name, type] of [
    ["运行情况", "performance"],
    ["混音器", "mixer"],
  ] as const) {
    await chooseFromMenu(page, "视图", name);
    await expect(content(page, type)).toBeVisible();
  }
  await expect(content(page, "chat")).toBeVisible();
  await expect(group(page, "chat").locator("[data-tab]")).toHaveCount(1);
});

test.describe("somebody who arranged layouts before", () => {
  test.use({ layout: "edit" });

  test("keeps theirs, and hears once of the new one", async ({ page }) => {
    await page.evaluate(() =>
      localStorage.removeItem("aq-offline-animaquill.layout.createOffered"),
    );
    await page.reload();
    await createProject(page);
    await expect(layoutMenu(page, "剪辑")).toBeVisible();
    const offer = page.getByRole("status").filter({ hasText: "创作" });
    await expect(offer).toBeVisible();
    await offer.getByRole("button", { name: "换成创作" }).click();
    await expect(layoutMenu(page, "创作")).toBeVisible();
    await expect(content(page, "chat")).toBeVisible();
    await page.reload();
    await expect(layoutMenu(page, "创作")).toBeVisible();
    await expect(offer).toHaveCount(0);
  });
});
