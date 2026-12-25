import type { Frame, Locator, Page } from "@playwright/test";
import { goTo } from "./scene-support.ts";
import { content, devPageOnly, expect, openTimelineMenu, test } from "./support.ts";

/**
 * Typing right on the picture: with the keyboard and with an input method, what the picture shows
 * meanwhile, and what one step to undo is.
 */

devPageOnly("window.aqExecute");
test.setTimeout(120_000);
test.use({ viewport: { width: 1440, height: 900 } });

type Properties = Readonly<Record<string, unknown>>;

const run = (page: Page, type: string, params: object, origin?: string) =>
  page.evaluate(
    ({ call, by }) => {
      const result = (
        window as unknown as {
          aqExecute(call: unknown, options?: unknown): { ok: boolean; error?: unknown };
        }
      ).aqExecute(call, by === undefined ? undefined : { origin: by });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
    },
    { call: { type, params: { timeline: "main", ...params } }, by: origin },
  );

interface Clip {
  readonly name?: string;
  readonly track: string;
  readonly source: {
    readonly text: string;
    readonly second?: string;
    readonly emphasis?: string[];
    readonly words?: readonly { readonly text: string; readonly time: string }[];
  };
  readonly duration: string;
  readonly properties?: Properties;
}

const clips = (page: Page): Promise<Readonly<Record<string, Clip>>> =>
  page.evaluate(
    () =>
      (window as unknown as { aqState(): { timelines: { main: { clips: never } } } }).aqState()
        .timelines.main.clips,
  );
const textOf = async (page: Page, id = "t") => (await clips(page))[id]?.source.text;

const picture = (page: Page) => content(page, "preview").getByLabel("预览画面上的手柄");
const box = (page: Page) =>
  content(page, "preview").getByRole("listitem", { name: "片段框", exact: true });
const field = (page: Page) => page.getByRole("textbox", { name: "正在打的文字" });
const caret = (page: Page) => page.locator("[data-caret]");
const undo = (page: Page) => page.keyboard.press("Control+z");

async function addText(
  page: Page,
  source: object,
  { track = "words", kind = "video", ...more }: Record<string, unknown> = {},
) {
  await run(page, "track.add", { id: track, kind }).catch(() => {});
  await run(page, "clip.add", {
    track,
    id: "t",
    start: "0",
    duration: "5",
    source: { kind: "text", ...source },
    properties: { "text.size": 150, "text.place": "center" },
    ...more,
  });
}

/** Where a point of the box of the text is, as shares of it. */
async function pointIn(page: Page, across: number, down = 0.5) {
  await expect(box(page)).toBeVisible();
  const found = await box(page).boundingBox();
  if (!found) throw new Error("no text");
  return { x: found.x + found.width * across, y: found.y + found.height * down };
}

/** Selects the text and opens it with a double click at a place of it. */
async function open(page: Page, across = 0.98, down = 0.5) {
  const area = await picture(page).boundingBox();
  if (!area) throw new Error("no picture");
  await goTo(page, "0:01/00");
  if (!(await box(page).isVisible())) {
    await expect(async () => {
      await page.mouse.click(area.x + area.width / 2, area.y + area.height / 2);
      await expect(box(page)).toBeVisible({ timeout: 1000 });
    }).toPass();
  }
  const { x, y } = await pointIn(page, across, down);
  await page.mouse.dblclick(x, y);
  await expect(field(page)).toBeFocused();
}

const compositor = async (page: Page): Promise<Frame> => {
  const element = await content(page, "preview").locator("iframe").elementHandle();
  const frame = await element?.contentFrame();
  if (!frame) throw new Error("no compositor");
  return frame;
};

/** All of the picture as one number, once it stays the same. */
async function pixels(page: Page): Promise<number> {
  const frame = await compositor(page);
  const sum = () =>
    frame.evaluate(async () => {
      const canvas = document.querySelector("canvas") as HTMLCanvasElement;
      const shown = new VideoFrame(canvas, { timestamp: 0 });
      const data = new Uint8Array(shown.allocationSize({ format: "RGBA" }));
      await shown.copyTo(data, { format: "RGBA" });
      shown.close();
      let all = 0;
      let ink = 0;
      for (const byte of data) {
        all = Math.imul(all ^ byte, 0x01000193);
        if (byte > 60 && byte < 255) ink += 1;
      }
      return ink > 0 ? all : 0;
    });
  let last = 0;
  await expect
    .poll(
      async () => {
        const before = last;
        last = await sum().catch(() => 0);
        return last !== 0 && last === before;
      },
      { intervals: [500], timeout: 60_000 },
    )
    .toBe(true);
  return last;
}

