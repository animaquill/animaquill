import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page, Route } from "@playwright/test";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import { askInput, askLine } from "./ask-support.ts";
import { dialog, footer, installChosen, privateText } from "./folder-support.ts";
import { clips, goTo, keyButton, panel as properties, row, typeInto } from "./property-helpers.ts";
import { exported } from "./speed-support.ts";
import { askBox } from "./start-support.ts";
import {
  chooseFromMenu,
  content,
  devPageOnly,
  expect,
  pickScene,
  resourcesIn,
  showTab,
  tab,
  test,
  waitSaved,
} from "./support.ts";

/**
 * The whole way of a video, as people go it the first time: one sentence, what AI makes of it,
 * their own files, a scene, titles and captions, cutting, a place where AI changes one thing, the
 * file, and the project once more after a reload and in a folder. The parts have tests of their
 * own; this one is about each being there for the next.
 */

devPageOnly("window.aqState");
test.use({
  folders: true,
  withProject: false,
  actionTimeout: 15_000,
  viewport: { width: 1440, height: 900 },
  launchOptions: { args: ["--enable-experimental-web-platform-features"] },
});
test.setTimeout(240_000);

const NAME = "讲讲海水为什么是咸的";
/** Where the folder goes, in the one people choose. */
const PLACE = `选的/${NAME}`;
const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));
const SRT =
  "1\n00:00:00,500 --> 00:00:01,500\n海水是咸的\n\n2\n00:00:02,000 --> 00:00:03,000\n盐从哪里来\n";

interface Clip {
  readonly name?: string;
  readonly track: string;
  readonly start: string;
  readonly duration: string;
  readonly source: Readonly<Record<string, unknown>> & { readonly kind: string };
  readonly properties?: Readonly<Record<string, unknown>>;
}
interface Timeline {
  readonly clips: Readonly<Record<string, Clip>>;
  readonly tracks: Readonly<Record<string, { readonly kind: string }>>;
}
interface State {
  readonly assets?: Readonly<Record<string, { readonly name: string; readonly kind: string }>>;
  readonly scenes: Readonly<Record<string, unknown>>;
  readonly timelines: { readonly main: Timeline };
}

/** The project as it is: every step is checked in it, not only on the page. */
const project = (page: Page): Promise<State> =>
  page.evaluate(() => (window as unknown as { aqState(): State }).aqState());
const clipList = async (page: Page) => Object.values((await project(page)).timelines.main.clips);
const named = async (page: Page, name: string) =>
  (await clipList(page)).filter((clip) => clip.name === name);

const stage = (page: Page) =>
  content(page, "timeline").getByRole("group", { name: "时间轴", exact: true });
const clip = (page: Page, name: string) =>
  clips(page).and(page.getByRole("option", { name: new RegExp(`^${name}`) }));

/** Clicks a clip near its start, below the blocks of its transitions. */
async function pick(page: Page, name: string, at = 0, more = false) {
  await showTab(page, "timeline");
  const box = await clip(page, name).nth(at).boundingBox();
  if (!box) throw new Error(`No clip ${name}`);
  if (more) await page.keyboard.down("Shift");
  await page.mouse.click(box.x + Math.min(20, box.width / 2), box.y + box.height / 2 + 6);
  if (more) await page.keyboard.up("Shift");
}

const color = (name: string, start: string, value: string) => ({
  op: "clip.add",
  timeline: "main",
  track: "ai",
  name,
  start,
  duration: "3",
  source: { kind: "color", color: value },
});

/** Answers as a model that makes the first version, then changes what people point at. */
async function pretendModel(page: Page) {
  let round = 0;
  const fulfil = (route: Route, body: string) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body: body.replaceAll("toolu_", `toolu_${round}_`),
    });
  await page.route(ANTHROPIC, async (route) => {
    if (isConnectionTest(route)) return route.fallback();
    const asked = route.request().postDataJSON() as {
      tools?: unknown;
      messages: { role: string; content: unknown }[];
    };
    if (asked.tools === undefined) return fulfil(route, anthropicSays("海水"));
    round += 1;
    const last = JSON.stringify(asked.messages.at(-1));
    if (last.includes("tool_result")) return fulfil(route, anthropicSays("改好了。"));
    if (last.includes("短一点")) {
      const [id] = Object.entries((await project(page)).timelines.main.clips).find(
        ([, { name }]) => name === "提问",
      ) ?? [""];
      const operations = [
        { op: "clip.update", timeline: "main", clip: id, changes: { name: "短的提问" } },
      ];
      const calls = [{ name: "aq_edit", input: { summary: "改名", operations } }];
      return fulfil(route, anthropicCalls(calls));
    }
    if (last.includes("Plan first")) {
      const steps = [
        { text: "先抛问题", from: "0", to: "3" },
        { text: "再讲来历", from: "3", to: "6" },
      ];
      const input = { kind: "plan", title: "海水为什么是咸的", steps, length: "6" };
      return fulfil(route, anthropicCalls([{ name: "aq_propose", input }]));
    }
    const operations = [
      { op: "track.add", timeline: "main", id: "ai", kind: "video", name: "画面" },
      color("提问", "0", "#123456"),
      color("来历", "3", "#654321"),
    ];
    return fulfil(
      route,
      anthropicCalls([{ name: "aq_edit", input: { summary: "先搭两段", operations } }]),
    );
  });
}

