import type { Locator, Page } from "@playwright/test";
import { goTo } from "./scene-support.ts";
import { content, devPageOnly, expect, resourcesIn, setLength, showTab, test } from "./support.ts";

/** Titles and captions by hand: from the tiles of the text tab, and what the properties have of them. */

devPageOnly("window.aqExecute");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

interface Text {
  readonly id: string;
  readonly track: string;
  readonly start: string;
  readonly source: { readonly kind: string; readonly text: string };
  readonly enter?: { readonly type: string };
  readonly properties?: Readonly<Record<string, unknown>>;
}

interface Main {
  readonly clips: Readonly<Record<string, Text>>;
  readonly tracks: Readonly<
    Record<
      string,
      {
        readonly id: string;
        readonly kind: string;
        readonly properties?: object;
        readonly enter?: object;
      }
    >
  >;
}

const main = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { aqState(): { timelines: Record<string, unknown> } }).aqState()
        .timelines["main"],
  ) as Promise<Main>;
const texts = async (page: Page) =>
  Object.values((await main(page)).clips).filter(({ source }) => source.kind === "text");
const textOf = async (page: Page, text: string) =>
  (await texts(page)).find(({ source }) => source.text === text);

const run = (page: Page, type: string, params: object) =>
  page.evaluate(
    (call) => {
      const { aqExecute } = window as unknown as {
        aqExecute(call: unknown): { readonly ok: boolean; readonly error?: unknown };
      };
      const result = aqExecute(call);
      if (!result.ok) throw new Error(JSON.stringify(result.error));
    },
    { type, params },
  );

const pictures = async (page: Page) =>
  Object.values((await main(page)).tracks).find(({ kind }) => kind === "video")?.id;

const panel = (page: Page) => content(page, "text");
const properties = (page: Page) => content(page, "properties");
const tile = (page: Page, name: string) => panel(page).getByRole("button", { name, exact: true });
/** The field nobody sees, for typing right on the picture. */
const typing = (page: Page) => page.getByRole("textbox", { name: "正在打的文字" });
const words = (page: Page) => properties(page).getByRole("textbox", { name: "文字", exact: true });
const undo = (page: Page) => page.keyboard.press("Control+z");

async function clickClip(page: Page, name: string, ...keys: readonly "Control"[]): Promise<void> {
  const box = await content(page, "timeline").getByRole("option", { name }).first().boundingBox();
  if (!box) throw new Error(`no ${name}`);
  for (const key of keys) await page.keyboard.down(key);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.6);
  for (const key of keys) await page.keyboard.up(key);
}

async function captions(page: Page): Promise<void> {
  await run(page, "track.add", { timeline: "main", id: "cap", kind: "caption" });
  for (const [index, text] of ["第一条", "第二条", "第三条"].entries()) {
    const at = { start: `${index * 2}`, duration: "2" };
    const source = { kind: "text", text };
    await run(page, "clip.add", { timeline: "main", track: "cap", id: `k${index}`, ...at, source });
  }
}

test("a click on a style adds a text to type in, and one more click gives it another look", async ({
  page,
}) => {
  await run(page, "clip.add", {
    timeline: "main",
    track: await pictures(page),
    id: "red",
    start: "0",
    duration: "10",
    source: { kind: "color", color: "#aa3333" },
  });
  await showTab(page, "text");
  await goTo(page, "0:01/00");
  await tile(page, "综艺字").click();
  // What it says is chosen: people type over it right away.
  await expect(typing(page)).toBeFocused();
  await page.keyboard.type("大家好");
  await expect.poll(async () => (await texts(page)).length).toBe(1);
  await tile(page, "霓虹").click();
  await expect
    .poll(async () => (await textOf(page, "大家好"))?.properties?.["text.font"])
    .toBe("站酷庆科黄油体");
  await expect(tile(page, "霓虹")).toHaveAttribute("aria-pressed", "true");
  expect(await textOf(page, "大家好")).toMatchObject({ start: "1", source: { text: "大家好" } });

  // Each of them is one step: the look, the words, the text with its track and its font.
  await properties(page).click({ position: { x: 4, y: 4 } });
  await undo(page);
  await expect
    .poll(async () => (await textOf(page, "大家好"))?.properties?.["text.font"])
    .toBe("站酷快乐体");
  await undo(page);
  await expect.poll(async () => (await textOf(page, "综艺")) !== undefined).toBe(true);
  await undo(page);
  await expect.poll(async () => (await texts(page)).length).toBe(0);
});

