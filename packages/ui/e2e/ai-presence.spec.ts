import type { Page } from "@playwright/test";
import {
  change,
  clip,
  look,
  openPlaces,
  pretend,
  pretendRelay,
  read,
  send,
} from "./ai-presence-support.ts";
import { closeSettings, openSettingsPage, settingsOf } from "./ai-support.ts";
import { chooseLayout, content, devPageOnly, expect, showTab, test } from "./support.ts";
import { execute } from "./undo-support.ts";

/**
 * Where AI is, for people who work next to it: what it looks at, what it changes and what it
 * changed, on the timeline, over the picture, in the rows of properties and in the lists; each of
 * two conversations by its own name; gone at once when people stop it; a sign at the edge where it
 * works out of sight, without the view going anywhere; one value taken back from its dot; and an AI
 * tool on this computer the same way.
 */

devPageOnly("window.aqExecute");
test.use({ withProject: false });
// Settings, a project with a scene and several answers: more than the usual time on a busy computer.
test.beforeEach(() => test.setTimeout(120_000));

const chat = (page: Page) => content(page, "chat");
/** What is marked over the picture: around which clip or element, in what way. */
const onPicture = (page: Page) => content(page, "preview").locator("li[data-ai]");
const dot = (page: Page, panel: string, name: string) =>
  content(page, panel).getByRole("button", { name: `AI 改过「${name}」` });

test("it shows what it looks at, what it changes and what it changed", async ({ page }) => {
  await openPlaces(page);
  const { go } = await pretend(page, {
    A: [
      read,
      look("title"),
      "hold",
      change("title", { "element.title.x": 60 }),
      "hold",
      change("logo", { opacity: 0.5 }),
      "hold",
      "改好了。",
    ],
  });
  await send(page, "A：标题往右一点");
  // It read the title and thinks now, which is when people wonder where it is.
  await expect(clip(page, "场景")).toHaveAttribute("data-ai", "looking");
  await expect(onPicture(page)).toHaveAttribute("data-ai", "looking");
  await expect(clip(page, "Logo")).not.toHaveAttribute("data-ai");

  await go("A");
  await expect(clip(page, "场景")).toHaveAttribute("data-ai", "changing");
  await expect(clip(page, "场景")).toHaveAttribute("data-ai-by", "AI");
  // Over the picture, only the element it moved: narrower than the picture, which its clip fills.
  await expect
    .poll(async () => {
      const mark = await onPicture(page).boundingBox();
      const all = await content(page, "preview").locator("iframe").boundingBox();
      return mark && all && mark.width > 20 && mark.width < all.width * 0.6;
    })
    .toBe(true);

  await go("A");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changing");
  // What it is done with stays marked as changed.
  await expect(clip(page, "场景")).toHaveAttribute("data-ai", "changed");
  await go("A");
  await expect(chat(page).getByText("改好了。")).toBeVisible();
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changed");
  await expect(onPicture(page)).toHaveCount(2);

  // The picture lets go of it once people go on to something; the timeline until they change it.
  const box = await clip(page, "照片").boundingBox();
  if (!box) throw new Error("no clip");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(onPicture(page)).toHaveCount(0);
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changed");
  await execute(page, {
    type: "property.edit",
    params: {
      timeline: "main",
      edits: [{ owner: { clip: "logo" }, path: "opacity", op: "set", value: 0.9 }],
    },
  });
  await expect(clip(page, "Logo")).not.toHaveAttribute("data-ai");
  await expect(clip(page, "场景")).toHaveAttribute("data-ai", "changed");
});

