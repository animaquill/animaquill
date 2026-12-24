import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { compositor, content, devPageOnly, expect, resourcesIn, test, showTab } from "./support.ts";

const panel = (page: Page) => content(page, "performance");
const press = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true }).click();

async function openPanel(page: Page) {
  await page.getByRole("button", { name: "帮助" }).click();
  await page.getByRole("menuitem", { name: "运行情况" }).click();
  await expect(panel(page).getByRole("button", { name: "开始记录" })).toBeVisible();
}

const status = (page: Page) => page.getByRole("contentinfo").getByText("正在记录运行情况");

async function finishAndRead(page: Page) {
  await press(page, "结束记录");
  await expect(panel(page).getByText("查看报告全部内容")).toBeVisible();
  const download = page.waitForEvent("download");
  await press(page, "存成文件");
  const path = await (await download).path();
  return readFile(path, "utf8");
}

test("records nothing until asked, and shows while it does", async ({ page }) => {
  await openPanel(page);
  await expect(status(page)).toHaveCount(0);
  await press(page, "开始记录");
  await expect(status(page)).toBeVisible();
  await press(page, "放弃");
  await expect(status(page)).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "开始记录" })).toBeVisible();
});

test("shows what it finds while recording", async ({ page }) => {
  await openPanel(page);
  await press(page, "开始记录");
  await expect(panel(page).getByRole("timer")).toBeVisible();
  await expect(panel(page).getByRole("group", { name: "运行数据" })).toContainText("慢帧");
  await expect(panel(page)).toContainText("每帧耗时");
});

test("the whole report can be read before anything leaves", async ({ page }) => {
  await openPanel(page);
  await press(page, "开始记录");
  await press(page, "结束记录");
  await expect(panel(page)).toContainText("没有项目名、文件名和内容");
  await panel(page).getByText("查看报告全部内容").click();
  await expect(panel(page).locator("pre")).toContainText('"format": 1');
  await expect(status(page)).toHaveCount(0);
});

test("the report has timings and leaves out names", async ({ page }) => {
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入" }).click();
  await (
    await chooser
  ).setFiles({
    name: "我的秘密文件.webm",
    mimeType: "video/webm",
    buffer: await readFile(new URL("./fixtures/red-blue.webm", import.meta.url)),
  });
  await resourcesIn(page, "assets").first().dblclick();
  await openPanel(page);
  await press(page, "开始记录");
  await content(page, "preview").getByRole("button", { name: "播放", exact: true }).click();
  await page.waitForTimeout(1500);
  await content(page, "preview").getByRole("button", { name: "暂停", exact: true }).click();
  const text = await finishAndRead(page);
  const report = JSON.parse(text);
  expect(report.format).toBe(1);
  expect(report.device.cores).toBeGreaterThan(0);
  expect(report.project.clips).toBe(1);
  expect(report.project.layout[0]).toMatchObject({ kind: "video", start: 0, end: 2 });
  expect(report.project.assets[0].kind).toBe("video");
  expect(Object.keys(report.frameTimes).length).toBeGreaterThan(0);
  expect(report.events.some(({ kind }: { kind: string }) => kind === "play")).toBe(true);
  expect(text).not.toContain("秘密");
  expect(text).not.toContain("测试项目");
  await expect(status(page)).toHaveCount(0);
});

test("playing from one clip into the next needs no decoder to start", async ({ page }) => {
  const list = resourcesIn(page, "assets");
  const goTo = async (time: string) => {
    await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
    await page.getByRole("textbox", { name: "当前时间" }).fill(time);
    await page.keyboard.press("Enter");
  };
  await showTab(page, "assets");
  for (const name of ["red-blue.webm", "red.webm"]) {
    const chooser = page.waitForEvent("filechooser");
    await content(page, "assets").getByRole("button", { name: "导入" }).click();
    const buffer = await readFile(new URL(`./fixtures/${name}`, import.meta.url));
    await (await chooser).setFiles({ name, mimeType: "video/webm", buffer });
    await expect(list.filter({ hasText: name })).toBeVisible();
  }
  await list.first().dblclick();
  await goTo("0:02/00");
  await list.nth(1).dblclick();
  await goTo("0:00/00");
  // What starts before there is any picture is not what this is about.
  const picture = await compositor(page);
  await expect
    .poll(() => picture.evaluate(() => document.querySelector("canvas") !== null))
    .toBe(true);
  await page.waitForTimeout(500);

  await openPanel(page);
  await press(page, "开始记录");
  const preview = content(page, "preview");
  await preview.getByRole("button", { name: "播放", exact: true }).click();
  await expect(preview.locator("output")).toContainText("0:03/", { timeout: 8000 });
  await preview.getByRole("button", { name: "暂停", exact: true }).click();
  await page.waitForTimeout(700);
  const report = JSON.parse(await finishAndRead(page));
  // Around where one ends and the other starts. A busy machine stops late, back at the start by then.
  const started = report.events.filter(
    ({ kind, cold, seconds }: { kind: string; cold?: number; seconds: number }) =>
      kind === "frame" && (cold ?? 0) > 0 && seconds >= 1 && seconds < 3,
  );
  expect(started).toEqual([]);
});