test.describe.configure({ timeout: 45_000 });

test("the keyboard alone finds a style, adds it and says something", async ({ page }) => {
  await showTab(page, "text");
  await tile(page, "标题").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tile(page, "副标题")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(typing(page)).toBeFocused();
  await page.keyboard.type("只用键盘");
  await page.keyboard.press("Control+Enter");
  await expect.poll(async () => (await textOf(page, "只用键盘")) !== undefined).toBe(true);
});

test("a tile goes where people drag it: onto the timeline, or to a spot of the picture", async ({
  page,
}) => {
  await setLength(page);
  await showTab(page, "text");
  const area = content(page, "timeline").getByRole("group", { name: "时间轴" });
  await tile(page, "标题").dragTo(area, { targetPosition: { x: 500, y: 60 } });
  await expect.poll(async () => (await texts(page)).length).toBe(1);
  expect((await textOf(page, "标题"))?.start).not.toBe("0");

  const preview = content(page, "preview");
  const picture = await preview.locator("iframe").first().boundingBox();
  const around = await preview.boundingBox();
  if (!picture || !around) throw new Error("no picture");
  const x = picture.x - around.x + picture.width * 0.25;
  const y = picture.y - around.y + picture.height * 0.25;
  await tile(page, "注释").dragTo(preview, { targetPosition: { x, y } });
  await expect.poll(async () => (await textOf(page, "注释")) !== undefined).toBe(true);
  const dropped = (await textOf(page, "注释"))?.properties ?? {};
  expect(Number(dropped["transform.x"])).toBeLessThan(-200);
  expect(Number(dropped["transform.y"])).toBeLessThan(-100);
});

test("several texts get a look and a place at once, upright and across", async ({ page }) => {
  await showTab(page, "text");
  await tile(page, "标题").click();
  await goTo(page, "0:06/00");
  await panel(page).getByRole("button", { name: "添加文字" }).click();
  await expect.poll(async () => (await texts(page)).length).toBe(2);
  await clickClip(page, "标题");
  const all = await texts(page);
  const other = all.find(({ source }) => source.text !== "标题")?.source.text ?? "";
  await clickClip(page, other, "Control");
  await tile(page, "鎏金").click();
  await expect(tile(page, "鎏金")).toHaveAttribute("aria-pressed", "true");
  const place = properties(page).getByRole("radiogroup", { name: "位置" });
  await place.getByRole("radio", { name: "右下" }).click();
  await expect
    .poll(async () => (await texts(page)).map((one) => one.properties?.["text.place"]))
    .toEqual(["bottom-right", "bottom-right"]);
  // The arrows go on from there.
  await page.keyboard.press("ArrowUp");
  await expect
    .poll(async () => (await texts(page)).map((one) => one.properties?.["text.place"]))
    .toEqual(["right", "right"]);
  await undo(page);
  await expect
    .poll(async () => (await texts(page)).map((one) => one.properties?.["text.place"]))
    .toEqual(["bottom-right", "bottom-right"]);
});

test("captions change together, or only the one, and go back to what their track says", async ({
  page,
}) => {
  await captions(page);
  await showTab(page, "text");
  await clickClip(page, "第二条");
  const trackLook = async () => (await main(page)).tracks["cap"]?.properties;
  await tile(page, "黄字字幕").click();
  await expect.poll(trackLook).toMatchObject({ "text.color": "#ffe14d" });
  expect((await textOf(page, "第二条"))?.properties).toBeUndefined();

  const only = properties(page).getByRole("radio", { name: "这一条" });
  await only.click();
  await tile(page, "重点大字").click();
  await expect
    .poll(async () => (await textOf(page, "第二条"))?.properties?.["text.size"])
    .toBeGreaterThan(100);
  expect((await textOf(page, "第一条"))?.properties).toBeUndefined();
  // What it says itself is marked, and goes back to the track by itself.
  const reset = properties(page).getByRole("button", { name: /和整轨一样/ });
  await expect(reset.first()).toBeVisible();
  await properties(page).getByText("和整轨一样").click();
  await expect.poll(async () => (await textOf(page, "第二条"))?.properties ?? {}).toEqual({});
});

