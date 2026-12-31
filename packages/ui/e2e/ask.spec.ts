import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page, Route } from "@playwright/test";
import { addAnthropic, ANTHROPIC, anthropicSays, closeSettings } from "./ai-support.ts";
import { askBox, projectCard, sidebar } from "./start-support.ts";
import { chooseFromMenu, content, createProject, expect, tab, test } from "./support.ts";

/**
 * From one sentence on the start page to a project with AI at work: without AI set up, where the
 * words wait in the chat until it is; with it, where they go out by themselves. Every word people
 * wrote is there at every step. And an empty project, which says what to do first.
 */

test.use({ withProject: false, layout: "first" });

const WORDS = "讲讲海水为什么是咸的。先问一个问题，\n再一步步讲，最后留一句话";
const VOICE = readFileSync(fileURLToPath(new URL("./fixtures/clip.mp4", import.meta.url)));
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

const words = (page: Page) => askBox(page).getByRole("textbox", { name: "你想做一个什么视频？" });
const go = (page: Page) => page.getByTestId("start-go");
const chat = (page: Page) => content(page, "chat");
const box = (page: Page) => chat(page).getByRole("textbox", { name: /给 AI 发消息/ });

/** What the box holds, as its draft keeps it: its text with new lines, a block as its link. */
const draft = (page: Page) =>
  box(page).evaluate((root) => {
    let text = "";
    const walk = (node: Node, last: boolean) => {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? "";
      else if (node instanceof HTMLElement && node.dataset["href"] !== undefined)
        text += `[${node.dataset["label"]}](${node.dataset["href"]})`;
      else if (node.nodeName === "BR") text += last ? "" : "\n";
      else {
        if ((node.nodeName === "DIV" || node.nodeName === "P") && text && !text.endsWith("\n"))
          text += "\n";
        const children = [...node.childNodes];
        children.forEach((child, at) => walk(child, last && at === children.length - 1));
      }
    };
    const children = [...root.childNodes];
    children.forEach((child, at) => walk(child, at === children.length - 1));
    return text;
  });

/** How many files next to the words this browser keeps. */
const keptFiles = (page: Page) =>
  page.evaluate(async () => {
    const all = await indexedDB.databases();
    const name = all.map((each) => each.name ?? "").find((each) => each.includes("unsent"));
    if (name === undefined) return 0;
    return new Promise<number>((resolve, reject) => {
      const open = indexedDB.open(name);
      open.addEventListener("error", () => reject(open.error));
      open.addEventListener("success", () => {
        const [store = ""] = open.result.objectStoreNames;
        const count = open.result.transaction(store).objectStore(store).count();
        count.addEventListener("success", () => {
          resolve(count.result);
          open.result.close();
        });
      });
    });
  });

const answer = (route: Route, body: string) =>
  route.fulfill({
    status: 200,
    headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
    body,
  });

/** What people said in the last message of a request, all its text. */
function saidIn(route: Route): string {
  const { messages } = route.request().postDataJSON() as {
    messages: { role: string; content: string | { type: string; text?: string }[] }[];
  };
  const last = messages.findLast(({ role }) => role === "user")?.content ?? "";
  return typeof last === "string" ? last : last.map(({ text = "" }) => text).join("\n");
}

test("without AI: the words wait in the chat, next to how to connect one", async ({ page }) => {
  await expect(words(page)).toBeFocused();
  await expect(go(page)).toBeDisabled();
  await words(page).fill(WORDS);
  await askBox(page)
    .getByRole("button", { name: /^画幅：/ })
    .click();
  await page.getByRole("menuitemradio", { name: /^竖屏/ }).click();
  await go(page).click();

  // In the editor, in this browser, called after the first sentence, in the shape people chose.
  await expect(page).toHaveTitle("讲讲海水为什么是咸的 - AnimaQuill");
  await expect(page.getByTestId("keep-status")).toContainText("只在浏览器里");
  await expect(chat(page)).toBeVisible();
  await expect(chat(page).getByTestId("ai-setup")).toBeVisible();
  await expect.poll(() => draft(page)).toBe(WORDS);
  await expect(box(page)).toBeFocused();
  // Going to the services to connect moves the chat, never the page under the title bar.
  expect(await page.evaluate(() => document.scrollingElement?.scrollTop)).toBe(0);
  // Still there after a reload.
  await page.reload();
  await expect.poll(() => draft(page)).toBe(WORDS);
  await expect(box(page)).toContainText("海水为什么是咸的");
  // The start page has nothing left of it, and its box is a line now.
  await chooseFromMenu(page, "文件", "关闭项目");
  await expect(projectCard(page, "讲讲海水为什么是咸的")).toBeVisible();
  await expect(words(page)).toHaveValue("");
  await expect(askBox(page)).toHaveAttribute("data-compact", "true");
});