test("two conversations at once each have their own name, and one that is stopped is gone", async ({
  page,
}) => {
  await openPlaces(page);
  const { go } = await pretend(page, {
    A: [read, change("logo", { opacity: 0.5 }), "hold", "A 好了。"],
    B: [read, change("photo", { opacity: 0.5 }), "hold", "B 好了。"],
  });
  await send(page, "A：标志");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai-by", "AI");
  await chat(page).getByTestId("chat-new").click();
  await send(page, "B：照片");
  await expect(clip(page, "照片")).toHaveAttribute("data-ai-by", "B：照片");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai-by", "A：标志");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changing");

  // Within half a second of stopping it nothing says any more that it is at work there.
  await chat(page).getByTestId("chat-send").click();
  await expect(clip(page, "照片")).toHaveAttribute("data-ai", "changed", { timeout: 500 });
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changing");
  // Nobody to tell it apart from now.
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai-by", "AI");
  await go("A");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changed");
});

test("out of sight, a sign at the edge says where, and only a click on it goes there", async ({
  page,
}) => {
  await openPlaces(page);
  const { go } = await pretend(page, {
    A: [read, change("end", { opacity: 0.5 }), "hold", "好了。"],
  });
  const before = await clip(page, "Logo").boundingBox();
  await send(page, "A：片尾淡一点");
  const sign = page.getByTestId("timeline-ai-away");
  await expect(sign).toHaveText("AI 在 1:20");
  await expect(sign).toHaveAttribute("data-side", "right");
  // Nothing went anywhere by itself.
  expect(await clip(page, "Logo").boundingBox()).toEqual(before);
  await sign.focus();
  await page.keyboard.press("Enter");
  await expect(sign).toHaveCount(0);
  await expect(clip(page, "片尾")).toHaveAttribute("data-ai", "changing");
  await go("A");
});

test("a sign at the edge does not cover the names of the clips there", async ({ page }) => {
  await openPlaces(page);
  const { go } = await pretend(page, {
    A: [read, change("logo", { opacity: 0.5 }), "hold", "A 好了。"],
    B: [read, change("end", { opacity: 0.5 }), "hold", "B 好了。"],
  });
  await send(page, "A：标志");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changing");
  await chat(page).getByTestId("chat-new").click();
  await send(page, "B：片尾");
  const sign = page.getByTestId("timeline-ai-away");
  await expect(sign).toHaveText("「B：片尾」在 1:20");
  await sign.click();
  // Now the other one is out of sight, on the same track, right where the clip is that shows.
  await expect(sign).toHaveText("「A：标志」在 0:00");
  await expect(sign).toHaveAttribute("data-side", "left");
  const over = await sign.boundingBox();
  const under = await clip(page, "片尾").boundingBox();
  if (!over || !under) throw new Error("no sign or no clip");
  expect(over.y).toBeGreaterThan(under.y + 18);
  await go("A");
  await go("B");
});

test("while people are asked, and where it is refused, it shows as looked at", async ({ page }) => {
  await openPlaces(page);
  const { go } = await pretend(page, {
    A: [
      // Refused: it did not read anything first.
      change("photo", { opacity: 0.5 }),
      "hold",
      read,
      change("logo", { opacity: 0.5 }),
      "hold",
      "好了。",
    ],
  });
  await openSettingsPage(page, "AI 聊天");
  await settingsOf(page).getByRole("switch", { name: "AI 改项目前先问我" }).check();
  await closeSettings(page);
  await showTab(page, "chat");
  await send(page, "A：标志淡一点");
  await expect(clip(page, "照片")).toHaveAttribute("data-ai", "looking");
  await go("A");
  await expect(chat(page).getByTestId("chat-approve")).toBeVisible({ timeout: 15_000 });
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "looking");
  // It has nothing to say about what is only planned, however long people think about it.
  await page.waitForTimeout(1500);
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "looking");
  await expect(content(page, "timeline").locator('[data-ai="changing"]')).toHaveCount(0);
  await expect(onPicture(page)).toHaveAttribute("data-ai", "looking");
  await chat(page).getByTestId("chat-approve-once").click();
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changing");
  await go("A");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changed");
});