test.describe("errors", () => {
  devPageOnly("the tab 崩溃测试");

  const errors = (page: Page) => panel(page).getByRole("region", { name: "错误" });

  async function crash(page: Page) {
    const crashTab = content(page, "dev.crash");
    if (!(await crashTab.isVisible())) {
      await page.getByRole("button", { name: "视图" }).click();
      await page.getByRole("menu").getByRole("menuitem", { name: "崩溃测试", exact: true }).click();
    }
    await crashTab.getByRole("button", { name: "崩溃" }).click();
    await expect(page.getByText("这个选项卡出错了，其他选项卡不受影响。")).toBeVisible();
  }

  /** The report of the only error listed, as "存成文件" gives it. */
  async function saved(page: Page) {
    const download = page.waitForEvent("download");
    await errors(page).getByRole("button", { name: "存成文件" }).click();
    return readFile(await (await download).path(), "utf8");
  }

  /** What these tests provoke, which the browser says in the console. */
  function expected(problems: string[], provoked: string) {
    const others = problems.filter((text) => !text.includes(provoked));
    problems.splice(0, problems.length, ...others);
  }

  test("a crash is listed with a report of it, once, however often it comes", async ({
    page,
    problems,
  }) => {
    await crash(page);
    await page.getByRole("button", { name: "重试" }).click();
    await crash(page);
    await openPanel(page);
    await expect(errors(page)).toContainText("选项卡");
    await expect(errors(page)).toContainText("Crash on request");
    await expect(errors(page)).toContainText("2 次");
    const text = await saved(page);
    const report = JSON.parse(text);
    expect(report).toMatchObject({ format: 1, kind: "error", version: "dev" });
    expect(report.error).toMatchObject({
      source: "panel",
      panel: "dev.crash",
      name: "Error",
      message: "Crash on request",
      count: 2,
    });
    expect(report.error.frames.length).toBeGreaterThan(0);
    expect(report.trail).toContainEqual(
      expect.objectContaining({ kind: "action", id: "view.open.dev.crash", way: "menu" }),
    );
    expect(text).not.toContain("测试项目");
    expected(problems, "Crash on request");
  });

  test("the report of an error can be copied", async ({ page, context, problems }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await crash(page);
    await openPanel(page);
    await errors(page).getByRole("button", { name: "复制报告" }).click();
    await expect(page.getByText("报告已复制")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(JSON.parse(copied).error).toMatchObject({ message: "Crash on request" });
    expected(problems, "Crash on request");
  });

  test("what goes wrong in the compositor comes to the editor, without what it said", async ({
    page,
    problems,
  }) => {
    await openPanel(page);
    // Code that is not the code of the compositor: all it may tell is the kind of error. The
    // compositor of a project that just opened can still make way for another one.
    await expect(async () => {
      const frame = await compositor(page);
      await frame.evaluate(() => {
        setTimeout(() => {
          throw new RangeError("budget 10000 for Acme");
        });
      });
      await expect(errors(page)).toContainText("RangeError", { timeout: 1000 });
    }).toPass();
    const text = await saved(page);
    expect(JSON.parse(text).error).toMatchObject({
      source: "compositor",
      name: "RangeError",
      message: "",
    });
    expect(text).not.toMatch(/budget|Acme|10000/);
    expected(problems, "budget 10000");
  });
});
