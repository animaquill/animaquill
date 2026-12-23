import type { Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
  noAutoTitle,
  openWork,
} from "./ai-support.ts";
import { content, devPageOnly, editorReady, expect, showTab, test } from "./support.ts";
import { execute, reload } from "./undo-support.ts";

/**
 * People and AI at the same clip. What people hold is theirs: AI waits until they let go, goes by
 * what they made of it and reads it again; it does not wait for anything else, nor longer than ten
 * seconds. What people changed between two messages goes with the next one, from what to what, and
 * a tag over the input box says so before.
 */

devPageOnly("window.aqExecute, window.aqState and the undo hooks");

const chat = (page: Page) => content(page, "chat");
const box = (page: Page) => chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
const since = (page: Page) => chat(page).getByTestId("chat-since");
/** What the running turn says of itself. */
const work = (page: Page) => chat(page).getByTestId("chat-work-text").last();
const list = (page: Page) => page.getByTestId("chat-since-list");

interface ClipNow {
  readonly start: string;
  readonly properties?: Readonly<Record<string, unknown>>;
}
const clip = (page: Page, id: string) =>
  page.evaluate(
    (which) =>
      (
        window as unknown as {
          aqState: () => { timelines: Record<string, { clips: Record<string, ClipNow> }> };
        }
      ).aqState().timelines["main"]?.clips[which],
    id,
  );
const startOf = async (page: Page, id: string) => Number((await clip(page, id))?.start);
const yOf = async (page: Page, id: string) => (await clip(page, id))?.properties?.["transform.y"];

const setY = (id: string, value: number) => ({
  op: "property.edit",
  timeline: "main",
  edits: [{ owner: { clip: id }, path: "transform.y", op: "set", value }],
});
/** People set it, as the editor does: one command. */
const userSetsY = async (page: Page, id: string, value: number) => {
  const { op: type, ...params } = setY(id, value);
  expect(await execute(page, { type, params })).toBe(true);
};
const read = { name: "aq_object_read", input: { timeline: "main", ids: ["clip_title"] } };
const edit = (...operations: object[]) => ({ name: "aq_edit", input: { operations } });
const moveTo = (id: string, start: string) => ({
  op: "clip.move",
  timeline: "main",
  clips: [{ clip: id, start }],
});

type Calls = Parameters<typeof anthropicCalls>[0];
type Step = Calls | string;
interface Asked {
  readonly messages: readonly { readonly role: string; readonly content: unknown }[];
}

/** Two clips on the timeline, and a pretend model that answers in turn; a step held waits for `go`. */
async function setUp(page: Page, steps: readonly Step[], hold: readonly number[] = []) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const track = await page.evaluate(() => {
    const state = (
      window as unknown as {
        aqState: () => { timelines: Record<string, { tracks: Record<string, { kind: string }> }> };
      }
    ).aqState();
    const tracks = state.timelines["main"]?.tracks ?? {};
    return Object.keys(tracks).find((id) => tracks[id]?.kind === "video");
  });
  const make = (id: string, name: string, start: string, color: string) =>
    execute(page, {
      type: "clip.add",
      params: {
        timeline: "main",
        track,
        id,
        name,
        start,
        duration: "4",
        source: { kind: "color", color },
        properties: { "transform.width": 600, "transform.height": 240 },
      },
    });
  expect(await make("clip_title", "标题", "0", "#e5484d")).toBe(true);
  expect(await make("clip_logo", "片标", "5", "#3366ff")).toBe(true);
  const asked = await pretend(page, steps, hold);
  await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
  await noAutoTitle(page);
  await closeSettings(page);
  await showTab(page, "chat");
  return asked;
}

async function pretend(page: Page, steps: readonly Step[], hold: readonly number[] = []) {
  const sent: Asked[] = [];
  const held: (() => void)[] = [];
  await page.route(ANTHROPIC, async (route: Route) => {
    if (isConnectionTest(route)) return route.fallback();
    const at = sent.length;
    sent.push(route.request().postDataJSON() as Asked);
    if (hold.includes(at)) await new Promise<void>((resolve) => held.push(resolve));
    const step = steps[at] ?? "好了。";
    return route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body:
        typeof step === "string"
          ? anthropicSays(step)
          : anthropicCalls(step).replaceAll("toolu_", `toolu_${at}_`),
    });
  });
  return {
    sent,
    /** Lets the oldest request that is held go on, once there is one. */
    go: async () => {
      await expect.poll(() => held.length).toBeGreaterThan(0);
      held.shift()?.();
    },
    last: () => JSON.stringify(sent.at(-1)?.messages.at(-1)?.content ?? ""),
  };
}

async function send(page: Page, text: string) {
  await box(page).fill(text);
  await box(page).press("Enter");
}

