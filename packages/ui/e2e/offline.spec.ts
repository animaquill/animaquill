import type { Page } from "@playwright/test";
import { content, expect, newAsset, scenePicker, showTab, tab, test } from "./support.ts";

/**
 * Without a network after the editor is there, or with the files of its version gone from the site:
 * nothing goes down, what is missing says so, and most of it is here already.
 */

const clips = (page: Page) => content(page, "timeline").getByRole("option");

async function openPicker(page: Page) {
  await showTab(page, "assets");
  await content(page, "assets").getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("menuitem", { name: "场景", exact: true }).click();
}

/** Whether the page got a file whose name starts like this. */
const got = (page: Page, name: string) =>
  page.evaluate(
    (start) =>
      performance.getEntriesByType("resource").some(({ name: url }) => url.includes(`/${start}`)),
    name,
  );

test("a panel that does not come says so, the editor stays, and it opens once it can", async ({
  page,
  problems,
}) => {
  // Before the editor gets it ahead of time.
  const file = /\/assets\/(ScenePicker|TemplatePicture)-[^/]*\.(js|css)/;
  await page.route(file, (route) => route.abort());
  await page.reload();
  await expect(tab(page, "preview")).toBeVisible();
  await openPicker(page);
  await expect(page.getByText(/这一部分没有加载出来/)).toBeVisible();
  await expect(scenePicker(page)).toHaveCount(0);
  await expect(tab(page, "timeline")).toBeVisible();
  // A blank scene needs none of it, and neither does anything else.
  await page.unroute(file);
  await openPicker(page);
  await expect(scenePicker(page)).toBeVisible();
  // With its styles: they are files of their own, which the build asks for only once.
  await expect(scenePicker(page)).toHaveCSS("overflow", "hidden");
  await scenePicker(page).getByRole("option").nth(1).click();
  await expect(clips(page)).toHaveCount(1);
  for (const problem of problems) expect(problem).toMatch(/net::ERR_FAILED/);
  problems.length = 0;
});

test("scenes and titles work when the network goes", async ({ page, context, problems }) => {
  // What people use next comes while they do nothing.
  await expect.poll(() => got(page, "fonts/noto-sans-sc"), { timeout: 60_000 }).toBe(true);
  await context.setOffline(true);
  await openPicker(page);
  await expect(scenePicker(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await newAsset(page, "场景");
  await expect(clips(page)).toHaveCount(1);
  await showTab(page, "timeline");
  await page.keyboard.press("t");
  await page.keyboard.type("断网也能写");
  await page.keyboard.press("Escape");
  await expect(clips(page).and(page.getByRole("option", { name: "断网也能写" }))).toHaveCount(1);
  // The name of its font is a picture, which does not come: it is there in words.
  await expect(
    content(page, "properties").getByText("思源黑体", { exact: true }).first(),
  ).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("offline-font.png") });
  await context.setOffline(false);
  // The small pictures of the templates, of the names of fonts and of the styles of text (`painter`,
  // `samples`) come when they show, and which characters the fonts have (`shapes`) only warns of
  // some: none is in the way.
  for (const problem of problems)
    expect(problem).toMatch(
      /\.(webp|webm)$|\/fonts\/[^/]*\.svg$|\/(shapes|painter|samples|text-painter)-[^/]*\.js$/,
    );
  problems.length = 0;
});
