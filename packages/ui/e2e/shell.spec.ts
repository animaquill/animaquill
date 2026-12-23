import type { Page } from "@playwright/test";
import { chooseLayout, content, expect, layoutMenu, newAsset, tab, test } from "./support.ts";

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
  await expect(page.getByRole("dialog", { name: "导出" })).toBeVisible();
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

/** Whether the line around what has the focus is cut off, and on which sides, by what it is in. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body || element.tagName === "IFRAME") return null;
    const style = getComputedStyle(element);
    const name = `${element.tagName} "${element.getAttribute("aria-label") ?? element.textContent?.trim().slice(0, 20) ?? ""}"`;
    const reach = Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth);
    if (style.outlineStyle === "none" || reach <= 0) return { name, sides: "" };
    const box = element.getBoundingClientRect();
    const sides = new Set<string>();
    for (let at = element.parentElement; at; at = at.parentElement) {
      const around = getComputedStyle(at);
      const inside = at.getBoundingClientRect();
      const left = inside.left + at.clientLeft;
      const top = inside.top + at.clientTop;
      // Half a pixel is rounding, not a line that is missing.
      if (around.overflowX !== "visible") {
        if (box.left - reach < left - 0.5) sides.add("left");
        if (box.right + reach > left + at.clientWidth + 0.5) sides.add("right");
      }
      if (around.overflowY !== "visible") {
        if (box.top - reach < top - 0.5) sides.add("top");
        if (box.bottom + reach > top + at.clientHeight + 0.5) sides.add("bottom");
      }
      if (at.tagName === "DIALOG") break;
    }
    return { name, sides: [...sides].join(" ") };
  });

/** Presses Tab until it is back where it started, and lists what shows only a part of its line. */
async function cutOffByTab(page: Page): Promise<string[]> {
  const cut: string[] = [];
  for (let presses = 0; presses < 200; presses += 1) {
    await page.keyboard.press("Tab");
    const isRound = await page.evaluate(() => {
      const at = document.activeElement;
      if (!at || at === document.body) return false;
      if (at.hasAttribute("data-tabbed")) return true;
      at.setAttribute("data-tabbed", "");
      return false;
    });
    if (isRound) break;
    const at = await cutOff(page);
    if (at?.sides) cut.push(`${at.name}: ${at.sides}`);
  }
  await page.evaluate(() => {
    for (const each of document.querySelectorAll("[data-tabbed]"))
      each.removeAttribute("data-tabbed");
  });
  return cut;
}

for (const layout of ["创作", "剪辑", "动画", "音频"])
  test(`the line around what has the focus is whole in the layout ${layout}`, async ({ page }) => {
    test.setTimeout(90_000);
    await newAsset(page, "纯色片段");
    await layouts(page).getByRole("radio", { name: layout }).click();
    await expect(layoutMenu(page, layout)).toBeVisible();
    await bar(page).getByRole("button", { name: "文件", exact: true }).focus();
    expect(await cutOffByTab(page)).toEqual([]);
  });

test("the line around what has the focus is whole in the settings", async ({ page }) => {
  test.setTimeout(90_000);
  await bar(page).getByTestId("title-settings").click();
  const groups = page.getByRole("navigation", { name: "设置分组" }).getByRole("button");
  await expect(groups.first()).toBeVisible();
  const cut: string[] = [];
  for (const group of await groups.all()) {
    await group.click();
    cut.push(...(await cutOffByTab(page)));
  }
  expect([...new Set(cut)]).toEqual([]);
});

test.describe("in a narrow window", () => {
  for (const width of [900, 800])
    test(`the tools of the timeline keep clear of its zoom, ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await chooseLayout(page, "创作");
      const toolbar = content(page, "timeline").getByRole("toolbar", { name: "时间轴工具" });
      const last = toolbar.getByRole("group", { name: "操作" });
      const zoom = toolbar.getByRole("group", { name: "缩放" });
      await expect
        .poll(async () => {
          const [before, after] = [await last.boundingBox(), await zoom.boundingBox()];
          return before && after && before.x + before.width <= after.x + 0.5;
        })
        .toBe(true);
      await expect(zoom.getByRole("button").last()).toBeInViewport({ ratio: 1 });
    });
});
