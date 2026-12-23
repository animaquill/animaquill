import type { Page } from "@playwright/test";
import {
  anthropicCalls,
  anthropicSays,
  addAnthropic,
  closeSettings,
  settingsOf,
} from "./ai-support.ts";
import {
  about,
  askBox,
  askInput,
  askLine,
  choose,
  clip,
  middleOf,
  offGrid,
  openAskProject,
  pretend,
  stage,
  words,
  xAt,
  type Sent,
} from "./ask-support.ts";
import { lines, openFile, row as fileRow } from "./code-support.ts";
import { goTo, placeImage, row as propertyRow } from "./property-helpers.ts";
import { chooseLayout, content, expect, showTab, test } from "./support.ts";

/**
 * AI beside what it is about: from every menu and with Ctrl+I, a box there; what it is about goes
 * in front of the words as links; what became of it beside it, without the chat; and "加入聊天".
 */

test.use({ withProject: false, viewport: { width: 1280, height: 800 } });
test.setTimeout(120_000);

const chat = (page: Page) => content(page, "chat");
const chatInput = (page: Page) => chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
const lastWords = (sent: readonly Sent[]) => () => words(sent.at(-1));

/** Writes in the open box and sends it; what went begins with `links`, in front of the words. */
async function sendAsk(page: Page, sent: readonly Sent[], links: readonly string[]) {
  const before = sent.length;
  await expect(askInput(page)).toBeFocused();
  await page.keyboard.type("改得好看点");
  await page.keyboard.press("Enter");
  await expect(askBox(page)).toBeHidden();
  await expect.poll(() => sent.length).toBeGreaterThan(before);
  const text = lastWords(sent)();
  expect(text).toContain("改得好看点");
  let at = 0;
  for (const link of links) {
    const found = text.indexOf(link, at);
    expect(found, `${link} in ${text}`).toBeGreaterThanOrEqual(at);
    at = found;
  }
  expect(at).toBeLessThan(text.indexOf("改得好看点"));
  await expect(askLine(page).getByTestId("ask-words")).toHaveText("改好了。");
}

test("a clip, from its menu: the link is in front of the words, the answer shows beside it, the chat stays closed", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  await showTab(page, "assets");
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y, { button: "right" });
  const items = page.getByRole("menu").getByRole("menuitem");
  await expect(items.nth(0)).toContainText("让 AI 改…");
  await expect(items.nth(0)).toContainText("Ctrl+I");
  await expect(items.nth(1)).toHaveText("加入聊天");
  await choose(page, "让 AI 改…");
  await expect(about(page)).toHaveText(/城市/);
  // Neither the box nor the line lies on the clip.
  const card = await askBox(page).boundingBox();
  const under = await clip(page, "城市").boundingBox();
  if (!card || !under) throw new Error("nothing shown");
  expect(card.y >= under.y + under.height || card.y + card.height <= under.y).toBe(true);
  expect(card.x).toBeGreaterThanOrEqual(0);
  expect(card.y).toBeGreaterThanOrEqual(0);
  expect(card.x + card.width).toBeLessThanOrEqual(1280);
  expect(card.y + card.height).toBeLessThanOrEqual(800);
  await sendAsk(page, sent, ["(aq://object/clip_0?timeline=main)"]);
  await expect(chat(page).getByTestId("chat")).toBeHidden();
  // The words lead to the conversation.
  await askLine(page).getByTestId("ask-words").click();
  await expect(chat(page).getByTestId("chat")).toContainText("改得好看点");
});

test("several clips with Ctrl+I, all by keys: Shift+Enter is a new line, Esc keeps the draft of the same clips", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  await showTab(page, "timeline");
  await stage(page).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+i");
  await expect(about(page)).toHaveCount(3);
  await expect(askInput(page)).toBeFocused();
  await page.keyboard.type("第一行");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("第二行");
  await page.keyboard.press("Escape");
  await expect(askBox(page)).toBeHidden();
  await expect(stage(page)).toBeFocused();
  await page.keyboard.press("Control+i");
  await expect(askInput(page)).toContainText("第一行");
  // One of them is not meant after all.
  await askBox(page)
    .getByRole("button", { name: /^去掉.*山顶/ })
    .click();
  await expect(about(page)).toHaveCount(2);
  await askInput(page).press("Enter");
  await expect.poll(lastWords(sent)).toContain("第一行\n第二行");
  expect(lastWords(sent)()).toContain("aq://object/clip_0?timeline=main");
  expect(lastWords(sent)()).toContain("aq://object/clip_1?timeline=main");
  expect(lastWords(sent)()).not.toContain("clip_2?");
});

