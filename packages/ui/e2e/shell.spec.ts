import type { Page } from "@playwright/test";
import { content, expect, layoutMenu, newAsset, tab, test } from "./support.ts";

/**
 * The shell of the editor: the title bar does what it shows, and everything in it is within reach
 * of the keyboard, with the focus where people can see it.
 */

const bar = (page: Page) => page.locator("header").first();
const layouts = (page: Page) => bar(page).getByRole("radiogroup", { name: "布局" });

test("the layouts are one press away, and by the arrows", async ({ page }) => {
  const edit = layouts(page).getByRole("radio", { name: "剪辑" });
  await edit.focus();
  await page.keyboard.press("Enter");
  await expect(edit).toBeChecked();
  await expect(edit).toBeFocused();
  await expect(layoutMenu(page, "剪辑")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  const next = layouts(page).getByRole("radio", { checked: true });
  await expect(next).not.toHaveText("剪辑");
  await expect(next).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(edit).toBeChecked();
});

test("the arrows step through the frames again after a click on a layout", async ({ page }) => {
  await newAsset(page, "纯色片段");
  // The timeline is what people are using.
  await tab(page, "timeline").click();
  await page.keyboard.press("Home");
  const time = content(page, "preview").locator("output");
  await expect(time).toHaveText("0:00/00");
  const animate = layouts(page).getByRole("radio", { name: "动画" });
  await animate.click();
  await expect(animate).toBeChecked();
  await expect(animate).not.toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(time).toHaveText("0:00/02");
  await expect(animate).toBeChecked();
});

test("undo and redo are lit only where there is something to take back", async ({ page }) => {
  const undo = bar(page).getByRole("button", { name: "撤销" });
  const redo = bar(page).getByRole("button", { name: "重做" });
  await expect(undo).toBeDisabled();
  await newAsset(page, "纯色片段");
  await expect(undo).toBeEnabled();
  await expect(redo).toBeDisabled();
  await undo.click();
  await expect(redo).toBeEnabled();
  await redo.click();
  await expect(redo).toBeDisabled();
});

test("export asks how, and Escape gives the focus back", async ({ page }) => {
  await newAsset(page, "纯色片段");
  const button = bar(page).getByTestId("title-export");
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "导出视频" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("Tab goes through the whole shell, and shows where it is", async ({ page }) => {
  await expect(content(page, "timeline")).toBeVisible();
  // From the first thing in the window on: the menu before it is where Tab comes from.
  await bar(page).getByRole("button", { name: "文件", exact: true }).focus();
  const seen: string[] = [];
  for (let presses = 0; presses < 120; presses += 1) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body || element.tagName === "IFRAME") return null;
      const style = getComputedStyle(element);
      const parent = element.parentElement && getComputedStyle(element.parentElement);
      const lined = (each: CSSStyleDeclaration | null) =>
        each !== null &&
        ((each.outlineStyle !== "none" && Number.parseFloat(each.outlineWidth) > 0) ||
          each.boxShadow !== "none");
      return {
        place: element.closest("header")
          ? "title"
          : element.closest("footer")
            ? "status"
            : element.closest(".dv-tabs-and-actions-container")
              ? "tabs"
              : "panel",
        name: element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 30) ?? "",
        tag: element.tagName,
        shown: lined(style) || lined(parent),
      };
    });
    if (!at) continue;
    seen.push(at.place);
    // Fields show it by their caret and edge.
    if (at.place !== "panel")
      expect(at.shown, `${at.tag} "${at.name}" in the ${at.place}`).toBe(true);
    if (at.place === "status") break;
  }
  expect(new Set(seen)).toEqual(new Set(["title", "tabs", "panel", "status"]));
});
