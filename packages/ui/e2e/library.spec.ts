import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ProjectStore } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import type { Page } from "@playwright/test";
import {
  content,
  expect,
  newAsset,
  resourcesIn,
  showTab,
  tab,
  tabScrolls,
  test,
} from "./support.ts";

/**
 * The assets tab as the place for everything people use: what the project has and what comes with
 * the editor, looking after it, its details in the properties, and what is missing.
 */

test.use({ withProject: false });

/** Screenshots to look at, in the output of each test. */
const shot = (name: string) => ({ path: test.info().outputPath(name) });

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function wav(seconds: number): Buffer {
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
  for (let index = 0; index < samples; index += 1) data[44 + index] = index % 2 ? 188 : 68;
  return data;
}

interface TimelineFile {
  tracks: { kind: string; clips: unknown[]; effects?: unknown[] }[];
  sections: { duration: string }[];
  mix?: unknown;
}

const image = (asset: string) => ({ kind: "image", media: { asset } });

/**
 * A project with a picture used twice, once with a fade in and once with a blur, a sound with a
 * fade in, and a picture whose file is not there. It comes in as a folder of files.
 */
async function open(page: Page) {
  const files = ProjectStore.create(createProject({ name: "资源项目" })).exportFiles().files;
  files.set(
    "assets.json",
    JSON.stringify({
      assets: {
        cover: { name: "封面.png", kind: "image", path: "assets/cover.png" },
        voice: {
          name: "配音.wav",
          kind: "audio",
          path: "assets/voice.wav",
          info: { duration: "2" },
        },
        gone: { name: "丢了.png", kind: "image", path: "assets/gone.png" },
      },
    }),
  );
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string) as TimelineFile;
  const video = timeline.tracks.find(({ kind }) => kind === "video");
  const audio = timeline.tracks.find(({ kind }) => kind === "audio");
  const section = timeline.sections[0];
  if (!video || !audio || !section) throw new Error("no room for clips");
  section.duration = "10";
  video.clips = [
    {
      id: "a",
      name: "开头",
      start: "0",
      duration: "3",
      source: image("cover"),
      enter: { type: "fade", duration: "0.5" },
    },
    {
      id: "b",
      name: "中间",
      start: "3",
      duration: "3",
      source: image("cover"),
      effects: [{ id: "fx", type: "blur" }],
    },
    { id: "c", name: "结尾", start: "6", duration: "3", source: image("gone") },
  ];
  audio.clips = [
    {
      id: "v",
      name: "旁白",
      start: "0",
      duration: "2",
      source: { kind: "audio", media: { asset: "voice" } },
      enter: { type: "fade", duration: "0.2" },
      effects: [{ id: "fx_eq", type: "eq" }],
    },
  ];
  // Effects of sound also work on a track and on the master.
  audio.effects = [{ id: "fx_eq2", type: "eq" }];
  timeline.mix = { master: { effects: [{ id: "fx_limit", type: "limiter" }] } };
  files.set(path, JSON.stringify(timeline));
  const folder = mkdtempSync(join(tmpdir(), "animaquill-project-"));
  try {
    for (const [name, text] of files) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), text);
    }
    mkdirSync(join(folder, "assets"), { recursive: true });
    writeFileSync(join(folder, "assets/cover.png"), PNG);
    writeFileSync(join(folder, "assets/voice.wav"), wav(2));
    const chooser = page.waitForEvent("filechooser");
    // The file menu has it on the start page, which offers only new projects.
    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await page.getByRole("menu").getByRole("menuitem", { name: "导入项目文件夹" }).click();
    await (await chooser).setFiles(folder);
    // The file that is not there is said once.
    const report = page.getByRole("dialog");
    await expect(report.getByText("丢了.png")).toBeVisible({ timeout: 120_000 });
    await report.getByRole("button", { name: "关闭" }).click();
    await expect(tab(page, "preview")).toBeVisible();
  } finally {
    rmSync(folder, { recursive: true });
  }
  await showTab(page, "assets");
  await expect(panel(page)).toBeVisible();
}

