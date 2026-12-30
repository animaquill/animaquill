import type { BrowserContext, Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import {
  canCapture,
  content,
  expect,
  goTo,
  importFolder,
  needsPlainStage,
  openForScenes,
  projectFolder,
  sceneFrames,
  tab,
  test,
} from "./scene-support.ts";
import { cardMenu } from "./start-support.ts";
import {
  chooseFromMenu,
  editorReady,
  needsDevPage,
  newAsset,
  resourcesIn,
  showTab,
} from "./support.ts";

/**
 * A project whose scenes take the page down opens the next time without them: the rest of the
 * editor works, people open them one by one or all at once, and a scene whose code changed runs
 * again by itself. Another tab that has the project open is no reason for any of that.
 */

test.use({ withProject: false, trace: "off" });
needsPlainStage();
test.setTimeout(180_000);

const HANGS = `<!doctype html><body style="background:#f00"><script>while (true);</script>`;
const FINE = `<!doctype html><body style="background:#0f0"><script>window.fine = true</script>`;

const preview = (page: Page) => content(page, "preview");
const button = (page: Page, name: string) => preview(page).getByRole("button", { name });
const held = (page: Page) => preview(page).getByText("上次打开这个项目时页面卡死了");

/** Opens a project with a scene that hangs and one that is fine, both at the playhead. */
async function openHanging(page: Page): Promise<string> {
  await openForScenes(page);
  await importFolder(
    page,
    projectFolder({ bad: { "index.html": HANGS }, good: { "index.html": FINE } }, [
      { scene: "bad" },
      { scene: "good", above: true },
    ]),
  );
  // One test has each page that this takes load for seconds.
  await expect
    .poll(async () => (await sceneFrames(page)).length, { timeout: 20_000 })
    .toBeGreaterThan(0);
  return page.url();
}

/** The page goes down on the spot, with nothing left to say, as one that hangs does when killed. */
async function crash(page: Page): Promise<void> {
  const client = await page.context().newCDPSession(page);
  const gone = page.waitForEvent("crash");
  void client.send("Page.crash").catch(() => {});
  await gone;
}

async function openAgain(context: BrowserContext, address: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(address);
  await editorReady(page);
  await expect(tab(page, "preview")).toBeVisible();
  return page;
}

const write = (page: Page, path: string, text: string) =>
  page.evaluate(
    (params) =>
      (window as unknown as { aqExecute: (call: unknown) => unknown }).aqExecute({
        type: "file.write",
        params,
      }),
    { path, text },
  );

/** The scenes of this browser's records of windows that run some. */
const recorded = (page: Page) =>
  page.evaluate(() =>
    Object.entries(localStorage)
      .filter(([key]) => key.startsWith("animaquill.opening."))
      .flatMap(([, kept]) => (JSON.parse(kept as string) as { scenes: string[] }).scenes)
      .map((scene) => scene.slice(0, scene.lastIndexOf("@")))
      .toSorted(),
  );

/** The scene that is fine runs. One that hangs never answers, so nobody waits for that. */
const isFine = (page: Page) =>
  expect
    .poll(
      async () => {
        const all = (await sceneFrames(page)).map((frame) =>
          Promise.race([
            frame.evaluate(() => "fine" in window).catch(() => false),
            new Promise<boolean>((resolve) => setTimeout(resolve, 1000, false)),
          ]),
        );
        return (await Promise.all(all)).filter(Boolean).length;
      },
      { timeout: 30_000 },
    )
    .toBe(1);

test("after a crash the editor opens without the scenes that ran, every time, until their code changes", async ({
  page,
  devPage,
  context,
}) => {
  test.skip(!devPage, needsDevPage("window.aqExecute"));
  const address = await openHanging(page);
  await crash(page);

  const second = await openAgain(context, address);
  await expect(held(second)).toContainText("先没有运行 2 个场景");
  expect(await sceneFrames(second)).toHaveLength(0);
  const clips = content(second, "timeline").getByRole("option");
  await expect(clips).toHaveCount(2);
  await newAsset(second, "纯色片段");
  await expect(clips).toHaveCount(3);
  await second.close({ runBeforeUnload: false });

  // Nobody opened them, so the third time is as safe as the second.
  const third = await openAgain(context, address);
  await expect(held(third)).toContainText("先没有运行 2 个场景");
  await write(third, "scenes/bad/index.html", FINE);
  await expect(held(third)).toContainText("先没有运行“场景 good”");
  await isFine(third);
  await write(third, "scenes/good/index.html", `${FINE}<p>2</p>`);
  await expect(held(third)).toHaveCount(0);
  await expect.poll(async () => (await sceneFrames(third)).length).toBe(2);
});

test("scenes open one by one: the one that hangs stops with a word, and the others show", async ({
  page,
  context,
}) => {
  const address = await openHanging(page);
  await crash(page);
  const second = await openAgain(context, address);
  await button(second, "逐个打开").click();
  await expect(preview(second).getByText(/正在打开“场景 \w+”（1\/2）/)).toBeVisible();
  await expect(preview(second).getByText("“场景 bad”卡死了，已经停止运行。")).toBeVisible({
    // It gets three tries, and up to 30 seconds to load in each.
    timeout: 120_000,
  });
  await isFine(second);
  await expect(held(second)).toHaveCount(0);
});

test("a crash while something plays counts, however long the project was open before", async ({
  page,
  context,
}) => {
  await openForScenes(page);
  await importFolder(
    page,
    projectFolder({ late: { "index.html": FINE } }, [{ scene: "late", duration: "30" }]),
  );
  await expect.poll(() => recorded(page)).toEqual(["late"]);
  // It stood still and answered for long enough.
  await expect.poll(() => recorded(page), { timeout: 60_000 }).toEqual([]);
  const address = page.url();
  await button(page, "播放").first().click();
  await expect.poll(() => recorded(page)).toEqual(["late"]);
  await crash(page);
  const second = await openAgain(context, address);
  await expect(held(second)).toContainText("先没有运行“场景 late”");
  await button(second, "运行它").click();
  await expect(held(second)).toHaveCount(0);
  await isFine(second);
});

test("scenes that open one by one get the playhead, wherever they are", async ({
  page,
  context,
}) => {
  await openForScenes(page);
  await importFolder(
    page,
    projectFolder({ b: { "index.html": FINE }, c: { "index.html": FINE } }, [
      { scene: "b", start: "8", duration: "3" },
      { scene: "c", start: "20", duration: "3" },
    ]),
  );
  const address = page.url();
  await goTo(page, "0:09");
  // Making the picture of the project may run the other one for a moment.
  await expect.poll(() => recorded(page)).toContain("b");
  await goTo(page, "0:21");
  await expect.poll(() => recorded(page)).toEqual(["b", "c"]);
  await crash(page);

  const second = await openAgain(context, address);
  await expect(held(second)).toContainText("先没有运行 2 个场景");
  const time = second.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });
  await expect(time).toContainText("0:00");
  await button(second, "逐个打开").click();
  await expect(time).toContainText("0:20", { timeout: 60_000 });
  await isFine(second);
  await expect(held(second)).toHaveCount(0);
  await expect(preview(second).getByText(/正在打开/)).toHaveCount(0);
});