test("with AI: they go out by themselves, for a plan first", async ({ page }) => {
  const asked: { said: string; system: string }[] = [];
  await page.route(ANTHROPIC, (route) => {
    const said = saidIn(route);
    if (said.includes("海水")) {
      asked.push({ said, system: JSON.stringify(route.request().postDataJSON().system ?? "") });
    }
    return answer(route, anthropicSays("分三段讲：先抛问题，再讲来历。"));
  });
  // The service is set up with a project open, then people go back to the start.
  await createProject(page, "先前的");
  await addAnthropic(page, "sk-ant-test", "claude-test");
  await page.getByRole("button", { name: "关闭设置" }).click();
  await chooseFromMenu(page, "文件", "关闭项目");

  await words(page).fill(WORDS);
  await askBox(page)
    .getByRole("button", { name: /^时长：/ })
    .click();
  await page.getByRole("menuitemradio", { name: "1 分钟" }).click();
  await expect(askBox(page).getByRole("button", { name: /^模型：/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await words(page).press("Enter");

  await expect(chat(page)).toContainText("分三段讲", { timeout: 20_000 });
  expect(asked).toHaveLength(1);
  expect(asked[0]?.said).toContain(WORDS);
  expect(asked[0]?.said).toContain("时长约 1 分钟。");
  await expect.poll(() => draft(page)).toBe("");
  await expect(chat(page).getByTestId("chat-mode-plan")).toBeVisible();
});

test("files go with the words: pictures as assets, a script as what it says", async ({ page }) => {
  await words(page).fill("照稿子做一版");
  const choosing = page.waitForEvent("filechooser");
  await askBox(page).getByRole("button", { name: "添加讲稿、配音、图片" }).click();
  await (
    await choosing
  ).setFiles([
    { name: "图.png", mimeType: "image/png", buffer: PNG },
    { name: "口播.mp4", mimeType: "video/mp4", buffer: VOICE },
    { name: "讲稿.md", mimeType: "text/markdown", buffer: Buffer.from("第一句。\n第二句。") },
    { name: "多余.txt", mimeType: "text/plain", buffer: Buffer.from("不要") },
  ]);
  await askBox(page).getByRole("button", { name: "去掉“多余.txt”" }).click();
  await words(page).press("Enter");
  await expect(page).toHaveTitle("照稿子做一版 - AnimaQuill");
  await expect.poll(() => draft(page), { timeout: 20_000 }).toContain("口播");
  const kept = await draft(page);
  expect(kept).toMatch(/^照稿子做一版\n\n用这些素材：\[.*图.*\]\(aq:.*\) \[.*口播.*\]\(aq:.*\)/);
  expect(kept).toContain("稿子“讲稿.md”：\n第一句。\n第二句。");
  expect(kept).not.toContain("不要");
});

test("an example of what to ask goes into the box, not out, and a script begins it too", async ({
  page,
}) => {
  await page.getByRole("button", { name: "解释复利，竖屏 45 秒" }).click();
  await expect(words(page)).toHaveValue("解释复利，竖屏 45 秒");
  await expect(words(page)).toBeFocused();
  await expect(askBox(page).getByRole("button", { name: "画幅：竖屏" })).toBeVisible();
  await expect(tab(page, "preview")).toHaveCount(0);
  await words(page).fill("");
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "从配音或稿子开始" }).click();
  await (
    await choosing
  ).setFiles({
    name: "讲稿.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("一二三"),
  });
  await expect(words(page)).toHaveValue("照这份稿子，配上画面");
  await expect(askBox(page)).toContainText("讲稿.txt");
  // What is in the box stays through a reload, with its files, once they are written.
  await expect.poll(() => keptFiles(page)).toBe(1);
  await page.reload();
  await expect(words(page)).toHaveValue("照这份稿子，配上画面");
  await expect(askBox(page)).toContainText("讲稿.txt");
  await expect(page.getByTestId("start-lost-file")).toHaveCount(0);
  await go(page).click();
  await expect.poll(() => draft(page)).toContain("稿子“讲稿.txt”：\n一二三");
});

test("a file that could not be kept is asked for again, and nothing starts without it", async ({
  page,
}) => {
  await words(page).fill("照稿子做一版");
  const choosing = page.waitForEvent("filechooser");
  await askBox(page).getByRole("button", { name: "添加讲稿、配音、图片" }).click();
  await (await choosing).setFiles({ name: "图.png", mimeType: "image/png", buffer: PNG });
  await expect(askBox(page)).toContainText("图.png");
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.databases().then((all) => {
          const name = all.map((each) => each.name ?? "").find((each) => each.includes("unsent"));
          const request = indexedDB.deleteDatabase(name ?? "");
          request.addEventListener("success", () => resolve());
          request.addEventListener("error", () => reject(request.error));
        });
        open.catch(reject);
      }),
  );
  await page.reload();
  const lost = page.getByTestId("start-lost-file");
  await expect(lost).toHaveText("重新选“图.png”");
  await expect(words(page)).toHaveValue("照稿子做一版");
  await expect(go(page)).toBeDisabled();
  const again = page.waitForEvent("filechooser");
  await lost.click();
  await (await again).setFiles({ name: "图二.png", mimeType: "image/png", buffer: PNG });
  await expect(lost).toHaveCount(0);
  await expect(askBox(page)).toContainText("图二.png");
  await expect(go(page)).toBeEnabled();
});

