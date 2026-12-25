import type { Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  goToSettingsGroup,
  settingsOf,
  openWork,
  isConnectionTest,
} from "./ai-support.ts";
import { content, devPageOnly, expect, test, showTab } from "./support.ts";
import { execute } from "./undo-support.ts";

/**
 * "AI 改项目前先问我": the switch in the settings of the chat; while it is on, each change AI wants
 * to make waits under the turn as the card of changes, with three answers. Allowed, it is written
 * and the next is asked again; for the task, the rest of that task is not asked; not allowed,
 * nothing is written and the rest of the answer neither; and what people changed meanwhile at the
 * same place is a conflict, nothing written. Pictures of each go to the output of the test.
 */

devPageOnly("window.aqExecute and window.aqState");

const chat = (page: Page) => content(page, "chat");
const asking = (page: Page) => chat(page).getByTestId("chat-approve");
const box = (page: Page) => chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
const shoot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`sd4-${name}.png`) });

/** The markers of the main timeline, by id: their names and times. */
const markers = (page: Page) =>
  page.evaluate(() => {
    const state = (
      window as unknown as {
        aqState: () => {
          timelines: Record<string, { markers?: Record<string, { name: string; time: string }> }>;
        };
      }
    ).aqState();
    return Object.fromEntries(
      Object.entries(state.timelines["main"]?.markers ?? {}).map(([id, { name, time }]) => [
        id,
        `${name}@${time}`,
      ]),
    );
  });

const fulfil = (route: Route, body: string) =>
  route.fulfill({
    status: 200,
    headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
    body,
  });

type Calls = Parameters<typeof anthropicCalls>[0];
/** One answer of the pretend model: calls of tools, or words. */
type Answer = Calls | string;

const add = (id: string, time: string) => ({
  name: "aq_edit",
  input: { operations: [{ op: "marker.add", timeline: "main", id, time, name: id }] },
});
const read = { name: "aq_timeline_read", input: { timeline: "main" } };
/** Moves the marker people made, and adds one: two places. */
const moveAndAdd = {
  name: "aq_edit",
  input: {
    summary: "片头标记挪到 2 秒，再加一个",
    operations: [
      { op: "marker.update", timeline: "main", marker: "m0", changes: { time: "2" } },
      { op: "marker.add", timeline: "main", id: "m1", time: "4", name: "m1" },
    ],
  },
};

/**
 * A model that gives these answers in order, a marker "片头" at 1 s that people made, and the
 * switch turned on in the settings, as people do: off until then. The chat is open.
 */
