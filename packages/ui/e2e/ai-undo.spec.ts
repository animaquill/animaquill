import type { Locator, Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import { content, devPageOnly, expect, showTab, test } from "./support.ts";
import { execute, reload } from "./undo-support.ts";

/**
 * Undo where people and AI work on the same project: Ctrl+Z takes the last change, whoever made it,
 * and says so of AI; each row of the card of a task goes back on its own; and the numbers of all
 * lists are the same, also after a reload.
 */

devPageOnly("window.aqExecute and window.aqState");

const chat = (page: Page) => content(page, "chat");
const card = (page: Page) => chat(page).getByTestId("chat-card").last();
const row = (page: Page, name: string) =>
  card(page).getByTestId("chat-change").filter({ hasText: name });
const status = (page: Page) =>
  page.getByRole("contentinfo").getByRole("button", { name: /^上次的操作：/ });

type Clips = Record<string, { properties?: Record<string, unknown>; duration: string }>;

/** What there is of the three clips: their Y and width, as the tests change them. */
const clips = (page: Page) =>
  page.evaluate(() => {
    const { timelines } = (
      window as unknown as { aqState: () => { timelines: Record<string, { clips: Clips }> } }
    ).aqState();
    return Object.fromEntries(
      Object.entries(timelines["main"]?.clips ?? {}).map(([id, { properties }]) => [
        id,
        [properties?.["transform.y"] ?? 0, properties?.["transform.width"]],
      ]),
    );
  });

const BEFORE = { title: [0, 600], logo: [0, 600], photo: [0, 600] };

/** Three clips, as people put them there one after the other. */
async function addClips(page: Page) {
  const track = await page.evaluate(() => {
    const { timelines } = (
      window as unknown as {
        aqState: () => { timelines: Record<string, { tracks: Record<string, { kind: string }> }> };
      }
    ).aqState();
    const tracks = timelines["main"]?.tracks ?? {};
    return Object.keys(tracks).find((id) => tracks[id]?.kind === "video");
  });
  for (const [index, [id, name, color]] of [
    ["title", "标题", "#e5484d"],
    ["logo", "Logo", "#3366ff"],
    ["photo", "照片", "#30a46c"],
  ].entries()) {
    const params = {
      timeline: "main",
      track,
      id,
      name,
      start: String(index * 3),
      duration: "3",
      source: { kind: "color", color },
      properties: { "transform.width": 600, "transform.height": 300 },
    };
    expect(await execute(page, { type: "clip.add", params })).toBe(true);
  }
}

const set = (clip: string, path: string, value: unknown) => ({
  op: "property.edit",
  timeline: "main",
  edits: [{ owner: { clip }, path, op: "set", value }],
});

/** AI answers each message with one batch of these, after it read the clips. */
async function aiEdits(
  page: Page,
  tasks: readonly { readonly summary: string; readonly operations: readonly object[] }[],
) {
  const answers = tasks.flatMap(({ summary, operations }) => [
    anthropicCalls([{ name: "aq_object_read", input: { ids: ["title", "logo", "photo"] } }]),
    anthropicCalls([{ name: "aq_edit", input: { summary, operations } }]),
    anthropicSays("改好了。"),
  ]);
  let round = 0;
  await page.route(ANTHROPIC, (route: Route) => {
    const body = isConnectionTest(route)
      ? anthropicSays("OK")
      : (answers[round++] ?? anthropicSays("没有了。")).replaceAll("toolu_", `toolu_${round}_`);
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body,
    });
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
  await closeSettings(page);
  await showTab(page, "chat");
}

async function send(page: Page, text: string) {
  const done = await chat(page).getByText("改好了。").count();
  const box = chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
  await box.fill(text);
  await box.press("Enter");
  await expect(chat(page).getByText("改好了。")).toHaveCount(done + 1, { timeout: 30_000 });
}

/** Presses a key where it is about the project, and not about words in a box. */
async function press(page: Page, keys: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(keys);
}

const act = (within: Locator, name: string | RegExp) => within.getByRole("button", { name });

test("Ctrl+Z takes back what AI did last, then people's own, and the same way forward", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await addClips(page);
  await aiEdits(page, [
    {
      summary: "标题上移，Logo 变宽",
      operations: [set("title", "transform.y", -200), set("logo", "transform.width", 900)],
    },
  ]);
  await send(page, "标题高一点，Logo 宽一点");
  const after = { ...BEFORE, title: [-200, 600], logo: [0, 900] };
  expect(await clips(page)).toEqual(after);

  // What the next press is about, before it.
  await page.getByRole("button", { name: "撤销", exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("AI 的「标题上移，Logo 变宽」");
  await page.locator("header").getByRole("button", { name: "编辑", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: /^撤销：AI 的「标题上移，Logo 变宽」/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // In a box it is about the words, as ever.
  const box = chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
  await box.click();
  await page.keyboard.type("再大一点");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(box).not.toContainText("再大一点");
  expect(await clips(page)).toEqual(after);

  const notice = page.getByText("撤销了 AI 的「标题上移，Logo 变宽」", { exact: true });
  await press(page, "ControlOrMeta+z");
  await expect.poll(() => clips(page)).toEqual(BEFORE);
  await expect(notice).toBeVisible();
  await expect(card(page)).toContainText("撤销了 2 处");

  await press(page, "ControlOrMeta+z");
  await expect.poll(() => clips(page)).toEqual({ title: [0, 600], logo: [0, 600] });
  // Of their own nothing is said.
  await expect(notice).toHaveCount(1);

  await press(page, "ControlOrMeta+Shift+z");
  await expect.poll(() => clips(page)).toEqual(BEFORE);
  await press(page, "ControlOrMeta+Shift+z");
  await expect.poll(() => clips(page)).toEqual(after);
  await expect(notice).toHaveCount(0);
  await expect(card(page)).toContainText("改了 2 处");

  // Once more, by the notice; then after a reload from the card.
  await press(page, "ControlOrMeta+z");
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "重做", exact: true }).last().click();
  await expect.poll(() => clips(page)).toEqual(after);
  await press(page, "ControlOrMeta+z");
  await expect.poll(() => clips(page)).toEqual(BEFORE);
  await reload(page);
  await expect(card(page)).toContainText("撤销了 2 处");
  await act(card(page), "重做这一轮").click();
  await expect.poll(() => clips(page)).toEqual(after);
});

test("one place goes back on its own, the round takes the rest, and a reload keeps all of it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await addClips(page);
  await aiEdits(page, [
    {
      summary: "三处都改",
      operations: [
        set("title", "transform.y", -200),
        set("logo", "transform.width", 900),
        set("photo", "transform.y", 120),
      ],
    },
  ]);
  await send(page, "都调一下");
  await expect(card(page)).toContainText("改了 3 处");
  await expect(row(page, "Logo")).toContainText("大小 宽");
  await expect(row(page, "Logo").getByTestId("chat-change-value")).toHaveText("600900");

  // By the keys alone, and the button that brings it back has the focus.
  const undo = act(row(page, "Logo"), "撤销这一处：把片段「Logo」的大小 宽从 600 改成 900");
  await undo.focus();
  await page.keyboard.press("Enter");
  const middle = { title: [-200, 600], logo: [0, 600], photo: [120, 600] };
  await expect.poll(() => clips(page)).toEqual(middle);
  const redo = act(row(page, "Logo"), /^做回来：/);
  await expect(redo).toBeFocused();
  await expect(row(page, "Logo")).toHaveAttribute("data-state", "out");

  // The same number everywhere.
  await expect(card(page)).toContainText("改了 2 处");
  await expect(status(page)).toHaveAccessibleName(/改了 2 处$/);
  await redo.press("Enter");
  await expect(card(page)).toContainText("改了 3 处");
  await act(row(page, "Logo"), /^撤销这一处/).press("Enter");
  await expect.poll(() => clips(page)).toEqual(middle);

  await act(card(page), "撤销这一轮").click();
  await expect.poll(() => clips(page)).toEqual(BEFORE);
  await expect(page.getByText("撤销了剩下的 2 处")).toBeVisible();
  await expect(card(page)).toContainText("撤销了 3 处");
  await expect(card(page)).toHaveAttribute("data-undone", "true");

  await reload(page);
  await expect(card(page)).toContainText("撤销了 3 处");
  await act(row(page, "照片"), /^做回来/).click();
  await expect.poll(() => clips(page)).toEqual({ ...BEFORE, photo: [120, 600] });
  await reload(page);
  await expect(card(page)).toContainText("改了 1 处");
  await expect(row(page, "Logo")).toHaveAttribute("data-state", "out");
  await expect(row(page, "照片")).toHaveAttribute("data-state", "in");
});

test("more fields of one clip are counted, open to a line each, and go back one by one", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await addClips(page);
  await aiEdits(page, [
    {
      summary: "标题重新摆",
      operations: [
        set("title", "transform.y", -200),
        set("title", "transform.width", 900),
        set("title", "opacity", 0.5),
      ],
    },
  ]);
  await send(page, "标题重新摆一下");
  await expect(card(page)).toContainText("改了 1 处");
  await expect(row(page, "标题")).toContainText("3 处属性");
  await row(page, "标题").locator("button[aria-expanded]").click();
  const opacity = row(page, "标题").locator('[data-field="properties.opacity"]');
  await expect(opacity).toContainText("不透明度");
  await expect(opacity.getByTestId("chat-change-value")).toHaveText("100%50%");
  await opacity.hover();
  await act(opacity, /^撤销这一处/).click();
  await expect(act(opacity, /^做回来/)).toBeVisible();
  expect(await clips(page)).toEqual({ ...BEFORE, title: [-200, 900] });
  await expect(row(page, "标题")).toHaveAttribute("data-state", "partly");

  // The frame is there before the pictures are, as large as they come.
  const pictures = card(page).getByTestId("chat-change-pictures");
  const size = await pictures.boundingBox();
  await expect(pictures).toHaveAttribute("data-state", "ready", { timeout: 30_000 });
  expect(await pictures.boundingBox()).toEqual(size);
});