/** Where a clip is on the timeline, a third into it. */
async function placeOf(page: Page, name: string) {
  const at = await content(page, "timeline")
    .getByRole("option", { name: new RegExp(name) })
    .first()
    .boundingBox();
  if (!at) throw new Error(`no clip ${name}`);
  return { x: at.x + at.width / 3, y: at.y + at.height / 2 };
}

/** Takes hold of a clip on the timeline and moves it to the right, without letting go. */
async function takeHold(page: Page, name: string, by = 120) {
  const { x, y } = await placeOf(page, name);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by / 2, y, { steps: 4 });
  await page.mouse.move(x + by, y, { steps: 4 });
}

test("a clip in people's hands: AI waits until they let go, their place stays, and AI goes on from it", async ({
  page,
}) => {
  const { sent, go, last } = await setUp(
    page,
    [
      [read],
      [edit(moveTo("clip_title", "20"))],
      [read],
      [edit(setY("clip_title", -100))],
      "照你放的位置改了。",
    ],
    [1],
  );
  await send(page, "把标题往后挪");
  await takeHold(page, "标题");
  await go();
  await expect(work(page)).toHaveText("等你放手，再改「标题」");
  await page.waitForTimeout(600);
  expect(await startOf(page, "clip_title")).toBe(0);
  expect(sent).toHaveLength(2);
  await page.mouse.up();
  await expect(chat(page).getByText("照你放的位置改了。")).toBeVisible({ timeout: 15_000 });
  // The place is the one people let go at, and what AI got is a conflict that says it is theirs.
  const start = await startOf(page, "clip_title");
  expect(start).toBeGreaterThan(0);
  expect(start).toBeLessThan(20);
  expect(await yOf(page, "clip_title")).toBe(-100);
  expect(JSON.stringify(sent[2]?.messages.at(-1))).toContain("error conflict: the user changed");
  expect(last()).toContain("done: 1 operation");
  // In the chat it is a step as any other, in words, not a failure.
  await openWork(chat(page));
  await expect(chat(page).getByText("你刚改了「标题」的开头，AI 重新看了一眼")).toBeVisible();
  await expect(chat(page).locator('[data-testid="chat-tool"][data-state="failed"]')).toHaveCount(0);
});

test("another clip in people's hands does not make AI wait; Escape lets go without a change", async ({
  page,
}) => {
  const { go } = await setUp(
    page,
    [
      [read],
      [edit(setY("clip_title", -300))],
      "第一下好了。",
      [edit(setY("clip_title", -200))],
      "第二下好了。",
    ],
    [1, 3],
  );
  await send(page, "标题上移");
  await takeHold(page, "片标");
  await go();
  await expect(chat(page).getByText("第一下好了。")).toBeVisible();
  expect(await yOf(page, "clip_title")).toBe(-300);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await startOf(page, "clip_logo")).toBe(5);

  await send(page, "再低一点");
  await takeHold(page, "标题");
  await go();
  await expect(work(page)).toHaveText("等你放手，再改「标题」");
  await page.keyboard.press("Escape");
  await expect(chat(page).getByText("第二下好了。")).toBeVisible();
  await page.mouse.up();
  expect(await yOf(page, "clip_title")).toBe(-200);
  expect(await startOf(page, "clip_title")).toBe(0);
});

