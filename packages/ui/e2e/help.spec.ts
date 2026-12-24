import type { Page } from "@playwright/test";
import { settingsOf } from "./ai-support.ts";
import { content, expect, needsDevPage, test } from "./support.ts";

/**
 * The help menu, on the start page and beside a project, and "关于" in the settings. The source of
 * what runs and the licenses of others' code have to be there for everyone: AGPL-3.0 and MIT ask it.
 */

const REPOSITORY = "https://github.com/animaquill/animaquill";
const menu = (page: Page) => page.getByRole("menu", { name: "帮助" });
const item = (page: Page, name: string) => menu(page).getByRole("menuitem", { name, exact: true });

async function openHelp(page: Page) {
  await page.locator("header").getByRole("button", { name: "帮助", exact: true }).click();
  await expect(menu(page)).toBeVisible();
}

/** Where a menu item leads outside of the editor, in a tab of its own. */
async function leadsTo(page: Page, name: string): Promise<string> {
  await page.context().route("https://github.com/**", (route) => route.fulfill({ body: "" }));
  await openHelp(page);
  const [opened] = await Promise.all([
    page.context().waitForEvent("page"),
    item(page, name).click(),
  ]);
  await opened.waitForURL(/github/);
  const url = opened.url();
  await opened.close();
  return url;
}

test("has the guide, the keys, what is new, where to say what is wrong, and about", async ({
  page,
  devPage,
}) => {
  await openHelp(page);
  await expect(menu(page).getByRole("menuitem")).toHaveText([
    "使用说明",
    "快捷键",
    // The site has examples, and the development page none.
    ...(devPage ? [] : ["打开示例项目"]),
    "连接电脑上的 AI 工具",
    "更新记录",
    "反馈问题",
    "运行情况",
    "关于 AnimaQuill",
  ]);
  await menu(page).screenshot({ path: test.info().outputPath("help.png") });
  // With the keyboard alone.
  await page.keyboard.press("End");
  await expect(item(page, "关于 AnimaQuill")).toBeFocused();
  await page.keyboard.press("Escape");
  expect(await leadsTo(page, "使用说明")).toBe(`${REPOSITORY}/blob/main/docs/getting-started.md`);
  expect(await leadsTo(page, "更新记录")).toBe(`${REPOSITORY}/releases`);
  expect(await leadsTo(page, "反馈问题")).toBe(`${REPOSITORY}/issues`);
  await openHelp(page);
  await item(page, "运行情况").click();
  await expect(content(page, "performance")).toBeVisible();
  await openHelp(page);
  await item(page, "快捷键").click();
  await expect(page.getByTestId("settings-keys")).toBeVisible();
});

test.describe("on the start page", () => {
  test.use({ withProject: false });

  test("has no panel of a project, and about has the source and the licenses", async ({
    page,
    devPage,
  }) => {
    await openHelp(page);
    await expect(item(page, "使用说明")).toBeVisible();
    await expect(item(page, "运行情况")).toHaveCount(0);
    await item(page, "关于 AnimaQuill").click();
    const about = settingsOf(page);
    await expect(about.getByTestId("settings-version")).toBeVisible();
    // A version that is out leads to the source of that one.
    const source = devPage ? REPOSITORY : new RegExp(`^${REPOSITORY}/tree/v\\d+\\.\\d+\\.\\d+$`);
    await expect(about.locator('[data-setting="about.source"]').getByRole("link")).toHaveAttribute(
      "href",
      source,
    );
    const license = about.locator('[data-setting="about.license"]');
    await expect(license.getByRole("link", { name: "AGPL-3.0" })).toHaveAttribute(
      "href",
      `${REPOSITORY}/blob/main/LICENSE`,
    );
    await expect(license.getByRole("link", { name: "第三方许可" })).toHaveAttribute(
      "href",
      "/THIRD_PARTY_LICENSES.txt",
    );
    await page.screenshot({ path: test.info().outputPath("about.png") });
  });

  test("leads to the source of the build that runs, where it is another one", async ({
    page,
    devPage,
  }) => {
    test.skip(!devPage, needsDevPage("?source=, as a site that changed the editor says it"));
    const source = "https://git.example.org/video/editor/tree/v1.0.0";
    await page.goto(`/?source=${encodeURIComponent(source)}`);
    await openHelp(page);
    await item(page, "关于 AnimaQuill").click();
    const link = settingsOf(page).locator('[data-setting="about.source"]').getByRole("link");
    await expect(link).toHaveAttribute("href", source);
    await expect(link).toHaveText("git.example.org/video/editor/tree/v1.0.0");
  });

  test("lists the examples where there are any", async ({ page }) => {
    const example = (id: string, kind: string, name: string) => ({
      id,
      kind,
      name,
      cover: "cover.png",
      files: ["animaquill.json"],
    });
    await page.route("**/examples/**", (route) =>
      route.request().url().endsWith("index.json")
        ? route.fulfill({
            json: {
              version: 1,
              examples: [
                example("a", "template", "三十秒讲一件事"),
                example("b", "example", "勾股定理"),
              ],
            },
          })
        : route.fulfill({
            contentType: "image/svg+xml",
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"/>',
          }),
    );
    await page.reload();
    await expect(page.getByRole("region", { name: "从示例开始" })).toBeVisible();
    await openHelp(page);
    await item(page, "打开示例项目").click();
    await expect(page.getByRole("menuitem", { name: "勾股定理" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "三十秒讲一件事" })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("examples.png") });
  });
});
