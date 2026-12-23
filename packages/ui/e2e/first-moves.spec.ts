import type { Page } from "@playwright/test";
import { clips, panel as properties } from "./property-helpers.ts";
import {
  content,
  createProject,
  devPageOnly,
  expect,
  resourcesIn,
  showTab,
  test,
} from "./support.ts";

/** What somebody may do first in a project with nothing in it, on the layout they begin with. */

devPageOnly("window.aqState");
test.use({ withProject: false, layout: "first" });

const fonts = (page: Page) =>
  page.evaluate(() => {
    const { assets } = (window as unknown as { aqState(): { assets?: object } }).aqState();
    return Object.keys(assets ?? {});
  });
const status = (page: Page) => page.getByRole("contentinfo");

test.beforeEach(({ page }) => createProject(page));

test("T types a title, which has its font in the project, and its properties beside it", async ({
  page,
}) => {
  await page.keyboard.press("t");
  await expect(clips(page)).toHaveCount(1);
  // All of the groups have their rows, also as the tab only came up with the clip.
  await expect(properties(page).getByRole("group", { name: "字号", exact: true })).toBeVisible();
  await page.keyboard.type("你好，世界");
  await page.keyboard.press("Escape");
  await expect(clips(page).first()).toHaveAccessibleName(/^你好，世界/);
  await expect.poll(() => fonts(page), { timeout: 30_000 }).toEqual(["font-noto-sans-sc"]);
  await expect(
    status(page).getByRole("button", { name: "问题：0 个错误，0 个警告" }),
  ).toBeVisible();
  // The words with their font are one step, and the title before them another.
  await page.keyboard.press("Control+z");
  await expect.poll(() => fonts(page)).toEqual([]);
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(0);
});

test("music goes in from the start, for half a minute, and with one undo out again", async ({
  page,
}) => {
  await showTab(page, "assets");
  await content(page, "assets").getByRole("tab", { name: "内置" }).click();
  await content(page, "assets")
    .getByRole("radio", { name: "声音", exact: true })
    .check({ force: true });
  await resourcesIn(page, "assets").filter({ hasText: "平静" }).first().dblclick();
  await expect(clips(page)).toHaveCount(1);
  await expect(clips(page).first()).toHaveAccessibleName(/0:00\/00 到 0:30\/00/);
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(0);
});

test("a collection of fonts says why it does not come in, and what does", async ({ page }) => {
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  const assets = content(page, "assets");
  await assets.getByRole("button", { name: "导入", exact: true }).first().click();
  await (await chooser).setFiles("e2e/fixtures/fonts/blocks.ttc");
  await expect(page.getByText("“blocks.ttc”是字体合集，浏览器读不了")).toBeVisible();
  expect(await fonts(page)).toEqual([]);
});