test("the bar of when an effect works is in people's hands as well while they drag it", async ({
  page,
}) => {
  const update = { op: "effect.update", timeline: "main", clip: "clip_title", effect: "x" };
  const { sent, go } = await setUp(
    page,
    [[read], [edit({ ...update, end: "3.5" })], "你在调，我先不动。"],
    [1],
  );
  const added = await execute(page, {
    type: "effect.add",
    params: {
      timeline: "main",
      clip: "clip_title",
      id: "x",
      type: "brightness",
      start: "1",
      end: "2",
    },
  });
  expect(added).toBe(true);
  const endOf = async () =>
    (
      (await clip(page, "clip_title")) as unknown as {
        effects: Record<string, { end?: string }> | { end?: string }[];
      }
    ).effects;
  const whole = await content(page, "timeline")
    .getByRole("option", { name: /标题/ })
    .first()
    .boundingBox();
  if (!whole) throw new Error("no clip");
  await page.mouse.click(whole.x + whole.width / 3, whole.y + whole.height / 2);
  await page.keyboard.press("u");
  const row = content(page, "timeline")
    .getByRole("treeitem", { name: "亮度", exact: true })
    .first();
  await expect(row).toBeVisible();
  // Down to the row of the effect: the wheel over the names of the rows goes up and down.
  const panel = await content(page, "timeline").boundingBox();
  const heading = await content(page, "timeline")
    .getByRole("treeitem", { name: "标题", exact: true })
    .boundingBox();
  if (!panel || !heading) throw new Error("no rows of the clip");
  await page.mouse.move(heading.x + heading.width / 2, heading.y + heading.height / 2);
  await expect(async () => {
    const at = await row.boundingBox();
    if (at && at.y + 24 < panel.y + panel.height - 20) return;
    await page.mouse.wheel(0, 60);
    throw new Error("the row of the effect is below the panel");
  }).toPass({ intervals: [100], timeout: 15_000 });
  await send(page, "效果久一点");
  const bar = await row.boundingBox();
  if (!bar) throw new Error("no row of the effect");
  // The end of the bar at the bottom of its row, 2 of the 4 seconds into the clip, goes to 3.
  const x = (seconds: number) => whole.x + (whole.width * seconds) / 4 - 1;
  const y = bar.y + 19;
  await page.mouse.move(x(2), y);
  await page.mouse.down();
  await page.mouse.move(x(2.5), y, { steps: 4 });
  await page.mouse.move(x(3), y, { steps: 4 });
  await go();
  await expect(work(page)).toHaveText("等你放手，再改「标题」");
  await page.waitForTimeout(600);
  expect(JSON.stringify(await endOf())).toContain('"end":"2"');
  expect(sent).toHaveLength(2);
  await page.mouse.up();
  await expect(chat(page).getByText("你在调，我先不动。")).toBeVisible({ timeout: 15_000 });
  // What people let go at stays, and AI hears that it is theirs.
  expect(JSON.stringify(await endOf())).toContain('"end":"3"');
  expect(JSON.stringify(sent[2]?.messages.at(-1))).toContain("error conflict: the user changed");
});

test("held for more than ten seconds: AI hears that it is busy and does something else", async ({
  page,
}) => {
  const { sent, go } = await setUp(
    page,
    [[read], [edit(setY("clip_title", -300))], "先做别的。"],
    [1],
  );
  await send(page, "标题上移");
  await takeHold(page, "标题");
  await go();
  await expect(chat(page).getByText("先做别的。")).toBeVisible({ timeout: 20_000 });
  const result = JSON.stringify(sent[2]?.messages.at(-1));
  expect(result).toContain("error busy: the user is changing clip_title");
  expect(await yOf(page, "clip_title")).toBeUndefined();
  await page.mouse.up();
  await openWork(chat(page));
  await expect(chat(page).getByText("你还拿着「标题」，AI 先没改")).toBeVisible();
});

test("what people type and turn in the panels is theirs too, and leaving the window or stopping ends the wait", async ({
  page,
}) => {
  const { go } = await setUp(
    page,
    [
      [read],
      [edit(setY("clip_title", -300))],
      "一好了。",
      [edit(setY("clip_title", -200))],
      "二好了。",
      [edit(setY("clip_title", -100))],
    ],
    [1, 3, 5],
  );
  const title = await placeOf(page, "标题");
  await page.mouse.click(title.x, title.y);
  await send(page, "标题上移");
  await showTab(page, "properties");
  await content(page, "properties").getByRole("spinbutton", { name: "旋转" }).click();
  await page.keyboard.type("4");
  await go();
  // The chat is the tab behind: that nothing is written yet says that AI waits.
  await page.waitForTimeout(1_500);
  expect(await yOf(page, "clip_title")).toBeUndefined();
  await page.keyboard.press("Enter");
  await expect.poll(() => yOf(page, "clip_title")).toBe(-300);

  // The window is left in the middle of a drag: nobody holds anything then.
  await showTab(page, "chat");
  await expect(chat(page).getByText("一好了。")).toBeVisible();
  await send(page, "再低一点");
  await takeHold(page, "标题");
  await go();
  await expect(work(page)).toHaveText("等你放手，再改「标题」");
  await page.evaluate(() => {
    document.hasFocus = () => false;
    window.dispatchEvent(new FocusEvent("blur"));
  });
  await expect(chat(page).getByText("二好了。")).toBeVisible();
  expect(await yOf(page, "clip_title")).toBe(-200);
  await page.evaluate(() => {
    delete (document as { hasFocus?: unknown }).hasFocus;
  });
  await page.keyboard.press("Escape");
  await page.mouse.up();

  // Stopped while it waits.
  await send(page, "再低一点");
  await takeHold(page, "标题");
  await go();
  await expect(work(page)).toHaveText("等你放手，再改「标题」");
  await box(page).evaluate((element: HTMLElement) => element.focus());
  await chat(page)
    .getByTestId("chat-send")
    .evaluate((button: HTMLElement) => button.click());
  await expect(chat(page).getByTestId("chat-send")).not.toHaveAttribute("data-state", "stop");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await yOf(page, "clip_title")).toBe(-200);
});

