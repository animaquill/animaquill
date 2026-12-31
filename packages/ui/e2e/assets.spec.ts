import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import {
  content,
  expect,
  resourcesIn,
  tabScrolls,
  test,
  newAsset,
  showTab,
  watchFor,
  watchForLights,
} from "./support.ts";
import { cardMenu } from "./start-support.ts";

const assets = (page: Page) => content(page, "assets");
const items = (page: Page) => resourcesIn(page, "assets");
const timeline = (page: Page) => content(page, "timeline");
const clips = (page: Page) => timeline(page).getByRole("option");

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function wav(seconds: number, loud = false): Buffer {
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
  data.fill(128, 44);
  // A square wave at half volume: its bars end between the two places the tests look at.
  if (loud)
    for (let index = 0; index < samples; index += 1) data[44 + index] = index % 2 ? 188 : 68;
  return data;
}

const files = {
  image: { name: "封面.png", mimeType: "image/png", buffer: PNG },
  sound: { name: "配音.wav", mimeType: "audio/wav", buffer: wav(3) },
  video: {
    name: "采访.mp4",
    mimeType: "video/mp4",
    buffer: readFileSync(new URL("./fixtures/clip.mp4", import.meta.url)),
  },
  broken: { name: "坏文件.mp4", mimeType: "video/mp4", buffer: Buffer.from("no video here") },
  changing: {
    name: "红蓝.webm",
    mimeType: "video/webm",
    buffer: readFileSync(new URL("./fixtures/red-blue.webm", import.meta.url)),
  },
  // A transport stream, whose clock starts at 1.4 seconds.
  stream: {
    name: "机顶盒.ts",
    mimeType: "video/mp2t",
    buffer: readFileSync(new URL("./fixtures/red-blue.mpegts", import.meta.url)),
  },
  silent: {
    name: "默片.webm",
    mimeType: "video/webm",
    buffer: readFileSync(new URL("./fixtures/red.webm", import.meta.url)),
  },
  loud: { name: "响.wav", mimeType: "audio/wav", buffer: wav(3, true) },
};

/** Screenshots to look at, in the output of each test. */
const shot = (name: string) => ({ path: test.info().outputPath(name) });

async function importFiles(page: Page, ...list: (typeof files)[keyof typeof files][]) {
  const chooser = page.waitForEvent("filechooser");
  await assets(page).getByRole("button", { name: "导入", exact: true }).click();
  await (await chooser).setFiles(list);
}

/** One of the ways the list can be shown. */
async function showAs(page: Page, way: string) {
  await assets(page).getByRole("button", { name: "显示方式" }).click();
  await page.getByRole("menuitemradio", { name: way }).click();
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("Element has no box");
  return box;
}

test.beforeEach(async ({ page }) => {
  await showTab(page, "assets");
  await showTab(page, "timeline");
});

test("brings in files, and they survive a reload", async ({ page }) => {
  await importFiles(page, files.image, files.sound, files.video);
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).filter({ hasText: "配音.wav" })).toContainText("0:03");
  await expect(items(page).filter({ hasText: "封面.png" }).locator("img")).toBeVisible();
  await page.reload();
  await expect(items(page)).toHaveCount(3);
  await expect(items(page).filter({ hasText: "封面.png" }).locator("img")).toBeVisible();
});

