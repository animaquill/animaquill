import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser, type Page, type Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import { code, editorTab, lines, openFile, replaceAll, save } from "./code-support.ts";
import {
  canCapture,
  content,
  expect,
  findCompositor,
  importFolder,
  projectFolder,
  test,
} from "./scene-support.ts";
import { chooseFromMenu, editorReady, showTab } from "./support.ts";

/**
 * The fonts of the editor: a scene that names one looks the same on every computer, whatever fonts
 * that has, and a change that starts to use one brings its file into the project as part of it.
 */

test.skip(!canCapture, "needs a browser that can capture");
test.use({ withProject: false });

const FONT_FILES = /\/fonts\/[^/]+@\d+\.(woff2|ttf)$/;
const SMILEY = "font-smiley-sans";

/** Text in 得意黑, also bold, which that font has not, and with characters it has not. */
const TITLE = `<!doctype html><style>
    body { background: #fff; color: #000; font: 160px "得意黑" }
    .big { font-weight: 700 }
    .ready { position: absolute; right: 0; bottom: 0; width: 40px; height: 40px; background: #0f0 }
  </style><div>让想法动起来 Aa1</div><div class="big">加粗也是它</div>
  <div>Ω 〇 ㊙ ①</div><div class="ready"></div>`;

/**
 * A computer like this one with other fonts, by a configuration of its own. Without the cache of
 * this computer, which has the fonts by the names they really have.
 */
function computerWith(rules: string): Record<string, string> {
  const folder = mkdtempSync(join(tmpdir(), "animaquill-fonts-"));
  const file = join(folder, "fonts.conf");
  writeFileSync(
    file,
    `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
      <fontconfig><dir>/usr/share/fonts</dir><cachedir>${folder}</cachedir>
      <include>/etc/fonts/conf.d</include>${rules}</fontconfig>`,
  );
  return { ...(process.env as Record<string, string>), FONTCONFIG_FILE: file };
}

/** Takes fonts away, by where their files are. */
const withoutFonts = (...files: readonly string[]) =>
  `<selectfont><rejectfont>${files.map((file) => `<glob>/usr/share/fonts/${file}</glob>`).join("")}</rejectfont></selectfont>`;

/** A font that says it is another one, as people have who installed something of that name. */
const calls = (family: string, name: string) =>
  `<match target="scan"><test name="family"><string>${family}</string></test>
    <edit name="family" mode="assign_replace"><string>${name}</string></edit></match>`;

const COMPUTERS = {
  "as this one": undefined,
  "without Chinese fonts": withoutFonts(
    "*/wqy/*",
    "*/unifont/*",
    "*/ipafont-gothic/*",
    "*japanese*",
  ),
  "with other fonts of these names":
    calls("WenQuanYi Zen Hei", "得意黑") + calls("FreeSerif", "Noto Sans SC"),
} as const;

/** What the browser itself draws in a font, on a page with none of the editor's. */
const drawnIn = async (browser: Browser, font: string) => {
  const page = await browser.newPage();
  const picture = await page.evaluate((name) => {
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [900, 140];
    const painter = canvas.getContext("2d");
    if (painter) painter.font = `100px ${name}, monospace`;
    painter?.fillText("让想法动起来 Aa1", 10, 105);
    return canvas.toDataURL();
  }, font);
  await page.close();
  return picture;
};

/**
 * What the preview shows, once the scene is there with its fonts: a sum of its pixels, or nothing as
 * long as there is no text on it. It is worked out over there: the pixels take long to come here.
 */
async function pictureOf(page: Page): Promise<number | undefined> {
  const compositor = await findCompositor(page);
  const seen = await compositor
    ?.evaluate(() => {
      const canvas = document.querySelector("canvas");
      const data = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
      const pixels = new Uint32Array(data?.buffer ?? new ArrayBuffer(0));
      let [sum, dark] = [0, 0];
      for (const pixel of pixels) {
        sum = Math.imul(sum ^ pixel, 0x01000193);
        if ((pixel & 0xff) < 50) dark += 1;
      }
      return { sum, dark, corner: pixels.at(-1) };
    })
    .catch(() => undefined);
  const isShown = seen !== undefined && seen.corner === 0xff00ff00 && seen.dark > 20_000;
  return isShown ? seen.sum : undefined;
}