/** Captions with a moment for each word, and one without. */
async function toldCaptions(page: Page): Promise<void> {
  await run(page, "track.add", { timeline: "main", id: "cap", kind: "caption" });
  const said = [["今天", "去", "海边"], ["风", "有点", "大"], ["说完了"]];
  for (const [index, parts] of said.entries()) {
    const moments = parts.map((text, at) => ({ text, time: String(at * 0.5) }));
    await run(page, "clip.add", {
      timeline: "main",
      track: "cap",
      id: `k${index}`,
      start: String(index * 2),
      duration: "2",
      source: { kind: "text", text: parts.join(""), ...(parts.length > 1 && { words: moments }) },
    });
  }
}

/** What the track says of those words, which is nothing at first. */
const spokenOfTrack = async (page: Page) =>
  Object.fromEntries(
    Object.entries((await main(page)).tracks["cap"]?.properties ?? {}).filter(([path]) =>
      /^text\.sp(oken|eaking)\./.test(path),
    ),
  );

/** The group of the words with moments, and a row of it. */
const spoken = (page: Page) => properties(page).getByRole("region", { name: "说到的词" });
const spokenRow = (page: Page, name: string) =>
  spoken(page).getByRole("group", { name: `说到的词 ${name}`, exact: true });

test("the word being said gets its color and its pop in the properties, for the whole track", async ({
  page,
}) => {
  await toldCaptions(page);
  await clickClip(page, "今天去海边");
  // Right where the second word starts, which is where it is largest.
  await goTo(page, "0:00/15");
  const rows = spoken(page).getByRole("group");
  await expect(rows).toHaveCount(3);
  await rows.last().scrollIntoViewIfNeeded();
  const names = rows.locator("[title]:not([role]):not(button)");
  await expect(names).toHaveText(["正在说的", "说过的", "弹一下"]);
  const cut = await names.evaluateAll((all) =>
    all.filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth),
  );
  expect(cut).toEqual([]);
  // The name of the group once, though the rows have one as well.
  await expect(spoken(page).getByText("说到的词", { exact: true })).toHaveCount(1);

  const track = () => spokenOfTrack(page);
  // The picture alone: what is around it says which moment this is.
  const preview = content(page, "preview").locator("iframe");
  const plain = await preview.screenshot();
  const changed = (before: Buffer) =>
    expect.poll(async () => (await preview.screenshot()).equals(before)).toBe(false);

  // From no color at all, a place in the area is one that shows, already under the hand.
  const color = spokenRow(page, "正在说的");
  await expect(color.getByRole("textbox")).toHaveAttribute("placeholder", "无");
  await color.getByRole("button", { name: /^挑选颜色/ }).click();
  const picker = page.getByRole("dialog", { name: "说到的词 正在说的" });
  const area = await picker.getByRole("slider", { name: "饱和度和亮度" }).boundingBox();
  if (!area) throw new Error("no area");
  await page.mouse.move(area.x + area.width - 1, area.y + 1);
  await page.mouse.down();
  await changed(plain);
  expect(await track()).toEqual({});
  await page.mouse.up();
  await expect
    .poll(track)
    .toEqual({ "text.speaking.color": expect.stringMatching(/^#f[\da-f]0\d0\d$/) });
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);

  // The word went back long ago here, and it is up for as long as the slider is held.
  await goTo(page, "0:00/28");
  const lit = await preview.screenshot();
  const pop = spokenRow(page, "弹一下");
  const slider = await pop.getByRole("slider").boundingBox();
  if (!slider) throw new Error("no slider");
  const y = slider.y + slider.height / 2;
  await page.mouse.move(slider.x + 1, y);
  await page.mouse.down();
  await page.mouse.move(slider.x + slider.width / 2, y, { steps: 4 });
  await changed(lit);
  await expect(pop.getByRole("spinbutton")).toHaveValue("15%");
  const held = await preview.screenshot();
  await page.mouse.up();
  await expect.poll(track).toMatchObject({ "text.speaking.pop": 0.15 });
  await expect.poll(async () => (await preview.screenshot()).equals(lit)).toBe(true);
  await goTo(page, "0:00/15");
  await expect.poll(async () => (await preview.screenshot()).equals(held)).toBe(true);
  // No caption has a say of its own by that.
  expect((await textOf(page, "今天去海边"))?.properties).toBeUndefined();

  await pop.getByRole("button", { name: "恢复默认" }).click();
  await color.getByRole("button", { name: "恢复默认" }).click();
  // A hue is one to see right away too, and not the black that no color is written as.
  await color.getByRole("button", { name: /^挑选颜色/ }).click();
  await picker.getByRole("slider", { name: "色相" }).press("ArrowRight");
  await expect.poll(track).toEqual({ "text.speaking.color": "#ff0f00" });
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await color.getByRole("button", { name: "恢复默认" }).click();
  await expect.poll(track).toEqual({});
  await expect.poll(async () => (await preview.screenshot()).equals(plain)).toBe(true);
});

test("a slider is no longer held once its row goes or something else takes the pointer", async ({
  page,
}) => {
  await toldCaptions(page);
  await goTo(page, "0:00/28");
  const preview = content(page, "preview").locator("iframe");
  let plain = await preview.screenshot();
  // The font can still be on its way.
  await expect
    .poll(async () => {
      const before = plain;
      plain = await preview.screenshot();
      return plain.equals(before);
    })
    .toBe(true);
  const isPlain = async () => (await preview.screenshot()).equals(plain);

  await clickClip(page, "今天去海边");
  await properties(page).getByRole("radio", { name: "这一条" }).click();
  const pop = spokenRow(page, "弹一下");
  await spoken(page).scrollIntoViewIfNeeded();
  await pop.scrollIntoViewIfNeeded();
  const slider = pop.getByRole("slider");
  const percent = pop.getByRole("spinbutton");
  const hold = async () => {
    const box = await slider.boundingBox();
    if (!box) throw new Error("no slider");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 1, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, y, { steps: 4 });
    await expect(percent).toHaveValue("15%");
    await expect.poll(isPlain).toBe(false);
  };
  await hold();
  await slider.evaluate((element) => {
    const release = (event: Event) =>
      element.releasePointerCapture((event as PointerEvent).pointerId);
    element.addEventListener("pointermove", release, { once: true });
  });
  await page.mouse.move(0, 0, { steps: 3 });
  await expect(percent).toHaveValue("0%");
  await page.mouse.up();
  expect((await textOf(page, "今天去海边"))?.properties).toBeUndefined();

  await hold();
  await run(page, "clip.remove", { timeline: "main", clips: ["k0"] });
  await expect(spoken(page)).toHaveCount(0);
  await page.mouse.up();
  await undo(page);
  await expect.poll(async () => await textOf(page, "今天去海边")).toBeDefined();
  await expect.poll(isPlain).toBe(true);
});