test("groups by type, finds by name, and shows the frame under the pointer", async ({ page }) => {
  await importFiles(page, files.image, files.loud, files.changing);
  await newAsset(page, "场景");
  // With the font of its title, which comes into the project with it.
  await expect(items(page)).toHaveCount(5);
  const groups = assets(page).locator('[role="group"]:not([data-group="recent"])');
  await expect(groups).toHaveCount(5);
  await expect(groups.nth(0)).toHaveAccessibleName("视频");
  await expect(groups.nth(1)).toHaveAccessibleName("图片");
  await expect(groups.nth(2)).toHaveAccessibleName("声音");
  await expect(groups.nth(3)).toHaveAccessibleName("场景");
  await expect(groups.nth(4)).toHaveAccessibleName("字体");

  // A sound shows its waveform, and a video the frame of where on it the pointer is: red in its
  // first half, blue in its second.
  const sound = items(page).filter({ hasText: "响.wav" }).locator("canvas");
  await expect(sound).toBeVisible();
  const video = items(page).filter({ hasText: "红蓝.webm" });
  await expect(video.locator("canvas")).toBeVisible({ timeout: 30_000 });
  const card = await boxOf(video.locator("canvas"));
  const colour = () =>
    video.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
      const [r = 0, , b = 0] =
        canvas.getContext("2d")?.getImageData(canvas.width / 2, canvas.height / 3, 1, 1).data ?? [];
      return r > b ? "red" : "blue";
    });
  await page.mouse.move(card.x + card.width * 0.1, card.y + card.height / 2);
  await expect.poll(colour).toBe("red");
  await page.mouse.move(card.x + card.width * 0.9, card.y + card.height / 2);
  await expect.poll(colour).toBe("blue");
  await page.mouse.move(card.x + card.width * 0.2, card.y + card.height / 2);
  await expect.poll(colour).toBe("red");
  await assets(page).screenshot(shot("assets-panel.png"));

  const search = assets(page).getByRole("searchbox", { name: "搜索素材" });
  await search.fill("红蓝");
  await expect(items(page)).toHaveText([/红蓝\.webm/]);
  await search.fill("没有这种");
  await expect(assets(page).getByText("没有找到“没有这种”")).toBeVisible();
  await search.press("Escape");
  await showAs(page, "不分组");
  await expect(groups).toHaveCount(1);
  await expect(groups.first()).toHaveAccessibleName("全部");
  await showAs(page, "按类型分组");
  await expect(groups).toHaveCount(5);

  // What was put on the timeline shows first next time.
  await items(page).filter({ hasText: "封面.png" }).dblclick();
  await expect(clips(page)).toHaveCount(2);
  await page.reload();
  const recent = assets(page).getByRole("group", { name: "最近用过" });
  await expect(recent.getByRole("option")).toHaveText([/封面\.png/]);
  await expect(items(page)).toHaveCount(5);
});

test("a transport stream is as long as it is, and shows its frames", async ({ page }) => {
  await importFiles(page, files.stream);
  const video = items(page).first();
  await expect(video).toContainText("0:02");
  const picture = video.locator("canvas");
  await expect(picture).toBeVisible({ timeout: 30_000 });
  const card = await boxOf(picture);
  const colour = () =>
    picture.evaluate((canvas: HTMLCanvasElement) => {
      const [r = 0, , b = 0] =
        canvas.getContext("2d")?.getImageData(canvas.width / 2, canvas.height / 3, 1, 1).data ?? [];
      return r + b < 100 ? "black" : r > b ? "red" : "blue";
    });
  await page.mouse.move(card.x + card.width * 0.1, card.y + card.height / 2);
  await expect.poll(colour).toBe("red");
  await page.mouse.move(card.x + card.width * 0.9, card.y + card.height / 2);
  await expect.poll(colour).toBe("blue");
});

/** Chooses another file for the first asset, from its menu. */
async function replaceFirst(page: Page, file: (typeof files)[keyof typeof files]) {
  await items(page).first().click({ button: "right" });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "替换文件…" }).click();
  await (await chooser).setFiles([file]);
}

test("asks before a video without sound takes the place of one whose sound plays", async ({
  page,
}) => {
  await importFiles(page, files.video);
  await items(page).first().dblclick();
  await expect(clips(page)).toHaveCount(2);

  await replaceFirst(page, files.silent);
  const dialog = page.getByRole("dialog", { name: "“采访.mp4”换上的文件没有声音" });
  await expect(dialog).toContainText("时间轴上有 1 处在放它的声音");
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(items(page)).toHaveCount(1);

  await replaceFirst(page, files.silent);
  await dialog.getByRole("button", { name: "只换画面，声音不变" }).click();
  await expect(dialog).toBeHidden();
  // The file of before stays, for its sound.
  await expect(items(page)).toHaveCount(2);
  await expect(clips(page)).toHaveCount(2);
});

test("does not keep the same file twice", async ({ page }) => {
  await importFiles(page, files.image);
  await expect(items(page)).toHaveCount(1);
  await importFiles(page, { ...files.image, name: "别的名字.png" });
  await expect(
    page.getByText("“别的名字.png”项目里已经有了，叫“封面.png”，没有再导入一份。"),
  ).toBeVisible();
  await expect(items(page)).toHaveCount(1);
});