const panel = (page: Page) => content(page, "assets");
const side = (page: Page, name: string) =>
  panel(page).getByRole("tab", { name, exact: true }).click();
/** One of the kinds of what comes with the editor. */
async function builtIn(page: Page, name: string) {
  await side(page, "内置");
  await panel(page).getByRole("radio", { name, exact: true }).check({ force: true });
}
const items = (page: Page) => resourcesIn(page, "assets");
const item = (page: Page, name: string) => items(page).filter({ hasText: name }).first();
/** The menu of a resource, and one thing in it. */
async function choose(page: Page, name: string, action: string | RegExp) {
  // Also of what cannot go anywhere now, which is marked as disabled.
  await item(page, name).click({ button: "right", force: true });
  await page.getByRole("menuitem", { name: action }).click();
}
/** The details of what is chosen, which the properties show. */
const details = (page: Page) =>
  content(page, "properties").getByRole("region", { name: "素材的详细信息" });
const nameOf = (page: Page) => details(page).getByRole("textbox", { name: "名字" });
const uses = (page: Page) =>
  details(page).getByRole("region", { name: "用在哪" }).getByRole("button");
const clips = (page: Page) => content(page, "timeline").getByRole("option");
const selected = (page: Page) => clips(page).and(page.locator('[aria-selected="true"]'));