test.describe("a page that people close", () => {
  test("leaves what they wrote on the start page to the next one", async ({ page, context }) => {
    await words(page).fill(WORDS);
    await askBox(page)
      .getByRole("button", { name: /^画幅：/ })
      .click();
    await page.getByRole("menuitemradio", { name: /^方形/ }).click();
    await askBox(page)
      .getByRole("button", { name: /^时长：/ })
      .click();
    await page.getByRole("menuitemradio", { name: "3 分钟" }).click();
    const url = page.url();
    const next = await context.newPage();
    await page.close();
    await next.goto(url);
    await expect(words(next)).toHaveValue(WORDS);
    await expect(askBox(next).getByRole("button", { name: "画幅：方形" })).toBeVisible();
    await expect(askBox(next).getByRole("button", { name: "时长：3 分钟" })).toBeVisible();
    // Once it went into a project, the next page starts with nothing.
    await go(next).click();
    await expect.poll(() => draft(next)).toContain("海水");
    const last = await context.newPage();
    await last.goto(url);
    await expect(words(last)).toHaveValue("");
  });

  test("leaves what was in the box of the chat to the next one", async ({ page, context }) => {
    // To look for a key, say: no AI is set up, so that the words have not gone anywhere.
    await words(page).fill(WORDS);
    await go(page).click();
    await expect.poll(() => draft(page)).toBe(WORDS);
    const url = page.url();
    const next = await context.newPage();
    await page.close();
    await next.goto(url);
    await expect(next).toHaveTitle("讲讲海水为什么是咸的 - AnimaQuill");
    await expect.poll(() => draft(next)).toBe(WORDS);
    // And so it is where they open the project from the start page.
    await next.close();
    const other = await context.newPage();
    await other.goto(new URL("/", url).href);
    await projectCard(other, "讲讲海水为什么是咸的").getByRole("link").click();
    await expect.poll(() => draft(other)).toBe(WORDS);
  });
});

test("an AI tool of this computer gets the project and the words", async ({ page }) => {
  await words(page).fill(WORDS);
  await page.getByTestId("start-local-ai").click();
  await expect(page).toHaveTitle("讲讲海水为什么是咸的 - AnimaQuill");
  const guide = page.getByRole("dialog");
  await expect(guide).toContainText("讲讲海水为什么是咸的");
  await expect(guide).not.toContainText("告诉我时间轴上有什么");
  await page.keyboard.press("Escape");
  await expect(guide).toHaveCount(0);
  await expect.poll(() => draft(page)).toBe(WORDS);
  await expect(chat(page).getByTestId("chat-hold")).toHaveCount(0);
});

