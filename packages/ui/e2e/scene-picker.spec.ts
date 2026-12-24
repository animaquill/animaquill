import type { Locator, Page } from "@playwright/test";
import { clips, panel as properties } from "./property-helpers.ts";
import { needsPlainStage, reopenForScenes, sceneFrames } from "./scene-support.ts";
import {
  content,
  expect,
  needsDevPage,
  openTimelineMenu,
  pickScene,
  scenePicker as picker,
  showTab,
  test,
} from "./support.ts";
import { execute } from "./undo-support.ts";

/**
 * New scenes from templates: the panel that every "new scene" opens, from there to the first words
 * without a stop, dragging one to the timeline, the templates among what comes with the editor, and
 * giving a clip another look.
 */

needsPlainStage();

/** A parameter with words, in the properties. */
const words = (page: Page, name: string) =>
  properties(page).getByRole("textbox", { name, exact: true });
const search = (page: Page) => picker(page).getByRole("combobox", { name: "搜索场景模板" });
const options = (page: Page) => picker(page).getByRole("option");
const chosen = (page: Page) => picker(page).getByRole("option", { selected: true });
const stage = (page: Page) => content(page, "timeline").getByRole("group", { name: "时间轴" });

const project = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as {
        aqState: () => { files: Record<string, string>; scenes: Record<string, unknown> };
      }
    ).aqState(),
  );

async function open(page: Page) {
  await page.getByRole("button", { name: "新建场景" }).click();
  await expect(search(page)).toBeFocused();
}

/** What a scene on the page says in an element. */
const said = (page: Page, selector: string) =>
  Promise.all(
    sceneFrames(page).map((frame) =>
      frame
        .locator(selector)
        .first()
        .textContent({ timeout: 500 })
        .catch(() => undefined),
    ),
  );