test("says so when it cannot read a file, and goes on with the others", async ({ page }) => {
  await importFiles(page, files.broken, files.image);
  await expect(
    page.getByText("“坏文件.mp4”打不开，文件可能是坏的，或者没有下载完。"),
  ).toBeVisible();
  await expect(items(page)).toHaveCount(1);
});

test("a video with sound becomes two clips that belong together", async ({ page }) => {
  await importFiles(page, files.video);
  await items(page).first().dblclick();
  await expect(clips(page)).toHaveCount(2);
  await expect(clips(page).first()).toHaveAttribute("aria-label", /采访.mp4，视频 1/);
  await expect(clips(page).nth(1)).toHaveAttribute("aria-label", /采访.mp4，音频 1/);
  await expect(clips(page).first()).toHaveAttribute("aria-selected", "true");
  await expect(clips(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(0);
});

test("can be dragged to a track", async ({ page }) => {
  await importFiles(page, files.image);
  const area = await boxOf(timeline(page).getByRole("group", { name: "时间轴" }));
  await items(page)
    .first()
    .dragTo(timeline(page).getByRole("group", { name: "时间轴" }), {
      targetPosition: { x: 300, y: 50 },
    });
  await expect(clips(page)).toHaveCount(1);
  const clip = await boxOf(clips(page).first());
  expect(clip.x).toBeGreaterThan(area.x + 250);
});

test("goes to the track also when the timeline changes under the pointer right before the drop", async ({
  page,
}) => {
  await importFiles(page, files.image);
  const stage = timeline(page).getByRole("group", { name: "时间轴" });
  const area = await boxOf(stage);
  await dragOver(page, items(page).first(), { x: area.x + 300, y: area.y + 50 }, async () => {
    // Only `dragenter` comes before the drop then: the timeline takes it all the same.
    await stage.evaluate((element) => {
      const cover = document.createElement("div");
      cover.style.cssText = "position: absolute; inset: 0; z-index: 5";
      element.append(cover);
    });
  });
  await expect(clips(page)).toHaveCount(1);
});

/** Holds a drag of an asset over a place of the timeline, and does `meanwhile` there. */
async function dragOver(
  page: Page,
  from: Locator,
  to: { x: number; y: number },
  meanwhile: () => Promise<void>,
) {
  const start = await boxOf(from);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 10, start.y + start.height / 2 + 10, {
    steps: 3,
  });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.move(to.x + 1, to.y, { steps: 2 });
  await meanwhile();
  await page.mouse.up();
}

/** What the timeline has drawn, kept, for looking at after the drop. */
const keepCanvas = (page: Page) =>
  timeline(page)
    .locator("canvas")
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const copy = document.createElement("canvas");
      copy.width = canvas.width;
      copy.height = canvas.height;
      copy.getContext("2d")?.drawImage(canvas, 0, 0);
      (window as unknown as { kept: HTMLCanvasElement }).kept = copy;
    });

/** The color of what was kept at a place on the page. */
const keptColor = (page: Page, x: number, y: number) =>
  timeline(page)
    .locator("canvas")
    .first()
    .evaluate(
      (canvas: HTMLCanvasElement, [left, top]) => {
        const kept = (window as unknown as { kept: HTMLCanvasElement }).kept;
        const box = canvas.getBoundingClientRect();
        const ratio = canvas.width / box.width;
        const data = kept
          .getContext("2d")
          ?.getImageData((left - box.left) * ratio, (top - box.top) * ratio, 1, 1).data;
        return data ? [...data].slice(0, 3) : [];
      },
      [x, y] as const,
    );