test("a project whose playhead is further along does not open the scene at the start first", async ({
  page,
}) => {
  // What the preview says of its scenes, from the very start of the page on.
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const said: string[] = [];
    Object.assign(window, { aqSaid: said });
    addEventListener("message", (event) => {
      const around = document.querySelector<HTMLIFrameElement>('iframe[data-compositor="preview"]');
      if (!around || event.source !== around.contentWindow) return;
      const { type, layer, status } = event.data ?? {};
      if (type === "scene-status") said.push(`${layer} ${status.state}`);
    });
  });
  const said = () => page.evaluate(() => (window as unknown as { aqSaid: string[] }).aqSaid);
  await openForScenes(page);
  await importFolder(
    page,
    projectFolder({ first: { "index.html": FINE }, later: { "index.html": FINE } }, [
      { scene: "first", start: "0", duration: "3" },
      { scene: "later", start: "20", duration: "3" },
    ]),
  );
  await goTo(page, "0:21");
  await expect.poll(said).toContain("clip1 ready");
  await page.reload();
  await editorReady(page);
  await expect.poll(said, { timeout: 30_000 }).toContain("clip1 ready");
  const time = page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });
  await expect(time).toContainText("0:21");
  expect((await said()).filter((line) => line.startsWith("clip0 "))).toEqual([]);
});

test("a scene that waits runs where people play it on its own, and the preview goes on asking", async ({
  page,
  context,
}) => {
  await openForScenes(page);
  await importFolder(page, projectFolder({ good: { "index.html": FINE } }, [{ scene: "good" }]));
  await expect.poll(async () => (await sceneFrames(page)).length).toBe(1);
  await crash(page);

  const second = await openAgain(context, page.url());
  await expect(held(second)).toContainText("先没有运行“场景 good”");
  await showTab(second, "assets");
  const card = resourcesIn(second, "assets").filter({ hasText: "场景 good" });
  const details = content(second, "properties").getByRole("region", { name: "素材的详细信息" });
  const why = details.getByRole("status").filter({ hasText: "先没有运行“场景 good”" });
  // Neither the pointer on its card nor a look at its details is a reason to run it.
  await card.click({ modifiers: ["ControlOrMeta"] });
  await expect(why).toBeVisible();
  await second.waitForTimeout(1500);
  expect(await sceneFrames(second)).toHaveLength(0);

  await details.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(async () => (await sceneFrames(second)).length).toBe(1);
  await expect(why).toHaveCount(0);
  await expect(held(second)).toBeVisible();
  // Once it runs in the preview, nothing holds it back anywhere.
  await button(second, "运行它").click();
  await expect(held(second)).toHaveCount(0);
  await expect.poll(async () => (await sceneFrames(second)).length).toBe(2);
});