async function setUp(page: Page, answers: readonly Answer[], shot?: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  let requests = 0;
  /** What the next answer waits for. */
  let held = Promise.resolve();
  /** What went to the model, each request as JSON. */
  const bodies: string[] = [];
  await page.route(ANTHROPIC, async (route) => {
    const asked = route.request().postDataJSON() as { tools?: unknown };
    if (isConnectionTest(route)) return route.fallback();
    if (asked.tools === undefined) return fulfil(route, anthropicSays("标记"));
    bodies.push(JSON.stringify(asked));
    const answer = answers[requests] ?? "好了。";
    requests += 1;
    const nth = requests;
    await held;
    return fulfil(
      route,
      typeof answer === "string"
        ? anthropicSays(answer)
        : anthropicCalls(answer).replaceAll("toolu_", `toolu_${nth}_`),
    );
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
  await goToSettingsGroup(page, "AI 聊天");
  const toggle = settingsOf(page).getByRole("switch", { name: "AI 改项目前先问我" });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(toggle).toBeChecked();
  if (shot) {
    await toggle.scrollIntoViewIfNeeded();
    await shoot(page, shot);
  }
  await closeSettings(page);
  const made = { timeline: "main", id: "m0", time: "1", name: "片头" };
  expect(await execute(page, { type: "marker.add", params: made })).toBe(true);
  await showTab(page, "chat");
  /** Holds back the answers from here on, until what it gives is called. */
  const hold = () => {
    let go = () => {};
    held = new Promise<void>((resolve) => (go = resolve));
    return go;
  };
  return { requests: () => requests, bodies, hold };
}

async function send(page: Page, text: string) {
  await box(page).fill(text);
  await box(page).press("Enter");
  await expect(asking(page)).toBeVisible({ timeout: 15_000 });
}

test("allowed: the card shows what would change and opens to before and after; the next is asked again", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await setUp(page, [[read], [moveAndAdd], [add("m2", "6")], "好了。"], "1-setting");
  await send(page, "片头标记挪一下，再加几个");

  // What AI said the batch does, each place as it would be, not yet done, and three answers.
  await expect(asking(page)).toContainText("要改 2 处");
  await expect(asking(page)).toContainText("片头标记挪到 2 秒，再加一个");
  const lines = asking(page).getByTestId("chat-change");
  // A row: the object, what of it, before and after; the whole sentence is what it is called.
  await expect(lines).toHaveText([/^片头时间0:01\/000:02\/00$/, /^m1新加标记在 [\d:/]+$/]);
  const said = (line: number) => lines.nth(line).locator("[aria-label]").first();
  await expect(said(0)).toHaveAttribute(
    "aria-label",
    "把标记「片头」的时间从 0:01/00 改成 0:02/00",
  );
  await expect(said(1)).toHaveAttribute("aria-label", "新加标记「m1」");
  await expect(asking(page)).not.toContainText("新加的");
  expect(await markers(page)).toEqual({ m0: "片头@1" });
  await shoot(page, "2-card");
  await chat(page)
    .getByTestId("chat")
    .screenshot({ path: test.info().outputPath("sd4-2-card-chat-330.png") });

  // Nothing of it is made yet: there is nothing to take back.
  await expect(lines.getByRole("button", { name: /撤销|做回来/ })).toHaveCount(0);

  // Written as it was shown; the next change is asked again, and nothing of it is written yet.
  await asking(page).getByTestId("chat-approve-once").click();
  await expect(asking(page)).toContainText("要改 1 处");
  expect(await markers(page)).toEqual({ m0: "片头@2", m1: "m1@4" });
  await asking(page).getByTestId("chat-approve-once").click();
  await expect(chat(page).getByText("好了。")).toBeVisible({ timeout: 15_000 });
  expect(await markers(page)).toEqual({ m0: "片头@2", m1: "m1@4", m2: "m2@6" });
  // Written, the card of the task says it as done.
  await expect(chat(page).getByTestId("chat-card")).toContainText("m1新加的标记");
});

test("not allowed: nothing is written, nor the rest of the answer, and AI asks what instead", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { requests } = await setUp(page, [[add("m2", "6"), add("m9", "9")], "那你想怎么改？"]);
  await send(page, "加两个标记");
  await expect(asking(page)).toContainText("要改 1 处");
  await asking(page).getByTestId("chat-approve-no").click();
  await expect(chat(page).getByTestId("chat-answer")).toHaveText("那你想怎么改？", {
    timeout: 15_000,
  });
  await expect(asking(page)).toHaveCount(0);
  expect(await markers(page)).toEqual({ m0: "片头@1" });
  expect(requests()).toBe(2);
  // The steps say what people answered; not allowing is no failure, nor what it held back.
  await chat(page).getByTestId("chat-work").getByRole("button").first().click();
  const tools = chat(page).getByTestId("chat-tool");
  await expect(tools.filter({ hasText: "你没允许" })).toHaveCount(1);
  await expect(chat(page).locator('[data-testid="chat-tool"][data-state="failed"]')).toHaveCount(0);
  await expect(chat(page).locator('[data-testid="chat-tool"][data-state="held"]')).toHaveCount(2);
  await shoot(page, "4-answered");
});