test("what people changed since says so, and has no button", async ({ page }) => {
  test.setTimeout(120_000);
  await addClips(page);
  await aiEdits(page, [
    {
      summary: "两处",
      operations: [set("title", "transform.y", -200), set("logo", "transform.width", 900)],
    },
  ]);
  await send(page, "调一下");
  expect(
    await execute(page, {
      type: "clip.setProperty",
      params: { timeline: "main", clip: "logo", path: "transform.width", value: 700 },
    }),
  ).toBe(true);
  await expect(row(page, "Logo")).toContainText("你后来改了");
  await expect(act(row(page, "Logo"), /撤销|做回来/)).toHaveCount(0);
  await expect(act(row(page, "标题"), /^撤销这一处/)).toHaveCount(1);
  await reload(page);
  await expect(row(page, "Logo")).toContainText("你后来改了");
});

test("the list of what happened opens a task to its places, which go back there too", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await addClips(page);
  await aiEdits(page, [
    {
      summary: "两处",
      operations: [set("title", "transform.y", -200), set("logo", "transform.width", 900)],
    },
  ]);
  await send(page, "调一下");
  await reload(page);
  await status(page).click();
  const list = page.getByRole("dialog", { name: "最近的操作" });
  await list.getByRole("button", { name: /^看改了什么：/ }).click();
  await expect(list.getByTestId("chat-change")).toHaveCount(2);
  const logo = list.getByTestId("chat-change").filter({ hasText: "Logo" });
  await logo.hover();
  await act(logo, /^撤销这一处/).click();
  await expect.poll(() => clips(page)).toEqual({ ...BEFORE, title: [-200, 600] });
  await expect(list.getByRole("listitem").first()).toContainText("改了 1 处");
  await expect(card(page)).toContainText("改了 1 处");
});