test("a marker, a section, the range between in and out, an empty place and a track have it too", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  const box = await stage(page).boundingBox();
  if (!box) throw new Error("no stage");
  const seven = await xAt(page, 7);

  await page.mouse.click(seven, box.y + 20, { button: "right" });
  await choose(page, "让 AI 改…");
  await expect(about(page)).toHaveText(/高潮/);
  await sendAsk(page, sent, ["(aq://object/beat?timeline=main)"]);

  // The band of the sections is over the ruler.
  await page.mouse.click(await xAt(page, 12), box.y - 6, { button: "right" });
  await choose(page, "让 AI 改…");
  await expect(about(page)).toHaveText(/结尾/);
  await sendAsk(page, sent, ["(aq://object/part_b?timeline=main)"]);

  // An empty place of a track: the track and the moment.
  const row = await clip(page, "城市").boundingBox();
  if (!row) throw new Error("no clip");
  await page.mouse.click(await xAt(page, 26), row.y + row.height / 2, { button: "right" });
  await choose(page, "让 AI 在这里加…");
  await expect(about(page)).toHaveCount(2);
  await sendAsk(page, sent, ["「画面」](aq://object/", "aq://time?timeline=main&t=2"]);

  await stage(page).focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("i");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("o");
  await page.mouse.click(box.x + 8, box.y + 8, { button: "right" });
  await choose(page, "让 AI 改这一段…");
  await sendAsk(page, sent, ["aq://time?timeline=main&t=0&to="]);

  await content(page, "timeline").getByText("画面", { exact: true }).click({ button: "right" });
  await choose(page, "让 AI 改…");
  await expect(about(page)).toHaveText("轨道「画面」");
  await sendAsk(page, sent, ["轨道「画面」](aq://object/"]);
});

test("a property and a keyframe have it", async ({ page }) => {
  const sent = await pretend(page);
  await openAskProject(page);
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y);
  await showTab(page, "properties");
  await propertyRow(page, "不透明度").click({ button: "right", position: { x: 8, y: 8 } });
  await choose(page, "让 AI 改…");
  await expect(about(page)).toHaveText(/城市.*的不透明度/);
  await sendAsk(page, sent, ["(aq://object/clip_0?timeline=main&property=opacity)"]);

  await showTab(page, "keyframes");
  const key = content(page, "keyframes").locator("[data-mark]").first();
  const place = await key.boundingBox();
  if (!place) throw new Error("no key");
  const [x, y] = [place.x + place.width / 2, place.y + place.height / 2];
  await page.mouse.click(x, y);
  await page.mouse.click(x, y, { button: "right" });
  await choose(page, "让 AI 改…");
  await sendAsk(page, sent, ["(aq://keyframe/clip_0?"]);
  expect(lastWords(sent)()).toMatch(/property=opacity&t=0\)/);
});

test("an asset, a scene and a sound have it", async ({ page }) => {
  const sent = await pretend(page);
  await openAskProject(page);
  await placeImage(page);
  await showTab(page, "assets");
  const assets = content(page, "assets");
  await assets.locator('[data-resource*=":asset:"]').first().click({ button: "right" });
  await choose(page, "让 AI 用它…");
  await expect(about(page)).toHaveText(/红色\.png/);
  await sendAsk(page, sent, ["红色.png」](aq://object/"]);
  for (const [kind, id, name] of [
    ["scene", "title", "片头字"],
    ["sound", "drum", "鼓点"],
  ] as const) {
    await assets.locator(`[data-resource$=":${kind}:${id}"]`).first().click({ button: "right" });
    await choose(page, "让 AI 改…");
    await expect(about(page)).toHaveText(new RegExp(name));
    await sendAsk(page, sent, [`(aq://object/${id})`]);
  }
});