test("the card has the focus: Enter allows, Esc does not; the line of the work leads to it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await setUp(page, [[add("m2", "6")], [add("m3", "8")], "好了。"]);
  // The card goes by the time it shows: the clock stands still, however slow this machine is.
  const shown = Date.now();
  await page.clock.setFixedTime(shown);
  await send(page, "加两个标记");
  const card = chat(page).getByTestId("chat-wait");
  await expect(card).toHaveAttribute("data-kind", "approve");
  // People were in the box, with nothing written: the card takes the focus.
  await expect(card).toBeFocused();
  await expect(asking(page)).toContainText("等你允许：要改 1 处");
  // Enter right as it shows is a key meant for before: no answer.
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  expect(await markers(page)).toEqual({ m0: "片头@1" });
  await page.clock.setFixedTime(shown + 700);
  await page.keyboard.press("Enter");
  await expect.poll(() => markers(page)).toMatchObject({ m2: "m2@6" });
  // The next change: from the line of the work, which says it waits, to the card.
  const work = chat(page).locator('[data-testid="chat-work"][data-state="approve"]');
  await expect(work).toContainText("等你允许改 1 处");
  await box(page).click();
  await work.getByTestId("chat-work-to-wait").click();
  await expect(card).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(chat(page).getByText("好了。")).toBeVisible({ timeout: 15_000 });
  expect(await markers(page)).toEqual({ m0: "片头@1", m2: "m2@6" });
});

test("Enter twice, or held down, allows one change only: the next card has to be seen first", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await setUp(page, [[add("m2", "6")], [add("m3", "8")], "好了。"]);
  await send(page, "加两个标记");
  const card = chat(page).getByTestId("chat-wait");
  await expect(card).toBeFocused();
  await page.waitForTimeout(600);
  // Twice in a row, the second held down: the first allows the first change; the second card
  // shows right after and takes the focus, but the second Enter is too soon for it, and what the
  // key repeats while held answers nothing either.
  await page.keyboard.press("Enter");
  await page.keyboard.down("Enter");
  await expect(asking(page)).toContainText("要改 1 处");
  await expect.poll(() => markers(page)).toMatchObject({ m2: "m2@6" });
  await expect(card).toBeFocused();
  await page.waitForTimeout(700);
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await page.waitForTimeout(300);
  expect(await markers(page)).toEqual({ m0: "片头@1", m2: "m2@6" });
  await page.keyboard.press("Escape");
  await expect(chat(page).getByText("好了。")).toBeVisible({ timeout: 15_000 });
  expect(await markers(page)).toEqual({ m0: "片头@1", m2: "m2@6" });
});

test("not allowed with words: typed in the box while asked, they go to AI with the answer", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const { bodies } = await setUp(page, [[add("m2", "6")], "好，那就放到 3 秒。"]);
  await send(page, "加个标记");
  // The box says what writing in it does now; the button says so too.
  await expect(box(page)).toHaveAttribute("data-placeholder", "不允许，并告诉 AI 怎么改…");
  await box(page).fill("放到 3 秒");
  const button = chat(page).getByTestId("chat-send");
  await expect(button).toHaveAttribute("data-state", "decline");
  await expect(button).toHaveAttribute("aria-label", "不允许并发送");
  // Words on it, never the plain arrow: "不允许并发送", "不允许" where the chat is narrow.
  await expect(button.locator("span:visible")).toHaveText(/^不允许(并发送)?$/u);
  // The card says what sending does now, and "允许" no longer stands out.
  await expect(asking(page).getByTestId("chat-approve-typing")).toHaveText(
    "发送你写的话，就是不允许，并把它告诉 AI",
  );
  await expect(asking(page).getByTestId("chat-approve-once")).not.toHaveAttribute(
    "data-primary",
    "",
  );
  await box(page).press("Enter");
  await expect(chat(page).getByTestId("chat-answer")).toHaveText("好，那就放到 3 秒。", {
    timeout: 15_000,
  });
  await expect(box(page)).toHaveText("");
  expect(await markers(page)).toEqual({ m0: "片头@1" });
  // Still one message of people: AI went on with the same task, the words in the result it read.
  await expect(chat(page).getByTestId("chat-user")).toHaveCount(1);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toContain(
    "error declined: the user was shown this change and did not allow it.",
  );
  expect(bodies[1]).toContain('The user said: \\"放到 3 秒\\"');
  // What people said shows in the turn, folded steps or not.
  await expect(chat(page).getByTestId("chat-declined-said")).toHaveText("不允许：放到 3 秒");
  await shoot(page, "6-declined-with-words");
});