test("has what the project has and what comes with the editor, one side at a time", async ({
  page,
}) => {
  await open(page);
  // One place: there is no other list of resources, and none of the files of the project.
  await expect(tab(page, "files")).toHaveCount(0);
  await expect(items(page)).toHaveText([/丢了\.png/, /封面\.png/, /配音\.wav/]);
  await panel(page).screenshot(shot("library-project.png"));

  await side(page, "内置");
  const kinds = panel(page).getByRole("radiogroup", { name: "内置的种类" }).locator("label");
  // Kinds that nothing comes with yet are not there.
  await expect(kinds).toHaveText(["场景模板", "声音", "转场", "效果", "声音效果", "声音淡化"]);
  await expect(item(page, "淡入")).toBeVisible();
  await builtIn(page, "效果");
  await expect(item(page, "模糊")).toBeVisible();
  await expect(item(page, "淡入")).toHaveCount(0);
  await builtIn(page, "声音效果");
  await expect(item(page, "均衡")).toBeVisible();
  await expect(item(page, "模糊")).toHaveCount(0);
  await builtIn(page, "声音淡化");
  await expect(items(page)).toHaveCount(6);
  await panel(page).screenshot(shot("library-built-in.png"));

  // With the keyboard: the arrows go between the sides, and along the kinds.
  await panel(page).getByRole("tab", { name: "内置" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(panel(page).getByRole("tab", { name: "本项目" })).toBeFocused();
  await expect(items(page)).toHaveCount(3);
});

test("every kind can be seen and chosen where the panel is narrow", async ({ page }) => {
  await open(page);
  // The line between the panel and the preview, all the way to the left.
  const box = await panel(page).boundingBox();
  if (!box) throw new Error("no panel");
  const edge = { x: box.x + box.width + 1, y: box.y + box.height / 2 };
  await page.mouse.move(edge.x, edge.y);
  await page.mouse.down();
  await page.mouse.move(edge.x - (box.width - 220), edge.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await panel(page).boundingBox())?.width).toBeLessThan(260);
  await side(page, "内置");
  const right = async (locator: ReturnType<Page["locator"]>) => {
    const at = await locator.boundingBox();
    return at ? at.x + at.width : Infinity;
  };
  const end = await right(panel(page));
  for (const label of await panel(page).locator("label").all())
    expect(await right(label)).toBeLessThanOrEqual(end + 0.5);
  await builtIn(page, "声音淡化");
  await expect(item(page, "淡入")).toBeVisible();
  await side(page, "本项目");
  for (const name of ["导入", "新建", "显示方式"]) {
    const button = panel(page).getByRole("button", { name, exact: true });
    expect(await right(button)).toBeLessThanOrEqual(end + 0.5);
  }
  expect(await tabScrolls(page, "assets")).toBe(false);
  await panel(page).screenshot(shot("library-narrow.png"));
});

test("shows the details in the properties, also what the editor has, and where it is used", async ({
  page,
}) => {
  await open(page);
  await choose(page, "封面.png", "详细信息");
  await expect(nameOf(page)).toHaveValue("封面.png");
  await expect(details(page)).toContainText("图片");
  // Nothing of how the browser keeps its files.
  await expect(details(page)).not.toContainText("assets/");
  await expect(uses(page)).toHaveText(["开头，0:00", "中间，0:03"]);
  await details(page).screenshot(shot("library-details.png"));
  await uses(page).nth(1).click();
  await expect(clips(page).nth(1)).toHaveAttribute("aria-selected", "true");
  // What people chose last is what the properties are about: now it is the clip.
  await expect(details(page)).toHaveCount(0);

  // The menu says it right there too.
  await item(page, "封面.png").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^用在哪/ }).hover();
  await page.getByRole("menuitem", { name: /开头/ }).click();
  await expect(clips(page).first()).toHaveAttribute("aria-selected", "true");

  // Transitions and effects say which clip has them.
  await builtIn(page, "效果");
  await choose(page, "模糊", "详细信息");
  await expect(uses(page)).toHaveText(["中间 的效果，0:03"]);
  await builtIn(page, "转场");
  await choose(page, "淡入", "详细信息");
  // Only on pictures: the fade in of the sound is another one.
  await expect(uses(page)).toHaveText(["开头 的入转场，0:00"]);
  await builtIn(page, "声音淡化");
  await choose(page, "淡入", "详细信息");
  await expect(uses(page)).toHaveText(["旁白 的入转场，0:00"]);
  await builtIn(page, "声音效果");
  await choose(page, "均衡", "详细信息");
  await expect(uses(page)).toHaveText(["旁白 的效果，0:00", "音频 1 的效果器"]);
  // The track is where it is: selected, with its effects in the properties.
  await uses(page).nth(1).click();
  await expect(content(page, "properties").getByText("音频 1", { exact: true })).toBeVisible();
  await choose(page, "限幅", "详细信息");
  await expect(uses(page)).toHaveText(["主输出的效果器"]);
});

test("renames in place, and tags, which the search then finds", async ({ page }) => {
  await open(page);
  await item(page, "封面.png").click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("F2");
  const field = panel(page).getByRole("textbox", { name: "给“封面.png”改名" });
  await expect(field).toBeFocused();
  // Only the name is chosen, and not what comes after the dot.
  await page.keyboard.type("片头");
  await expect(field).toHaveValue("片头.png");
  await page.keyboard.press("Enter");
  await expect(item(page, "片头.png")).toBeFocused();
  // Escape leaves it as it was.
  await page.keyboard.press("F2");
  await page.keyboard.type("别的");
  await page.keyboard.press("Escape");
  await expect(item(page, "片头.png")).toBeVisible();

  await choose(page, "片头.png", "标签…");
  await page.getByRole("textbox", { name: "“片头.png”的标签" }).fill("片头、竖屏可用");
  await page.keyboard.press("Enter");
  await choose(page, "片头.png", "详细信息");
  await expect(details(page).getByRole("button", { name: /^拿掉/ })).toHaveCount(2);
  // And in the details: one more, and one less.
  await details(page).getByRole("textbox", { name: "加标签" }).fill("封面");
  await page.keyboard.press("Enter");
  await expect(details(page).getByRole("button", { name: /^拿掉/ })).toHaveCount(3);
  await details(page).getByRole("button", { name: "拿掉封面" }).click();
  await expect(details(page).getByRole("button", { name: /^拿掉/ })).toHaveCount(2);
  await nameOf(page).fill("片头封面.png");
  await page.keyboard.press("Enter");

  await panel(page).getByRole("searchbox", { name: "搜索素材" }).fill("竖屏");
  await expect(items(page)).toHaveText(["片头封面.png"]);
  await panel(page).getByRole("searchbox", { name: "搜索素材" }).fill("");
  await showAs(page, "按标签分组");
  await expect(panel(page).getByRole("group", { name: "片头" }).getByRole("option")).toHaveCount(1);
});

