import type { Page } from "@playwright/test";
import { dialog, footer, installChosen, privateText } from "./folder-support.ts";
import {
  askBox,
  cardMenu,
  openCard,
  projectCard,
  projectList,
  showView,
  sidebar,
  statusOf,
} from "./start-support.ts";
import {
  chooseFromMenu,
  createProject,
  editorReady,
  expect,
  needsDevPage,
  tab,
  test,
} from "./support.ts";

/**
 * The start page, "作品墙": its views, the cards and what they offer, organising
 * projects, and how it is with folders and in a browser without. Pictures of every state go to the
 * output of each test, for people to look at.
 */

test.use({
  withProject: false,
  launchOptions: { args: ["--enable-experimental-web-platform-features"] },
});

const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });

const chooseFrom = chooseFromMenu;

const close = (page: Page) => chooseFrom(page, "文件", "关闭项目");

/** How many changes the projects of this browser have in their logs. */
const updatesIn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open("aq-offline-animaquill");
        open.onsuccess = () => {
          const request = open.result.transaction("updates").objectStore("updates").count();
          request.onsuccess = () => {
            open.result.close();
            resolve(request.result);
          };
        };
      }),
  );

/** A new project in a folder of its name, in that place, through the dialog. */
async function newInFolder(page: Page, name: string, place: string) {
  await page.evaluate((chosen) => {
    window.chosenFolder = chosen;
  }, place);
  await page.getByRole("button", { name: "新建项目" }).click();
  await page.getByRole("textbox", { name: "项目名称" }).fill(name);
  // Choosing a folder the first time asks for it at once.
  await dialog(page).getByRole("radio", { name: "电脑上的文件夹" }).check();
  await expect(dialog(page).locator("[data-place]")).toHaveText(place);
  await page.getByRole("button", { name: "新建", exact: true }).click();
  await expect(tab(page, "preview")).toBeVisible();
  await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 30_000 });
}

const names = (page: Page) =>
  projectList(page).locator("li[data-project]").locator("[data-card-name]").allInnerTexts();