test("shows where a drag lands, snapped and over what, and lands right there", async ({ page }) => {
  await importFiles(page, files.image, files.sound);
  await items(page).filter({ hasText: "封面.png" }).dblclick();
  await expect(clips(page)).toHaveCount(1);
  const picture = await boxOf(clips(page).first());
  const status = timeline(page).locator("[role=status][data-drop]");

  // Sound dropped a few pixels after the picture: on the sound track, its start on the end of it.
  const sound = items(page).filter({ hasText: "配音.wav" });
  const near = { x: picture.x + picture.width + 4, y: picture.y + picture.height / 2 };
  await dragOver(page, sound, near, async () => {
    await expect(status).toHaveText("松手放到音频 1，0:05/00");
    await keepCanvas(page);
    await timeline(page).screenshot(shot("drop-preview.png"));
  });
  await expect(status).toHaveCount(0);
  await expect(clips(page)).toHaveCount(2);
  const landed = clips(page).nth(1);
  await expect(landed).toHaveAttribute("aria-label", /^配音\.wav，音频 1，0:05\/00 到/);
  await timeline(page).screenshot(shot("drop-landed.png"));
  // What the preview drew is where the clip is now: inside it, and not before it.
  const clip = await boxOf(landed);
  const lane = await keptColor(page, clip.x - 12, clip.y + clip.height / 2);
  const ghost = await keptColor(page, clip.x + clip.width / 2, clip.y + clip.height / 2);
  const differs = (a: readonly number[], b: readonly number[]) =>
    a.some((value, index) => Math.abs(value - (b[index] ?? 0)) > 24);
  expect(differs(ghost, lane)).toBe(true);
  // Both past the end of the timeline as it was, which is darker there.
  const after = await keptColor(page, clip.x + clip.width + 12, clip.y + clip.height / 2);
  const further = await keptColor(page, clip.x + clip.width + 60, clip.y + clip.height / 2);
  expect(differs(after, further)).toBe(false);
  expect(differs(ghost, after)).toBe(true);

  // Overwriting, it stays where the mouse is, and says what it would cover.
  await timeline(page).getByRole("button", { name: "覆盖模式" }).click();
  const middle = { x: picture.x + picture.width / 2, y: picture.y + picture.height / 2 };
  await dragOver(page, items(page).filter({ hasText: "封面.png" }), middle, async () => {
    await expect(status).toContainText("松手放到视频 1，0:02");
    await expect(status).toContainText("会覆盖 1 处");
    await timeline(page).screenshot(shot("drop-overwrite.png"));
  });
  await expect(clips(page).and(page.locator('[aria-selected="true"]')).first()).toHaveAttribute(
    "aria-label",
    /^封面\.png，视频 1，0:02/,
  );
});

test("says where a click put it, and lights it up on the timeline", async ({ page }) => {
  await importFiles(page, files.image);
  const item = items(page).first();
  const said = await watchFor(assets(page), "[data-notice]");
  const lit = await watchForLights(page);
  await item.click();
  await expect(clips(page)).toHaveCount(1);
  await expect.poll(said).toContain("封面.png已加到 视频 1，0:00");
  await expect.poll(lit).toEqual([0]);
  await assets(page).screenshot(shot("assets-added.png"));
  await timeline(page).screenshot(shot("assets-added-flash.png"));
  await expect(clips(page).first()).not.toHaveAttribute("data-flash");
});

test("a clip cannot grow past the end of its file", async ({ page }) => {
  await importFiles(page, files.sound);
  await items(page).first().dblclick();
  await expect(clips(page)).toHaveCount(1);
  await page.waitForTimeout(200);
  const { x, y, width, height } = await boxOf(clips(page).first());
  await page.mouse.move(x + width - 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width + 300, y + height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  await expect(clips(page).first()).toHaveAttribute("aria-label", /到 0:03\/00/);
});

test("asks before a file in use goes, and leaves everything where people say no", async ({
  page,
}) => {
  await importFiles(page, files.image);
  await items(page).first().dblclick();
  await expect(clips(page)).toHaveCount(1);
  // Looking after it is right there in its menu.
  await items(page).first().click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText([
    /^让 AI /,
    "加入聊天",
    /^放到播放头/,
    "详细信息",
    /^改名/,
    "标签…",
    /^用在哪/,
    "替换文件…",
    /^删除/,
  ]);
  await page.getByRole("menuitem", { name: /^删除/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("时间轴上有 1 处用到");
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(items(page)).toHaveCount(1);
  await expect(clips(page)).toHaveCount(1);
});

test("the files of a project go with it", async ({ page }) => {
  await importFiles(page, files.image);
  await expect(items(page)).toHaveCount(1);
  const count = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open("aq-offline-animaquill");
          open.onsuccess = () => {
            const request = open.result.transaction("media").objectStore("media").count();
            request.onsuccess = () => {
              open.result.close();
              resolve(request.result);
            };
          };
        }),
    );
  expect(await count()).toBe(1);
  await page.getByRole("banner").getByRole("button", { name: "文件" }).click();
  await page.getByRole("menuitem", { name: "关闭项目" }).click();
  await cardMenu(page, "测试项目", "删除…");
  await page.getByRole("dialog").getByRole("button", { name: "删除" }).click();
  await expect.poll(count).toBe(0);
});

