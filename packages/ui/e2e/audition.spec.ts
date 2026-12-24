import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { reopenForScenes } from "./scene-support.ts";
import { content, expect, needsDevPage, newAsset, resourcesIn, showTab, test } from "./support.ts";

/** Seeing and hearing what a project has before it is used, and bringing files in. */

const assets = (page: Page) => content(page, "assets");
const items = (page: Page) => resourcesIn(page, "assets");
const item = (page: Page, name: string) => items(page).filter({ hasText: name }).first();
const clips = (page: Page) => content(page, "timeline").getByRole("option");
const properties = (page: Page) => content(page, "properties");
const details = (page: Page) => properties(page).getByRole("region", { name: "素材的详细信息" });
const playhead = (page: Page) =>
  page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });

/** Screenshots to look at, in the output of each test. */
const shot = (name: string) => ({ path: test.info().outputPath(name) });

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function wav(seconds: number, level = 60): Buffer {
  const rate = 8000;
  const samples = rate * seconds;
  const data = Buffer.alloc(44 + samples);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate, 28);
  data.writeUInt16LE(1, 32);
  data.writeUInt16LE(8, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples, 40);
  for (let index = 0; index < samples; index += 1)
    data[44 + index] = 128 + (index % 16 < 8 ? level : -level);
  return data;
}

const sound = (name: string, seconds: number, level?: number) => ({
  name,
  mimeType: "audio/wav",
  buffer: wav(seconds, level),
});
const fixture = (name: string, file: string, mimeType: string) => ({
  name,
  mimeType,
  buffer: readFileSync(new URL(`./fixtures/${file}`, import.meta.url)),
});
const video = fixture("红蓝.webm", "red-blue.webm", "video/webm");

type ChosenFile = ReturnType<typeof sound>;

async function bringIn(page: Page, ...files: ChosenFile[]) {
  const chooser = page.waitForEvent("filechooser");
  await assets(page).getByRole("button", { name: "导入", exact: true }).click();
  await (await chooser).setFiles(files);
}

/** What a card has over its picture while the pointer is there. */
const play = (page: Page, name: string) => item(page, name).getByRole("button", { name: "播放" });
const pause = (page: Page, name: string) => item(page, name).getByRole("button", { name: "暂停" });

test.beforeEach(async ({ page }) => {
  await showTab(page, "assets");
  await showTab(page, "timeline");
});

test("a sound plays on its card, one at a time, and stops when the pointer goes", async ({
  page,
}) => {
  await bringIn(page, sound("第一.wav", 20), sound("第二.wav", 21));
  await expect(items(page)).toHaveCount(2);
  const at = await playhead(page).textContent();
  await item(page, "第一.wav").hover();
  await play(page, "第一.wav").click();
  await expect(pause(page, "第一.wav")).toBeVisible();
  await assets(page).screenshot(shot("audition-card.png"));
  // It did not go onto the timeline, and the playhead of that stands still.
  await expect(clips(page)).toHaveCount(0);
  expect(await playhead(page).textContent()).toBe(at);

  await item(page, "第二.wav").hover();
  await play(page, "第二.wav").click();
  await expect(pause(page, "第二.wav")).toBeVisible();
  await expect(assets(page).getByRole("button", { name: "暂停" })).toHaveCount(1);

  // Gone from the card, it is quiet, and starts from the beginning the next time.
  await page.mouse.move(700, 200);
  await expect(assets(page).getByRole("button", { name: "暂停" })).toHaveCount(0);
});