test("what people changed goes with the next message, from what to what; the tag shows it and can take the values off", async ({
  page,
}) => {
  const { sent, last } = await setUp(page, [
    [read],
    [edit(setY("clip_title", -300))],
    "好了。",
    "收到。",
    "知道了。",
  ]);
  await send(page, "标题上移");
  await expect(chat(page).getByText("好了。")).toBeVisible();
  await expect(since(page)).toHaveCount(0);
  for (const y of [-280, -220, -180]) await userSetsY(page, "clip_title", y);
  await expect(since(page)).toHaveAttribute("aria-label", "你改的 1 处");
  await since(page).hover();
  await expect(list(page)).toContainText("片段「标题」");
  await expect(list(page)).toContainText("位置 Y");
  await expect(list(page)).toContainText("−300 → −180");
  // The clip lights up on the timeline while the tag is pointed at.
  await box(page).hover();
  await expect(list(page)).toHaveCount(0);

  await send(page, "片标也照这个感觉来");
  await expect(chat(page).getByText("收到。")).toBeVisible();
  expect(last()).toContain("片标也照这个感觉来");
  expect(last()).toContain("[From the editor, not the user's words:");
  expect(last()).toContain("properties.transform.y -300→-180");
  await expect(since(page)).toHaveCount(0);

  // With the values off, AI still hears which clip.
  await userSetsY(page, "clip_title", -150);
  await since(page).getByTestId("chat-since-values").click();
  await expect(since(page)).toHaveAttribute("aria-label", "你改的 1 处，不带数值");
  await send(page, "再来");
  await expect(chat(page).getByText("知道了。")).toBeVisible();
  expect(last()).toContain("properties.transform.y");
  expect(last()).not.toContain("→");
  // What went before is the same to the byte, so that services keep it.
  const user = (request: Asked | undefined) =>
    request?.messages.filter(({ role }) => role === "user").map((each) => JSON.stringify(each)) ??
    [];
  const text = (each: string | undefined) => /-300→-180/.exec(each ?? "")?.[0];
  expect(user(sent[4]).some((each) => text(each) !== undefined)).toBe(true);
});

test("changed back is nothing; removed is said; after a reload it still goes with its values", async ({
  page,
}) => {
  const { last } = await setUp(page, [
    [read],
    [edit(setY("clip_title", -300))],
    "好了。",
    "收到。",
  ]);
  await send(page, "标题上移");
  await expect(chat(page).getByText("好了。")).toBeVisible();
  await userSetsY(page, "clip_title", -180);
  await expect(since(page)).toBeVisible();
  await userSetsY(page, "clip_title", -300);
  await expect(since(page)).toHaveCount(0);
  await userSetsY(page, "clip_title", -180);
  expect(
    await execute(page, {
      type: "clip.remove",
      params: { timeline: "main", clips: ["clip_logo"] },
    }),
  ).toBe(true);
  await expect(since(page)).toHaveAttribute("aria-label", "你改的 2 处");
  await reload(page);
  await expect(since(page)).toHaveAttribute("aria-label", "你改的 2 处");
  await since(page).getByTestId("chat-since-name").focus();
  await send(page, "接着来");
  await expect(chat(page).getByText("收到。")).toBeVisible();
  expect(last()).toContain("properties.transform.y -300→-180");
  expect(last()).toMatch(/the user changed clip_logo [^:]*: removed/);
});

test("what a conversation of another tab changed is said by its name, not as the user's", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { last } = await setUp(page, [[read], "看过了。", "收到。"]);
  await send(page, "先看看标题");
  await expect(chat(page).getByText("看过了。")).toBeVisible();
  const other = await page.context().newPage();
  await other.setViewportSize({ width: 1440, height: 900 });
  await pretend(other, [[read], [edit(setY("clip_title", -300))], "挪好了。"]);
  await other.goto(page.url());
  await editorReady(other);
  await showTab(other, "chat");
  // The conversation of the first tab is there to read: this is one of its own.
  await chat(other).getByTestId("chat-new").click();
  await send(other, "配乐和标题位置");
  await expect(chat(other).getByText("挪好了。")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => yOf(page, "clip_title")).toBe(-300);
  // It is no change of people: there is no tag for it.
  await page.waitForTimeout(400);
  await expect(since(page)).toHaveCount(0);
  await userSetsY(other, "clip_logo", 50);
  // People in another window are people all the same.
  await expect(since(page)).toHaveAttribute("aria-label", "你改的 1 处");
  await send(page, "接着来");
  await expect(chat(page).getByText("收到。")).toBeVisible();
  expect(last()).toMatch(/the conversation \\+"配乐和标题位置\\+" changed clip_title/);
  expect(last()).toContain("the user changed clip_logo");
  await other.close();
});