test("lines of code have it, with the file and the lines: from the menu and with Ctrl+I", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  await openFile(page, "index.html");
  await lines(page).click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+End");
  await page.keyboard.press("Control+i");
  await expect(about(page)).toHaveText("index.html 1–2 行");
  await sendAsk(page, sent, ["(aq://file/scenes/title/index.html#L1-2)"]);
  // The menu of the code editor.
  await lines(page).getByText("第二行").click({ button: "right" });
  // It takes no click in the first tenth of a second it shows, so that letting go of the right
  // button chooses nothing: a test can be that quick.
  const change = page.getByRole("menuitem", { name: "让 AI 改…" });
  await expect(async () => {
    if (await change.isVisible()) await change.click({ timeout: 1000 });
    await expect(change).toBeHidden({ timeout: 1000 });
  }).toPass();
  await expect(about(page)).toHaveText(/index\.html/);
  await page.keyboard.press("Escape");
  // A file in the list.
  await fileRow(page, "index.html").click({ button: "right" });
  await choose(page, "让 AI 改…");
  await expect(about(page)).toHaveText("index.html");
  await sendAsk(page, sent, ["(aq://file/scenes/title/index.html)"]);
});

test("a problem goes to AI with what is wrong, on a click; all of them at once too", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  await showTab(page, "problems");
  const problems = content(page, "problems");
  const first = problems.locator("[data-problem]").filter({ hasText: "山顶" });
  await first.getByRole("button", { name: "让 AI 修" }).click();
  await expect.poll(lastWords(sent)).toContain("修好这个问题");
  expect(lastWords(sent)()).toContain(`(aq://object/${offGrid}?timeline=main)`);
  expect(lastWords(sent)()).toContain("time-off-grid");
  await expect(askLine(page).getByTestId("ask-words")).toHaveText("改好了。");
  await problems.getByRole("button", { name: "全部让 AI 修" }).click();
  await expect.poll(lastWords(sent)).toContain("修好这些问题");
  // With words of one's own, from the menu.
  await first.click({ button: "right" });
  await choose(page, "让 AI 修…");
  await expect(askBox(page)).toBeVisible();
});

test("the picture has it for the clip under the pointer", async ({ page }) => {
  const sent = await pretend(page);
  await openAskProject(page);
  // At the start it is transparent, and not there to point at.
  await goTo(page, "0:01/00");
  const picture = content(page, "preview").getByLabel("预览画面上的手柄").first();
  const place = await picture.boundingBox();
  if (!place) throw new Error("no picture");
  await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2, {
    button: "right",
  });
  await choose(page, "让 AI 改…");
  await expect(about(page)).toHaveText(/城市/);
  await sendAsk(page, sent, ["(aq://object/clip_0?timeline=main)"]);
});

test("what AI changed is taken back beside the clip and done again; then it is a dot, which opens; something more goes on in the same conversation", async ({
  page,
}) => {
  const sent = await pretend(page, (_, at) =>
    at === 1
      ? anthropicCalls([
          // What AI has not read it cannot change.
          { name: "aq_timeline_read", input: { timeline: "main" } },
        ])
      : at === 2
        ? anthropicCalls([
            {
              name: "aq_edit",
              input: {
                summary: "改名",
                operations: [
                  {
                    op: "clip.update",
                    timeline: "main",
                    clip: "clip_0",
                    changes: { name: "夜城" },
                  },
                ],
              },
            },
          ])
        : anthropicSays("名字改成夜城了。还有别的。"),
  );
  await openAskProject(page);
  await showTab(page, "assets");
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("Control+i");
  await page.keyboard.type("改个名字");
  await page.keyboard.press("Enter");
  await expect(askLine(page).getByTestId("ask-words")).toHaveText("名字改成夜城了。");
  await expect(clip(page, "夜城")).toHaveCount(1);
  await askLine(page).getByRole("button", { name: "撤销" }).click();
  await expect(clip(page, "城市")).toHaveCount(1);
  await askLine(page).getByRole("button", { name: "重做" }).click();
  await expect(clip(page, "夜城")).toHaveCount(1);
  await expect(chat(page).getByTestId("chat")).toBeHidden();
  // Left alone it is only a dot.
  await page.mouse.move(5, 5);
  await stage(page).focus();
  const dot = page.getByTestId("ask-dot");
  await expect(dot).toBeVisible({ timeout: 15_000 });
  await dot.click();
  await askLine(page).getByRole("button", { name: "再说一句" }).click();
  await page.keyboard.type("再短点");
  await page.keyboard.press("Enter");
  await expect.poll(lastWords(sent)).toContain("再短点");
  expect(JSON.stringify(sent.at(-1)?.messages)).toContain("改个名字");
});