test("the space bar plays what has the keyboard, and again stops it", async ({ page }) => {
  await bringIn(page, sound("第一.wav", 20), sound("第二.wav", 21));
  await expect(items(page)).toHaveCount(2);
  await item(page, "第一.wav").click({ modifiers: ["ControlOrMeta"] });
  await page.mouse.move(700, 200);
  await page.keyboard.press("Space");
  await expect(pause(page, "第一.wav")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(pause(page, "第一.wav")).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(pause(page, "第一.wav")).toBeVisible();
  // The keyboard going to another tab stops it too.
  await content(page, "timeline").getByRole("group", { name: "时间轴" }).focus();
  await expect(pause(page, "第一.wav")).toHaveCount(0);
  await expect(clips(page)).toHaveCount(0);
});

test("playing the timeline stops it, and the other way round", async ({ page }) => {
  await bringIn(page, sound("第一.wav", 20));
  await item(page, "第一.wav").click();
  await expect(clips(page)).toHaveCount(1);
  const transport = content(page, "preview");
  await transport.getByRole("button", { name: "播放", exact: true }).first().click();
  const running = transport.getByRole("button", { name: "暂停", exact: true }).first();
  await expect(running).toBeVisible();
  await item(page, "第一.wav").hover();
  await play(page, "第一.wav").click();
  await expect(running).toHaveCount(0);
  await expect(pause(page, "第一.wav")).toBeVisible();
});

/** Starts the timeline, and gives the button that stops it, which is there while it plays. */
async function playTimeline(page: Page) {
  const transport = content(page, "preview");
  await transport.getByRole("button", { name: "播放", exact: true }).first().click();
  const running = transport.getByRole("button", { name: "暂停", exact: true }).first();
  await expect(running).toBeVisible();
  return running;
}

test("the timeline goes on while a scene moves under the pointer, and while the space bar has nothing to play", async ({
  page,
}) => {
  await bringIn(page, sound("长.wav", 60), {
    name: "图.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(items(page)).toHaveCount(2);
  await item(page, "长.wav").click();
  await newAsset(page, "场景");
  await expect(item(page, "场景 1")).toBeVisible();
  const running = await playTimeline(page);
  await item(page, "场景 1").hover();
  await expect(
    item(page, "场景 1").locator('iframe[data-compositor="audition"][data-shown]'),
  ).toBeVisible();
  await expect(running).toBeVisible();
  const placed = await clips(page).count();
  await item(page, "图.png").focus();
  await page.keyboard.press("Space");
  await page.waitForTimeout(300);
  await expect(running).toBeVisible();
  await expect(clips(page)).toHaveCount(placed);
});

test("what the space bar plays stops once its card is not where people are, or is gone", async ({
  page,
}) => {
  await bringIn(page, sound("第一.wav", 40), sound("第二.wav", 41));
  await expect(items(page)).toHaveCount(2);
  const playing = assets(page).getByRole("button", { name: "暂停" });
  const search = assets(page).getByRole("searchbox", { name: "搜索素材" });
  // What came in last is first in the list.
  const listen = async () => {
    await item(page, "第二.wav").focus();
    await page.keyboard.press("Space");
    await expect(playing).toHaveCount(1);
  };
  await page.mouse.move(700, 200);

  // On to the next card, and back: it does not go on in between.
  await listen();
  await page.keyboard.press("ArrowRight");
  await expect(item(page, "第一.wav")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(item(page, "第二.wav")).toBeFocused();
  await expect(playing).toHaveCount(0);

  await listen();
  await search.fill("第一");
  await expect(items(page)).toHaveCount(1);
  await search.fill("");
  await expect(items(page)).toHaveCount(2);
  await expect(playing).toHaveCount(0);

  await listen();
  await page.keyboard.press("Delete");
  await expect(items(page)).toHaveCount(1);
  await page.getByRole("button", { name: "撤销" }).first().click();
  await expect(items(page)).toHaveCount(2);
  await expect(playing).toHaveCount(0);

  // From the menu it plays too, though the keyboard comes back from there.
  await item(page, "第二.wav").focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: /^播放/ }).press("Enter");
  await expect(item(page, "第二.wav")).toBeFocused();
  await expect(playing).toHaveCount(1);
});

test("what the pointer plays stops when a search leaves its card out", async ({ page }) => {
  await bringIn(page, sound("第一.wav", 40), sound("第二.wav", 41));
  await expect(items(page)).toHaveCount(2);
  await assets(page).getByRole("searchbox", { name: "搜索素材" }).focus();
  await item(page, "第一.wav").hover();
  await play(page, "第一.wav").click();
  await expect(pause(page, "第一.wav")).toBeVisible();
  await page.keyboard.type("第二");
  await expect(items(page)).toHaveCount(1);
  for (let index = 0; index < 2; index += 1) await page.keyboard.press("Backspace");
  await expect(items(page)).toHaveCount(2);
  await expect(assets(page).getByRole("button", { name: "暂停" })).toHaveCount(0);
});

/** What the page of a scene that plays in the details says. */
async function wordsInDetails(page: Page): Promise<string> {
  const element = await details(page).locator("iframe").elementHandle();
  const frame = await element?.contentFrame();
  const words = (frame?.childFrames() ?? []).map((each) =>
    each.evaluate(() => document.body.textContent ?? "").catch(() => ""),
  );
  return (await Promise.all(words)).join(" ");
}

test("the details show a scene as it is once its code changed", async ({ page, devPage }) => {
  test.skip(!devPage, needsDevPage("window.aqState and window.aqExecute"));
  await reopenForScenes(page);
  await newAsset(page, "场景");
  await item(page, "场景 1").click({ modifiers: ["ControlOrMeta"] });
  await expect(details(page).locator("iframe[data-shown]")).toBeVisible();
  const write = (words: string) =>
    page.evaluate((text) => {
      const { aqState, aqExecute } = window as unknown as {
        aqState: () => { scenes: Record<string, { entry: string }> };
        aqExecute: (call: object) => unknown;
      };
      const [[id, { entry }]] = Object.entries(aqState().scenes) as [[string, { entry: string }]];
      const params = { path: `scenes/${id}/${entry}`, text: `<p>${text}</p>` };
      aqExecute({ type: "file.write", params });
    }, words);
  await write("改过一次");
  await expect.poll(() => wordsInDetails(page)).toContain("改过一次");
  // Not while people watch it: then once it stops.
  await details(page).getByRole("button", { name: "播放", exact: true }).click();
  await expect(details(page).getByRole("button", { name: "暂停" })).toBeVisible();
  await write("又改一次");
  await page.waitForTimeout(300);
  expect(await wordsInDetails(page)).toContain("改过一次");
  await details(page).getByRole("button", { name: "暂停" }).click();
  await expect.poll(() => wordsInDetails(page)).toContain("又改一次");
});

test("a list has room for the names, also in a narrow panel", async ({ page }) => {
  await bringIn(page, { ...video, name: "竖屏采访.webm" }, sound("片尾音乐.wav", 4));
  await expect(items(page)).toHaveCount(2);
  await assets(page).getByRole("button", { name: "显示方式" }).click();
  await page.getByRole("menuitemradio", { name: "列表" }).click();
  const readable = async () => {
    for (const name of ["竖屏采访.webm", "片尾音乐.wav"]) {
      const words = item(page, name).getByText(name, { exact: true });
      await expect(words).toBeVisible();
      expect(await words.evaluate((each) => each.scrollWidth - each.clientWidth)).toBe(0);
    }
    await expect(item(page, "竖屏采访.webm")).toContainText("×");
  };
  await readable();
  await assets(page).screenshot(shot("list.png"));
  const width = async () => (await assets(page).boundingBox())?.width ?? 0;
  const box = await assets(page).boundingBox();
  if (!box) throw new Error("no panel");
  const edge = box.x + box.width + 1;
  await page.mouse.move(edge, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(edge - (box.width - 220), box.y + 200, { steps: 8 });
  await page.mouse.up();
  await expect.poll(width).toBeLessThan(232);
  await readable();
  await assets(page).screenshot(shot("list-narrow.png"));
  await page.mouse.move(box.x + (await width()) + 1, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 480, box.y + 200, { steps: 8 });
  await page.mouse.up();
  await expect.poll(width).toBeGreaterThan(400);
  await readable();
  await assets(page).screenshot(shot("list-wide.png"));
});

test("a video plays right on its card, and a scene moves under the pointer", async ({ page }) => {
  await bringIn(page, video);
  const card = item(page, "红蓝.webm");
  await card.hover();
  await play(page, "红蓝.webm").click();
  await expect(card.locator('iframe[data-compositor="audition"][data-shown]')).toBeVisible();
  await expect(clips(page)).toHaveCount(0);

  await newAsset(page, "场景");
  await item(page, "场景 1").hover();
  await expect(
    item(page, "场景 1").locator('iframe[data-compositor="audition"][data-shown]'),
  ).toBeVisible();
  await page.mouse.move(700, 200);
  await expect(assets(page).locator("iframe")).toHaveCount(0);
});

test("marks in the details choose the part that goes on the timeline, also when dragged", async ({
  page,
}) => {
  await bringIn(page, sound("长的.wav", 10));
  await item(page, "长的.wav").click({ modifiers: ["ControlOrMeta"] });
  await expect(details(page)).toContainText("0:10");
  const bar = details(page).getByRole("slider", { name: "播放位置" });
  await bar.focus();
  for (let index = 0; index < 2; index += 1) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("i");
  for (let index = 0; index < 3; index += 1) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("o");
  await expect(details(page).getByTestId("source-range")).toBeVisible();
  await expect(item(page, "长的.wav").getByTestId("marked")).toBeVisible();
  await details(page).screenshot(shot("audition-marks.png"));

  // Placed from its details, from the list and by dragging: three seconds each time.
  await details(page).getByRole("button", { name: "放到播放头" }).click();
  await expect(clips(page)).toHaveCount(1);
  await expect(clips(page).first()).toHaveAttribute("aria-label", /0:00\/00 到 0:03\/00/);
  const area = content(page, "timeline").getByRole("group", { name: "时间轴" });
  const first = await clips(page).first().boundingBox();
  const box = await area.boundingBox();
  if (!first || !box) throw new Error("no clip");
  await item(page, "长的.wav").dragTo(area, {
    targetPosition: { x: first.x - box.x + first.width + 3, y: first.y - box.y + 5 },
  });
  await expect(clips(page)).toHaveCount(2);
  await expect(clips(page).nth(1)).toHaveAttribute("aria-label", /0:03\/00 到 0:06\/00/);

  // Taken away, all of it goes again.
  await item(page, "长的.wav").click({ modifiers: ["ControlOrMeta"] });
  await details(page).getByRole("button", { name: "用整段" }).click();
  await expect(item(page, "长的.wav").getByTestId("marked")).toHaveCount(0);
});

test("says in one sentence which files did not come in, and each one's reason", async ({
  page,
}) => {
  await bringIn(
    page,
    sound("好的.wav", 1),
    { name: "坏的.mp4", mimeType: "video/mp4", buffer: Buffer.from("no video here") },
    { name: "合同.docx", mimeType: "application/msword", buffer: Buffer.from("words") },
    { name: "封面.png", mimeType: "image/png", buffer: PNG },
    { name: "坏图.png", mimeType: "image/png", buffer: Buffer.from("no picture here") },
  );
  await expect(items(page)).toHaveCount(2);
  const notice = page.getByText("导入了 2 个文件，3 个没导入。");
  await expect(notice).toBeVisible();
  await expect(page.locator("[data-notifications] li")).toHaveCount(0);
  await page.getByRole("button", { name: "看是哪些" }).click();
  const lines = page.locator("[data-notifications] li");
  await expect(lines).toHaveCount(3);
  await expect(lines.filter({ hasText: "坏的.mp4" })).toContainText("打不开，文件可能是坏的");
  await expect(lines.filter({ hasText: "合同.docx" })).toContainText("不是视频、图片、声音或字体");
  await expect(lines.filter({ hasText: "坏图.png" })).toContainText("打不开，文件可能是坏的");
  await page.screenshot(shot("import-failed.png"));
  // It is said nowhere else, so it stays until people are done with it.
  await page.mouse.move(700, 200);
  await page.waitForTimeout(5000);
  await expect(lines).toHaveCount(3);
  // The one that also says that the files are only in the browser stays as it is.
  await notice.locator("xpath=..").getByRole("button", { name: "关闭" }).click();
  await expect(notice).toHaveCount(0);
});

test("a file of another kind with the same name does not take the place of the one there", async ({
  page,
}) => {
  await bringIn(page, { ...video, name: "素材.webm" });
  await expect(items(page)).toHaveCount(1);
  await bringIn(page, { ...sound("素材.webm", 2), mimeType: "video/webm" });
  await expect(items(page)).toHaveCount(2);
  await expect(page.locator("[data-notifications]")).toContainText("素材 (2).webm");
  await expect(page.getByRole("button", { name: "换掉原来的" })).toHaveCount(0);
});

test("undo gives a picture back that another took the place of", async ({ page }) => {
  /** One colour all over. */
  const picture = async (color: string) => {
    const url = await page.evaluate((fill) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 8;
      const context = canvas.getContext("2d") as CanvasRenderingContext2D;
      context.fillStyle = fill;
      context.fillRect(0, 0, 8, 8);
      return canvas.toDataURL("image/png");
    }, color);
    const buffer = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    return { name: "封面.png", mimeType: "image/png", buffer };
  };
  const shown = () =>
    item(page, "封面.png")
      .locator("img")
      .evaluate((image: HTMLImageElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d") as CanvasRenderingContext2D;
        context.drawImage(image, 0, 0, 1, 1);
        return context.getImageData(0, 0, 1, 1).data.slice(0, 3).join(",");
      })
      .catch(() => "");
  await bringIn(page, await picture("#ff0000"));
  await expect.poll(shown).toBe("255,0,0");
  await bringIn(page, await picture("#0000ff"));
  await page.getByRole("button", { name: "换掉原来的" }).click();
  await expect(items(page)).toHaveCount(1);
  await expect.poll(shown).toBe("0,0,255");
  await page.getByRole("button", { name: "撤销" }).first().click();
  await expect(items(page)).toHaveCount(2);
  await expect.poll(shown).toBe("255,0,0");
});

test("the same file is known again, and another with the same name gets a number", async ({
  page,
}) => {
  await bringIn(page, sound("声音.wav", 1));
  await expect(items(page)).toHaveCount(1);
  await bringIn(page, sound("声音.wav", 1));
  await expect(page.getByText("“声音.wav”项目里已经有了，没有再导入一份。")).toBeVisible();
  await expect(items(page)).toHaveCount(1);

  await item(page, "声音.wav").click();
  await expect(clips(page)).toHaveCount(1);
  await bringIn(page, sound("声音.wav", 2, 30));
  await expect(items(page)).toHaveCount(2);
  // One click makes it the new take of the one that was there: the clip shows it now.
  await page.getByRole("button", { name: "换掉原来的" }).click();
  await expect(items(page)).toHaveCount(1);
  await expect(item(page, "声音.wav")).toContainText("0:02");
  await expect(clips(page)).toHaveCount(1);
});

test("takes pictures that are pasted, and ones dragged in from a page", async ({ page }) => {
  const given = [...PNG];
  await assets(page)
    .getByRole("searchbox", { name: "搜索素材" })
    .evaluate((element, bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], "image.png", { type: "image/png" }));
      element.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    }, given);
  await expect(items(page)).toHaveCount(1);
  await expect(items(page).first()).toContainText("粘贴的图片");

  // A picture of a page comes as its address and a piece of HTML, without a file.
  await assets(page)
    .getByRole("tablist")
    .evaluate((element) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 4;
      const url = canvas.toDataURL("image/png");
      const data = new DataTransfer();
      data.setData("text/uri-list", url);
      data.setData("text/html", `<img src="${url}" alt="网页上的">`);
      const list = element.parentElement?.parentElement?.lastElementChild;
      for (const type of ["dragenter", "dragover", "drop"])
        list?.dispatchEvent(
          new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
        );
    });
  await expect(items(page)).toHaveCount(2);
});

test("goes all the way with the keyboard: find, listen, place, rename, take away", async ({
  page,
}) => {
  await bringIn(page, sound("甲.wav", 5), sound("乙.wav", 6));
  await expect(items(page)).toHaveCount(2);
  await assets(page).getByRole("searchbox", { name: "搜索素材" }).focus();
  await page.keyboard.type("乙");
  await expect(items(page)).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "乙.wav")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(pause(page, "乙.wav")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(clips(page)).toHaveCount(1);
  await expect(pause(page, "乙.wav")).toHaveCount(0);
  await page.keyboard.press("F2");
  await page.keyboard.type("配乐");
  await page.keyboard.press("Enter");
  await assets(page).getByRole("searchbox", { name: "搜索素材" }).fill("配乐");
  await expect(items(page)).toHaveText([/配乐\.wav/]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("时间轴上有 1 处用到");
  await page.keyboard.press("Escape");
  await expect(items(page)).toHaveCount(1);
});
