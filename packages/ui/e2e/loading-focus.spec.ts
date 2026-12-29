import type { Locator, Page } from "@playwright/test";
import { askBox, projectCard } from "./start-support.ts";
import { chooseFromMenu, content, expect, tab, test } from "./support.ts";

/**
 * A project that opens puts the keyboard on the timeline, a frame or two after the panels come, and
 * the start page on its box, once the projects are read. On a busy page people are in a menu or
 * typing by then, and it has to stay with them.
 */

/** Until `what` is there, and had the time to take the keyboard. */
async function came(page: Page, what: Locator): Promise<void> {
  await expect(what).toBeVisible();
  // More frames than a panel is waited for, see `focus` in `dock.ts`.
  await page.evaluate(async () => {
    for (let frame = 0; frame < 20; frame += 1) await new Promise(requestAnimationFrame);
  });
}

const panelsCame = (page: Page) => came(page, content(page, "timeline"));

/** Loads the page again, and presses a button of the title bar as soon as `sign` is there. */
async function reloadAndPress(page: Page, name: string, sign: string): Promise<void> {
  await page.addInitScript(
    ([wanted, first]) => {
      const watch = new MutationObserver(() => {
        if (!document.querySelector(first)) return;
        watch.disconnect();
        const buttons = [...document.querySelectorAll<HTMLElement>("header button")];
        buttons
          .find((each) => (each.getAttribute("aria-label") ?? each.textContent) === wanted)
          ?.click();
      });
      watch.observe(document, { childList: true, subtree: true });
    },
    [name, sign] as const,
  );
  await page.reload();
}

/** The panels begin to come, and none is there yet. */
const DOCK = ".aq-dock";

test("a menu opened while the panels come stays open, until people leave it", async ({ page }) => {
  await reloadAndPress(page, "文件", DOCK);
  await panelsCame(page);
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
  await reloadAndPress(page, "命令面板", DOCK);
  await panelsCame(page);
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

test.describe("the start page", () => {
  test.use({ withProject: false });

  test("leaves a menu open that people opened while the projects were read", async ({ page }) => {
    const box = askBox(page).getByRole("textbox");
    // The title bar is there from the start, and the box only comes with what was read.
    await reloadAndPress(page, "文件", "header button");
    await came(page, box);
    const menu = page.getByRole("menu", { name: "文件", exact: true });
    await expect(menu).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  });

  test("has the keyboard in its box where nobody uses it", async ({ page }) => {
    await page.reload();
    await expect(askBox(page).getByRole("textbox")).toBeFocused();
  });
});