test("a scene in a font of the editor looks the same whatever fonts the computer has", async ({
  baseURL,
}) => {
  test.setTimeout(400_000);
  const folder = projectFolder({ a: { "index.html": TITLE } }, [{}]);
  let first: number | undefined;
  const without = new Map<string, string>();
  for (const [name, rules] of Object.entries(COMPUTERS)) {
    const browser = await chromium.launch({
      executablePath: process.env["AQ_CHROME"] as string,
      args: ["--site-per-process"],
      ...(rules !== undefined && { env: computerWith(rules) }),
    });
    without.set(name, await drawnIn(browser, `"得意黑"`));
    const context = await browser.newContext({
      baseURL: baseURL as string,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    // Projects of these tests stay in the browser, see `folders` in support.ts.
    await page.addInitScript(() => {
      if (window === window.top) localStorage.setItem("animaquill.projectsInBrowser", "yes");
    });
    await page.goto("/");
    await editorReady(page);
    await importFolder(page, folder);
    // The first one says how it looks, once that stays, and every other one has to look like that.
    let last: number | undefined;
    const stays = async () => {
      const before = last;
      last = await pictureOf(page);
      return last !== undefined && last === before;
    };
    await expect.poll(stays, { intervals: [1000], timeout: 90_000 }).toBe(true);
    first ??= last;
    expect(last, name).toBe(first);
    await browser.close();
  }
  // These computers do differ, or this would say nothing.
  expect(new Set(without.values()).size).toBe(3);
});

test("a scene without its font says so, is not exported, and starts again once there is a network", async ({
  page,
  problems: said,
}) => {
  test.setTimeout(120_000);
  await page.route(FONT_FILES, (route) => route.abort());
  await importFolder(page, projectFolder({ a: { "index.html": TITLE } }, [{}]));
  await showTab(page, "problems");
  const list = content(page, "problems");
  await expect(list).toContainText("字体 得意黑 没有加载到", { timeout: 60_000 });
  await chooseFromMenu(page, "文件", "导出当前帧");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(/用到的 .*得意黑.* 没有加载到/, { timeout: 60_000 });
  await dialog.getByRole("button", { name: "关闭" }).last().click();

  await page.unroute(FONT_FILES);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect(list).not.toContainText("没有加载到", { timeout: 60_000 });
  const started = page.waitForEvent("download");
  await chooseFromMenu(page, "文件", "导出当前帧");
  await started;
  expect(said.splice(0).filter((text) => !text.includes("ERR_FAILED"))).toEqual([]);
});

test("a font drawn on a canvas is not made bolder, takes what it lacks from the default one, and emoji are in colour", async ({
  page,
}) => {
  const seen = await page.evaluate(async () => {
    const add = async (family: string, file: string, weight: string) => {
      const bytes = await (await fetch(`/fonts/${file}`)).arrayBuffer();
      document.fonts.add(await new FontFace(family, bytes, { weight }).load());
    };
    const own = "smiley-sans@1.woff2";
    const byDefault = "noto-sans-sc@1.woff2";
    await add("Whole", byDefault, "1 1000");
    await add("Whole", own, "1 1000");
    await add("Regular", own, "400");
    await add("Default", byDefault, "1 1000");
    await add("Emoji", "noto-color-emoji@1.woff2", "1 1000");
    const draw = (font: string, text: string) => {
      const painter = new OffscreenCanvas(500, 140).getContext("2d");
      if (!painter) throw new Error("no canvas");
      painter.font = font;
      painter.fillText(text, 10, 105);
      return [...painter.getImageData(0, 0, 500, 140).data];
    };
    const same = (a: readonly number[], b: readonly number[]) =>
      a.some((part) => part > 0) && a.every((part, index) => part === b[index]);
    const TEXT = "加粗也是它";
    const emoji = draw('100px "Emoji"', "😀");
    return {
      bold: same(draw('700 100px "Whole"', TEXT), draw('400 100px "Whole"', TEXT)),
      madeBolder: !same(draw('700 100px "Regular"', TEXT), draw('400 100px "Regular"', TEXT)),
      own: same(draw('100px "Whole"', TEXT), draw('100px "Regular"', TEXT)),
      fallback: same(draw('100px "Whole"', "㊙"), draw('100px "Default"', "㊙")),
      colours: new Set(
        emoji.flatMap((part, index) =>
          index % 4 === 0 && emoji[index + 3] === 255
            ? [`${part},${emoji[index + 1]},${emoji[index + 2]}`]
            : [],
        ),
      ).size,
    };
  });
  expect(seen).toMatchObject({ bold: true, madeBolder: true, own: true, fallback: true });
  expect(seen.colours).toBeGreaterThan(20);
});

test("what people type while a saved file waits for its font stays, and is no conflict", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const come = Promise.withResolvers<void>();
  await page.route(FONT_FILES, async (route) => {
    await come.promise;
    await route.continue();
  });
  await importFolder(
    page,
    projectFolder({ a: { "index.html": "<p>A</p>", "a.css": "p {}" } }, [{}]),
  );
  await showTab(page, "files");
  await openFile(page, "a.css");
  await replaceAll(page, "p { font-family: 得意黑 }");
  // Twice, as people press it again while nothing seems to happen.
  await save(page);
  await save(page);
  await expect(page.getByText("正在下载字体：得意黑…")).toBeVisible();
  await page.keyboard.type("/* 接着写 */");
  come.resolve();
  const written = () =>
    page.evaluate(
      () =>
        (window as unknown as { aqState(): { files: Record<string, string> } }).aqState().files[
          "scenes/a/a.css"
        ],
    );
  await expect.poll(written).toContain("得意黑");
  await expect(page.getByText("正在下载字体：得意黑…")).toHaveCount(0);
  await expect(lines(page)).toContainText("接着写");
  await expect(code(page).getByText("这个文件在别处改了")).toHaveCount(0);
  await save(page);
  await expect.poll(written).toContain("接着写");
  await expect(editorTab(page, "a.css")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await projectNow(page)).assets).toEqual([SMILEY]);
});