test("the dot of a property with keys says when they are and what they were at", async ({
  page,
}) => {
  await openPlaces(page);
  await pretend(page, {
    A: [
      read,
      change("logo", {
        opacity: {
          keys: [
            { time: "0", value: 0 },
            { time: "2", value: 0.6 },
          ],
        },
      }),
      "好了。",
    ],
  });
  await send(page, "A：标志淡入");
  await expect(chat(page).getByText("好了。", { exact: true })).toBeVisible();
  const box = await clip(page, "Logo").boundingBox();
  if (!box) throw new Error("no clip");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await showTab(page, "properties");
  await dot(page, "properties", "不透明度").click();
  const bubble = page.getByRole("dialog", { name: "AI 改过「不透明度」" });
  await expect(bubble.locator('[data-side="before"]')).toHaveText("改前100%");
  await expect(bubble.locator('[data-side="after"]')).toHaveText(/^改后0:00\/000%0:02\/0060%$/);
});

test("a dot before what it changed says what it was, and takes only that back", async ({
  page,
}) => {
  await openPlaces(page);
  await pretend(page, {
    A: [read, change("logo", { opacity: 0.4, "transform.rotation": 15 }), "好了。"],
  });
  await send(page, "A：标志淡一点，歪一点");
  await expect(chat(page).getByText("好了。", { exact: true })).toBeVisible();
  const box = await clip(page, "Logo").boundingBox();
  if (!box) throw new Error("no clip");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await showTab(page, "properties");
  await expect(dot(page, "properties", "旋转")).toBeVisible();
  await dot(page, "properties", "不透明度").click();
  const bubble = page.getByRole("dialog", { name: "AI 改过「不透明度」" });
  await expect(bubble).toContainText("100%→40%");
  await bubble.getByRole("button", { name: "撤销这一处" }).click();
  await expect(bubble).toHaveCount(0);
  await expect(dot(page, "properties", "不透明度")).toHaveCount(0);
  await expect(dot(page, "properties", "旋转")).toBeVisible();
  await expect(
    content(page, "properties").getByRole("spinbutton", { name: "不透明度", exact: true }),
  ).toHaveValue(/^1|^100/);
  // The rows of keys have the same dots.
  await showTab(page, "keyframes");
  const keys = content(page, "keyframes");
  await expect(keys.getByRole("img", { name: "里面有 AI 刚改过的" })).toBeVisible();
  await keys.getByRole("button", { name: "展开 Logo", exact: true }).click();
  await expect(dot(page, "keyframes", "旋转")).toBeVisible();
});

test("a file it writes has a dot in the lists", async ({ page }) => {
  await openPlaces(page);
  const { go } = await pretend(page, {
    A: [
      [{ name: "aq_file_read", input: { path: "scenes/opening/index.html" } }],
      [
        {
          name: "aq_file_edit",
          input: {
            path: "scenes/opening/index.html",
            edits: [{ old_text: "第一集", new_text: "第二集" }],
          },
        },
      ],
      "hold",
      "好了。",
    ],
  });
  // The chat has the right side to itself: the files do not go in front of it.
  await chooseLayout(page, "创作");
  await showTab(page, "files");
  await send(page, "A：改成第二集");
  const row = content(page, "files").getByRole("treeitem", { name: /index\.html/ });
  await expect(row.locator("[data-ai]")).toHaveAttribute("data-ai", "changing");
  // The clips that show the scene are about it too.
  await expect(clip(page, "场景")).toHaveAttribute("data-ai", "changing");
  await go("A");
  await expect(row.locator("[data-ai]")).toHaveAttribute("data-ai", "changed");
});