test("connecting an AI from the start page comes back to the words, which go to it", async ({
  page,
}) => {
  await page.route(ANTHROPIC, (route) => answer(route, anthropicSays("先抛一个问题。")));
  await words(page).fill(WORDS);
  const models = askBox(page).getByRole("button", { name: /^模型：/ });
  await expect(models).toHaveCount(0);
  await page.getByTestId("start-connect-ai").click();
  await addAnthropic(page, "sk-ant-test", "claude-test");
  await closeSettings(page);
  await expect(page.getByTestId("start-connect-ai")).toHaveCount(0);
  await expect(models).toBeVisible();
  await expect(words(page)).toHaveValue(WORDS);
  // The model people choose for it stays with the words through a reload.
  await models.click();
  await page.getByRole("menuitemradio").first().click();
  await page.reload();
  await expect(words(page)).toHaveValue(WORDS);
  await go(page).click();
  await expect(chat(page)).toContainText("先抛一个问题。", { timeout: 20_000 });
});

test("the words stay where the project could not be made", async ({ page }) => {
  await words(page).fill(WORDS);
  await page.evaluate(() => {
    IDBDatabase.prototype.transaction = () => {
      throw new DOMException("The disk is full", "QuotaExceededError");
    };
  });
  await go(page).click();
  await expect(page.getByRole("status").or(page.getByRole("alert")).first()).toBeVisible();
  await expect(words(page)).toHaveValue(WORDS);
  await expect(go(page)).toBeEnabled();
  await page.reload();
  await expect(words(page)).toHaveValue(WORDS);
});

test("an empty project says what to do first, until there is something in it", async ({ page }) => {
  await createProject(page);
  const first = content(page, "preview").getByRole("group", { name: "开始做" });
  await expect(first.getByRole("button")).toHaveText(["让 AI 做第一版", "导入素材", "新建场景"]);
  await first.getByRole("button", { name: "让 AI 做第一版" }).click();
  // Without AI it leads to setting it up, with words to begin with in the box.
  const setup = chat(page).getByTestId("ai-setup");
  await expect(setup.getByRole("button").first()).toBeFocused();
  await expect.poll(() => draft(page)).toBe("做一个 1 分钟的视频，讲讲");
  await box(page).fill("讲讲月亮");
  await first.getByRole("button", { name: "让 AI 做第一版" }).click();
  await expect(setup).toHaveAttribute("data-lit", "");
  await expect.poll(() => draft(page)).toBe("讲讲月亮");
  const choosing = page.waitForEvent("filechooser");
  await first.getByRole("button", { name: "导入素材" }).click();
  await (await choosing).setFiles({ name: "图.png", mimeType: "image/png", buffer: PNG });
  await expect(first).toHaveCount(0);
  // Said once, and not in anybody's way: it is only in this browser.
  const reminder = page.getByText("素材先放在浏览器里，清理浏览器数据时会丢。");
  await expect(reminder).toBeVisible();
  // It goes by itself, off what it lies on; the title bar goes on saying it.
  await expect(reminder).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole("button", { name: /^只在浏览器里/ })).toBeVisible();
});

test("with AI, 让 AI 做第一版 leads to the words, then to sending them, and goes once it is asked", async ({
  page,
}) => {
  await page.route(ANTHROPIC, (route) => answer(route, anthropicSays("先定个提纲。")));
  await createProject(page);
  await addAnthropic(page, "sk-ant-test", "claude-test");
  await page.getByRole("button", { name: "关闭设置" }).click();
  const first = content(page, "preview").getByRole("group", { name: "开始做" });
  const ai = first.getByRole("button", { name: "让 AI 做第一版" });
  await ai.click();
  await expect.poll(() => draft(page)).toBe("做一个 1 分钟的视频，讲讲");
  await expect(box(page)).toBeFocused();
  // They go on where the words end.
  await page.keyboard.type("月亮");
  await expect.poll(() => draft(page)).toBe("做一个 1 分钟的视频，讲讲月亮");
  await ai.click();
  await expect(chat(page).getByTestId("chat-send")).toHaveAttribute("data-lit", "");
  await expect.poll(() => draft(page)).toBe("做一个 1 分钟的视频，讲讲月亮");
  await chat(page).getByTestId("chat-send").click();
  await expect(chat(page)).toContainText("先定个提纲。", { timeout: 20_000 });
  await expect(ai).toHaveCount(0);
  await expect(first.getByRole("button", { name: "导入素材" })).toBeVisible();
});