test("a project saved before files existed still opens, and takes files", async ({ page }) => {
  const url = page.url();
  await page.evaluate(async () => {
    const read = <T>(asked: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        asked.addEventListener("success", () => resolve(asked.result));
        asked.addEventListener("error", () => reject(asked.error));
      });
    const current = await read(indexedDB.open("aq-offline-animaquill"));
    const transaction = current.transaction(["projects", "updates"]);
    const projects = await read(transaction.objectStore("projects").getAll());
    const updates = await read(transaction.objectStore("updates").getAll());
    current.close();
    await read(indexedDB.deleteDatabase("animaquill"));

    // The database as the first version made it.
    const open = indexedDB.open("aq-offline-animaquill", 1);
    open.onupgradeneeded = () => {
      const database = open.result;
      database.createObjectStore("projects", { keyPath: "id" });
      const store = database.createObjectStore("updates", { keyPath: "seq", autoIncrement: true });
      store.createIndex("project", "project");
    };
    const old = await read(open);
    const writing = old.transaction(["projects", "updates"], "readwrite");
    for (const project of projects) writing.objectStore("projects").put(project);
    for (const update of updates) writing.objectStore("updates").put(update);
    await new Promise((resolve) => (writing.oncomplete = resolve));
    old.close();
  });
  await page.goto(url);
  await expect(page.getByRole("contentinfo")).toContainText("测试项目");
  await showTab(page, "assets");
  await importFiles(page, files.image);
  await expect(items(page)).toHaveCount(1);
});

/** The colours just inside the lower border of a clip, and in the middle of what is under its name. */
async function waveformProbe(page: Page) {
  const { x, y, width, height } = await boxOf(clips(page).first());
  const canvas = timeline(page).locator("canvas");
  const area = await boxOf(canvas);
  return canvas.evaluate(
    (element: HTMLCanvasElement, { left, top, inner }) => {
      const ratio = element.width / element.clientWidth;
      const context = element.getContext("2d");
      const colour = (at: number) =>
        [...(context?.getImageData(left * ratio, at * ratio, 1, 1).data ?? [])].join();
      return [colour(top + inner - 8), colour(top + inner * 0.7)];
    },
    { left: x - area.x + width / 2, top: y - area.y, inner: height },
  );
}

test("a loud sound shows a waveform, and it comes back after a reload", async ({ page }) => {
  await importFiles(page, { name: "响.wav", mimeType: "audio/wav", buffer: wav(3, true) });
  await items(page).first().dblclick();
  await expect(clips(page)).toHaveCount(1);
  const differs = async () => {
    const [edge, inside] = await waveformProbe(page);
    return edge !== inside;
  };
  await expect.poll(differs).toBe(true);
  await page.reload();
  await expect(clips(page)).toHaveCount(1);
  await expect.poll(differs).toBe(true);
});

test("a silent sound shows no waveform", async ({ page }) => {
  await importFiles(page, { name: "静.wav", mimeType: "audio/wav", buffer: wav(3) });
  await items(page).first().dblclick();
  await expect(clips(page)).toHaveCount(1);
  await page.waitForTimeout(500);
  const [edge, inside] = await waveformProbe(page);
  expect(inside).toBe(edge);
});

async function goTo(page: Page, time: string) {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "当前时间" }).fill(time);
  await page.keyboard.press("Enter");
}

/** The clip that is selected, alone. */
const selected = (page: Page) => clips(page).and(page.locator('[aria-selected="true"]'));