test("allowed for the task, from the background: told, then not asked again; the next task asks", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await setUp(page, [[add("m3", "8")], [add("m4", "10")], "加好了。", [add("m5", "12")]]);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { notices: typeof seen }).notices = seen;
    class Notice {
      static permission = "granted";
      static requestPermission = async () => "granted";
      constructor(title: string) {
        seen.push(title);
      }
      addEventListener() {}
      close() {}
    }
    (window as unknown as { Notification: unknown }).Notification = Notice;
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  });
  await send(page, "都加上");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { notices: unknown }).notices))
    .toEqual(["AI 要改项目，等你允许"]);
  await expect.poll(() => page.title()).toMatch(/^● /);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await asking(page).getByTestId("chat-approve-task").click();
  await expect(chat(page).getByText("加好了。")).toBeVisible({ timeout: 15_000 });
  expect(await markers(page)).toEqual({ m0: "片头@1", m3: "m3@8", m4: "m4@10" });
  // Another task: asked again.
  await send(page, "再加一个");
  expect(await markers(page)).toEqual({ m0: "片头@1", m3: "m3@8", m4: "m4@10" });
  await asking(page).getByTestId("chat-approve-once").click();
  await expect.poll(() => markers(page)).toMatchObject({ m5: "m5@12" });
});

test("people change the same place while asked: nothing is written, and the step says why", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const rename = {
    name: "aq_edit",
    input: {
      operations: [
        { op: "marker.update", timeline: "main", marker: "m0", changes: { name: "AI" } },
      ],
    },
  };
  await setUp(page, [[read], [rename], "你刚改过它，我没动。"]);
  await send(page, "把片头标记改名");
  const changed = { timeline: "main", marker: "m0", changes: { name: "我改的" } };
  expect(await execute(page, { type: "marker.update", params: changed })).toBe(true);
  await asking(page).getByTestId("chat-approve-once").click();
  await expect(chat(page).getByText("你刚改过它，我没动。")).toBeVisible({ timeout: 15_000 });
  expect((await markers(page)).m0).toBe("我改的@1");
  await openWork(chat(page));
  const failed = chat(page).locator('[data-testid="chat-tool"][data-state="failed"]');
  await expect(failed).toHaveCount(1);
  await failed.getByRole("button").first().click();
  await expect(failed.getByTestId("chat-tool-error")).toHaveText(
    "没有成功：等你允许的时候，要改的地方被改过了",
  );
  await failed.scrollIntoViewIfNeeded();
  await shoot(page, "5-conflict");
});

/**
 * A card comes by itself, whenever AI is ready: whoever is in a menu of the chat, or types
 * somewhere else in it, keeps the keyboard, and what they press next is no answer to the card.
 */