/** Stands in for a model that writes a file of a scene, once per message. */
async function modelWrites(page: Page, path: string, text: string) {
  const results: string[] = [];
  const stream = (route: Route, body: string) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body,
    });
  await page.route(ANTHROPIC, (route) => {
    if (isConnectionTest(route)) return stream(route, anthropicSays("OK"));
    const { messages } = route.request().postDataJSON() as { messages: { content: unknown }[] };
    const parts = messages.at(-1)?.content;
    const result = Array.isArray(parts)
      ? (parts as { type: string }[]).find(({ type }) => type === "tool_result")
      : undefined;
    if (!result)
      return stream(route, anthropicCalls([{ name: "aq_file_write", input: { path, text } }]));
    results.push(JSON.stringify(result));
    return stream(route, anthropicSays("写好了。"));
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdefSECRET", "claude-test");
  await closeSettings(page);
  await showTab(page, "chat");
  const chat = content(page, "chat");
  return async () => {
    const before = results.length;
    const box = chat.getByRole("textbox", { name: /给 AI 发消息/ });
    await box.fill("写一个标题");
    await box.press("Enter");
    await expect.poll(() => results.length, { timeout: 60_000 }).toBe(before + 1);
    await expect(chat.getByTestId("chat-answer").last()).toHaveText("写好了。");
    return results.at(-1) as string;
  };
}

interface Seen {
  readonly assets: readonly string[];
  readonly files: readonly string[];
}

/** What the project has now. */
const projectNow = (page: Page): Promise<Seen> =>
  page.evaluate(() => {
    const state = (
      window as unknown as { aqState(): { assets?: object; files: object } }
    ).aqState();
    return { assets: Object.keys(state.assets ?? {}), files: Object.keys(state.files) };
  });

const PATH = "scenes/a/title.css";
const STYLE = `h1 { font-family: "得意黑" }`;

test("what AI writes in a font brings its file along, and one undo takes both back", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await importFolder(page, projectFolder({ a: { "index.html": "<p>A</p>" } }, [{}]));
  const ask = await modelWrites(page, PATH, STYLE);
  expect(await ask()).toContain("added fonts: 得意黑");
  const written = await projectNow(page);
  expect(written.files).toContain(PATH);
  expect(written.assets).toContain(SMILEY);

  await chooseFromMenu(page, "文件", "项目属性…");
  const properties = page.getByTestId("project-properties");
  await properties
    .getByRole("navigation", { name: "项目属性的分组" })
    .getByRole("button", { name: "字体", exact: true })
    .click();
  await expect(properties.getByTestId("project-fonts")).toHaveText("得意黑粗细 400");
  await page.keyboard.press("Escape");
  await expect(properties).toHaveCount(0);

  await content(page, "chat").getByRole("button", { name: "撤销这一轮" }).click();
  await expect
    .poll(() => projectNow(page))
    .toEqual({ assets: [], files: expect.not.arrayContaining([PATH]) });
});

test("a font that does not come, or is not the one it says, leaves the project as it was", async ({
  page,
  problems: said,
}) => {
  test.setTimeout(120_000);
  let answer: "nothing" | "another" = "nothing";
  await page.route(FONT_FILES, (route) =>
    answer === "nothing"
      ? route.abort()
      : route.fulfill({ status: 200, contentType: "font/woff2", body: "not that font" }),
  );
  await importFolder(page, projectFolder({ a: { "index.html": "<p>A</p>" } }, [{}]));
  const before = await projectNow(page);
  const ask = await modelWrites(page, PATH, STYLE);
  for (const next of ["nothing", "another"] as const) {
    answer = next;
    const result = await ask();
    expect(result).toContain('"is_error":true');
    expect(result).toContain("得意黑");
    expect(await projectNow(page)).toEqual(before);
  }
  // With the network back it is written, and the file that was not the font was not kept.
  await page.unroute(FONT_FILES);
  expect(await ask()).toContain("added fonts: 得意黑");
  expect((await projectNow(page)).assets).toContain(SMILEY);
  // The browser says of every file that it did not come, which was the point.
  expect(said.splice(0).filter((text) => !text.includes("ERR_FAILED"))).toEqual([]);
});