test.describe("in a small window", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test("the names of what one caption has of its own are all there", async ({ page }) => {
    await toldCaptions(page);
    await clickClip(page, "今天去海边");
    await properties(page).getByRole("radio", { name: "这一条" }).click();
    const edits = Object.entries({
      "text.stroke.color": "#000000",
      "text.stroke.width": 4,
      "text.speaking.color": "#ffe45c",
      "transform.x": -540.25,
      "transform.y": -540.25,
    }).map(([path, value]) => ({ owner: { clip: "k0" }, path, op: "set", value }));
    await run(page, "property.edit", { timeline: "main", edits });
    // As it is in this window, and narrower. The digits of a color no longer fit in the last of them.
    for (const [width, fits] of [
      ["", "input, [title]"],
      ["260px", "input, [title]"],
      ["240px", "[title]"],
    ] as const) {
      await properties(page).evaluate((root, wide) => {
        (root as HTMLElement).style.width = wide;
      }, width);
      for (const [region, count] of [
        ["描边", 2],
        ["说到的词", 3],
        ["变换", 5],
      ] as const) {
        const all = properties(page).getByRole("region", { name: region, exact: true });
        await all.scrollIntoViewIfNeeded();
        const names = all.getByRole("group").locator("[title]:not([role]):not(button)");
        await expect.poll(() => names.count()).toBeGreaterThanOrEqual(count);
        const cut = await all
          .locator(`[role=group] :is(${fits}):not(button)`)
          .evaluateAll((each) =>
            each
              .filter(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)
              .map((one) => one.getAttribute("title") ?? one.getAttribute("aria-label")),
          );
        expect([width, cut]).toEqual([width, []]);
        // Nor does the end of a name touch what comes after it.
        const gaps = await names.evaluateAll((each) =>
          each.map((name) => {
            const text = document.createRange();
            text.selectNodeContents(name);
            const next = name.nextElementSibling as Element;
            return next.getBoundingClientRect().left - text.getBoundingClientRect().right;
          }),
        );
        expect(Math.min(...gaps), width).toBeGreaterThanOrEqual(2.9);
      }
    }
  });
});