test("takes away something in use only after saying where, and the rest right away", async ({
  page,
}) => {
  await open(page);
  await item(page, "配音.wav").click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Delete");
  const dialog = page.getByRole("dialog");
  // It says plainly that the clips go too, and where they are, with Cancel ready for Enter.
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("删除“配音.wav”？");
  await expect(dialog).toContainText("时间轴上有 1 处用到，删除会把这些片段一起删掉。可以撤销。");
  await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
  const together = dialog.getByRole("button", { name: "一起删除" });
  await expect(together).toHaveAttribute("data-kind", "danger");
  const place = dialog.getByRole("listitem");
  await expect(place).toHaveText([/^.+ · 音频 1 · 旁白，0:00$/]);
  await dialog.screenshot(shot("library-remove.png"));
  // A click on a place shows it on the timeline, and the dialog stays.
  await place.getByRole("button").click();
  await expect(dialog).toBeVisible();
  await expect(selected(page)).toHaveAttribute("aria-label", /^旁白，/);
  await dialog.getByRole("button", { name: "取消" }).click();
  await expect(item(page, "配音.wav")).toBeVisible();

  await choose(page, "配音.wav", /^删除/);
  await together.click();
  await expect(item(page, "配音.wav")).toHaveCount(0);
  await showTab(page, "timeline");
  await expect(clips(page)).toHaveCount(3);
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(4);
  await expect(item(page, "配音.wav")).toBeVisible();

  // Nothing uses this one: it goes, and a click brings it back.
  await newAsset(page, "代码生成的声音");
  await page.keyboard.press("Control+z");
  await bringIn(page, { name: "没用的.wav", mimeType: "audio/wav", buffer: wav(1) });
  await expect(item(page, "没用的.wav")).toBeVisible();
  await choose(page, "没用的.wav", /^删除/);
  await expect(item(page, "没用的.wav")).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await page.getByText("删除了“没用的.wav”。").waitFor();
  await page
    .getByTestId("notification-actions")
    .getByRole("button", { name: "撤销", exact: true })
    .click();
  await expect(item(page, "没用的.wav")).toBeVisible();
});

async function bringIn(
  page: Page,
  ...files: { name: string; mimeType: string; buffer: Buffer }[]
): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await panel(page).getByRole("button", { name: "导入", exact: true }).click();
  await (await chooser).setFiles(files);
}

/** One of the ways the list can be shown. */
async function showAs(page: Page, way: string) {
  await panel(page).getByRole("button", { name: "显示方式" }).click();
  await page.getByRole("menuitemradio", { name: way }).click();
}

