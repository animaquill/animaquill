import type { Page } from "@playwright/test";
import { canCapture } from "./scene-support.ts";
import { content, devPageOnly, expect, showTab, test } from "./support.ts";

/** Choosing fonts for texts, and bringing in one's own. `fixtures/fonts` has one of plain blocks. */

devPageOnly("window.aqExecute");
test.skip(!canCapture, "needs a browser that can capture");
test.setTimeout(60_000);

const BLOCKS = "e2e/fixtures/fonts/blocks";
const FONT_FILES = /\/fonts\/[^/]+@\d+\.(woff2|ttf)$/;

interface State {
  readonly timelines: Record<
    string,
    {
      readonly clips: Record<string, { readonly properties?: Record<string, unknown> }>;
      readonly tracks: Record<string, { readonly id: string; readonly kind: string }>;
    }
  >;
  readonly assets?: Record<
    string,
    {
      readonly name?: string;
      readonly kind: string;
      readonly font?: { readonly family: string; readonly weight: readonly number[] };
    }
  >;
}

const state = (page: Page) =>
  page.evaluate(() => (window as unknown as { aqState(): unknown }).aqState()) as Promise<State>;
const fonts = async (page: Page) =>
  Object.values((await state(page)).assets ?? {}).flatMap(({ font }) => font ?? []);
const fontOfText = async (page: Page) =>
  Object.values((await state(page)).timelines["main"]?.clips ?? {})[0]?.properties?.["text.font"];

const run = (page: Page, type: string, params: object) =>
  page.evaluate(
    (call) => {
      const { aqExecute } = window as unknown as {
        aqExecute(call: unknown): { readonly ok: boolean; readonly error?: unknown };
      };
      const result = aqExecute(call);
      if (!result.ok) throw new Error(JSON.stringify(result.error));
    },
    { type, params },
  );

async function addText(page: Page, text = "你好标题"): Promise<void> {
  await showTab(page, "text");
  await content(page, "text").getByRole("button", { name: "添加文字" }).click();
  await page.keyboard.type(text);
  await page.keyboard.press("Control+Enter");
}

const control = (page: Page) =>
  content(page, "properties").locator('button[aria-haspopup="dialog"][aria-label="字体"]');
const picker = (page: Page) => page.getByRole("dialog", { name: "选字体" });
const search = (page: Page) => picker(page).getByRole("combobox", { name: "搜字体" });
const option = (page: Page, name: string) => picker(page).getByRole("option", { name });

async function openPicker(page: Page): Promise<void> {
  await control(page).click();
  await expect(search(page)).toBeFocused();
}

async function bringIn(page: Page, ...files: readonly string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await picker(page).getByRole("button", { name: "导入字体文件" }).click();
  await (await chooser).setFiles([...files]);
}

/** What the picture shows, as a picture of it. */
const picture = async (page: Page) =>
  (await content(page, "preview").locator("iframe").first().screenshot()).toString("base64");

