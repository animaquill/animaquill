import type { Locator, Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import { importFolder, needsPlainStage, openForScenes, projectFolder } from "./scene-support.ts";
import { chooseLayout, content, devPageOnly, expect, test, showTab } from "./support.ts";

/**
 * The card of a task says what each thing it changed was and is now, and opens to more where there
 * is more: keys as two curves, code line by line and side by side in the code editor, and the
 * picture before and after in one frame. From the undo log of the task, so also after a reload and once it was
 * taken back; not where this device has no log of it.
 */

devPageOnly("window.aqExecute, window.aqState and the undo hooks");

const chat = (page: Page) => content(page, "chat");
const card = (page: Page) => chat(page).getByTestId("chat-card").last();
const row = (page: Page, text: string) =>
  card(page).getByTestId("chat-change").filter({ hasText: text });
const opener = (line: Locator) => line.locator("button[aria-expanded]");

/** Where the pictures for the design's checks go, besides the output of the test. */
const shoot = (target: Page | Locator, name: string) =>
  target.screenshot({ path: test.info().outputPath(`sd1-${name}.png`) });

const CODE = Array.from({ length: 30 }, (_, index) => `export const n${index + 1} = ${index + 1};`);
const NEW_CODE = CODE.map((line, index) =>
  index === 9 ? "export const n10 = 100;" : index === 24 ? "export const n25 = 250;" : line,
).join("\n");

const execute = (page: Page, call: object, options?: object) =>
  page.evaluate(
    ([given, how]) => {
      const run = (
        window as unknown as { aqExecute: (call: unknown, options?: unknown) => { ok: boolean } }
      ).aqExecute;
      return run(given, how).ok;
    },
    [call, options] as const,
  );

/** How much of a text there is no room for, and how much room it leaves empty. */
const room = (part: Locator) =>
  part.evaluate((it) => {
    const text = document.createRange();
    text.selectNodeContents(it);
    const empty = it.getBoundingClientRect().width - text.getBoundingClientRect().width;
    // Less than a pixel too little is enough for dots at its end, and `clientWidth` is rounded.
    return { cut: empty < -0.02, hole: empty > 1 };
  });
const whole = { cut: false, hole: false };

/** Two color clips on the first video track and a file of code, as people made them. */
async function prepare(page: Page) {
  const track = await page.evaluate(() => {
    const state = (
      window as unknown as {
        aqState: () => { timelines: Record<string, { tracks: Record<string, { kind: string }> }> };
      }
    ).aqState();
    const tracks = state.timelines["main"]?.tracks ?? {};
    return Object.keys(tracks).find((id) => tracks[id]?.kind === "video");
  });
  const clip = (id: string, name: string, start: string, color: string) => ({
    type: "clip.add",
    params: {
      timeline: "main",
      track,
      id,
      name,
      start,
      duration: "5",
      source: { kind: "color", color },
      properties: { "transform.width": 600, "transform.height": 300 },
    },
  });
  expect(await execute(page, clip("clip_title", "标题", "0", "#e5484d"))).toBe(true);
  expect(await execute(page, clip("clip_logo", "Logo", "5", "#3366ff"))).toBe(true);
  expect(
    await execute(page, {
      type: "file.write",
      params: { path: "code/helper.js", text: `${CODE.join("\n")}\n` },
    }),
  ).toBe(true);
}

const stream = (route: Route, body: string) =>
  route.fulfill({
    status: 200,
    headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
    body,
  });

/** People ask for something, and AI answers with these calls, a round each, before it is done. */
async function aiDoes(
  page: Page,
  message: string,
  answers: readonly Parameters<typeof anthropicCalls>[0][],
) {
  let round = 0;
  await page.route(ANTHROPIC, (route: Route) => {
    if (isConnectionTest(route)) return stream(route, anthropicSays("OK"));
    const calls = answers[round];
    round += 1;
    return stream(
      route,
      calls
        ? anthropicCalls(calls).replaceAll("toolu_", `toolu_${round}_`)
        : anthropicSays("改好了。"),
    );
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
  await closeSettings(page);
  await showTab(page, "chat");
  const box = chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
  await box.fill(message);
  await box.press("Enter");
  await expect(chat(page).getByText("改好了。")).toBeVisible({ timeout: 30_000 });
}

/**
 * AI reads the clips and the file, then in one task moves the title and fades it in with keys,
 * makes the logo shorter, and rewrites two lines of the code.
 */
async function aiChanges(page: Page) {
  await aiDoes(page, "把标题挪进来，淡入，Logo 短一点，常量改一下", [
    [
      { name: "aq_object_read", input: { ids: ["clip_title", "clip_logo"] } },
      { name: "aq_file_read", input: { path: "code/helper.js" } },
    ],
    [
      {
        name: "aq_edit",
        input: {
          summary: "挪标题、加淡入、缩短 Logo",
          operations: [
            {
              op: "property.edit",
              timeline: "main",
              edits: [
                { owner: { clip: "clip_title" }, path: "transform.x", op: "set", value: -300 },
                {
                  owner: { clip: "clip_title" },
                  path: "opacity",
                  op: "putKeys",
                  keys: [
                    { time: "0", value: 0 },
                    { time: "2", value: 1 },
                  ],
                },
              ],
            },
            { op: "clip.trim", timeline: "main", clip: "clip_logo", end: "8" },
          ],
        },
      },
      { name: "aq_file_write", input: { path: "code/helper.js", text: `${NEW_CODE}\n` } },
    ],
  ]);
  await expect(card(page).getByTestId("chat-change")).toHaveCount(3);
}

/** Keeps what changed and its undo logs, as a page that goes away a moment later does. */
async function reload(page: Page) {
  await page.evaluate(async () => {
    const hooks = window as unknown as {
      aqSave: () => Promise<unknown>;
      aqUndoSaved: () => Promise<unknown>;
    };
    await hooks.aqSave();
    await hooks.aqUndoSaved();
  });
  await page.reload();
  await showTab(page, "chat");
}

/** Opens a line and resolves to what it shows. */
async function openLine(line: Locator): Promise<Locator> {
  await expect(opener(line)).toHaveAttribute("aria-expanded", "false");
  await opener(line).click();
  await expect(opener(line)).toHaveAttribute("aria-expanded", "true");
  const detail = line.getByTestId("chat-change-detail");
  await expect(detail).toBeVisible();
  return detail;
}

/** The logo has one field, which its row says as the properties panel writes it. */
async function checkLogo(page: Page) {
  const logo = row(page, "Logo");
  await expect(logo).toContainText("时长");
  await expect(logo.getByTestId("chat-change-value")).toHaveText("0:05/000:03/00");
}

/** The title opens to the keys it got. */
async function checkTitle(page: Page) {
  await openLine(row(page, "标题"));
  const keys = row(page, "标题").locator('[data-field="properties.opacity"]');
  await expect(keys.locator("svg polyline")).toHaveCount(2);
  await opener(row(page, "标题")).click();
}

test("each line opens to before and after: a value, keys, code, the picture", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  await aiChanges(page);

  // Only how long it is: the middle of it looks the same before and after, so no pictures, and
  // nothing to open.
  await checkLogo(page);
  await expect(opener(row(page, "Logo"))).toHaveCount(0);
  await shoot(page, "properties");

  // Keys: two curves over the clock of the clip, the one before dashed, each key a dot; and the
  // other property of the same clip as a value.
  const detail = await openLine(row(page, "标题"));
  const title = row(page, "标题");
  const keys = title.locator('[data-field="properties.opacity"]');
  await expect(keys.locator("svg polyline")).toHaveCount(2);
  await expect(keys.locator("svg circle")).toHaveCount(2);
  const x = title.locator('[data-field="properties.transform.x"]');
  await expect(x).toContainText("位置 X");
  await expect(x.getByTestId("chat-change-value")).toHaveText("0-300");

  // The picture before and after, rendered now, at the middle of the clip.
  const pictures = title.getByTestId("chat-change-pictures");
  await expect(pictures).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  await expect(pictures).toContainText("改之前");
  await expect(pictures).toContainText("现在");
  await expect(pictures.locator("img").first()).not.toHaveJSProperty("naturalWidth", 0);
  await keys.scrollIntoViewIfNeeded();
  await shoot(page, "keys");
  await pictures.scrollIntoViewIfNeeded();
  await shoot(page, "pictures");
  // The line between them moves with the arrow keys as well.
  const line = pictures.getByRole("slider", { name: "拖动对比" });
  await line.focus();
  await line.press("End");
  await expect(line).toHaveValue("100");
  await detail.getByRole("button", { name: "跳到 0:02/15" }).click();
  await expect(
    page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }),
  ).toContainText("0:02/15");

  // Code: the lines that changed with two around each, red and green; side by side in the editor.
  await showTab(page, "chat");
  await opener(row(page, "标题")).click();
  await expect(detail).toBeHidden();
  const file = await openLine(row(page, "helper.js"));
  const lines = file.getByTestId("chat-change-code").locator("[data-kind]");
  await expect(file.getByTestId("chat-change-code").locator('[data-kind="removed"]')).toHaveText([
    "10export const n10 = 10;",
    "25export const n25 = 25;",
  ]);
  await expect(file.getByTestId("chat-change-code").locator('[data-kind="added"]')).toHaveText([
    "10export const n10 = 100;",
    "25export const n25 = 250;",
  ]);
  await expect(lines).toHaveCount(2 * (2 + 2 + 2));
  // Between the two pieces, a line that says lines were left out. The line says which file it is.
  await expect(file.getByTestId("chat-change-code")).toContainText("⋯");
  await file.scrollIntoViewIfNeeded();
  await shoot(page, "code");
  await file.getByRole("button", { name: "打开对比" }).click();
  const compare = page.locator('[data-compare="code/helper.js"]');
  await expect(compare.locator(".monaco-diff-editor")).toBeVisible({ timeout: 30_000 });
  // Side by side, with what went on the left and what came on the right.
  await expect(compare.locator(".editor.original .line-delete")).toHaveCount(2);
  await expect(compare.locator(".editor.modified .line-insert")).toHaveCount(2);
  await expect(page.getByRole("tab", { name: "helper.js 对比" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await shoot(page, "compare");

  // The width of a phone.
  // In the layout people begin with, which keeps room for the chat however narrow it gets.
  await chooseLayout(page, "创作");
  await page.setViewportSize({ width: 390, height: 844 });
  await showTab(page, "chat");
  await opener(row(page, "helper.js")).click();
  await opener(row(page, "标题")).click();
  await row(page, "标题").getByTestId("chat-change-pictures").scrollIntoViewIfNeeded();
  await shoot(page, "390");
});

test("however narrow the chat is, a line says what changed of what", async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await prepare(page);
  for (const [id, text] of [
    ["heading", "片头"],
    ["ending", "片尾"],
  ]) {
    const params = { timeline: "main", id, text, start: "0", duration: "5" };
    expect(await execute(page, { type: "text.add", params })).toBe(true);
  }
  const set = (clip: string, path: string, value: unknown) => {
    const edits = [{ owner: { clip }, path, op: "set", value }];
    return { op: "property.edit", timeline: "main", edits };
  };
  const operations = [
    set("heading", "text.color", "#ff8800"),
    {
      op: "clip.update",
      timeline: "main",
      clip: "ending",
      changes: { source: { kind: "text", text: "再见了，下个夏天见" } },
    },
    set("clip_logo", "transform.x", -206.25),
  ];
  await aiDoes(page, "片头换个颜色，片尾改句话，Logo 往左挪", [
    [{ name: "aq_object_read", input: { ids: ["heading", "ending", "clip_logo"] } }],
    [{ name: "aq_edit", input: { summary: "换颜色、改字、挪 Logo", operations } }],
  ]);
  const names = card(page).getByTestId("chat-change-name");
  await expect(names).toHaveText(["片头颜色", "再见了，下个夏天见文字", "Logo位置 X"]);
  const part = (line: number, text: string) =>
    card(page).getByTestId("chat-change").nth(line).getByText(text, { exact: true });
  for (const width of [340, 260, 220, 200, 184]) {
    await card(page).evaluate((it, now) => (it.style.width = `${now}px`), width);
    await shoot(card(page), `names-${width}`);
    // A color still shows once there is no room for how it is written, and only the beginning of a
    // long text would be there anyway. A number is whole or it says another one.
    const parts: [number, string][] = [
      [0, "片头"],
      [0, "颜色"],
      [1, "文字"],
      [2, "-206.25"],
    ];
    if (width >= 200) parts.push([2, "Logo"]);
    if (width >= 220) parts.push([0, "#ff8800"], [2, "位置 X"]);
    for (const [line, text] of parts) {
      expect(await room(part(line, text)), `${text} at ${width}`).toEqual(whole);
    }
  }
});

test("after a reload, once the task was taken back, and in a conversation opened again, lines still open", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await prepare(page);
  await aiChanges(page);
  await reload(page);
  await expect(card(page).getByRole("button", { name: "撤销这一轮" })).toBeVisible();
  await checkLogo(page);
  await checkTitle(page);

  await card(page).getByRole("button", { name: "撤销这一轮" }).click();
  await expect(card(page).getByRole("button", { name: "重做这一轮" })).toBeVisible();
  // Taken back, the line shows what the task did, as before.
  await checkLogo(page);
  await checkTitle(page);
  await reload(page);
  await checkLogo(page);
  await checkTitle(page);

  // Another conversation, then this one again from the list.
  await chat(page).getByTestId("chat-new").click();
  await expect(chat(page).getByTestId("chat-card")).toHaveCount(0);
  await chat(page).getByTestId("chat-title").click();
  await chat(page)
    .getByTestId("chat-switcher-row")
    .filter({ hasText: /^把标题挪进来/ })
    .click();
  await checkLogo(page);
  await checkTitle(page);
});

test("without the undo log of a task, as once it was cleared, nothing opens", async ({ page }) => {
  test.setTimeout(150_000);
  await prepare(page);
  await aiChanges(page);
  await expect(opener(card(page).getByTestId("chat-change"))).toHaveCount(2);

  await page.evaluate(() =>
    (window as unknown as { aqUndoCleared: () => Promise<unknown> }).aqUndoCleared(),
  );
  await expect(card(page).getByTestId("chat-change")).toHaveCount(3);
  await expect(opener(card(page).getByTestId("chat-change"))).toHaveCount(0);
  await expect(card(page).getByTestId("chat-change").first()).toContainText(/标题|Logo|helper/);
});

test("past the newest 50 tasks and batches, the oldest does not open any more", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await prepare(page);
  await aiChanges(page);
  await expect(opener(card(page).getByTestId("chat-change"))).toHaveCount(2);
  for (let index = 0; index < 50; index++) {
    expect(
      await execute(
        page,
        { type: "marker.add", params: { timeline: "main", time: String(index), name: `${index}` } },
        { origin: `ai:filler-${index}` },
      ),
    ).toBe(true);
    // Each saved on its own, as tasks are.
    await page.evaluate(() =>
      (window as unknown as { aqUndoSaved: () => Promise<unknown> }).aqUndoSaved(),
    );
  }
  await expect(opener(card(page).getByTestId("chat-change"))).toHaveCount(0);
  await expect(card(page).getByTestId("chat-change")).toHaveCount(3);
});