test("some captions get colors by keys and a pop of their own, and only those with moments", async ({
  page,
}) => {
  await toldCaptions(page);
  await clickClip(page, "今天去海边");
  await properties(page).getByRole("radio", { name: "这一条" }).click();
  await clickClip(page, "风有点大", "Control");
  const own = async (id: string) => (await main(page)).clips[id]?.properties ?? {};

  const said = spokenRow(page, "说过的").getByRole("textbox");
  await said.fill("#22c55e");
  await said.press("Enter");
  const pop = spokenRow(page, "弹一下");
  await pop.getByRole("spinbutton").click();
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  const both = { "text.spoken.color": "#22c55e", "text.speaking.pop": 0.12 };
  await expect.poll(async () => [await own("k0"), await own("k1")]).toEqual([both, both]);
  expect(await spokenOfTrack(page)).toEqual({});

  // The colors move, and how far a word pops does not.
  await clickClip(page, "今天去海边");
  const key = (name: string) => spokenRow(page, name).getByRole("button", { name: "添加关键帧" });
  await expect(key("弹一下")).toHaveCount(0);
  await expect(key("说过的")).toBeVisible();
  await key("正在说的").click();
  await expect.poll(async () => (await own("k0"))["text.speaking.color"]).toHaveProperty("keys");

  // On a locked track it all still shows, and none of it can change.
  const locked = (on: boolean) =>
    run(page, "track.update", { timeline: "main", track: "cap", changes: { locked: on } });
  await locked(true);
  await expect(said).toHaveJSProperty("readOnly", true);
  await expect(said).toHaveValue("#22c55e");
  await expect(pop.getByRole("slider")).toHaveAttribute("aria-readonly", "true");
  await expect(
    spoken(page)
      .getByRole("button", { name: /^挑选颜色/ })
      .first(),
  ).toBeDisabled();
  await locked(false);

  await clickClip(page, "说完了");
  await expect(words(page)).toHaveValue("说完了");
  await expect(spoken(page)).toHaveCount(0);
});

test("a way to come in is one click, for one text and for all captions", async ({ page }) => {
  await captions(page);
  await showTab(page, "text");
  await clickClip(page, "第一条");
  const motion = (name: string) =>
    properties(page).getByRole("group", { name: "入场" }).getByRole("button", { name });
  await motion("逐字淡入").click();
  await expect
    .poll(async () => (await main(page)).tracks["cap"]?.enter)
    .toMatchObject({ type: "text-fade" });
  await properties(page).getByRole("radio", { name: "这一条" }).click();
  await motion("无").click();
  await expect
    .poll(async () => (await textOf(page, "第一条"))?.properties)
    .toEqual({ "text.enter": "none" });
});

