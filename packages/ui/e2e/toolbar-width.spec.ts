import type { Page } from "@playwright/test";
import { clips } from "./property-helpers.ts";
import { content, createProject, devPageOnly, expect, pickScene, test } from "./support.ts";
import { execute } from "./undo-support.ts";

/** The tools of the timeline in a window that gets narrow, with a clip that brings all of them. */

test.use({ withProject: false, layout: "first" });

devPageOnly("window.aqState and window.aqExecute");

const bar = (page: Page) => content(page, "timeline").getByRole("toolbar", { name: "时间轴工具" });

/** The buttons there are to see, from the left edge of the toolbar, and how wide it is. */
const tools = (page: Page) =>
  bar(page).evaluate((element) => {
    const { left, width } = element.getBoundingClientRect();
    const shown = [...element.querySelectorAll("button, input")].flatMap((tool) => {
      const box = tool.getBoundingClientRect();
      if (box.width === 0) return [];
      return [
        { name: tool.getAttribute("aria-label"), from: box.left - left, to: box.right - left },
      ];
    });
    return { width, shown };
  });

async function withClip(page: Page) {
  await page.setViewportSize({ width: 1440, height: 800 });
  await createProject(page);
  await page.getByRole("button", { name: "新建场景" }).click();
  await pickScene(page, "标题开场");
  await expect(clips(page)).toHaveCount(1);
  const clip = await page.evaluate(() => {
    const { timelines } = (
      window as unknown as { aqState(): { timelines: Record<string, { clips: object }> } }
    ).aqState();
    return Object.keys(timelines["main"]?.clips ?? {})[0];
  });
  const params = { timeline: "main", clips: [clip], speed: 1.25 };
  expect(await execute(page, { type: "clip.setSpeed", params })).toBe(true);
  await expect(bar(page).getByRole("button", { name: "定格" })).toBeVisible();
}

for (const words of ["normal", "large"]) {
  test(`none is cut off or on top of another, with ${words} words`, async ({ page }) => {
    await withClip(page);
    if (words === "large") {
      await page.evaluate(() => document.documentElement.setAttribute("data-font-size", "large"));
    }
    const seen = new Set<number>();
    for (let width = 1440; width >= 700; width -= 20) {
      await page.setViewportSize({ width, height: 800 });
      // The columns of the window follow a frame later.
      await page.waitForTimeout(120);
      const { width: room, shown } = await tools(page);
      seen.add(Math.round(room));
      for (const [index, { name, from, to }] of shown.entries()) {
        const where = `${name ?? ""} in a toolbar of ${Math.round(room)}`;
        expect(to, where).toBeLessThanOrEqual(room);
        expect(from, where).toBeGreaterThanOrEqual((shown[index - 1]?.to ?? 0) - 0.5);
      }
    }
    // As narrow as the toolbar gets on this layout, down to where some went into the menu.
    expect(Math.min(...seen)).toBeLessThan(482);
  });
}

test("what does not fit is in a menu, and choosing clips moves no button", async ({ page }) => {
  await withClip(page);
  await page.setViewportSize({ width: 700, height: 800 });
  const more = bar(page).getByRole("button", { name: "更多工具" });
  await expect(more).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "多选", exact: true })).toBeHidden();
  const before = (await tools(page)).shown.filter(({ name }) => name !== "更多工具");
  await more.click();
  const menu = page.getByRole("menu", { name: "更多工具" });
  await expect(menu.getByRole("menuitem", { name: "定格" })).toBeVisible();
  await menu.getByRole("menuitemcheckbox", { name: "多选" }).click();
  await more.click();
  await expect(menu.getByRole("menuitemcheckbox", { name: "多选" })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await content(page, "timeline").getByRole("group", { name: "时间轴", exact: true }).focus();
  await page.keyboard.press("Escape");
  await expect(bar(page).getByRole("button", { name: "变速", exact: true })).toHaveCount(0);
  const { shown } = await tools(page);
  for (const tool of shown.filter(({ name }) => name !== "更多工具")) {
    expect(before).toContainEqual(tool);
  }
});

test("everything is there at once where the window is wide", async ({ page }) => {
  await withClip(page);
  await expect(bar(page).getByRole("button", { name: "更多工具" })).toBeHidden();
  await expect(bar(page).getByRole("button", { name: "多选", exact: true })).toBeVisible();
  await expect(bar(page).getByRole("slider", { name: "缩放" })).toBeVisible();
});