test.describe("the start page", () => {
  test("shows them as a wall, which people search, sort and organise", async ({ page }) => {
    test.setTimeout(120_000);
    for (const name of ["旅行 Vlog 第 3 集", "教程：关键帧入门", "年会开场", "产品发布短片"]) {
      await createProject(page, name);
      await close(page);
    }

    // The last opened first.
    await expect(sidebar(page).getByRole("button", { name: "最近打开" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect
      .poll(() => names(page))
      .toEqual(["产品发布短片", "年会开场", "教程：关键帧入门", "旅行 Vlog 第 3 集"]);
    await expect(statusOf(page, "产品发布短片")).toHaveText(/^只在浏览器里/);
    // Recent has no sort of its own.
    await expect(page.getByRole("button", { name: /^排序：/ })).toHaveCount(0);
    await projectCard(page, "产品发布短片")
      .getByRole("button", { name: "收藏“产品发布短片”" })
      .click();
    await expect(sidebar(page).getByRole("button", { name: /^收藏/ })).toHaveText("收藏1");
    await shot(page, "01-recent");

    await showView(page, "全部项目");
    await expect(projectList(page).locator("li[data-project]")).toHaveCount(4);
    await shot(page, "02-all");
    await page.getByRole("searchbox", { name: "找项目" }).fill("vlog");
    await expect.poll(() => names(page)).toEqual(["旅行 Vlog 第 3 集"]);
    await page.getByRole("searchbox", { name: "找项目" }).fill("没有这个");
    await expect(page.getByText("没有名字里有“没有这个”的项目。")).toBeVisible();
    await page.getByRole("searchbox", { name: "找项目" }).fill("");

    // By name, as a list, which this view keeps.
    await page.getByRole("button", { name: /^排序：/ }).click();
    await page.getByRole("menuitemradio", { name: "按名称" }).click();
    await expect
      .poll(() => names(page))
      .toEqual(["产品发布短片", "教程：关键帧入门", "旅行 Vlog 第 3 集", "年会开场"]);
    await page
      .getByRole("group", { name: "显示方式" })
      .getByRole("button", { name: "列表" })
      .click();
    await expect(projectList(page)).toHaveCount(1);
    await shot(page, "04-list");
    await showView(page, "最近打开");
    await expect(
      page.getByRole("group", { name: "显示方式" }).getByRole("button", { name: "作品墙" }),
    ).toHaveAttribute("aria-pressed", "true");
    await showView(page, "全部项目");
    await expect(
      page.getByRole("group", { name: "显示方式" }).getByRole("button", { name: "列表" }),
    ).toHaveAttribute("aria-pressed", "true");
    await page
      .getByRole("group", { name: "显示方式" })
      .getByRole("button", { name: "作品墙" })
      .click();

    await projectCard(page, "产品发布短片")
      .getByRole("button", { name: "“产品发布短片”的更多操作" })
      .click();
    await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
      "打开",
      "重命名…",
      "取消收藏",
      "移到分组…",
      "设置封面…",
      "另存一份…",
      "不运行场景打开",
      "删除…",
    ]);
    await shot(page, "05-menu");
    await page.keyboard.press("Escape");

    // A group, which cards go into by dragging, or from their menu.
    await sidebar(page).getByRole("button", { name: "新建分组" }).click();
    await sidebar(page).getByRole("textbox", { name: "分组名称" }).fill("工作");
    await shot(page, "06a-new-group");
    await page.keyboard.press("Enter");
    const work = sidebar(page).getByRole("button", { name: /^工作\s*\d*$/ });
    await expect(work).toHaveText("工作0");
    await sidebar(page).getByRole("button", { name: "新建分组" }).click();
    await sidebar(page).getByRole("textbox", { name: "分组名称" }).fill("工作");
    await page.keyboard.press("Enter");
    await expect(sidebar(page).getByRole("alert")).toHaveText("已经有叫这个名字的分组了。");
    await page.keyboard.press("Escape");
    await projectCard(page, "产品发布短片").locator("a").first().dragTo(work);
    await expect(work).toHaveText("工作1");
    await cardMenu(page, "年会开场", "移到分组…");
    await page
      .getByRole("menu", { name: "把“年会开场”移到分组" })
      .getByRole("menuitemradio", { name: "工作" })
      .click();
    await expect(work).toHaveText("工作2");
    await showView(page, "工作");
    await expect(work).toHaveAttribute("aria-current", "page");
    await expect
      .poll(async () => (await names(page)).toSorted())
      .toEqual(["年会开场", "产品发布短片"].toSorted());
    await shot(page, "06-group");

    // Taking the group away leaves its projects where they are.
    await sidebar(page).getByRole("button", { name: "分组“工作”的操作" }).click();
    await page.getByRole("menuitem", { name: "删除…" }).click();
    const deleting = page.getByRole("dialog", { name: "删除分组“工作”？" });
    await expect(deleting).toContainText("里面的项目不会被删除");
    await deleting.getByRole("button", { name: "删除分组" }).click();
    await expect(work).toHaveCount(0);
    await expect(sidebar(page).getByRole("button", { name: "最近打开" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await showView(page, "全部项目");
    await expect(projectList(page).locator("li[data-project]")).toHaveCount(4);
  });

  test("welcomes people with nothing yet", async ({ page }) => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("你想做一个什么视频？");
    await expect(askBox(page)).toBeVisible();
    for (const way of ["新建项目", "导入项目文件夹", "从配音或稿子开始", "导入备份"])
      await expect(page.getByRole("button", { name: way })).toBeEnabled();
    // Nothing to sort into views and groups yet.
    await expect(sidebar(page)).toHaveCount(0);
    await shot(page, "07-empty");
    await createProject(page, "年会开场");
    await close(page);
    await expect(projectCard(page, "年会开场")).toBeVisible();
    // The box takes a line once there are projects, and everything is still there to press.
    await expect(askBox(page)).toHaveAttribute("data-compact", "true");
    await expect(page.getByRole("button", { name: "新建项目" })).toBeVisible();
  });

  test("offers what the button of a card does on a right click too, where the pointer is", async ({
    page,
  }) => {
    await createProject(page, "年会开场");
    await close(page);
    const card = projectCard(page, "年会开场");
    await card.getByRole("link").click({ button: "right", position: { x: 60, y: 40 } });
    const menu = page.getByRole("menu", { name: "“年会开场”的更多操作" });
    await expect(menu.getByRole("menuitem").first()).toHaveText("打开");
    const link = await card.getByRole("link").boundingBox();
    const at = await menu.boundingBox();
    expect(Math.abs((at?.x ?? 0) - (link?.x ?? 0) - 60)).toBeLessThan(8);
    await menu.getByRole("menuitem", { name: "重命名…" }).click();
    await page.getByRole("textbox", { name: "“年会开场”的新名字" }).fill("开场");
    await page.keyboard.press("Enter");
    await expect(projectCard(page, "开场")).toBeVisible();
  });

  test("is the same in a narrow window, one thing under the other", async ({ page }) => {
    await createProject(page, "年会开场");
    await close(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(projectCard(page, "年会开场")).toBeVisible();
    const ask = await askBox(page).boundingBox();
    const ways = await page.getByRole("button", { name: "新建项目" }).boundingBox();
    expect(ask && ways && ask.y + ask.height <= ways.y + 1).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    // Nothing of the bar is cut off or needs scrolling to.
    for (const button of await sidebar(page).getByRole("button").all()) {
      if (!(await button.isVisible())) continue;
      const box = await button.boundingBox();
      expect(box && box.x >= 0 && box.x + box.width <= 390, await button.innerText()).toBe(true);
    }
    await shot(page, "14-narrow");
    // Neither with many groups, one with a long name.
    for (const name of [
      "片头",
      "课程",
      "一个名字特别特别长的分组用来看会不会超出窗口的右边",
      "广告",
    ]) {
      await sidebar(page).getByRole("button", { name: "新建分组" }).click();
      await sidebar(page).getByRole("textbox").fill(name);
      await sidebar(page).getByRole("textbox").press("Enter");
      const made = sidebar(page).getByRole("button", { name }).first();
      const box = await made.boundingBox();
      expect(box && box.x + box.width <= 390, name).toBe(true);
    }
    expect(await sidebar(page).evaluate((nav) => nav.scrollWidth <= nav.clientWidth)).toBe(true);
    await shot(page, "14-narrow-groups");
  });

  test("takes the addresses of before 1.0, and writes them as they are now", async ({ page }) => {
    await createProject(page, "年会开场");
    const now = new URL(page.url()).pathname;
    expect(now).toMatch(/^\/p\/[^/]+$/);
    const id = now.slice("/p/".length);
    for (const old of [`/offline/${id}`, `/offline/p/${id}`]) {
      await page.goto(old);
      await expect(tab(page, "preview")).toBeVisible();
      expect(new URL(page.url()).pathname, old).toBe(now);
    }
    for (const old of ["/offline", "/offline/nothing-here"]) {
      await page.goto(old);
      await expect(projectCard(page, "年会开场")).toBeVisible();
      await expect(page, old).toHaveURL((url) => url.pathname === "/" && url.search === "");
    }
    // What AI tools asked to open goes along. This browser cannot open folders, so the address keeps
    // it, for people to take it to one that can.
    await page.goto("/offline?open=nothing-here");
    await expect(page.getByRole("dialog")).toContainText("把这个网址复制过去打开");
    await expect(page).toHaveURL(
      (url) => url.pathname === "/" && url.search === "?open=nothing-here",
    );
    await page.getByRole("dialog").getByRole("button", { name: "先不打开" }).click();
    await expect(projectCard(page, "年会开场")).toBeVisible();
  });

  test("has nothing of the timeline in its command palette", async ({ page }) => {
    await page.keyboard.press("Control+Shift+P");
    const palette = page.getByRole("dialog", { name: "命令面板" });
    await palette.getByRole("combobox").fill("关键帧");
    await expect(palette.getByText("自动关键帧")).toHaveCount(0);
  });
});

test.describe("the start page with folders", () => {
  test.use({ folders: true });

  test("opens a card in this tab with a click, and in a new one with Ctrl", async ({
    page,
    context,
  }) => {
    await installChosen(page);
    await page.reload();
    await newInFolder(page, "课程片头", "intro");
    await close(page);
    const link = projectCard(page, "课程片头").getByRole("link");
    await expect(link).toHaveAttribute("href", /^https?:\/\/[^/]+\/p\/[^/]+$/);
    const opening = context.waitForEvent("page");
    await link.click({ modifiers: ["ControlOrMeta"] });
    const other = await opening;
    await editorReady(other);
    // The new tab has the project in its address; this one stays on the start page.
    expect(new URL(other.url()).pathname).toMatch(/^\/p\//);
    await expect(askBox(page)).toBeVisible();
    await other.close();
    // With the keyboard, as any link.
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveTitle("课程片头 - AnimaQuill");
  });

  test("renames a folder from its card, which the folder gets once it opens", async ({ page }) => {
    await installChosen(page);
    await page.reload();
    await newInFolder(page, "课程片头", "intro");
    await close(page);
    await cardMenu(page, "课程片头", "重命名…");
    const field = page.getByRole("textbox", { name: "“课程片头”的新名字" });
    await field.fill("课程片头 第二版");
    await field.press("Enter");
    await expect(projectCard(page, "课程片头 第二版")).toBeVisible();
    await openCard(page, "课程片头 第二版");
    await expect(page).toHaveTitle("课程片头 第二版 - AnimaQuill");
    await expect
      .poll(
        async () =>
          JSON.parse((await privateText(page, "intro/课程片头/animaquill.json")) ?? "{}").name,
      )
      .toBe("课程片头 第二版");
  });
});

test.describe("the start page in a browser without folders", () => {
  test("says where projects are kept, and opens what this browser has", async ({ page }) => {
    await createProject(page, "旧项目");
    await close(page);
    // No folder can be opened, only brought in.
    await expect(page.getByRole("button", { name: /^打开文件夹/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "导入项目文件夹" })).toBeVisible();
    await expect(statusOf(page, "旧项目")).toHaveText(/^只在浏览器里/);
    await shot(page, "13-local-no-folders");
    await openCard(page, "旧项目");
    await expect(page).toHaveTitle("旧项目 - AnimaQuill");
  });

  test("renames once, however the field is left, and says once why a locked one cannot be", async ({
    page,
    devPage,
  }) => {
    test.skip(!devPage, needsDevPage("window.aqSave and window.aqExecute"));
    await createProject(page, "片头");
    await page.evaluate(() => (window as unknown as { aqSave: () => Promise<void> }).aqSave());
    const before = await updatesIn(page);
    await close(page);
    await cardMenu(page, "片头", "重命名…");
    const field = page.getByRole("textbox", { name: "“片头”的新名字" });
    await field.fill("开场");
    // Enter, and at once out of the field, while what Enter does is still being kept.
    await field.evaluate((element: HTMLInputElement) => {
      element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      element.blur();
    });
    await expect(projectCard(page, "开场")).toBeVisible();
    expect(await updatesIn(page)).toBe(before + 1);

    // Locked: nothing changes, and it says so once, where the name was typed.
    await openCard(page, "开场");
    // Before that there is no project to change yet.
    await expect(page).toHaveTitle("开场 - AnimaQuill");
    await page.evaluate(() =>
      (window as unknown as { aqExecute: (call: unknown) => unknown }).aqExecute({
        type: "project.setTags",
        params: { tags: [{ name: "定稿", locked: true }] },
      }),
    );
    await page.evaluate(() => (window as unknown as { aqSave: () => Promise<void> }).aqSave());
    // A rename asks the log of the project, so the lock has to be in there.
    expect(await updatesIn(page)).toBeGreaterThan(before + 1);
    await close(page);
    await cardMenu(page, "开场", "重命名…");
    await page.getByRole("textbox", { name: "“开场”的新名字" }).fill("改不了");
    await page.keyboard.press("Enter");
    const locked = "这个项目锁定了，不能改名。打开项目解除锁定以后再改。";
    await expect(page.getByRole("alert").filter({ hasText: locked })).toHaveCount(1);
    await expect(page.getByText(locked)).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(projectCard(page, "开场")).toBeVisible();
  });

  test("renames a project from its card, also in a window that has it open", async ({
    page,
    context,
  }) => {
    await createProject(page, "片头");
    const other = await context.newPage();
    await other.goto(page.url());
    await editorReady(other);
    await expect(other).toHaveTitle("片头 - AnimaQuill");
    await close(page);
    await cardMenu(page, "片头", "重命名…");
    await page.getByRole("textbox", { name: "“片头”的新名字" }).fill("开场");
    await page.keyboard.press("Enter");
    await expect(projectCard(page, "开场")).toBeVisible();
    await expect(other).toHaveTitle("开场 - AnimaQuill");
    // Once in each, and the same.
    await chooseFrom(other, "文件", "关闭项目");
    await expect(projectCard(other, "开场")).toHaveCount(1);
    await openCard(page, "开场");
    await expect(page).toHaveTitle("开场 - AnimaQuill");
    // Escape keeps the name.
    await close(page);
    await cardMenu(page, "开场", "重命名…");
    await page.getByRole("textbox", { name: "“开场”的新名字" }).fill("不要了");
    await page.keyboard.press("Escape");
    await expect(projectCard(page, "开场")).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
  });
});
