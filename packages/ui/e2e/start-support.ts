import type { Locator, Page } from "@playwright/test";
import { expect } from "./support.ts";

/**
 * The start page as tests go through it: the box people say in what video they want, the other ways
 * to begin, and where there are projects, their views and groups over the cards of the view.
 */

/** Where people say what video they want. */
export const askBox = (page: Page) => page.getByTestId("start-ask");

/** The views and groups, where there are projects. */
export const sidebar = (page: Page) => page.getByRole("navigation", { name: "项目分类" });

/** Goes to a view: "最近打开", "全部项目", "收藏", or a group by its name. */
export async function showView(page: Page, name: string) {
  const item = sidebar(page).getByRole("button", { name: new RegExp(`^${name}\\s*\\d*$`) });
  await item.click();
  await expect(item).toHaveAttribute("aria-current", "page");
}

/** The projects the view lists. */
export const projectList = (page: Page) =>
  page.getByRole("main").getByRole("list", { name: "项目", exact: true });

/** The card of a project in the view, by its name exactly. */
export const projectCard = (page: Page, name: string): Locator =>
  page
    .getByRole("main")
    .locator("li[data-project]")
    .filter({ has: page.getByText(name, { exact: true }) });

/** Opens a project by its card, as people click it. */
export const openCard = (page: Page, name: string) =>
  projectCard(page, name).locator("a, button").first().click();

/** Chooses an item of the menu of a card. */
export async function cardMenu(page: Page, name: string, item: string) {
  await projectCard(page, name)
    .getByRole("button", { name: `“${name}”的更多操作` })
    .click();
  await page.getByRole("menu").getByRole("menuitem", { name: item, exact: true }).click();
}

/** What the line of a card says, such as "只在浏览器里". */
export const statusOf = (page: Page, name: string) =>
  projectCard(page, name).locator("[data-tone]").first();

/** The start page is there, without a single project on it. */
export async function noProjects(page: Page) {
  await expect(askBox(page)).toBeVisible();
  await expect(page.getByRole("main").locator("li[data-project]")).toHaveCount(0);
}

/** What the menu of a card offers, read and closed again. */
export async function cardMenuItems(page: Page, name: string): Promise<string[]> {
  await projectCard(page, name)
    .getByRole("button", { name: `“${name}”的更多操作` })
    .click();
  const items = await page.getByRole("menu").getByRole("menuitem").allInnerTexts();
  await page.keyboard.press("Escape");
  return items;
}