test("what people type stays when somebody changes the same words", async ({ page }) => {
  await captions(page);
  await clickClip(page, "第二条");
  const field: Locator = words(page);
  await field.click();
  await field.press("End");
  await page.keyboard.type("，说完了");
  const source = { kind: "text", text: "这是第二条" };
  await run(page, "clip.update", { timeline: "main", clip: "k1", changes: { source } });
  await field.press("Control+Enter");
  // Both changed the same line, so people say which it is, and nothing is lost before that.
  const clash = properties(page).getByRole("alert");
  await expect(clash).toContainText("这是第二条");
  expect((await main(page)).clips["k1"]?.source.text).toBe("这是第二条");
  await clash.getByRole("button", { name: "用我的" }).click();
  await expect.poll(async () => (await main(page)).clips["k1"]?.source.text).toBe("第二条，说完了");
});

test("words typed beside the picture show there as they come, and are one step", async ({
  page,
}) => {
  await showTab(page, "text");
  await panel(page).getByRole("button", { name: "添加文字" }).click();
  await expect(typing(page)).toBeFocused();
  await page.keyboard.press("Escape");
  const field = words(page);
  await field.click();
  await field.press("Control+a");
  const preview = content(page, "preview");
  const before = await preview.screenshot();
  await page.keyboard.type("旁边打的");
  await expect(field).toHaveValue("旁边打的");
  await expect.poll(async () => (await preview.screenshot()).equals(before)).toBe(false);
  // The project has it once people are done, and until then undo is about the words typed.
  expect((await texts(page))[0]?.source.text).toBe("文字");
  await undo(page);
  await expect(field).not.toHaveValue("旁边打的");
  await page.keyboard.press("Control+Shift+z");
  await expect(field).toHaveValue("旁边打的");
  await field.press("Escape");
  await expect.poll(async () => (await texts(page))[0]?.source.text).toBe("旁边打的");
  await undo(page);
  await expect.poll(async () => (await texts(page))[0]?.source.text).toBe("文字");
});

test("the properties go back to a text that was selected all along, once people click it", async ({
  page,
}) => {
  await captions(page);
  await clickClip(page, "第二条");
  await expect(words(page)).toHaveValue("第二条");
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入", exact: true }).click();
  await (await chooser).setFiles({ name: "封面.png", mimeType: "image/png", buffer: PNG });
  // To look at it: a plain click puts it on the timeline.
  const picture = resourcesIn(page, "assets").filter({ hasText: "封面.png" });
  await picture.click({ modifiers: ["Control"] });
  await expect(words(page)).toHaveCount(0);
  await clickClip(page, "第二条");
  await expect(words(page)).toHaveValue("第二条");
});

test("texts on a locked track stay as they are", async ({ page }) => {
  await captions(page);
  await run(page, "track.update", { timeline: "main", track: "cap", changes: { locked: true } });
  await clickClip(page, "第二条");
  await expect(words(page)).toHaveJSProperty("readOnly", true);
  await showTab(page, "text");
  const before = JSON.stringify((await main(page)).tracks["cap"]);
  await tile(page, "描边字幕").click();
  // People hear why nothing came, and can have it there after all.
  const note = page.getByRole("status").filter({ hasText: "字幕轨道锁着" });
  await expect(note).toBeVisible();
  expect(JSON.stringify((await main(page)).tracks["cap"])).toBe(before);
  await note.getByRole("button", { name: "解锁" }).click();
  await expect
    .poll(async () => (await main(page)).tracks["cap"])
    .toMatchObject({ properties: { "text.stroke.color": "#000000" } });
  await expect.poll(async () => JSON.stringify((await main(page)).tracks)).not.toBe(before);
});

test("captions start from here too: one to write, or a script", async ({ page }) => {
  await showTab(page, "text");
  const group = panel(page).getByRole("region", { name: "字幕" });
  await group.getByRole("button", { name: "写一条" }).click();
  await expect(content(page, "captions").getByRole("textbox").first()).toBeFocused();
  await page.keyboard.type("第一句");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await textOf(page, "第一句")) !== undefined).toBe(true);
  await group.getByRole("button", { name: "粘贴文稿" }).click();
  const dialog = page.getByRole("dialog", { name: "文稿变成字幕" });
  await dialog.getByRole("textbox", { name: "文稿" }).fill("今天说第二句。然后是第三句。");
  await dialog.getByRole("button", { name: "变成字幕" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(async () => (await texts(page)).length).toBeGreaterThan(2);
});