test("a font is found by the letters of its name and taken with Enter, and looking changes nothing", async ({
  page,
}) => {
  await addText(page);
  await openPicker(page);
  await page.keyboard.type("dyh");
  await expect(picker(page).getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect.poll(() => fontOfText(page)).toBe("得意黑");
  await expect(picker(page)).toHaveCount(0);

  // Its file is here now, and so is the default one: pointing at that shows it, and writes nothing.
  const before = await picture(page);
  await openPicker(page);
  await option(page, "思源黑体").hover();
  await expect.poll(() => picture(page)).not.toBe(before);
  expect(await fontOfText(page)).toBe("得意黑");
  await page.keyboard.press("Escape");
  await expect.poll(() => picture(page)).toBe(before);
  await content(page, "properties").click({ position: { x: 4, y: 4 } });
  await page.keyboard.press("Control+z");
  await expect.poll(() => fontOfText(page)).toBeUndefined();
});

test("without a network, the row says so, and trying again works once there is one", async ({
  page,
  problems,
}) => {
  await addText(page);
  await page.route(FONT_FILES, (route) => route.abort());
  await openPicker(page);
  await option(page, "霞鹜漫黑").click();
  const failed = option(page, "霞鹜漫黑").getByRole("alert");
  await expect(failed).toContainText("重试");
  expect(await fontOfText(page)).toBeUndefined();
  await page.unroute(FONT_FILES);
  await option(page, "霞鹜漫黑").click();
  await expect.poll(() => fontOfText(page)).toBe("霞鹜漫黑");
  expect(problems.splice(0).filter((text) => !text.includes("ERR_FAILED"))).toEqual([]);
});

test("a font of one's own goes on the text right away, and is one of the project from then on", async ({
  page,
}) => {
  await addText(page);
  const before = await picture(page);
  await openPicker(page);
  await bringIn(page, `${BLOCKS}.ttf`);
  await expect.poll(() => fontOfText(page)).toBe("测试方块");
  // After the one the text was typed in, which came with its words.
  expect(await fonts(page)).toMatchObject([
    { family: "Noto Sans SC" },
    { family: "测试方块", weight: [700, 700] },
  ]);
  await expect.poll(() => picture(page)).not.toBe(before);
  // It has these characters, and none of the others.
  await expect(
    page.getByRole("contentinfo").getByRole("button", { name: /0 个错误/ }),
  ).toBeVisible();

  await openPicker(page);
  await expect(option(page, "测试方块").first()).toBeVisible();
  await page.keyboard.press("Escape");
});

test("the other formats come in too, and a collection of fonts says what to do", async ({
  page,
}) => {
  await addText(page);
  await openPicker(page);
  await bringIn(page, `${BLOCKS}.woff`);
  await expect
    .poll(async () => (await fonts(page)).map(({ family }) => family))
    .toEqual(["Noto Sans SC", "测试方块"]);
  await openPicker(page);
  await bringIn(page, `${BLOCKS}.woff2`);
  // A WOFF2 does not say what it is called where the editor can read it.
  await expect
    .poll(async () => (await fonts(page)).map(({ family }) => family))
    .toEqual(["Noto Sans SC", "测试方块", "blocks"]);
  await openPicker(page);
  await bringIn(page, `${BLOCKS}.ttc`);
  await expect(page.getByText("这是字体合集，请导入单个字体文件")).toBeVisible();
  expect(await fonts(page)).toHaveLength(3);
});

test("a scene uses a font of the project by its name", async ({ page }) => {
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入", exact: true }).first().click();
  await (await chooser).setFiles(`${BLOCKS}.ttf`);
  await expect.poll(async () => (await fonts(page)).length).toBe(1);
  const look = (font: string) => `body{background:#000;color:#fff;font:300px ${font},monospace}`;
  const files = {
    "index.html": `<!doctype html><link rel="stylesheet" href="a.css">字幕`,
    "a.css": look('"测试方块"'),
  };
  await run(page, "scene.add", {
    id: "words",
    manifest: { name: "字", entry: "index.html", runtime: 1 },
    files,
  });
  const now = await state(page);
  const track = Object.values(now.timelines["main"]?.tracks ?? {}).find(
    ({ kind }) => kind === "video",
  );
  const source = { kind: "scene", scene: "words" };
  const clip = { timeline: "main", track: track?.id, id: "scene", start: "0", duration: "5" };
  const empty = await picture(page);
  await run(page, "clip.add", { ...clip, source });
  await expect.poll(() => picture(page)).not.toBe(empty);
  await page.waitForTimeout(500);
  const own = await picture(page);
  await run(page, "file.write", { path: "scenes/words/a.css", text: look('"没有这种"') });
  await expect.poll(() => picture(page)).not.toBe(own);
});

test("a font that texts use goes only with another one in its place", async ({ page }) => {
  await addText(page);
  await openPicker(page);
  await option(page, "得意黑").click();
  await expect.poll(() => fontOfText(page)).toBe("得意黑");
  await openPicker(page);
  await bringIn(page, `${BLOCKS}.ttf`);
  await expect.poll(() => fontOfText(page)).toBe("测试方块");
  await showTab(page, "assets");
  const card = content(page, "assets").getByRole("option", { name: /测试方块/ });
  // A click on a font writes the selected text in it.
  await content(page, "assets")
    .getByRole("option", { name: /得意黑/ })
    .click();
  await expect.poll(() => fontOfText(page)).toBe("得意黑");
  await card.click();
  await expect.poll(() => fontOfText(page)).toBe("测试方块");
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("dialog", { name: "删除“测试方块”？" });
  await expect(dialog).toContainText("1 处文字");
  await dialog.getByRole("combobox", { name: "换成" }).selectOption({ label: "霞鹜文楷" });
  await dialog.getByRole("button", { name: "换掉并删除" }).click();
  await expect.poll(() => fontOfText(page)).toMatch(/霞鹜文楷/);
  await expect
    .poll(async () => (await fonts(page)).map(({ family }) => family))
    .not.toContain("测试方块");
});