test("from nothing to a title with people's own words, with only the keyboard", async ({
  page,
}) => {
  await reopenForScenes(page);
  await open(page);
  // The first one is ready, and moves.
  await expect(chosen(page)).toHaveAccessibleName("标题开场");
  await expect(chosen(page).locator("video")).toHaveCount(1);
  await expect
    .poll(() =>
      chosen(page)
        .locator("video")
        .evaluate((video: HTMLVideoElement) => video.videoWidth),
    )
    .toBeGreaterThan(0);
  await expect(picker(page).locator("video")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(picker(page)).toHaveCount(0);
  await expect(clips(page)).toHaveCount(1);
  await expect(clips(page).first()).toHaveAttribute("aria-selected", "true");

  // Its first words are waiting, all of them selected.
  const title = words(page, "标题");
  await expect(title).toBeFocused();
  await expect(title).toHaveValue("为什么天空是蓝色的？");
  await page.keyboard.type("猫为什么怕黄瓜");
  await expect(title).toHaveValue("猫为什么怕黄瓜");
  // The picture follows before people are done.
  await expect.poll(() => said(page, "[data-param='title']")).toContain("猫为什么怕黄瓜");
  await page.keyboard.press("Enter");
  await expect(title).not.toBeFocused();
  await expect(title).toHaveValue("猫为什么怕黄瓜");

  // The words are one step, the scene with its clip the one before.
  await page.keyboard.press("Control+z");
  await expect(title).toHaveValue("为什么天空是蓝色的？");
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(0);
});

test("one that was picked by mistake goes with one undo, from its words too", async ({ page }) => {
  await open(page);
  await pickScene(page, "大数字");
  await expect(words(page, "标题")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(0);
});

test("the next scene goes after the one at the playhead", async ({ page }) => {
  await open(page);
  await pickScene(page, "标题开场");
  await expect(words(page, "标题")).toBeFocused();
  await chooseFromTimeline(page);
  await pickScene(page, "大数字");
  await expect(clips(page)).toHaveCount(2);
  await expect(clips(page).nth(1)).toHaveAccessibleName(/大数字.*0:05\/00/);
});

test("a template brings only the font of its theme, and another theme brings its own", async ({
  page,
  devPage,
  problems: errors,
}) => {
  test.skip(!devPage, needsDevPage("window.aqState"));
  test.setTimeout(120_000);
  await reopenForScenes(page);
  const fonts = () =>
    page.evaluate(() => {
      const { assets } = (window as unknown as { aqState(): { assets?: object } }).aqState();
      return Object.keys(assets ?? {}).toSorted();
    });
  await open(page);
  await pickScene(page, "标题开场");
  await expect(words(page, "标题")).toBeFocused();
  expect(await fonts()).toEqual(["font-noto-sans-sc"]);
  const theme = (name: string) => properties(page).getByRole("radio", { name });
  await theme("纸张").click();
  await expect(theme("纸张")).toBeChecked({ timeout: 60_000 });
  expect(await fonts()).toEqual(["font-noto-sans-sc", "font-noto-serif-sc"]);
  const family = () =>
    Promise.all(
      sceneFrames(page).map((frame) =>
        frame
          .evaluate(async () => {
            await document.fonts.ready;
            const loaded = [...document.fonts].filter(({ status }) => status === "loaded");
            return `${document.documentElement.dataset["theme"]} ${loaded.map((one) => one.family).join()}`;
          })
          .catch(() => ""),
      ),
    );
  await expect
    .poll(async () => (await family()).some((one) => /^paper .*Noto Serif SC/.test(one)), {
      timeout: 60_000,
    })
    .toBe(true);
  // The font and the theme are one step.
  await page.keyboard.press("Control+z");
  await expect(theme("纸张")).not.toBeChecked();
  expect(await fonts()).toEqual(["font-noto-sans-sc"]);

  // Without the network it says so, and the theme stays what it was.
  await page.route(/\/fonts\/zcool-kuaile@/, (route) => route.abort());
  await theme("糖果").click();
  await expect(page.getByText(/站酷快乐体/).first()).toBeVisible({ timeout: 60_000 });
  await expect(theme("糖果")).not.toBeChecked();
  expect(errors.splice(0).filter((text) => !text.includes("ERR_FAILED"))).toEqual([]);
});

async function chooseFromTimeline(page: Page) {
  const add = await openTimelineMenu(page, "添加");
  await add.getByRole("menuitem", { name: "新建场景" }).click();
}

test("every way to a new scene opens the panel, and Escape leaves it as it was", async ({
  page,
}) => {
  const ways: Record<string, () => Promise<void>> = {
    preview: () => page.getByRole("button", { name: "新建场景" }).click(),
    menu: () => chooseFromTimeline(page),
    palette: async () => {
      await page.keyboard.press("Control+Shift+p");
      await page.getByRole("combobox", { name: "命令面板" }).fill("新建场景");
      await page.keyboard.press("Enter");
    },
    assets: async () => {
      await showTab(page, "assets");
      await content(page, "assets").getByRole("button", { name: "新建", exact: true }).click();
      await page.getByRole("menuitem", { name: "场景", exact: true }).click();
    },
    timeline: async () => {
      await stage(page).click({ button: "right", position: { x: 400, y: 45 } });
      await page.getByRole("menuitem", { name: "新建场景" }).click();
    },
  };
  for (const [name, way] of Object.entries(ways)) {
    await test.step(name, async () => {
      await way();
      await expect(search(page)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(picker(page)).toHaveCount(0);
      await expect(clips(page)).toHaveCount(0);
    });
  }
  // A click beside it closes it as well.
  await open(page);
  await page.mouse.click(5, 450);
  await expect(picker(page)).toHaveCount(0);
});

test("is searched, narrowed down and gone through with the keys", async ({ page }) => {
  await open(page);
  const all = await options(page).count();
  await expect(options(page).last()).toHaveAccessibleName("空白");
  await page.keyboard.press("ArrowRight");
  await expect(options(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(options(page).last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home");
  await expect(options(page).first()).toHaveAttribute("aria-selected", "true");

  await page.keyboard.type("大数");
  await expect(options(page)).toHaveCount(1);
  await expect(chosen(page)).toHaveAccessibleName("大数字");
  await search(page).fill("没有这样的");
  await expect(picker(page)).toContainText("没有找到");
  await search(page).fill("");
  await expect(options(page)).toHaveCount(all);

  await picker(page).getByRole("radio", { name: "数据" }).click();
  await expect(options(page).first()).toBeVisible();
  await expect(options(page).filter({ hasText: "标题开场" })).toHaveCount(0);
  await expect(options(page).filter({ hasText: "大数字" })).toHaveCount(1);
  await expect(search(page)).toBeFocused();
  // Tab goes to the groups and back, and never behind the panel.
  await page.keyboard.press("Tab");
  await expect(picker(page).getByRole("radio", { name: "数据" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(search(page)).toBeFocused();
});

test("a blank one is a stage with a title to type", async ({ page }) => {
  await reopenForScenes(page);
  await open(page);
  await pickScene(page, "空白");
  await expect(clips(page).first()).toHaveAccessibleName(/场景 1/);
  await expect(words(page, "标题")).toBeFocused();
  await page.keyboard.type("只有字");
  await expect.poll(() => said(page, "h1")).toContain("只有字");
  // It is of no template, so there is no other look for it.
  await expect(properties(page).getByRole("button", { name: "换样子" })).toHaveCount(0);
});

/** Drags with the mouse in steps, as people do: the panel hides only once it is on its way. */
async function drag(page: Page, from: Locator, to: { readonly x: number; readonly y: number }) {
  await from.hover();
  await page.mouse.down();
  const box = (await from.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 20, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
}

test("is dragged from the panel to where it goes on the timeline", async ({ page }) => {
  await open(page);
  const big = options(page).filter({ hasText: "大数字" });
  // Let go where nothing takes it, everything is as before.
  await drag(page, big, { x: 700, y: 12 });
  await expect(picker(page)).toBeVisible();
  await expect(search(page)).toBeFocused();
  await expect(clips(page)).toHaveCount(0);

  const box = (await stage(page).boundingBox())!;
  await drag(page, big, { x: box.x + 420, y: box.y + 50 });
  await expect(picker(page)).toHaveCount(0);
  await expect(clips(page)).toHaveCount(1);
  await expect(clips(page).first()).not.toHaveAccessibleName(/0:00\/00/);
  await expect(words(page, "标题")).toBeFocused();
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(0);
});

test("the templates are among what comes with the editor too", async ({ page }) => {
  await showTab(page, "assets");
  const assets = content(page, "assets");
  await assets.getByRole("tab", { name: "内置" }).click();
  await assets.getByRole("radio", { name: "场景模板" }).check({ force: true });
  const card = assets.getByRole("option", { name: "标题开场" }).first();
  await card.hover();
  await expect(card.locator("video")).toHaveCount(1);
  await card.click();
  await expect(clips(page)).toHaveCount(1);
  // People go on looking around: the tab stays, and says where it went.
  await expect(card).toBeVisible();
  await expect(assets.getByRole("status")).toContainText("标题开场");

  const box = (await stage(page).boundingBox())!;
  await drag(page, assets.getByRole("option", { name: "大数字" }).first(), {
    x: box.x + 800,
    y: box.y + 50,
  });
  await expect(clips(page)).toHaveCount(2);
  await expect(card).toBeVisible();
});

test.describe("another look for a clip", () => {
  const restyle = async (page: Page, name: string) => {
    await properties(page).getByRole("button", { name: "换样子" }).click();
    await expect(picker(page)).toBeVisible();
    await picker(page).getByRole("option", { name, exact: true }).click();
  };

  test("keeps the words and the theme people chose, in one step", async ({ page }) => {
    await reopenForScenes(page);
    await open(page);
    await pickScene(page, "标题开场");
    await expect(words(page, "标题")).toBeFocused();
    await page.keyboard.type("一共多少");
    await page.keyboard.press("Enter");
    const mint = properties(page).getByRole("radio", { name: "薄荷" });
    await mint.click();
    await expect(mint).toBeChecked();
    await expect(properties(page)).toContainText("标题开场");

    await properties(page).getByRole("button", { name: "换样子" }).click();
    // The one it has is marked, and a blank one is no look.
    await expect(chosen(page)).toHaveAccessibleName("标题开场");
    await expect(options(page).filter({ hasText: "空白" })).toHaveCount(0);
    await pickScene(page, "大数字");
    await expect(words(page, "数字")).toHaveValue("4.2");
    await expect(words(page, "标题")).toHaveValue("一共多少");
    await expect(mint).toBeChecked();
    await expect(clips(page)).toHaveCount(1);
    await expect(clips(page).first()).toHaveAccessibleName(/大数字/);
    await expect.poll(() => said(page, "[data-param='title']")).toContain("一共多少");

    await page.keyboard.press("Control+z");
    await expect(words(page, "副标题")).toBeVisible();
    await expect(words(page, "标题")).toHaveValue("一共多少");
    await expect(clips(page).first()).toHaveAccessibleName(/标题开场/);
  });

  test("asks first where the code was changed", async ({ page, devPage }) => {
    test.skip(!devPage, needsDevPage("window.aqState and window.aqExecute"));
    await open(page);
    await pickScene(page, "标题开场");
    await expect(words(page, "标题")).toBeFocused();
    await page.keyboard.press("Escape");
    const { files } = await project(page);
    const [path, text] = Object.entries(files).find(([name]) => name.endsWith("/index.html"))!;
    await execute(page, { type: "file.write", params: { path, text: `${text}<!-- mine -->` } });
    await restyle(page, "大数字");
    const question = page.getByRole("dialog", { name: "换掉改过的代码？" });
    await question.getByRole("button", { name: "取消" }).click();
    await expect(words(page, "副标题")).toBeVisible();
    await restyle(page, "大数字");
    await question.getByRole("button", { name: "换样子" }).click();
    await expect(words(page, "数字")).toBeVisible();
    await page.keyboard.press("Control+z");
    await expect(words(page, "副标题")).toBeVisible();
  });
});

test.describe("an upright project", () => {
  test.use({ withProject: false });

  test("shows the templates as they are there", async ({ page }) => {
    await page.getByRole("button", { name: "新建项目" }).click();
    await page.getByRole("combobox", { name: "画幅" }).selectOption("portrait");
    await page.getByRole("textbox", { name: "项目名称" }).press("Enter");
    await open(page);
    const picture = options(page).first().locator("img");
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalHeight / img.naturalWidth))
      .toBeGreaterThan(1.5);
    const box = (await options(page).first().boundingBox())!;
    expect(box.height).toBeGreaterThan(box.width);
  });
});

test("a list of a scene takes a line each, and Ctrl+Enter is done", async ({ page, devPage }) => {
  test.skip(!devPage, needsDevPage("window.aqState and window.aqExecute"));
  await open(page);
  await pickScene(page, "空白");
  await expect(words(page, "标题")).toBeFocused();
  await page.keyboard.press("Escape");
  const [scene] = Object.keys((await project(page)).scenes);
  const params = [
    { id: "title", name: "标题", type: "text", default: "标题" },
    { id: "data", name: "数据（每行一条：名称,数值）", type: "text", default: "a,1\nb,2" },
  ];
  await execute(page, { type: "scene.update", params: { scene, changes: { params } } });
  const data = properties(page).getByRole("textbox", { name: /^数据/ });
  await expect(data).toHaveValue("a,1\nb,2");
  const before = (await data.boundingBox())!.height;
  await data.press("End");
  await data.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("c,3");
  await expect(data).toHaveValue("a,1\nb,2\nc,3");
  expect((await data.boundingBox())!.height).toBeGreaterThan(before);
  await page.keyboard.press("Control+Enter");
  await expect(data).not.toBeFocused();
  await expect(data).toHaveValue("a,1\nb,2\nc,3");
  await page.keyboard.press("Control+z");
  await expect(data).toHaveValue("a,1\nb,2");
});
