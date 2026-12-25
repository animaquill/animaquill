import type { Page } from "@playwright/test";
import { projectCard } from "./start-support.ts";
import { chooseFromMenu, content, expect, tab, test } from "./support.ts";

/**
 * A project that opens puts the keyboard on the timeline, a frame or two after the panels come. On
 * a busy page people are in a menu or typing by then, and it has to stay with them.
 */

/** Until the timeline is there, and had the time to take the keyboard. */
async function panelsCame(page: Page): Promise<void> {
  await expect(content(page, "timeline")).toBeVisible();
  // More frames than a panel is waited for, see `focus` in `dock.ts`.
  await page.evaluate(async () => {
    for (let frame = 0; frame < 20; frame += 1) await new Promise(requestAnimationFrame);
  });
}

/** Presses a button of the title bar as soon as the panels begin to come, before any is there. */
async function reloadAndPress(page: Page, name: string): Promise<void> {
  await page.addInitScript((wanted) => {
    const watch = new MutationObserver(() => {
      if (!document.querySelector(".aq-dock")) return;
      watch.disconnect();
      const buttons = [...document.querySelectorAll<HTMLElement>("header button")];
      buttons
        .find((each) => (each.getAttribute("aria-label") ?? each.textContent) === wanted)
        ?.click();
    });
    watch.observe(document, { childList: true, subtree: true });
  }, name);
  await page.reload();
  await panelsCame(page);
}

test("a menu opened while the panels come stays open, until people leave it", async ({ page }) => {
  await reloadAndPress(page, "文件");
  const menu = page.getByRole("menu", { name: "文件", exact: true });
  await expect(menu).toBeFocused();
  // Opened with the mouse, nothing is lit, and the arrows go in.
  await page.keyboard.press("ArrowDown");
  await expect(menu.locator('[role^="menuitem"]:enabled').first()).toBeFocused();
  // Tab goes on to somewhere else, which closes it.
  await page.keyboard.press("Tab");
  await expect(menu).toHaveCount(0);
});

test("a menu opened on the start page stays open as the project comes", async ({ page }) => {
  await chooseFromMenu(page, "文件", "关闭项目");
  await expect(projectCard(page, "测试项目")).toBeVisible();
  // Both in one go, so that the project is never there before the menu.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("main li[data-project] :is(a, button)")?.click();
    [...document.querySelectorAll<HTMLElement>("header button")]
      .find((each) => each.textContent === "文件")
      ?.click();
  });
  await panelsCame(page);
  await expect(page.getByRole("menu", { name: "文件", exact: true })).toBeFocused();
});

test("words typed while the panels come go on into the same box", async ({ page }) => {
  await reloadAndPress(page, "命令面板");
  const box = page.getByRole("combobox", { name: "命令面板" });
  await expect(box).toBeFocused();
  await page.keyboard.type("abc");
  await expect(box).toHaveValue("abc");
});

test("with nobody using it, the keyboard is on the timeline once a project opens", async ({
  page,
}) => {
  await page.reload();
  await expect(tab(page, "timeline")).toBeVisible();
  await expect(content(page, "timeline")).toBeFocused();
});