test("while AI is at work the next one waits its turn, and can be taken back", async ({ page }) => {
  let go: () => void = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  const sent = await pretend(page, async (_, at) => {
    if (at === 1) await held;
    return anthropicSays("改好了。");
  });
  await openAskProject(page);
  for (const name of ["城市", "海边"]) {
    const at = await middleOf(page, name);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press("Control+i");
    await expect(askInput(page)).toBeFocused();
    if (name === "海边") await expect(askBox(page).getByTestId("ask-place")).toHaveText("排第 2");
    await page.keyboard.type(`改${name}`);
    await page.keyboard.press("Enter");
  }
  const waiting = page.locator('[data-testid="ask-line"][data-stage="queued"]');
  await expect(waiting).toContainText("排第 2");
  await waiting.getByRole("button", { name: "不发了" }).click();
  await expect(waiting).toHaveCount(0);
  go();
  await expect(askLine(page).getByTestId("ask-words")).toHaveText("改好了。");
  expect(sent).toHaveLength(1);
});

test("without a model it opens where one is added, and the words go once it is there", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page, false);
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("Control+i");
  await page.keyboard.type("改亮一点");
  await page.keyboard.press("Enter");
  await expect(settingsOf(page).getByTestId("ai-models")).toBeVisible();
  await addAnthropic(page, "sk-ant-test-0123456789abcdefSECRET", "claude-test");
  // Not while people are still at the settings.
  expect(sent).toHaveLength(0);
  await closeSettings(page);
  await expect.poll(lastWords(sent)).toContain("改亮一点");
  await expect(askLine(page).getByTestId("ask-words")).toHaveText("改好了。");
});

test("Ctrl+Enter goes on in the chat with what is written, and 加入聊天 puts the block there without sending", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  await showTab(page, "assets");
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("Control+i");
  await page.keyboard.type("想一想");
  await page.keyboard.press("Control+Enter");
  await expect(askBox(page)).toBeHidden();
  await expect(chatInput(page)).toContainText("想一想");
  await expect(chatInput(page).getByTestId("chat-chip")).toHaveCount(1);
  const next = await middleOf(page, "海边");
  await page.mouse.click(next.x, next.y, { button: "right" });
  await choose(page, "加入聊天");
  await expect(chatInput(page).getByTestId("chat-chip")).toHaveCount(2);
  await expect(chatInput(page).getByTestId("chat-chip").last()).toHaveText(/海边/);
  expect(sent).toHaveLength(0);
});

test("going on in the chat waits for the pictures like sending does: none of them is lost on the way", async ({
  page,
}) => {
  await pretend(page);
  await openAskProject(page);
  // The second one is read when the test says so, as a large photo on a slow machine.
  await page.evaluate(() => {
    const read = window.createImageBitmap.bind(window);
    const goOn = new Promise((resolve) => window.addEventListener("go-on", resolve));
    window.createImageBitmap = (async (from: ImageBitmapSource) => {
      if (from instanceof File && from.name === "二.png") await goOn;
      return read(from);
    }) as typeof window.createImageBitmap;
  });
  const at = await middleOf(page, "海边");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("Control+i");
  await expect(askInput(page)).toBeFocused();
  await page.keyboard.type("照这两张");
  await askInput(page).evaluate(async (element) => {
    const canvas = new OffscreenCanvas(16, 16);
    canvas.getContext("2d")?.fillRect(0, 0, 8, 8);
    const picture = await canvas.convertToBlob();
    const data = new DataTransfer();
    for (const name of ["一.png", "二.png"])
      data.items.add(new File([picture], name, { type: "image/png" }));
    const event = { clipboardData: data, bubbles: true, cancelable: true };
    element.dispatchEvent(new ClipboardEvent("paste", event));
  });
  const statesIn = (root: ReturnType<typeof askBox>) => () =>
    root
      .getByTestId("chat-picture")
      .evaluateAll((all) => all.map((each) => each.getAttribute("data-state")));
  await expect.poll(statesIn(askBox(page))).toEqual(["ready", "working"]);
  const why = askBox(page).getByRole("alert");
  await askBox(page).getByRole("button", { name: "到聊天栏里接着写" }).click();
  await expect(why).toHaveText("等图片存好再发");
  await page.keyboard.press("Control+Enter");
  await expect(askInput(page)).toContainText("照这两张");
  await expect.poll(statesIn(askBox(page))).toEqual(["ready", "working"]);

  await page.evaluate(() => window.dispatchEvent(new Event("go-on")));
  await expect.poll(statesIn(askBox(page))).toEqual(["ready", "ready"]);
  await expect(why).toBeHidden();
  await askBox(page).getByRole("button", { name: "到聊天栏里接着写" }).click();
  await expect(askBox(page)).toBeHidden();
  await expect(chatInput(page)).toContainText("照这两张");
  await expect.poll(statesIn(chat(page))).toEqual(["ready", "ready"]);
});

