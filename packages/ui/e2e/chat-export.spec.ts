import type { Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  goToSettingsGroup,
  openWork,
  settingsOf,
} from "./ai-support.ts";
import { content, devPageOnly, expect, showTab, test } from "./support.ts";
import { execute } from "./undo-support.ts";

/**
 * AI exports the video from a conversation: people are asked first where they want that, the file
 * comes as their own exports do, and what the model gets back is what is in the file, with what to
 * look at. A press on one of those goes there.
 */

devPageOnly("window.aqExecute");

const chat = (page: Page) => content(page, "chat");
const asking = (page: Page) => chat(page).getByTestId("chat-approve");
const shoot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });

const stream = (route: Route, body: string) =>
  route.fulfill({
    status: 200,
    headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
    body,
  });

/** A red picture from 2 to 4 s, with a project that is black before it. */
async function setUp(page: Page, seconds = 2) {
  await page.setViewportSize({ width: 1280, height: 800 });
  const bodies: string[] = [];
  await page.route(ANTHROPIC, (route) => {
    const asked = route.request().postDataJSON() as { max_tokens?: number; tools?: unknown };
    if (asked.max_tokens === 16) return route.fallback();
    if (asked.tools === undefined) return stream(route, anthropicSays("导出"));
    bodies.push(JSON.stringify(asked));
    const exported = bodies.length === 1;
    return stream(
      route,
      exported
        ? anthropicCalls([{ name: "aq_export", input: { preset: "vertical", name: "发抖音" } }])
        : anthropicSays("导好了。"),
    );
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
  await goToSettingsGroup(page, "AI 聊天");
  await settingsOf(page).getByRole("switch", { name: "AI 改项目前先问我" }).check();
  await closeSettings(page);
  const track = await page.evaluate(() => {
    const { timelines } = (
      window as unknown as {
        aqState: () => {
          timelines: Record<string, { tracks: Record<string, { kind: string }> }>;
        };
      }
    ).aqState();
    const tracks = Object.entries(timelines["main"]?.tracks ?? {});
    return tracks.find(([, { kind }]) => kind === "video")?.[0];
  });
  const red = {
    timeline: "main",
    track,
    id: "red",
    start: "2",
    duration: String(seconds),
    source: { kind: "color", color: "#ff0000" },
  };
  expect(await execute(page, { type: "clip.add", params: red })).toBe(true);
  await showTab(page, "chat");
  return bodies;
}

test("AI exports the video once people allow it, and gets told what is in the file", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const bodies = await setUp(page);
  const box = chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
  await box.fill("导出成抖音能发的");
  await box.press("Enter");

  await expect(asking(page)).toContainText("要导出一个视频", { timeout: 15_000 });
  await expect(asking(page)).toContainText("发抖音");
  await expect(asking(page)).toContainText("1080×1920 · 30 帧 · 0:00/00 – 0:04/00");
  // What becomes of a wide picture there, said and shown.
  await expect(asking(page)).toContainText("画面裁掉左右两边");
  await expect(asking(page).getByTestId("chat-approve-picture")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 30_000 },
  );
  await shoot(page, "chat-export-1-asked");
  const download = page.waitForEvent("download", { timeout: 90_000 });
  await asking(page).getByTestId("chat-approve-once").click();
  // People see it where their own exports show.
  await expect(page.getByTestId("title-export")).toHaveAttribute("data-state", "running");
  expect((await download).suggestedFilename()).toBe("发抖音.mp4");
  await expect(chat(page).getByTestId("chat-answer")).toHaveText("导好了。", { timeout: 30_000 });

  const told = bodies[1] ?? "";
  expect(told).toContain("1080x1920");
  expect(told).toMatch(/0-2 s: .*black/u);
  await openWork(chat(page));
  const black = chat(page).getByRole("button", { name: /黑屏 2 秒/u });
  await expect(black).toBeVisible();
  await shoot(page, "chat-export-2-done");
  await black.click();
  await expect(content(page, "preview").locator("output")).toHaveText("0:00/00");
});

test("stopping the task ends the wait at once, without an error, and the export goes on", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const bodies = await setUp(page, 120);
  const box = chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
  await box.fill("导出成抖音能发的");
  await box.press("Enter");
  await asking(page).getByTestId("chat-approve-once").click({ timeout: 15_000 });
  const exporting = page.getByTestId("title-export");
  await expect(exporting).toHaveAttribute("data-state", "running", { timeout: 30_000 });
  const stop = chat(page).getByRole("button", { name: "停止" });
  await stop.click();
  await expect(stop).toBeHidden({ timeout: 3_000 });
  await page.waitForTimeout(1_000);
  await expect(chat(page)).not.toContainText("signal is aborted");
  await expect(chat(page)).not.toContainText("Anthropic 说");
  await shoot(page, "chat-export-3-stopped");
  // The model was not asked for anything after it.
  expect(bodies).toHaveLength(1);
  await expect(exporting).toHaveAttribute("data-state", "running");
  await exporting.click();
  await page.getByRole("dialog").getByRole("button", { name: "取消导出" }).click();
  await expect(exporting).toHaveAttribute("data-state", "idle", { timeout: 30_000 });
});