test("says what is missing, and puts it right", async ({ page }) => {
  await open(page);
  const gone = panel(page).getByRole("button", { name: /1 个找不到文件/ });
  await gone.click();
  await expect(items(page)).toHaveText([/丢了\.png/]);
  await expect(item(page, "丢了.png")).toContainText("文件找不到");
  await panel(page).screenshot(shot("library-missing.png"));
  await choose(page, "丢了.png", "详细信息");
  await expect(details(page).getByRole("note")).toContainText("找不到它的文件");
  await expect(uses(page)).toHaveText(["结尾，0:06"]);

  // Another one takes its place on the clips, as one step.
  await details(page).getByRole("button", { name: "换成别的素材…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("combobox", { name: "换成" })).toHaveValue("cover");
  await dialog.getByRole("button", { name: "换", exact: true }).click();
  await expect(uses(page)).toHaveCount(0);
  await gone.click();
  await choose(page, "封面.png", "详细信息");
  await expect(uses(page)).toHaveCount(3);
  await page.keyboard.press("Control+z");
  await expect(uses(page)).toHaveCount(2);

  // Found again, it is not missing any more, and the list is whole.
  await gone.click();
  const chooser = page.waitForEvent("filechooser");
  await choose(page, "丢了.png", "重新找到文件…");
  await (await chooser).setFiles({ name: "丢了.png", mimeType: "image/png", buffer: PNG });
  await expect(gone).toHaveCount(0);
  await expect(items(page)).toHaveCount(3);
  await expect(item(page, "丢了.png").locator("img")).toBeVisible();
});

test("opens the code of a scene, which has no tab before that", async ({ page }) => {
  await open(page);
  await expect(tab(page, "code")).toHaveCount(0);
  await newAsset(page, "场景");
  await choose(page, "场景 1", "打开代码");
  const code = content(page, "code");
  await expect(tab(page, "code")).toHaveText("代码");
  await expect(code.locator(".view-lines")).toBeVisible({ timeout: 30_000 });
  await expect(code.getByRole("tab")).toHaveText(["index.html"]);
  await choose(page, "场景 1", "详细信息");
  await expect(nameOf(page)).toHaveValue("场景 1");
  await expect(details(page).getByRole("button", { name: "打开代码" })).toBeVisible();
});

test("drags onto the timeline, also what comes with the editor", async ({ page }) => {
  await open(page);
  const area = content(page, "timeline").getByRole("group", { name: "时间轴" });
  await expect(clips(page)).toHaveCount(4);
  await item(page, "封面.png").dragTo(area, { targetPosition: { x: 700, y: 50 } });
  await expect(clips(page)).toHaveCount(5);
  // Dropped right on a clip of the first video track, in the upper half: on a new track above it.
  await expect(selected(page)).toHaveAttribute("aria-label", /^封面\.png，视频 2，/);

  // An effect goes on the clip it is dropped on.
  await builtIn(page, "效果");
  const first = clips(page).first();
  await expect(first).not.toHaveAttribute("data-effects");
  const box = await first.boundingBox();
  if (!box) throw new Error("no clip");
  await item(page, "亮度").dragTo(area, {
    targetPosition: {
      x: box.x + box.width / 2 - ((await area.boundingBox())?.x ?? 0),
      y: box.y + box.height / 2 - ((await area.boundingBox())?.y ?? 0),
    },
  });
  await expect(first).toHaveAttribute("data-effects", "1");
});

test("closes groups, and keeps them closed", async ({ page }) => {
  await open(page);
  const pictures = panel(page).getByRole("button", { name: "图片" });
  await expect(pictures).toHaveAttribute("aria-expanded", "true");
  await pictures.click();
  await expect(pictures).toHaveAttribute("aria-expanded", "false");
  await expect(item(page, "封面.png")).toHaveCount(0);
  await expect(item(page, "配音.wav")).toBeVisible();
  // The keyboard opens it again.
  await pictures.focus();
  await page.keyboard.press("Enter");
  await expect(item(page, "封面.png")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(item(page, "封面.png")).toHaveCount(0);
  // What is shown from elsewhere comes out of a closed group.
  await side(page, "内置");
  await side(page, "本项目");
  await expect(pictures).toHaveAttribute("aria-expanded", "false");
});

test("sorts, and shows a list with more words, and stays that way", async ({ page }) => {
  await open(page);
  await bringIn(
    page,
    { name: "长的.wav", mimeType: "audio/wav", buffer: wav(9) },
    { name: "短的.wav", mimeType: "audio/wav", buffer: wav(1) },
  );
  await expect(items(page)).toHaveCount(5);
  await showAs(page, "不分组");
  const names = async () =>
    (await items(page).allInnerTexts()).map((text) => /\S+\.(?:png|wav)/.exec(text)?.[0]);
  // What came in last first.
  expect((await names()).slice(0, 2).toSorted()).toEqual(["短的.wav", "长的.wav"]);
  await showAs(page, "长的在前");
  expect((await names()).slice(0, 3)).toEqual(["长的.wav", "配音.wav", "短的.wav"]);
  await showAs(page, "按名字");
  await expect
    .poll(names)
    .toEqual(["长的.wav", "丢了.png", "短的.wav", "封面.png", "配音.wav"].toSorted(byName));
  await showAs(page, "列表");
  await expect(item(page, "长的.wav")).toContainText("0:09");
  const boxes = await Promise.all((await items(page).all()).map((each) => each.boundingBox()));
  // One under the other.
  expect(new Set(boxes.map((box) => Math.round(box?.x ?? 0))).size).toBe(1);
  await panel(page).screenshot(shot("library-list.png"));
  await page.reload();
  await showTab(page, "assets");
  await expect(item(page, "长的.wav")).toContainText("0:09");
  await expect(panel(page).getByRole("group", { name: "全部" })).toBeVisible();
});

const byName = (a: string, b: string) => a.localeCompare(b, "zh-CN");

test("several are chosen with Ctrl and Shift, and go together", async ({ page }) => {
  await open(page);
  await showAs(page, "不分组");
  await bringIn(page, { name: "音效.wav", mimeType: "audio/wav", buffer: wav(1) });
  await expect(items(page)).toHaveCount(4);
  await item(page, "配音.wav").click({ modifiers: ["ControlOrMeta"] });
  await item(page, "音效.wav").click({ modifiers: ["ControlOrMeta"] });
  const chosen = panel(page).locator('[role="option"][aria-selected="true"]');
  await expect(chosen).toHaveCount(2);
  await panel(page).screenshot(shot("library-several.png"));

  // Tags for all of them, as one step.
  await choose(page, "音效.wav", "加标签…");
  await page.getByRole("textbox", { name: "给 2 个素材加标签" }).fill("声音");
  await page.keyboard.press("Enter");
  await panel(page).getByRole("searchbox", { name: "搜索素材" }).fill("声音");
  await expect(items(page)).toHaveCount(2);
  await panel(page).getByRole("searchbox", { name: "搜索素材" }).fill("");

  // Dragged together, one goes after the other, as one step.
  await expect(chosen).toHaveCount(2);
  const area = content(page, "timeline").getByRole("group", { name: "时间轴" });
  await item(page, "音效.wav").dragTo(area, { targetPosition: { x: 700, y: 120 } });
  await expect(clips(page)).toHaveCount(6);
  await expect(selected(page)).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(clips(page)).toHaveCount(4);

  // All of them with Ctrl+A, and Escape leaves one.
  await item(page, "配音.wav").click({ modifiers: ["ControlOrMeta"] });
  await page.keyboard.press("Control+a");
  await expect(chosen).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(chosen).toHaveCount(1);
});

test("what was used lately keeps its place while people use more", async ({ page }) => {
  await open(page);
  const recent = panel(page).getByRole("group", { name: "最近用过" });
  await expect(recent).toHaveCount(0);
  const at = async () => (await item(page, "配音.wav").boundingBox())?.y;
  const before = await at();
  await item(page, "封面.png").click();
  await expect(clips(page)).toHaveCount(5);
  expect(await at()).toBe(before);
  // It is there once people come back, in one row that stays as high.
  await side(page, "内置");
  await side(page, "本项目");
  await expect(recent.getByRole("option")).toHaveText([/封面\.png/]);
  const now = await at();
  await item(page, "配音.wav").click();
  await expect(clips(page)).toHaveCount(6);
  expect(await at()).toBe(now);
});