test.describe("of a thing in a scene", () => {
  test.use({ withProject: false });
  needsPlainStage();

  const NAME = "她和男朋友合照里的她自己";
  const PHOTO = `<!doctype html>
<style>body { margin: 0; background: #234 } div { width: 100px; height: 100px; background: #fff }</style>
<div></div>
<script>
  const number = { type: "number", unit: "world", default: 0 };
  const her = aq.object("her", {
    name: "${NAME}",
    properties: {
      x: { ...number, name: "左右" },
      y: { ...number, name: "上下" },
      size: { type: "number", name: "大小", unit: "ratio", default: 1 },
      color: { type: "color", name: "颜色", default: "#ffffff" },
    },
  });
  const far = { ...number, name: "离窗台边上那盆花有多远" };
  aq.object("cat", { name: "猫", properties: { x: { ...number, name: "左右" }, far } });
  aq.frame((seconds) => {
    const { x, y } = her.at(seconds);
    document.querySelector("div").style.translate = x + "px " + y + "px";
  });
</script>`;
  const edit = (path: string, value: number | string) => ({
    owner: { clip: "photo" },
    path: `object.${path}`,
    op: "set",
    value,
  });

  test("in a narrow chat its long name gives way, not what changed of it", async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await openForScenes(page);
    await importFolder(page, projectFolder({ a: { "index.html": PHOTO } }, [{ id: "photo" }]));
    const edits = [
      edit("her.x", 40),
      edit("her.y", -206.25),
      edit("her.size", 1.25),
      edit("her.color", "#ff8800"),
      edit("cat.x", 5),
      edit("cat.far", -30),
    ];
    const operations = [{ op: "property.edit", timeline: "main", edits }];
    await aiDoes(page, "把照片里的她往右上挪", [
      [{ name: "aq_object_read", input: { ids: ["photo"] } }],
      [{ name: "aq_edit", input: { summary: "挪了挪她和猫", operations } }],
    ]);
    // More than two fields are only counted, until the row opens.
    await opener(card(page).getByTestId("chat-change")).click();
    const field = (path: string) =>
      card(page).locator(`[data-field="properties.object.${path}"]`).getByTestId("chat-field");
    for (const [path, what] of [
      ["her.x", "”的左右"],
      ["her.y", "”的上下"],
    ] as const) {
      await expect(field(path)).toHaveText(`“${NAME}${what}`);
      expect((await room(field(path).getByText(NAME, { exact: true }))).cut).toBe(true);
      expect(await room(field(path).getByText(what, { exact: true }))).toEqual(whole);
    }
    await expect(field("cat.x")).toHaveText("“猫”的左右");
    expect(await room(field("cat.x").getByText("猫", { exact: true }))).toEqual(whole);
    await shoot(card(page), "long-name");

    // As narrow as a chat can get, what changed and its value still are all there, as far as they
    // fit in a line at all. A number goes before the rest of it, and a short name before both. How a
    // color is written goes after them: it shows.
    for (const width of [260, 220, 184]) {
      await card(page).evaluate((it, now) => (it.style.width = `${now}px`), width);
      for (const [path, what, value] of [
        ["her.x", "”的左右", "40"],
        ["her.y", "”的上下", "-206.25"],
        ["her.size", "”的大小", "125%"],
        ["her.color", "”的颜色", width === 260 ? "#ff8800" : undefined],
        ["cat.x", "”的左右", "5"],
        ["cat.far", undefined, "-30"],
      ] as const) {
        const now = card(page)
          .locator(`[data-field="properties.object.${path}"]`)
          .getByTestId("chat-change-value");
        if (value !== undefined) {
          const written = now.getByText(value, { exact: true });
          expect(await room(written), `${path} at ${width}`).toEqual(whole);
        }
        if (what === undefined || (path === "her.y" && width < 200)) continue;
        const said = field(path).getByText(what, { exact: true });
        expect(await room(said), `${path} at ${width}`).toEqual(whole);
      }
      for (const path of ["cat.x", "cat.far"]) {
        const cat = field(path).getByText("猫", { exact: true });
        expect(await room(cat), `${path} at ${width}`).toEqual(whole);
      }
      await shoot(card(page), `long-name-${width}`);
    }
    await card(page).evaluate((it) => it.style.removeProperty("width"));

    // So it does in the list of what people changed, where the values stay readable too.
    const params = { timeline: "main", edits: [edit("her.x", 206.25), edit("cat.x", 8)] };
    expect(await execute(page, { type: "property.edit", params })).toBe(true);
    // Not straight from the pictures of the card, one of which can go with the pointer on it: React
    // then never hears that the pointer came to the tag.
    await chat(page)
      .getByRole("textbox", { name: /给 AI 发消息/ })
      .hover();
    await chat(page).getByTestId("chat-since-name").hover();
    const list = page.getByTestId("chat-since-list");
    await expect(list).toContainText(`“${NAME}”的左右40 → 206.25`);
    await expect(list).toContainText("“猫”的左右5 → 8");
    const [her, cat] = [list.getByText("”的左右").first(), list.getByText("猫", { exact: true })];
    expect(await room(her)).toEqual(whole);
    expect(await room(cat)).toEqual(whole);
    await shoot(list, "long-name-since");
  });
});