test("a clip, an asset and a file dragged into the box of the chat become blocks, and the clip stays where it was", async ({
  page,
}) => {
  await pretend(page);
  await openAskProject(page);
  await placeImage(page);
  // The chat has the right side to itself: files and assets do not go in front of it.
  await chooseLayout(page, "创作");
  await showTab(page, "chat");
  // What is said in the corner leaves the box free.
  const said = await page.locator("[data-notifications]").boundingBox();
  const compose = await chat(page).getByTestId("chat-compose").boundingBox();
  if (!said || !compose) throw new Error("nothing said, or no box");
  expect(said.height).toBeGreaterThan(0);
  expect(said.y + said.height).toBeLessThanOrEqual(compose.y);
  const before = await clip(page, "海边").boundingBox();
  const from = await middleOf(page, "海边");
  const to = await chatInput(page).boundingBox();
  if (!to) throw new Error("no box");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y - 30, { steps: 4 });
  await page.mouse.move(to.x + 40, to.y + 10, { steps: 8 });
  await expect(page.getByTestId("chat-drop-hint")).toHaveText("放到这里，指给 AI 看");
  await page.mouse.up();
  const chips = chatInput(page).getByTestId("chat-chip");
  await expect(chips).toHaveCount(1);
  await expect(chips.first()).toHaveText(/海边/);
  expect(await clip(page, "海边").boundingBox()).toEqual(before);

  await showTab(page, "files");
  await expect(chatInput(page)).toBeVisible();
  await fileRow(page, "main.js").dragTo(chatInput(page));
  await expect(chips).toHaveCount(2);
  await showTab(page, "assets");
  await content(page, "assets")
    .locator('[data-resource*=":asset:"]')
    .first()
    .dragTo(chatInput(page));
  await expect(chips).toHaveCount(3);
  await expect(chips.last()).toHaveText(/红色\.png/);
});

test("a drag on the timeline stays one, over the open box and over the chat: only a clip let go on the box of the chat goes in", async ({
  page,
}) => {
  await pretend(page);
  await openAskProject(page);
  // The box lies under the clip, over the tracks below.
  const at = await middleOf(page, "海边");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("Control+i");
  await page.keyboard.type("暖一点");
  const box = await askBox(page).boundingBox();
  const before = await clip(page, "城市").boundingBox();
  if (!box || !before) throw new Error("nothing shown");
  const from = await middleOf(page, "城市");
  const later = await xAt(page, 12);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y, { steps: 4 });
  await page.mouse.move(later, box.y + box.height / 2, { steps: 8 });
  // What is under it shows through meanwhile.
  await expect(askBox(page)).toHaveCSS("opacity", "0.25");
  await page.mouse.up();
  await expect(askBox(page)).toHaveCSS("opacity", "1");
  await expect(about(page)).toHaveCount(1);
  await expect
    .poll(async () => (await clip(page, "城市").boundingBox())?.x)
    .toBeGreaterThan(before.x + 100);
  await askInput(page).press("Escape");

  // An edge trimmed goes on over the box of the chat, and is trimmed there.
  await showTab(page, "chat");
  const to = await chatInput(page).boundingBox();
  const last = await clip(page, "山顶").boundingBox();
  if (!to || !last) throw new Error("nothing shown");
  await page.mouse.move(last.x + last.width - 2, last.y + last.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width + 4, last.y + last.height / 2, { steps: 3 });
  await page.mouse.move(to.x + 40, to.y + 10, { steps: 8 });
  await expect(page.getByTestId("chat-drop-hint")).toHaveCount(0);
  await page.mouse.up();
  await expect
    .poll(async () => (await clip(page, "山顶").boundingBox())?.width)
    .not.toBe(last.width);
  await expect(chatInput(page).getByTestId("chat-chip")).toHaveCount(0);
});