test.describe("a card that comes while people use something else of the chat", () => {
  const card = (page: Page) => chat(page).getByTestId("chat-wait");
  /** Those who listen hear of a change from the line of the work, and of the others from the card. */
  const work = (page: Page) =>
    chat(page).locator('[data-testid="chat-work"][data-state="approve"] [aria-live]');
  const heard = (page: Page) => card(page).locator('[role="status"]').first();
  const question = {
    name: "aq_propose",
    input: { kind: "question", question: "放哪？", options: [{ label: "前" }, { label: "后" }] },
  };
  const plan = {
    name: "aq_propose",
    input: { kind: "plan", title: "片头", steps: [{ text: "淡入" }] },
  };

  /** Sends, with the answer held back until what it gives is called. */
  async function ask(page: Page, model: Awaited<ReturnType<typeof setUp>>, text: string) {
    const go = model.hold();
    const before = model.requests();
    await box(page).fill(text);
    await box(page).press("Enter");
    await expect.poll(model.requests).toBe(before + 1);
    await expect(box(page)).toHaveText("");
    return go;
  }

  test("the name being changed goes on being typed, and is kept only once people are done", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const model = await setUp(page, [[add("m2", "6")], "好了。"]);
    const go = await ask(page, model, "加个标记");
    // It waits until the conversation is saved, which a double click on the title does not.
    await chat(page).getByTestId("chat-more").click();
    await chat(page).getByTestId("chat-more-rename").click();
    const name = chat(page).getByTestId("chat-title-rename");
    await expect(name).toBeFocused();
    await page.keyboard.type("片头");
    go();
    await expect(card(page)).toBeVisible({ timeout: 15_000 });
    await expect(work(page)).toContainText("等你允许改 1 处");
    await expect(name).toBeFocused();
    await page.keyboard.type("的标记");
    await expect(name).toHaveValue("片头的标记");
    await page.waitForTimeout(600);
    await page.keyboard.press("Enter");
    await expect(chat(page).getByTestId("chat-title")).toHaveText("片头的标记");
    await expect(box(page)).toHaveText("");
    expect(await markers(page)).toEqual({ m0: "片头@1" });
  });

  const opened = {
    "⋯ with the keyboard": async (page: Page) => {
      await chat(page).getByTestId("chat-more").focus();
      await page.keyboard.press("Enter");
      const menu = chat(page).getByRole("menu", { name: "更多" });
      // Not always the first: renaming cannot be chosen before the conversation is saved.
      await expect(menu.locator('[role="menuitem"]:focus')).toHaveCount(1);
      return menu;
    },
    // Opened with the mouse, the keyboard stays on the button, or in the empty box.
    "⋯ with the mouse": async (page: Page) => {
      await chat(page).getByTestId("chat-more").click();
      return chat(page).getByRole("menu", { name: "更多" });
    },
    "＋ with the mouse": async (page: Page) => {
      await box(page).click();
      await chat(page).getByTestId("chat-plus").click();
      await expect(box(page)).toBeFocused();
      return chat(page).getByTestId("chat-plus-menu");
    },
    // This page hides the card altogether.
    "all conversations": async (page: Page) => {
      await chat(page).getByTestId("chat-title").click();
      await chat(page).getByTestId("chat-switcher-all").click();
      await chat(page).getByTestId("chat-all-back").focus();
      return chat(page).getByTestId("chat-all");
    },
  };
  for (const [name, open] of Object.entries(opened)) {
    test(`${name}: it stays, with the keyboard where it was`, async ({ page }) => {
      test.setTimeout(90_000);
      const model = await setUp(page, [[add("m2", "6")], "好了。"]);
      const go = await ask(page, model, "加个标记");
      const layer = await open(page);
      await expect(layer).toBeVisible();
      const had = await page.evaluateHandle(() => document.activeElement);
      go();
      await expect(card(page)).toBeAttached({ timeout: 15_000 });
      await expect(work(page)).toContainText("等你允许改 1 处");
      await expect(layer).toBeVisible();
      expect(await had.evaluate((element) => element === document.activeElement)).toBe(true);
      // Late enough for the card to take it as an answer, had it the keyboard.
      await page.waitForTimeout(600);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      expect(await markers(page)).toEqual({ m0: "片头@1" });
    });
  }

  test("a question and a plan leave the menu alone too", async ({ page }) => {
    test.setTimeout(90_000);
    const model = await setUp(page, [[question], [plan]]);
    for (const [kind, text] of [
      ["question", "加个标记"],
      ["plan", "先说说怎么做"],
    ] as const) {
      const go = await ask(page, model, text);
      const menu = await opened["⋯ with the keyboard"](page);
      const had = await page.evaluateHandle(() => document.activeElement);
      go();
      await expect(card(page)).toHaveAttribute("data-kind", kind, { timeout: 15_000 });
      await expect(heard(page)).not.toBeEmpty();
      expect(await had.evaluate((element) => element === document.activeElement)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
    }
  });
});