async function importFiles(
  page: Page,
  files: readonly { name: string; mimeType: string; buffer: Buffer }[],
) {
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入", exact: true }).click();
  await (await chooser).setFiles([...files]);
}

test("from one sentence to a file, and on after a reload and in a folder", async ({ page }) => {
  await installChosen(page);
  await page.addInitScript(() => {
    const pickFile = async () =>
      (await navigator.storage.getDirectory()).getFileHandle("chosen-video", { create: true });
    Object.assign(window, { showSaveFilePicker: pickFile });
  });
  await page.reload();

  await test.step("one sentence, and AI makes a first version", async () => {
    await pretendModel(page);
    await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
    await closeSettings(page);
    const words = askBox(page).getByRole("textbox", { name: "你想做一个什么视频？" });
    await words.fill(NAME);
    await words.press("Enter");
    await expect(page).toHaveTitle(`${NAME} - AnimaQuill`);
    // A plan first, which people take as it is.
    await content(page, "chat")
      .getByRole("button", { name: "按这个做" })
      .click({ timeout: 20_000 });
    await expect.poll(async () => (await clipList(page)).length, { timeout: 20_000 }).toBe(2);
  });

  await test.step("their own files", async () => {
    await importFiles(page, [
      { name: "采访.mp4", mimeType: "video/mp4", buffer: fixture("clip.mp4") },
      { name: "图.svg", mimeType: "image/svg+xml", buffer: fixture("sized.svg") },
      { name: "动图.png", mimeType: "image/png", buffer: fixture("moving.png") },
      { name: "配乐.mp3", mimeType: "audio/mpeg", buffer: fixture("tone.mp3") },
    ]);
    await expect
      .poll(async () => Object.values((await project(page)).assets ?? {}).map(({ name }) => name))
      .toEqual(expect.arrayContaining(["采访.mp4", "图.svg", "动图.png", "配乐.mp3"]));
    await importFiles(page, [{ name: "旁白.srt", mimeType: "", buffer: Buffer.from(SRT) }]);
    await expect
      .poll(async () => (await clipList(page)).map(({ source }) => source["text"]))
      .toEqual(expect.arrayContaining(["海水是咸的", "盐从哪里来"]));
    for (const name of ["采访.mp4", "配乐.mp3"]) {
      await showTab(page, "assets");
      await goTo(page, "0:06/00");
      await resourcesIn(page, "assets").filter({ hasText: name }).first().dblclick();
      await expect.poll(async () => (await named(page, name)).length).toBeGreaterThan(0);
    }
  });

  await test.step("a scene from a template, with their own words", async () => {
    await showTab(page, "assets");
    await content(page, "assets").getByRole("button", { name: "新建", exact: true }).click();
    await page.getByRole("menuitem", { name: "场景", exact: true }).click();
    await pickScene(page, "标题开场");
    const title = properties(page).getByRole("textbox", { name: "标题", exact: true });
    await expect(title).toBeFocused();
    await page.keyboard.type("海水为什么是咸的");
    await expect(title).toHaveValue("海水为什么是咸的");
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => {
        const scenes = (await clipList(page)).filter(({ source }) => source.kind === "scene");
        return JSON.stringify(scenes);
      })
      .toContain("海水为什么是咸的");
  });

  await test.step("a title", async () => {
    await goTo(page, "0:01/00");
    await showTab(page, "timeline");
    await stage(page).focus();
    await page.keyboard.press("t");
    await page.keyboard.type("先想一想");
    await page.keyboard.press("Escape");
    await expect
      .poll(async () => (await clipList(page)).map(({ source }) => source["text"]))
      .toContain("先想一想");
  });

  await test.step("cut, transition, speed, keyframes", async () => {
    // All of it to be seen at once. Pressed where it already is, the key goes back to before.
    await showTab(page, "timeline");
    await expect(async () => {
      await stage(page).focus();
      await page.keyboard.press("\\");
      for (const name of ["提问", "标题开场"])
        await expect(clip(page, name)).toHaveCount(1, { timeout: 1000 });
    }).toPass();
    await pick(page, "来历");
    await goTo(page, "0:04/15");
    await stage(page).focus();
    await page.keyboard.press("Control+k");
    await expect.poll(async () => (await named(page, "来历")).length).toBe(2);

    await pick(page, "提问");
    await pick(page, "来历", 0, true);
    await showTab(page, "transitions");
    await content(page, "transitions")
      .getByRole("option", { name: "叠化", exact: true })
      .first()
      .click();
    await expect
      .poll(async () => JSON.stringify((await project(page)).timelines.main))
      .toContain('"transition":{"type":"fade"');

    await pick(page, "采访.mp4");
    await page.keyboard.press("Shift+R");
    await page.keyboard.type("1.5");
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await named(page, "采访.mp4")).map(({ duration }) => duration))
      .toEqual(["4/3", "4/3"]);

    await pick(page, "先想一想");
    await showTab(page, "properties");
    await goTo(page, "0:01/00");
    await keyButton(page, "不透明度").click();
    await goTo(page, "0:02/00");
    await typeInto(row(page, "不透明度").getByRole("spinbutton"), "20");
    await expect
      .poll(async () => {
        const [title] = (await clipList(page)).filter(
          ({ source }) => source["text"] === "先想一想",
        );
        return (title?.properties?.["opacity"] as { keys?: unknown[] } | undefined)?.keys?.length;
      })
      .toBe(2);
  });

  await test.step("AI changes one thing right there, and it is taken back", async () => {
    await pick(page, "提问");
    await page.keyboard.press("Control+i");
    await expect(askInput(page)).toBeFocused();
    await page.keyboard.type("名字短一点");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await named(page, "短的提问")).length).toBe(1);
    await askLine(page).getByRole("button", { name: "撤销" }).click();
    await expect.poll(async () => (await named(page, "提问")).length).toBe(1);
    // Only that: what people did before is still there.
    expect(await named(page, "来历")).toHaveLength(2);
  });

  await test.step("play, and the file", async () => {
    await goTo(page, "0:00/00");
    await content(page, "preview").getByRole("button", { name: "播放", exact: true }).click();
    const time = page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });
    await expect(time).toContainText("0:01/");
    await content(page, "preview").getByRole("button", { name: "暂停", exact: true }).click();
    const file = await exported(page);
    const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
    const video = await input.getPrimaryVideoTrack();
    expect([video?.displayWidth, video?.displayHeight]).toEqual([1920, 1080]);
    expect(await input.getPrimaryAudioTrack()).not.toBeNull();
    const seconds = Object.values((await project(page)).timelines.main.clips).map(
      ({ start, duration }) => {
        const of = (value: string) => {
          const [n = 0, d = 1] = value.split("/").map(Number);
          return n / d;
        };
        return of(start) + of(duration);
      },
    );
    expect(await input.computeDuration()).toBeCloseTo(Math.max(...seconds), 0);
  });

  const before = await project(page);
  await test.step("all of it after a reload", async () => {
    await waitSaved(page);
    await page.reload();
    await expect(tab(page, "preview")).toBeVisible();
    expect(await project(page)).toEqual(before);
  });

  await test.step("into a folder, and on from there", async () => {
    await chooseFromMenu(page, "文件", "存到文件夹…");
    await expect(page.getByText(`“${NAME}”已存到文件夹`)).toBeVisible({ timeout: 30_000 });
    await expect(dialog(page)).toHaveCount(0);
    await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 30_000 });
    expect((await project(page)).timelines).toEqual(before.timelines);
    const count = (await clipList(page)).length;
    await pick(page, "提问");
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await clipList(page)).length).toBe(count - 1);
    await expect
      .poll(async () => (await privateText(page, `${PLACE}/timelines/main/timeline.json`)) ?? "")
      .not.toContain('"提问"');
    expect(await privateText(page, `${PLACE}/timelines/main/timeline.json`)).toContain("来历");
  });
});
