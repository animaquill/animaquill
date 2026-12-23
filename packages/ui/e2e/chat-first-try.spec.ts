import type { Page, Request, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
  openWork,
} from "./ai-support.ts";
import { content, devPageOnly, expect, test, showTab } from "./support.ts";
import { reload } from "./undo-support.ts";

/**
 * What keeps a task from going wrong by itself: an answer cut off at the limit of its length goes
 * on, also where it ends in the middle of a call; a model that takes no pictures gets the message
 * again without them; and what people settle of the look goes into AGENTS.md, which the next
 * conversation starts with and people change in the properties of the project.
 */

devPageOnly("window.aqState");

const chat = (page: Page) => content(page, "chat");
const box = (page: Page) => chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
const bodyOf = (request: Request | undefined) => request?.postData() ?? "";

const notesFile = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as { aqState: () => { files: Readonly<Record<string, string>> } }
      ).aqState().files["AGENTS.md"] ?? "",
  );

const fulfil = (route: Route, body: string) =>
  route.fulfill({
    status: 200,
    headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
    body,
  });

/** An answer that reached the limit of its length. */
const cutOff = (answer: string) =>
  answer.replace(/"stop_reason":"(?:end_turn|tool_use)"/, '"stop_reason":"max_tokens"');

/** Answers each request of the chat with the next of these, and gives the requests. */
async function answering(page: Page, answers: readonly string[]): Promise<Request[]> {
  const requests: Request[] = [];
  await page.route(ANTHROPIC, (route) => {
    if (isConnectionTest(route)) return route.fallback();
    requests.push(route.request());
    const answer = answers[requests.length - 1] ?? anthropicSays("没有了");
    // Each answer has calls of its own ids, as a service gives them.
    return fulfil(route, answer.replaceAll("toolu_", `toolu_${requests.length}_`));
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
  await closeSettings(page);
  await showTab(page, "chat");
  return requests;
}

async function say(page: Page, words: string) {
  await box(page).fill(words);
  await box(page).press("Enter");
}

test("an answer cut off at its limit goes on by itself, and shows as one", async ({ page }) => {
  const requests = await answering(page, [
    // Cut off in the middle of a call: nothing of it runs, and AI hears how to do it in parts.
    cutOff(
      anthropicCalls([
        { name: "aq_file_write", input: { path: "code/long.js", text: "// 写到一半" } },
      ]),
    ),
    anthropicCalls([
      { name: "aq_file_write", input: { path: "code/long.js", text: "export const a = 1;\n" } },
    ]),
    // Cut off in the middle of its words.
    cutOff(anthropicSays("写好了：第一步是")),
    anthropicSays("淡入，第二步是放大。"),
  ]);
  await say(page, "写个动画助手");
  const answer = chat(page).getByTestId("chat-answer");
  await expect(answer).toHaveText("写好了：第一步是淡入，第二步是放大。", { timeout: 20_000 });
  await expect(answer).toHaveCount(1);
  expect(requests).toHaveLength(4);
  expect(bodyOf(requests[1])).toContain("error cut-off");
  expect(bodyOf(requests[1])).toContain("aq_file_edit");
  expect(bodyOf(requests[3])).toContain("Go on from exactly where it stopped");
  // People see no message they did not write, and nothing says that it was cut off.
  await expect(chat(page).getByTestId("chat-length")).toHaveCount(0);
  await expect(chat(page)).not.toContainText("From the editor");
  await openWork(chat(page));
  await expect(chat(page)).not.toContainText("From the editor");
  await page.screenshot({ path: test.info().outputPath("cut-off.png") });
  // It reads the same after a reload.
  await reload(page);
  await showTab(page, "chat");
  await expect(answer).toHaveText("写好了：第一步是淡入，第二步是放大。");
});

test("a style people settle goes into AGENTS.md, and the next conversation starts with it", async ({
  page,
}) => {
  const requests = await answering(page, [
    anthropicCalls([{ name: "aq_file_read", input: { path: "AGENTS.md" } }]),
    anthropicCalls([
      {
        name: "aq_file_edit",
        input: {
          path: "AGENTS.md",
          edits: [
            {
              old_text: "## This project\n",
              new_text: "## This project\n\n- 深蓝底，标题用暖黄色\n",
            },
          ],
        },
      },
    ]),
    anthropicSays("记下了。"),
    anthropicCalls([{ name: "aq_project_status", input: {} }]),
    anthropicSays("按深蓝底来做。"),
  ]);
  await say(page, "以后都用深蓝底，标题用暖黄色");
  await expect(chat(page).getByTestId("chat-answer")).toHaveText("记下了。", { timeout: 20_000 });
  expect(await notesFile(page)).toContain("- 深蓝底，标题用暖黄色");
  expect(bodyOf(requests[0])).toContain("add it there in a few lines, for the next conversation");

  await chat(page).getByTestId("chat-new").click();
  await expect(chat(page).getByTestId("chat-answer")).toHaveCount(0);
  await say(page, "做个片头");
  await expect(chat(page).getByTestId("chat-answer")).toHaveText("按深蓝底来做。", {
    timeout: 20_000,
  });
  // What makes AI read them is in the prompt of every conversation.
  expect(bodyOf(requests[3])).toContain(
    "Before your first change in a conversation, call aq_project_status",
  );
  const status = bodyOf(requests[4]);
  expect(status).toContain("notes of the project (from AGENTS.md)");
  expect(status).toContain("  | - 深蓝底，标题用暖黄色");

  // People see it where the rest of the project is set, and change it there.
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "项目属性…", exact: true }).click();
  const props = page.getByTestId("project-properties");
  await props
    .getByRole("navigation", { name: "项目属性的分组" })
    .getByRole("button", { name: "给 AI 的说明", exact: true })
    .click();
  const notes = props.getByRole("textbox", { name: "这个项目的风格和要求" });
  await expect(notes).toHaveValue("- 深蓝底，标题用暖黄色");
  await page.screenshot({ path: test.info().outputPath("notes.png") });
  await notes.fill("- 白底，黑字");
  await notes.blur();
  await expect.poll(() => notesFile(page)).toContain("## This project\n\n- 白底，黑字\n");
  expect(await notesFile(page)).not.toContain("深蓝底");
  expect(await notesFile(page)).toContain("# Instructions for AI");
});