test("a double click types right there, and one step takes all of it back", async ({ page }) => {
  await addText(page, { text: "你好世界" });
  await open(page, 0.52);
  // Between the second and the third character, where the pointer was.
  await page.keyboard.type("，");
  await page.keyboard.press("End");
  await page.keyboard.type("！");
  await page.keyboard.press("Enter");
  await page.keyboard.type("abc");
  expect(await textOf(page)).toBe("你好世界");
  await expect(caret(page)).toHaveCount(1);
  // Ctrl+Z goes back within what is typed, and not in the project.
  await undo(page);
  await expect(field(page)).toHaveValue("你好，世界！\n");
  await page.keyboard.press("Control+Shift+z");
  await expect(field(page)).toHaveValue("你好，世界！\nabc");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await expect.poll(() => textOf(page)).toBe("你好，世界！\nabc");
  // Its font came into the project with it, which is not what people did.
  await expect(page.getByRole("contentinfo")).toContainText("改了“你好，世界！ abc”的文字");
  await undo(page);
  await expect.poll(() => textOf(page)).toBe("你好世界");
  await undo(page);
  await expect.poll(async () => Object.keys(await clips(page))).toEqual([]);
});

test("a double click types into a title in front of the selected clip", async ({ page }) => {
  await run(page, "track.add", { id: "back", kind: "video" });
  const source = { kind: "color", color: "#203040" };
  await run(page, "clip.add", { track: "back", id: "color", start: "0", duration: "5", source });
  await addText(page, { text: "标题" });
  await goTo(page, "0:01/00");
  const area = await picture(page).boundingBox();
  if (!area) throw new Error("no picture");
  // Under the title there is only what fills the picture.
  await expect(async () => {
    await page.mouse.click(area.x + area.width / 2, area.y + area.height * 0.75);
    await expect(box(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  const whole = await box(page).boundingBox();
  if (!whole) throw new Error("no box");
  expect(whole.height).toBeGreaterThan(area.height * 0.6);
  await page.mouse.dblclick(whole.x + whole.width / 2, whole.y + whole.height / 2);
  await expect(field(page)).toHaveValue("标题");
});

test("an input method keeps its Enter and Escape, and ends in what it says", async ({ page }) => {
  await addText(page, { text: "看" });
  await open(page);
  const ime = await page.context().newCDPSession(page);
  await ime.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
  await expect(field(page)).toHaveValue("看ni");
  // What it has not decided about shows in the picture, underlined.
  await expect(page.locator("[data-composing]")).toHaveCount(1);
  for (const key of ["Enter", "Escape", "ArrowUp"]) {
    await field(page).evaluate((element, name) => {
      const more = { keyCode: 229, isComposing: true, bubbles: true, cancelable: true };
      element.dispatchEvent(new KeyboardEvent("keydown", { key: name, ...more }));
    }, key);
  }
  await expect(field(page)).toHaveValue("看ni");
  // Somebody else changes how it looks: what it puts together stays whole.
  const size = { owner: { clip: "t" }, path: "text.size", op: "set", value: 120 };
  await run(page, "property.edit", { edits: [size] }, "ai:e2e");
  await ime.send("Input.imeSetComposition", { text: "ni hao", selectionStart: 6, selectionEnd: 6 });
  await expect(field(page)).toHaveValue("看ni hao");
  await ime.send("Input.insertText", { text: "你好" });
  await expect(field(page)).toHaveValue("看你好");
  await expect(page.locator("[data-composing]")).toHaveCount(0);
  expect(await textOf(page)).toBe("看");
  // A second word, taken back by itself.
  await ime.send("Input.imeSetComposition", { text: "ya", selectionStart: 2, selectionEnd: 2 });
  await ime.send("Input.insertText", { text: "呀" });
  await expect(field(page)).toHaveValue("看你好呀");
  await undo(page);
  await expect(field(page)).toHaveValue("看你好");
  await undo(page);
  await expect(field(page)).toHaveValue("看");
  await page.keyboard.press("Control+y");
  // A click elsewhere in the middle of a word loses nothing of it.
  await ime.send("Input.imeSetComposition", { text: "a", selectionStart: 1, selectionEnd: 1 });
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).click({ force: true });
  await expect(field(page)).toHaveCount(0);
  await expect.poll(() => textOf(page)).toBe("看你好a");
});

test("the picture while typing is the one it stays, and does not flicker as it ends", async ({
  page,
}) => {
  await addText(page, { text: "你好", second: "Hello", emphasis: ["好"] });
  await open(page, 0.5, 0.2);
  await page.keyboard.press("End");
  await page.keyboard.type("，今天\n去爬山吧");
  const typed = await pixels(page);
  // Every picture that is drawn from here on is looked at.
  const frame = await compositor(page);
  await frame.evaluate(() => {
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const small = new OffscreenCanvas(64, 36);
    const context = small.getContext("2d", { willReadFrequently: true });
    const seen = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = seen;
    const look = () => {
      if (!context) return;
      context.clearRect(0, 0, 64, 36);
      context.drawImage(canvas, 0, 0, 64, 36);
      seen.add(context.getImageData(0, 0, 64, 36).data.join(","));
      requestAnimationFrame(look);
    };
    look();
  });
  await page.keyboard.press("Escape");
  await expect.poll(() => textOf(page)).toBe("你好，今天\n去爬山吧");
  expect(await pixels(page)).toBe(typed);
  const seen = await frame.evaluate(() => (window as unknown as { seen: Set<string> }).seen.size);
  expect(seen).toBe(1);
});

test("a word that pops stands where the caret has it while people type", async ({ page }) => {
  await addText(
    page,
    { text: "山高水长", words: [{ text: "山高", time: "1" }] },
    { properties: { "text.size": 150, "text.place": "center", "text.speaking.pop": 0.5 } },
  );
  await goTo(page, "0:01/00");
  const popping = await pixels(page);
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Enter");
  await expect(field(page)).toBeFocused();
  await expect.poll(() => pixels(page)).not.toBe(popping);
  const typing = await pixels(page);
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await expect.poll(() => pixels(page)).toBe(popping);
  await goTo(page, "0:02/00");
  expect(await pixels(page)).toBe(typing);
});

for (const type of ["fade", "text.typewriter"]) {
  test(`a text that comes with ${type} shows all of it while people type`, async ({ page }) => {
    await addText(page, { text: "淡入" }, { enter: { type, duration: "1" } });
    // Nothing of it is there yet at its first frame.
    await goTo(page, "0:00/00");
    await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Enter");
    await expect(field(page)).toBeFocused();
    const typing = await pixels(page);
    await page.keyboard.press("Escape");
    await expect(field(page)).toHaveCount(0);
    await goTo(page, "0:02/00");
    expect(await pixels(page)).toBe(typing);
  });
}

test("words stand out and get a color with what is typed, in one step", async ({ page }) => {
  await addText(page, { text: "今天 hello 爬山" });
  await open(page, 0.5);
  const { x, y } = await pointIn(page, 0.5);
  await page.mouse.dblclick(x, y);
  await expect(page.locator("[data-chosen]")).toHaveCount(1);
  const bar = page.getByRole("toolbar", { name: "选中的字" });
  await bar.getByRole("button", { name: "突出" }).click();
  await expect(bar.getByRole("button", { name: "突出" })).toHaveAttribute("aria-pressed", "true");
  await expect(field(page)).toBeFocused();
  // Longer than it takes to settle after it opened, see `TextTypingLayer`.
  await page.waitForTimeout(500);
  await bar.getByRole("button", { name: "颜色" }).click();
  const colors = page.getByRole("dialog", { name: "颜色" });
  await colors.getByRole("textbox").first().fill("#ff5a36");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(colors).toHaveCount(0);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type("！");
  await page.keyboard.press("Escape");
  await expect.poll(() => textOf(page)).toBe("今天 hello 爬山！");
  const { source, properties } = (await clips(page))["t"] as Clip;
  expect(source.emphasis).toEqual(["hello"]);
  expect(properties?.["text.emphasis.color"]).toBe("#ff5a36");
  await undo(page);
  await expect.poll(() => textOf(page)).toBe("今天 hello 爬山");
  const before = (await clips(page))["t"] as Clip;
  expect(before.source.emphasis).toBeUndefined();
  expect(before.properties?.["text.emphasis.color"]).toBeUndefined();
});

test("somebody else changes the same words: people choose, and nothing is lost", async ({
  page,
}) => {
  await addText(page, { text: "原来的话" });
  await open(page);
  await page.keyboard.type("，我加的");
  const source = { kind: "text", text: "AI 写的话" };
  await run(page, "clip.update", { clip: "t", changes: { source } }, "ai:e2e");
  await expect(field(page)).toHaveValue("原来的话，我加的");
  await page.keyboard.press("Escape");
  const clash = page.getByRole("alert").filter({ hasText: "AI 写的话" });
  await expect(clash).toBeVisible();
  await expect(field(page)).toBeFocused();
  expect(await textOf(page)).toBe("AI 写的话");
  await clash.getByRole("button", { name: "用我的" }).click();
  await expect.poll(() => textOf(page)).toBe("原来的话，我加的");
  // One that goes away comes back with what was typed.
  await open(page);
  await page.keyboard.type("！");
  await run(page, "clip.remove", { clips: ["t"] }, "ai:e2e");
  await expect(field(page)).toHaveCount(0);
  await page.getByRole("button", { name: "找回" }).click();
  await expect
    .poll(async () => Object.values(await clips(page)).map(({ source: { text } }) => text))
    .toEqual(["原来的话，我加的！"]);
});

test("going on elsewhere with the question open: every key counts there, and theirs is one click away", async ({
  page,
}) => {
  await addText(page, { text: "原来的话", second: "One" });
  await open(page);
  await page.keyboard.type("，我加的");
  const source = { kind: "text", text: "AI 写的话", second: "One" };
  await run(page, "clip.update", { clip: "t", changes: { source } }, "ai:e2e");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alert").filter({ hasText: "AI 写的话" })).toBeVisible();
  // Nothing chosen: they go on in the properties instead.
  const words = content(page, "properties").getByRole("textbox", {
    name: "第二种文字",
    exact: true,
  });
  await words.click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Second line");
  await expect(words).toHaveValue("Second line");
  await expect(field(page)).toHaveCount(0);
  await words.press("Control+Enter");
  await expect.poll(async () => (await clips(page))["t"]?.source.second).toBe("Second line");
  expect(await textOf(page)).toBe("AI 写的话");
  const note = page.getByRole("status").filter({ hasText: "原来的话，我加的" });
  await expect(note).toBeVisible();
  // What was typed is still to be had after a reload.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(note).toBeVisible({ timeout: 20_000 });
  await note.getByRole("button", { name: "用我的" }).click();
  await expect.poll(() => textOf(page)).toBe("原来的话，我加的");
  expect((await clips(page))["t"]?.source.second).toBe("Second line");
  await expect(note).toHaveCount(0);
});

test("a reload in the middle of a word keeps what was typed", async ({ page }) => {
  await addText(page, { text: "一" });
  await open(page);
  await page.keyboard.type("二三");
  // Long enough for the clip itself to be saved.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(content(page, "timeline")).toBeVisible();
  await expect.poll(() => textOf(page), { timeout: 20_000 }).toBe("一二三");
});

test("a caption added with the key lights up like the rest of its track", async ({ page }) => {
  const words = [{ text: "一", time: "0" }];
  await addText(page, { text: "一", words }, { track: "said", kind: "caption", duration: "1" });
  await goTo(page, "0:02/00");
  await content(page, "properties").click();
  await page.keyboard.press("Shift+T");
  await expect(field(page)).toHaveValue("字幕");
  await page.keyboard.type("字幕组来了");
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveCount(0);
  const added = async () =>
    Object.values(await clips(page)).find(({ source: { text } }) => text === "字幕组来了");
  await expect.poll(added).toMatchObject({ track: "said" });
  const { source, duration } = (await added()) as Clip;
  expect(source.words?.map(({ text }) => text)).toEqual([..."字幕组来了"]);
  source.words?.forEach(({ time }, index) =>
    expect(Number(time)).toBeCloseTo((Number(duration) * index) / 5, 2),
  );
});

test("T and Shift+T add a text and type into it, from anywhere", async ({ page }) => {
  await goTo(page, "0:01/00");
  await content(page, "properties").click();
  await page.keyboard.press("t");
  await expect(field(page)).toHaveValue("文字");
  await page.keyboard.type("第一句");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await page.keyboard.press("Shift+T");
  await expect(field(page)).toHaveValue("字幕");
  // Enter is the end of a caption, and Shift+Enter a new line in it.
  await page.keyboard.type("上");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("下");
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveCount(0);
  await expect
    .poll(async () => Object.values(await clips(page)).map(({ source: { text } }) => text))
    .toEqual(expect.arrayContaining(["第一句", "上\n下"]));
  // One with nothing in it does not stay.
  const menu = await openTimelineMenu(page, "添加");
  await menu.getByRole("menuitem", { name: /^添加标题/ }).click();
  await expect(field(page)).toHaveValue("文字");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  await expect.poll(async () => Object.keys(await clips(page)).length).toBe(2);
});

test("the keyboard alone reaches what is over the chosen words, and comes back", async ({
  page,
}) => {
  await addText(page, { text: "你好世界" });
  await goTo(page, "0:01/00");
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  const bar = page.getByRole("toolbar", { name: "选中的字" });
  const standOut = bar.getByRole("button", { name: "突出" });
  await expect(standOut).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(standOut).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(standOut).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Control+Enter");
  await expect
    .poll(async () => (await clips(page))["t"]?.source)
    .toMatchObject({ text: "你好世界", emphasis: ["世界"] });
});

test("a double click on an empty place of a caption track types a new one there", async ({
  page,
}) => {
  await addText(page, { text: "第一句" }, { track: "said", kind: "caption", duration: "2" });
  await goTo(page, "0:01/00");
  const timeline = content(page, "timeline");
  const row = await timeline.getByRole("option").first().boundingBox();
  if (!row) throw new Error("no caption");
  const at = { x: row.x + row.width * 2, y: row.y + row.height / 2 };
  await page.mouse.dblclick(at.x, at.y);
  await expect(field(page)).toHaveValue("字幕");
  await page.keyboard.type("第二句");
  await page.keyboard.press("Enter");
  const said = async () => Object.values(await clips(page)).map(({ source }) => source.text);
  await expect.poll(said).toEqual(expect.arrayContaining(["第一句", "第二句"]));
  // On a caption it is that one, in the list of captions.
  await page.mouse.dblclick(row.x + row.width / 2, at.y);
  await expect(content(page, "captions").locator("textarea:focus")).toHaveValue("第一句");
  await page.keyboard.press("End");
  await page.keyboard.type("！");
  // Playing keeps what is typed.
  await content(page, "preview").getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(said).toEqual(expect.arrayContaining(["第一句！", "第二句"]));
});

test("a text on a locked track is not typed into", async ({ page }) => {
  await addText(page, { text: "锁住" });
  await run(page, "track.update", { track: "words", changes: { locked: true } });
  await goTo(page, "0:01/00");
  const area = await picture(page).boundingBox();
  if (!area) throw new Error("no picture");
  await page.mouse.dblclick(area.x + area.width / 2, area.y + area.height / 2);
  await page.keyboard.press("Enter");
  await expect(field(page)).toHaveCount(0);
  await expect(content(page, "preview").getByRole("listitem", { name: /^缩放|^拉伸/ })).toHaveCount(
    0,
  );
});

test("the handles at its sides give it a width, one step to undo", async ({ page }) => {
  await addText(page, { text: "一二三四五六" });
  await open(page);
  await page.keyboard.press("Escape");
  const handle = (name: string): Locator =>
    content(page, "preview").getByRole("listitem", { name, exact: true });
  await expect(handle("缩放（上）")).toHaveCount(0);
  const before = await box(page).boundingBox();
  const at = await handle("改宽度（右）").boundingBox();
  if (!before || !at) throw new Error("no handle");
  const from = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - before.width * 0.3, from.y, { steps: 6 });
  // Lines break as it goes, before it lets go.
  await expect
    .poll(async () => (await box(page).boundingBox())?.height ?? 0)
    .toBeGreaterThan(before.height * 1.5);
  await page.mouse.up();
  const after = await box(page).boundingBox();
  expect(after?.x).toBeCloseTo(before.x, 0);
  const width = async () => (await clips(page))["t"]?.properties?.["transform.width"];
  expect(await width()).toBeGreaterThan(0);
  await undo(page);
  await expect.poll(width).toBeUndefined();
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(width).toBeGreaterThan(0);
  const again = await handle("改宽度（右）").boundingBox();
  if (!again) throw new Error("no handle");
  await page.mouse.dblclick(again.x + again.width / 2, again.y + again.height / 2);
  await expect.poll(width).toBeUndefined();
});