test("all scenes open at once, and opening them that takes the page down again is remembered", async ({
  page,
  context,
}) => {
  const address = await openHanging(page);
  await crash(page);
  const second = await openAgain(context, address);
  await button(second, "全部打开").click();
  await expect(held(second)).toHaveCount(0);
  await expect.poll(async () => (await sceneFrames(second)).length).toBeGreaterThan(0);
  await crash(second);
  const third = await openAgain(context, address);
  await expect(held(third)).toBeVisible();
});

test("another tab with the project open, or one that closed, holds nothing back", async ({
  page,
  context,
}) => {
  // As from far away: windows close while pictures of the scenes for the timeline are being made.
  // The scenes in those take longer still, so that they are not done by then.
  await context.route(/\/(?:compositor|scene)\.html/, async (route) => {
    const forPictures = route.request().frame().parentFrame()?.name() === "clips";
    await new Promise((resolve) => {
      setTimeout(resolve, forPictures ? 10_000 : 2000);
    });
    await route.continue().catch(() => {});
  });
  // Small pictures wait for the preview first, here until it has waited long enough.
  const makesPictures = (each: Page) =>
    expect(each.locator('iframe[data-compositor="clips"]')).toHaveCount(1, { timeout: 60_000 });
  const someRun = (each: Page) =>
    expect
      .poll(async () => (await sceneFrames(each)).length, { timeout: 20_000 })
      .toBeGreaterThan(0);
  const address = await openHanging(page);
  const second = await openAgain(context, address);
  await someRun(second);
  await expect(held(second)).toHaveCount(0);
  await Promise.all([makesPictures(page), makesPictures(second)]);
  await second.close();
  await page.goto("about:blank");
  const third = await openAgain(context, address);
  await someRun(third);
  await expect(held(third)).toHaveCount(0);
});

test("AI knows which scenes do not run, its look says so and runs none, and people ask it in one click", async ({
  page,
  context,
}) => {
  const address = await openHanging(page);
  await crash(page);
  const second = await openAgain(context, address);
  const sent: { messages: unknown }[] = [];
  const stream = (route: Route, body: string) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body,
    });
  await second.route(ANTHROPIC, (route) => {
    if (isConnectionTest(route)) return stream(route, anthropicSays("OK"));
    sent.push(route.request().postDataJSON() as { messages: unknown });
    return sent.length === 1
      ? stream(
          route,
          anthropicCalls([
            { name: "aq_project_status", input: {} },
            { name: "aq_render_frames", input: { times: ["1"] } },
          ]),
        )
      : stream(route, anthropicSays("是一个死循环。"));
  });
  await addAnthropic(second, "sk-ant-test-0123456789abcdefSECRET", "claude-test");
  await closeSettings(second);
  await showTab(second, "preview");
  await button(second, "让 AI 看看").click();
  const chat = content(second, "chat");
  const box = chat.getByRole("textbox", { name: /给 AI 发消息/ });
  await expect(box).toContainText("请看看它们的代码");
  await expect(box).toContainText("场景 bad");
  // It is people who send it.
  expect(sent).toHaveLength(0);
  await box.press("Enter");
  await expect(chat.getByTestId("chat-answer")).toHaveText("是一个死循环。", { timeout: 60_000 });
  const heard = JSON.stringify(sent[1]?.messages);
  expect(heard).toContain("scenes not running, the page hung with them");
  // Where the browser cannot draw scenes at all, that comes first.
  expect(heard).toContain(
    canCapture ? "the page hung with this code" : "this browser cannot capture scenes",
  );
  expect(await sceneFrames(second)).toHaveLength(0);
  await expect(held(second)).toBeVisible();
});

test("the start page opens a project without running its scenes", async ({ page }) => {
  await openHanging(page);
  await chooseFromMenu(page, "文件", "关闭项目");
  await cardMenu(page, "场景项目", "不运行场景打开");
  await expect(preview(page).getByText("场景没有运行")).toBeVisible();
  // The cover of the project as it closed may still be on its way.
  await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 60_000 }).toBe(0);
  await button(page, "重新运行场景").click();
  await expect.poll(async () => (await sceneFrames(page)).length).toBeGreaterThan(0);
});