test("an AI tool on this computer shows the same way, by its name", async ({ page }) => {
  await openPlaces(page);
  const relay = await pretendRelay(page);
  await page.getByRole("button", { name: "帮助" }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "连接电脑上的 AI 工具" }).click();
  await page.getByTestId("local-ai-connect-button").click();
  await relay.ready();
  await page.getByTestId("local-ai-guide").getByRole("button", { name: "关闭" }).last().click();
  expect((await relay.call("aq_object_read", { ids: ["logo"] })).isError).toBe(false);
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "looking");
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai-by", "Claude Code");
  expect((await relay.call("aq_timeline_read", { timeline: "main" })).isError).toBe(false);
  const [edit] = change("logo", { opacity: 0.5 });
  expect((await relay.call("aq_edit", edit?.input)).isError).toBe(false);
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changing");
  // Its session is over: what it changed stays marked. While it only thinks, it would be at work for
  // 20 seconds more.
  relay.leave();
  await expect(clip(page, "Logo")).toHaveAttribute("data-ai", "changed");
});

test("hundreds of clips changed at once do not hold the page up", async ({ page }) => {
  await openPlaces(page);
  await page.evaluate(() => {
    const { aqExecute } = window as unknown as {
      aqExecute: (call: unknown) => { ok: boolean };
    };
    aqExecute({
      type: "track.add",
      params: { timeline: "main", id: "many", kind: "video" },
    });
    for (let index = 0; index < 500; index++) {
      aqExecute({
        type: "clip.add",
        params: {
          timeline: "main",
          track: "many",
          id: `m${index}`,
          start: `${index}/5`,
          duration: "1/5",
          source: { kind: "color", color: "#334455" },
        },
      });
    }
  });
  const edits = Array.from({ length: 500 }, (_, index) => ({
    owner: { clip: `m${index}` },
    path: "opacity",
    op: "set",
    value: 0.5,
  }));
  const input = { operations: [{ op: "property.edit", timeline: "main", edits }] };
  await pretend(page, {
    A: [
      // As much of it at a time as fits into an answer.
      [0, 20, 40, 60, 80].map((from) => ({
        name: "aq_timeline_read",
        input: { timeline: "main", tracks: ["many"], from: String(from), to: String(from + 20) },
      })),
      [{ name: "aq_edit", input }],
      "hold",
      "好了。",
    ],
  });
  const stage = await content(page, "timeline").locator("canvas").first().boundingBox();
  if (!stage) throw new Error("no timeline");
  // How long the slow ones of the frames take while the pointer moves over the timeline.
  const slow = async () => {
    const gap = page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const gaps: number[] = [];
          let last = performance.now();
          const step = (now: number) => {
            gaps.push(now - last);
            last = now;
            if (gaps.length < 60) requestAnimationFrame(step);
            else resolve(gaps.toSorted((a, b) => a - b)[Math.floor(gaps.length * 0.9)] ?? 0);
          };
          requestAnimationFrame(step);
        }),
    );
    for (let step = 0; step < 30; step++) {
      await page.mouse.move(stage.x + 100 + step * 10, stage.y + 60);
    }
    return gap;
  };
  const before = await slow();
  await send(page, "A：都淡一点");
  await expect(content(page, "timeline").locator('[data-ai="changing"]').first()).toBeAttached();
  // All of them are marked and light up. Held against the same without, whatever the computer.
  const during = await slow();
  test.info().annotations.push({ type: "frames", description: `${before} → ${during} ms` });
  expect(during).toBeLessThan(before * 1.5 + 50);
});

test.describe("with less motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("nothing lights up or breathes", async ({ page }) => {
    await openPlaces(page);
    const { go } = await pretend(page, {
      A: [read, change("title", { opacity: 0.5 }), "hold", "好了。"],
    });
    await showTab(page, "assets");
    await send(page, "A：淡一点");
    await expect(clip(page, "场景")).toHaveAttribute("data-ai", "changing");
    const moving = await page
      .locator("span[data-ai]")
      .evaluateAll((all) => all.map((each) => getComputedStyle(each).animationName));
    expect(moving.filter((name) => name !== "none")).toEqual([]);
    await go("A");
  });
});