test("a click puts it at the playhead, on a track that has room, as one step", async ({ page }) => {
  await importFiles(page, files.image);
  const picture = items(page).first();
  const tracks = timeline(page).getByText(/^视频 \d$/);
  await expect(tracks).toHaveText(["视频 1"]);

  await picture.click();
  await expect(clips(page)).toHaveCount(1);
  await expect(selected(page)).toHaveAttribute("aria-label", /^封面\.png，视频 1，0:00\/00 到/);

  // Where the selected clip is there is no room: none of the tracks has any, so there is a new one.
  await picture.click();
  await expect(clips(page)).toHaveCount(2);
  await expect(selected(page)).toHaveAttribute("aria-label", /^封面\.png，视频 2，0:00\/00 到/);
  await expect(tracks).toHaveCount(2);
  // The clip and its track are one step.
  await timeline(page).getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(1);
  await expect(tracks).toHaveText(["视频 1"]);
  await picture.click();
  await expect(selected(page)).toHaveAttribute("aria-label", /，视频 2，0:00\/00 到/);

  // Both have room right where they end: the track of the selected clip goes first.
  await goTo(page, "0:05/00");
  await picture.click();
  await expect(clips(page)).toHaveCount(3);
  await expect(selected(page)).toHaveAttribute("aria-label", /，视频 2，0:05\/00 到/);

  // With nothing selected, it is the first track with room.
  await timeline(page).getByRole("group", { name: "时间轴" }).focus();
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await goTo(page, "0:06/00");
  await picture.click();
  await expect(clips(page)).toHaveCount(4);
  await expect(selected(page)).toHaveAttribute("aria-label", /，视频 1，0:06\/00 到/);
  await page.screenshot(shot("assets-click-add.png"));
});

test("Ctrl and the arrow keys only choose, a double click adds once, and Enter adds", async ({
  page,
}) => {
  await importFiles(page, files.image, files.sound);
  await expect(items(page)).toHaveCount(2);
  await items(page)
    .first()
    .click({ modifiers: ["ControlOrMeta"] });
  await expect(items(page).first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(items(page).nth(1)).toBeFocused();
  await expect(clips(page)).toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect(clips(page)).toHaveCount(1);
  await items(page).first().dblclick();
  await expect(clips(page)).toHaveCount(2);
  await page.waitForTimeout(300);
  await expect(clips(page)).toHaveCount(2);
});

test("selecting a clip leaves the tab as it was, with no words about how to use it", async ({
  page,
}) => {
  await importFiles(page, files.image, files.sound, files.video);
  await expect(items(page)).toHaveCount(3);
  await items(page).filter({ hasText: "采访.mp4" }).click();
  await expect(clips(page)).toHaveCount(2);
  await expect(selected(page)).toHaveCount(2);
  expect(await tabScrolls(page, "assets")).toBe(false);
  await expect(assets(page).getByText(/拖到时间轴|双击|点一个/)).toHaveCount(0);

  // Groups close, and stay closed in this tab only.
  const pictures = assets(page).getByRole("button", { name: "图片" });
  await pictures.click();
  await expect(pictures).toHaveAttribute("aria-expanded", "false");
  await expect(items(page)).toHaveCount(2);
  expect(await tabScrolls(page, "assets")).toBe(false);
  await assets(page).screenshot(shot("assets-closed-group.png"));
  await page.reload();
  await showTab(page, "assets");
  await expect(pictures).toHaveAttribute("aria-expanded", "false");
  await expect(items(page)).toHaveCount(2);
});

test("makes what is new from one menu next to the import, and the timeline has no buttons for it", async ({
  page,
}) => {
  const toolbar = timeline(page).getByRole("group", { name: "操作" });
  await expect(toolbar.getByRole("button", { name: /纯色片段|新建场景/ })).toHaveCount(0);
  const button = assets(page).getByRole("button", { name: "新建", exact: true });
  // With the keyboard, as any menu.
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["场景", "纯色片段", "代码生成的声音"]);
  await assets(page).screenshot({ path: test.info().outputPath("assets-new-menu.png") });
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  // A colour goes onto the timeline at the playhead, as the timeline's button had it.
  await expect(clips(page)).toHaveCount(1);
  await expect(clips(page).first()).toHaveAccessibleName(/视频 1，0:00/);
  await newAsset(page, "场景");
  await newAsset(page, "代码生成的声音");
  // The scene, its font and the sound.
  await expect(items(page)).toHaveCount(3);
  // The commands are still there for the palette and the keys.
  await page.keyboard.press("Control+Shift+P");
  await page.keyboard.type("添加纯色片段");
  await page.keyboard.press("Enter");
  await expect(clips(page)).toHaveCount(4);
});