test("Ctrl+I is about the asset or the scene people are on, also with a clip selected; from the palette too", async ({
  page,
}) => {
  await pretend(page);
  await openAskProject(page);
  // On the timeline too, and selected there.
  await placeImage(page);
  await showTab(page, "assets");
  const assets = content(page, "assets");
  await assets.locator('[data-resource*=":asset:"]').first().click();
  await page.keyboard.press("Control+i");
  await expect(about(page)).toHaveText("素材「红色.png」");
  await page.keyboard.press("Escape");
  await assets.locator('[data-resource$=":scene:title"]').first().click();
  await page.keyboard.press("F1");
  await page.keyboard.type("让 AI 改选中的东西");
  await page.keyboard.press("Enter");
  await expect(about(page)).toHaveText("场景「片头字」");
  await page.keyboard.press("Escape");
  await page.keyboard.press("F1");
  await page.keyboard.type("把选中的东西加入聊天");
  await page.keyboard.press("Enter");
  await expect(chatInput(page).getByTestId("chat-chip")).toHaveText("场景「片头字」");

  // Its code opened from there: it is still about the scene, until people are in the code.
  await showTab(page, "assets");
  await assets.locator('[data-resource$=":scene:title"]').first().click({ button: "right" });
  await choose(page, "打开代码");
  await expect(lines(page)).toContainText("第二行");
  await page.keyboard.press("Control+i");
  await expect(about(page)).toHaveText("场景「片头字」");
  await page.keyboard.press("Escape");
  await lines(page).getByText("第二行").click();
  await page.keyboard.press("Control+i");
  await expect(about(page)).toHaveText(/index\.html/);
});

test("what it is about is gone: the box says so and does not send it; the line goes away with it", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  const pick = async (name: string) => {
    const at = await middleOf(page, name);
    await page.mouse.click(at.x, at.y);
  };
  await pick("海边");
  await page.keyboard.press("Control+i");
  await page.keyboard.type("暖一点");
  await stage(page).focus();
  await page.keyboard.press("Delete");
  await expect(clip(page, "海边")).toHaveCount(0);
  await expect(about(page)).toHaveText("片段「海边」已删除");
  await askInput(page).press("Enter");
  await expect(askBox(page).getByRole("alert")).toContainText("已经删了");
  expect(sent).toHaveLength(0);
  // About something else instead: the message goes, and shows where the box was.
  const place = await askBox(page).boundingBox();
  await askBox(page).getByRole("button", { name: /^去掉/ }).click();
  await expect(askBox(page).getByRole("alert")).toHaveCount(0);
  await askInput(page).press("Enter");
  await expect.poll(lastWords(sent)).toContain("暖一点");
  expect(lastWords(sent)()).not.toContain("aq://object/clip_1");
  await expect(askLine(page).getByTestId("ask-words")).toHaveText("改好了。");
  const line = await askLine(page).boundingBox();
  expect(Math.abs((line?.x ?? 0) - (place?.x ?? 0))).toBeLessThan(20);

  await pick("山顶");
  await page.keyboard.press("Control+i");
  await sendAsk(page, sent, ["(aq://object/clip_2?timeline=main)"]);
  await stage(page).focus();
  await page.keyboard.press("Delete");
  await expect(clip(page, "山顶")).toHaveCount(0);
  await expect(askLine(page)).toHaveCount(0, { timeout: 3_000 });
});

test("pressed again while AI is at it, a fix does not go twice; two things said of one clip both have a line", async ({
  page,
}) => {
  let go: () => void = () => {};
  const held = new Promise<void>((resolve) => (go = resolve));
  const sent = await pretend(page, async () => {
    await held;
    return anthropicSays("改好了。");
  });
  await openAskProject(page);
  await showTab(page, "problems");
  const problems = content(page, "problems");
  const row = problems.locator("[data-problem]").filter({ hasText: "山顶" });
  await row.getByRole("button", { name: "让 AI 修" }).click();
  const busy = row.getByRole("button", { name: "正在修" });
  await expect(busy).toHaveAttribute("aria-disabled", "true");
  // It says that it is off, which a click of the tests would wait for.
  await busy.click({ force: true });
  await busy.click({ force: true });
  await expect(askLine(page)).toHaveCount(1);
  // All of them is the others, then.
  await problems.getByRole("button", { name: "全部让 AI 修" }).click();
  await expect(problems.getByRole("button", { name: "正在修" })).not.toHaveCount(1);
  await expect(askLine(page)).toHaveCount(2);

  await showTab(page, "timeline");
  const at = await middleOf(page, "城市");
  for (const text of ["第一句", "第二句"]) {
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press("Control+i");
    await expect(askInput(page)).toBeFocused();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  }
  const waiting = page.locator('[data-testid="ask-line"][data-stage="queued"]:visible');
  await expect(waiting).toHaveText([/排第 3/, /排第 4/]);
  // One under the other.
  const [one, two] = [await waiting.nth(0).boundingBox(), await waiting.nth(1).boundingBox()];
  if (!one || !two) throw new Error("no lines");
  expect(one.y + one.height <= two.y || two.y + two.height <= one.y).toBe(true);
  await waiting.nth(0).getByRole("button", { name: "不发了" }).click();
  await expect(waiting).toHaveText([/排第 3/]);
  go();
  await expect.poll(() => sent.length).toBe(3);
  const all = sent.map((each) => words(each));
  expect(all.filter((text) => text.includes("修好这个问题"))).toHaveLength(1);
  expect(
    all.find((text) => text.includes("修好这些问题") || text.includes("fr.json")),
  ).not.toContain(offGrid);
  expect(all.at(-1)).toContain("第二句");
});