test("the keyboard alone gets from a sentence into the editor", async ({ page }) => {
  await expect(words(page)).toBeFocused();
  await page.keyboard.type("Why is the sky blue");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("in 30 s");
  // The plus, the shape, then how long.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "时长不限" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(askBox(page).getByRole("button", { name: "时长：30 秒" })).toBeFocused();
  // The tools of this computer, connecting an AI, then the start.
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("Tab");
  await expect(go(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveTitle("Why is the - AnimaQuill");
  await expect(box(page)).toBeFocused();
});

test("a project that opens has the keyboard on its timeline", async ({ page }) => {
  await createProject(page);
  await chooseFromMenu(page, "文件", "关闭项目");
  await expect(sidebar(page)).toBeVisible();
  await projectCard(page, "测试项目").getByRole("link").click();
  await expect(tab(page, "preview")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.activeElement?.closest("[data-panel]")?.getAttribute("data-panel") ?? "",
      ),
    )
    .toBe("timeline");
});

test.describe("the examples", () => {
  const INDEX = {
    version: 1,
    examples: [
      {
        id: "one-thing",
        kind: "template",
        name: "三十秒讲一件事",
        seconds: 30,
        width: 1080,
        height: 1920,
        cover: "cover.png",
        files: [
          "animaquill.json",
          "timelines/main/timeline.json",
          "scenes/card/scene.json",
          "scenes/card/index.html",
        ],
      },
    ],
  };

  test("show where there are any, and open as a copy of one's own", async ({ page, devPage }) => {
    // The site has some of its own.
    if (devPage) await expect(page.getByRole("region", { name: "模板" })).toHaveCount(0);
    await page.route("**/examples/**", (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname);
      if (path === "/examples/index.json") return route.fulfill({ json: INDEX });
      if (path.endsWith("cover.png")) return route.fulfill({ body: PNG, contentType: "image/png" });
      const file = new URL(`../../web${path}`, import.meta.url);
      return route.fulfill({ body: readFileSync(fileURLToPath(file)) });
    });
    await page.reload();
    const templates = page.getByRole("region", { name: "模板" });
    await expect(templates.getByRole("button")).toHaveText(["三十秒讲一件事0:30"]);
    await templates.getByRole("button").click();
    await expect(page).toHaveTitle("三十秒讲一件事 - AnimaQuill");
    await expect(content(page, "preview").getByRole("group", { name: "开始做" })).toHaveCount(0);
    // From the chat of a project without AI, back to where the examples are.
    await chat(page).getByTestId("chat-see-examples").click();
    await expect(templates).toBeVisible();
    await expect(projectCard(page, "三十秒讲一件事")).toBeVisible();
  });
});

test("what a browser without folders gave to keep comes back with one click", async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { showDirectoryPicker: undefined }));
  await page.reload();
  await createProject(page, "要留着的");
  const downloading = page.waitForEvent("download");
  await page.getByTestId("keep-status").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("要留着的.zip");
  const zip = readFileSync(await download.path());
  await page.getByRole("dialog").getByRole("button", { name: "关闭" }).click();
  await chooseFromMenu(page, "文件", "关闭项目");
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入备份" }).click();
  await (await choosing).setFiles({ name: "备份.zip", mimeType: "application/zip", buffer: zip });
  await page
    .getByRole("dialog", { name: "项目已导入" })
    .getByRole("button", { name: "关闭" })
    .click();
  await expect(page).toHaveTitle(/^要留着的.* - AnimaQuill$/);
  await chooseFromMenu(page, "文件", "关闭项目");
  // A file that is none says so.
  const again = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入备份" }).click();
  await (
    await again
  ).setFiles({
    name: "坏的.zip",
    mimeType: "application/zip",
    buffer: Buffer.from("不是压缩文件"),
  });
  await expect(page.getByRole("dialog")).toContainText("“坏的.zip”不是能读的 zip 文件");
});