test("Esc while an input method composes is about its words: the box stays", async ({ page }) => {
  await pretend(page);
  await openAskProject(page);
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("Control+i");
  await expect(askInput(page)).toBeFocused();
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", { text: "nuan", selectionStart: 4, selectionEnd: 4 });
  await page.keyboard.press("Escape");
  await expect(askBox(page)).toBeVisible();
  await ime.send("Input.insertText", { text: "暖" });
  await page.keyboard.press("Escape");
  await expect(askBox(page)).toBeHidden();
});

test("the answer hides with its clip as the timeline scrolls; Alt+I puts the keys in it, Esc back; / and @ hide none of the box", async ({
  page,
}) => {
  const sent = await pretend(page);
  await openAskProject(page);
  await showTab(page, "assets");
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("Control+i");
  await expect(askInput(page)).toBeFocused();
  for (const key of ["@", "/"]) {
    await page.keyboard.type(key);
    const menu = await page.getByTestId("chat-complete").boundingBox();
    const box = await askBox(page).boundingBox();
    if (!menu || !box) throw new Error("no menu");
    expect(menu.y >= box.y + box.height - 1 || menu.y + menu.height <= box.y + 1).toBe(true);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Backspace");
  }
  await sendAsk(page, sent, ["(aq://object/clip_0?timeline=main)"]);
  // By keys alone: into the answer, and something more.
  await expect(stage(page)).toBeFocused();
  await page.keyboard.press("Alt+i");
  await expect(askLine(page).getByTestId("ask-words")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(stage(page)).toBeFocused();
  await expect(page.getByTestId("ask-dot")).toBeVisible();
  await page.keyboard.press("Alt+i");
  await expect(askLine(page).getByTestId("ask-words")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(askInput(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(askLine(page)).toBeVisible();

  const area = await stage(page).boundingBox();
  if (!area) throw new Error("no stage");
  await page.mouse.move(area.x + area.width / 2, area.y + 60);
  const zoomIn = content(page, "timeline").getByRole("button", { name: "放大" });
  for (let step = 0; step < 6; step += 1) await zoomIn.click();
  await page.mouse.move(area.x + area.width / 2, area.y + 60);
  await page.mouse.wheel(4000, 0);
  const answer = page.locator('[data-testid="ask-line"], [data-testid="ask-dot"]');
  await expect(answer).toHaveCSS("visibility", "hidden");
  await page.mouse.wheel(-9000, 0);
  await expect(answer).toHaveCSS("visibility", "visible");
  const line = await answer.boundingBox();
  expect(line?.x).toBeGreaterThanOrEqual(area.x);
});

test("both are in the command palette", async ({ page }) => {
  await pretend(page);
  await openAskProject(page);
  const at = await middleOf(page, "城市");
  await page.mouse.click(at.x, at.y);
  await page.keyboard.press("F1");
  await page.keyboard.type("让 AI 改选中的东西");
  await page.keyboard.press("Enter");
  await expect(about(page)).toHaveText(/城市/);
  await page.keyboard.press("Escape");
  await page.keyboard.press("F1");
  await page.keyboard.type("把选中的东西加入聊天");
  await page.keyboard.press("Enter");
  await expect(chatInput(page)).toBeVisible();
  await expect(chatInput(page).getByTestId("chat-chip")).toHaveCount(1);
});
