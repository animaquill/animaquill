import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createProject, writeProject } from "@animaquill/schema";
import type { Download, Page } from "@playwright/test";
import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import { clips, colorAt, expectColor, goTo, near, row, type Color } from "./property-helpers.ts";
import { chooseFolder } from "./scene-support.ts";
import { content, expect, needsDevPage, resourcesIn, showTab, tab, test } from "./support.ts";

/**
 * Pictures other than photos: drawings (SVG), which are sharp at any size and cannot do anything,
 * and images that move (GIF and the like), which go by the clock of their clip. And those that only
 * some browsers have, or none.
 */

const RED: Color = [255, 0, 0];
const GREEN: Color = [0, 255, 0];
const BLUE: Color = [0, 0, 255];
/** AVIF and video are not exact. */
const LOSSY = 24;

/**
 * A drawing is read by a parser, into a document that shows nowhere and has the policy of the page:
 * the browser says in the console what of it does not work there, its styles too. What people see is
 * an image made of it, where they do.
 */
const quietAboutReading = (problems: string[]) => {
  const inline =
    /^(?:Applying inline style|Executing inline event handler) violates|^CSP violation: \S+ inline$/;
  problems.splice(0, problems.length, ...problems.filter((text) => !inline.test(text)));
};

const TYPES: Readonly<Record<string, string>> = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  // As a system without a type for it says.
  ico: "",
  png: "image/png",
  svg: "image/svg+xml",
  tiff: "image/tiff",
  webp: "image/webp",
};
const bytesOf = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const fixture = (name: string) => ({
  name,
  mimeType: TYPES[name.split(".").at(-1) as string] ?? "",
  buffer: bytesOf(name),
});

const items = (page: Page) => resourcesIn(page, "assets");
const item = (page: Page, name: string) => items(page).filter({ hasText: name });

async function importFiles(
  page: Page,
  files: readonly { name: string; mimeType: string; buffer: Buffer }[],
) {
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入" }).click();
  await (await chooser).setFiles([...files]);
}

interface Placed {
  readonly file: string;
  readonly start: string;
  readonly duration: string;
  readonly more?: object;
}

/** A project in a folder with these files, one after the other on a track. */
function project(placed: readonly Placed[], size = { width: 640, height: 360 }): string {
  const format = { id: "f", name: "画幅", ...size, fps: "30" };
  const files = writeProject(createProject({ name: "图片", format }));
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string);
  timeline.sections = [{ ...timeline.sections[0], duration: "4" }];
  timeline.tracks[0].clips = placed.map(({ file, start, duration, more }) => ({
    id: `clip_${file.replace(".", "_")}`,
    start,
    duration,
    source: { kind: "image", media: { asset: file.replace(".", "_") } },
    ...more,
  }));
  files.set(path, JSON.stringify(timeline));
  const assets = placed.map(({ file }) => [
    file.replace(".", "_"),
    {
      name: file,
      kind: "image",
      path: `assets/${file}`,
      storage: "local",
      info: { width: 64, height: 36, ...(file.startsWith("moving") && { duration: "1" }) },
    },
  ]);
  files.set("assets.json", JSON.stringify({ assets: Object.fromEntries(assets) }));
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-pictures-")), "项目");
  const write = (name: string, bytes: string | Buffer) => {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), bytes);
  };
  for (const [name, text] of files) write(name, text);
  for (const { file } of placed) write(`assets/${file}`, bytesOf(file));
  return root;
}

async function openProject(page: Page, folder: string) {
  await chooseFolder(page, folder);
  await expect(tab(page, "preview")).toBeVisible();
}

const read = async (download: Download) => {
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
};

/** The frame at the playhead as the export makes it. */
async function exportFrame(page: Page): Promise<Buffer> {
  const download = page.waitForEvent("download");
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "导出当前画面（PNG）", exact: true })
    .click();
  return read(await download);
}

/** Colors of a picture at places in it, by its pixels. */
const colorsIn = (page: Page, picture: Buffer, places: readonly (readonly [number, number])[]) =>
  page.evaluate(
    async ({ base64, at }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      context?.drawImage(bitmap, 0, 0);
      return at.map(([x, y]) => [
        ...(context?.getImageData(x as number, y as number, 1, 1).data ?? []),
      ]);
    },
    { base64: picture.toString("base64"), at: places },
  );

/** The color that is most of each frame of the video that a project comes out as: 红, 绿 or 蓝. */
async function exportedColors(page: Page, folder: string): Promise<string> {
  await page.context().addInitScript(() => {
    Object.assign(window, {
      showSaveFilePicker: async ({ suggestedName }: { suggestedName: string }) =>
        (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true }),
    });
  });
  await page.reload();
  await openProject(page, folder);
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "导出…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("存到").selectOption("ask");
  await dialog.getByRole("button", { name: "导出", exact: true }).click();
  const list = page.getByRole("list", { name: "导出列表" });
  await page
    .getByRole("contentinfo")
    .getByRole("button", { name: /正在导出|导出：/u })
    .first()
    .click();
  await expect(list.getByRole("listitem").first()).toHaveAttribute("data-status", "done", {
    timeout: 90_000,
  });
  const base64 = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    for await (const [name, handle] of root.entries()) {
      if (!name.endsWith(".mp4")) continue;
      const bytes = new Uint8Array(
        await (await (handle as FileSystemFileHandle).getFile()).arrayBuffer(),
      );
      return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
    }
    return "";
  });
  const input = new Input({
    source: new BufferSource(Buffer.from(base64, "base64")),
    formats: ALL_FORMATS,
  });
  const track = await input.getPrimaryVideoTrack();
  const config = await track?.getDecoderConfig();
  if (!track || !config) throw new Error("No video");
  const packets = [];
  for await (const { data, type, timestamp } of new EncodedPacketSink(track).packets())
    packets.push({ data: Buffer.from(data).toString("base64"), type, timestamp });
  const description = config.description as Uint8Array | undefined;
  const colors = await page.evaluate(
    async ({ packets: all, codec, extra }) => {
      const bytes = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
      const found: [number, string][] = [];
      const canvas = new OffscreenCanvas(1, 1);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const decoder = new VideoDecoder({
        output(frame) {
          context?.drawImage(frame, 100, 100, 1, 1, 0, 0, 1, 1);
          const [red = 0, green = 0, blue = 0] = context?.getImageData(0, 0, 1, 1).data ?? [];
          const most = Math.max(red, green, blue);
          const name = most === red ? "红" : most === green ? "绿" : "蓝";
          found.push([frame.timestamp, name]);
          frame.close();
        },
        error: (error) => console.warn(error),
      });
      decoder.configure({ codec, ...(extra && { description: bytes(extra) }) });
      for (const { data, type, timestamp } of all)
        decoder.decode(
          new EncodedVideoChunk({ data: bytes(data), type, timestamp: timestamp * 1e6 }),
        );
      await decoder.flush();
      return found.toSorted(([a], [b]) => a - b).map(([, name]) => name);
    },
    {
      packets,
      codec: config.codec,
      extra: description && Buffer.from(description).toString("base64"),
    },
  );
  return colors.join("");
}

test.describe("bringing them in", () => {
  test("takes all that this browser can decode, with their size", async ({ page, devPage }) => {
    test.skip(!devPage, needsDevPage("window.aqState"));
    const sizes: Readonly<Record<string, string>> = {
      "moving.avif": "64×36",
      "moving.gif": "64×36",
      "moving.png": "64×36",
      "moving.webp": "64×36",
      "still.avif": "64×36",
      "still.bmp": "64×36",
      "still.ico": "32×32",
      "sized.svg": "64×36",
      "viewbox.svg": "160×90",
      "bare.svg": "300×150",
    };
    await importFiles(page, Object.keys(sizes).map(fixture));
    await expect(items(page)).toHaveCount(Object.keys(sizes).length, {
      timeout: 30_000,
    });
    const known = await page.evaluate(() => {
      const state = (window as unknown as { aqState: () => never }).aqState() as {
        assets: Record<
          string,
          {
            name?: string;
            kind: string;
            info?: { width: number; height: number; duration?: string };
          }
        >;
      };
      return Object.values(state.assets).map(({ name, kind, info }) => [
        name,
        `${kind} ${info?.width}×${info?.height} ${info?.duration ?? "静止"}`,
      ]);
    });
    // Only those that move have a length.
    const wanted = Object.entries(sizes).map(([name, size]) => [
      name,
      `image ${size} ${name.startsWith("moving") ? "1" : "静止"}`,
    ]);
    expect(Object.fromEntries(known)).toEqual(Object.fromEntries(wanted));
    await expect(item(page, "moving.webp")).toContainText("0:01");
    await expect(item(page, "still.bmp")).not.toContainText("0:0");
  });

  test("takes drawings copied out of a page, and tells them by what is in them", async ({
    page,
    problems,
  }) => {
    // Neither namespace is there: HTML does without.
    const copied = `<svg viewBox="0 0 16 9"><defs><rect id="a" width="16" height="9" fill="#00ff00"/></defs>
      <use xlink:href="#a"/></svg>`;
    const moving = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="36"><rect width="64"
      height="36" fill="#0000ff"><animate attributeName="x" to="64" dur="1s"/></rect></svg>`;
    await importFiles(page, [
      { name: "图标.svg", mimeType: TYPES["svg"] as string, buffer: Buffer.from(copied) },
      { name: "其实是图形.png", mimeType: TYPES["png"] as string, buffer: Buffer.from(moving) },
    ]);
    await expect(items(page)).toHaveCount(2);
    await item(page, "图标.svg").dblclick();
    await expect(clips(page)).toHaveCount(1);
    await expectColor(page, 960, 540, GREEN);
    await goTo(page, "0:00/00");
    await item(page, "其实是图形.png").dblclick();
    await expect(clips(page)).toHaveCount(2);
    await showTab(page, "problems");
    await expect(content(page, "problems")).toContainText("这张 SVG 里有动画，当图片用时不会动");
    quietAboutReading(problems);
  });

  test("says what to do with those that no browser decodes", async ({ page }) => {
    const heic = Buffer.from("\0\0\0\u0018ftypheic\0\0\0\0mif1heic", "latin1");
    await importFiles(page, [
      { name: "照片.heic", mimeType: "", buffer: heic },
      fixture("still.tiff"),
      { name: "海报.psd", mimeType: "", buffer: Buffer.from("8BPS\0\u0001", "latin1") },
      { name: "坏的.svg", mimeType: TYPES["svg"] as string, buffer: Buffer.from("<svg><g></svg>") },
      fixture("still.bmp"),
    ]);
    await page.getByRole("button", { name: "看是哪些" }).click();
    for (const why of [
      "是 HEIC 格式，这个浏览器读不了。转成 JPG 或 PNG 再导入。",
      "是 TIFF 格式，这个浏览器读不了。转成 JPG 或 PNG 再导入。",
      "是 PSD 格式，这个浏览器读不了。转成 JPG 或 PNG 再导入。",
      "不是完整的 SVG。重新导出一份再导入。",
    ])
      await expect(page.getByText(why)).toBeVisible();
    await expect(items(page)).toHaveCount(1);
  });
});

test.describe("images that move", () => {
  test("play on the timeline as long as they are, and go round when they are made longer", async ({
    page,
    devPage,
  }) => {
    test.skip(!devPage, needsDevPage("window.aqState"));
    await importFiles(page, [fixture("moving.gif")]);
    const card = item(page, "moving.gif");
    // Its frames stand still on the card, and it plays under the pointer.
    await expect(card.locator("canvas")).toBeVisible({ timeout: 30_000 });
    await card.hover();
    await expect(card.locator("img")).toBeVisible();
    await page.mouse.move(2, 2);
    await expect(card.locator("img")).toHaveCount(0);

    await card.dblclick();
    await expect(clips(page)).toHaveCount(1);
    await showTab(page, "properties");
    const loop = row(page, "循环").getByRole("switch");
    await expect(loop).toHaveAttribute("aria-checked", "true");
    const clip = () =>
      page.evaluate(() => {
        const state = (window as unknown as { aqState: () => never }).aqState() as {
          timelines: Record<string, { clips: Record<string, object> }>;
        };
        return Object.values(state.timelines["main"]?.clips ?? {})[0];
      });
    expect(await clip()).toMatchObject({ duration: "1", loop: true });
    await loop.click();
    await expect(loop).toHaveAttribute("aria-checked", "false");
    expect(await clip()).not.toHaveProperty("loop");
    await page.keyboard.press("Control+z");
    await expect(loop).toHaveAttribute("aria-checked", "true");
  });

  for (const file of ["moving.gif", "moving.webp", "moving.png", "moving.avif"]) {
    test.describe(file, () => {
      test.use({ withProject: false });
      test("shows the frame of each moment, in the preview and in an export", async ({ page }) => {
        const within = file.endsWith("avif") ? LOSSY : 2;
        await openProject(
          page,
          project([{ file, start: "0", duration: "2.5", more: { loop: true } }]),
        );
        const moments: readonly (readonly [string, Color])[] = [
          ["0:00/00", RED],
          ["0:00/06", GREEN],
          ["0:00/14", GREEN],
          ["0:00/15", BLUE],
          ["0:00/29", BLUE],
          // It starts over.
          ["0:01/00", RED],
          ["0:02/06", GREEN],
          ["0:00/05", RED],
        ];
        for (const [time, color] of moments) {
          await goTo(page, time);
          await expectColor(page, 320, 180, color, within);
        }
        await goTo(page, "0:01/20");
        const [found] = await colorsIn(page, await exportFrame(page), [[320, 180]]);
        expect(near(found as number[], BLUE, within), String(found)).toBe(true);
      });
    });
  }

  test.describe("on a clip", () => {
    test.use({ withProject: false });

    test("starts where the clip does, and stays on the last frame without loop", async ({
      page,
    }) => {
      await openProject(
        page,
        project([{ file: "moving.gif", start: "1", duration: "2", more: { offset: "0.3" } }]),
      );
      for (const [time, color] of [
        ["0:01/00", GREEN],
        ["0:01/06", BLUE],
        ["0:02/28", BLUE],
      ] as const) {
        await goTo(page, time);
        await expectColor(page, 320, 180, color);
      }
    });

    test("can be trimmed at both edges while it is longer than its file", async ({
      page,
      devPage,
    }) => {
      test.skip(!devPage, needsDevPage("window.aqState"));
      await openProject(
        page,
        project([{ file: "moving.gif", start: "0", duration: "4", more: { loop: true } }]),
      );
      const now = () =>
        page.evaluate(() => {
          const state = (window as unknown as { aqState: () => never }).aqState() as {
            timelines: Record<
              string,
              { clips: Record<string, { start: string; duration: string; offset?: string }> }
            >;
          };
          const [clip] = Object.values(state.timelines["main"]?.clips ?? {});
          return clip && [clip.start, clip.duration, clip.offset ?? "0"].map(Number);
        });
      const box = await clips(page).first().boundingBox();
      if (!box) throw new Error("No clip");
      const y = box.y + box.height / 3;
      await page.mouse.click(box.x + box.width / 2, y);
      await showTab(page, "properties");
      const loop = row(page, "循环").getByRole("switch");
      await loop.click();
      await expect(loop).toHaveAttribute("aria-checked", "false");
      const second = box.width / 4;
      const drag = async (from: number, to: number) => {
        await page.mouse.move(from, y);
        await page.mouse.down();
        await page.mouse.move(to, y, { steps: 8 });
        await page.mouse.up();
      };
      const right = box.x + box.width - 2;
      await drag(right, right - second);
      await expect.poll(async () => (await now())?.[1]).toBeCloseTo(3, 0);
      const shorter = (await now()) as number[];
      expect(shorter[1]).toBeGreaterThan(2.8);
      await drag(box.x + 2, box.x + 2 + second);
      await expect.poll(async () => (await now())?.[0]).toBeCloseTo(1, 0);
      const [start = 0, duration = 0, offset = 0] = (await now()) as number[];
      expect(start).toBeGreaterThan(0.8);
      expect(offset).toBeCloseTo(start, 5);
      expect(start + duration).toBeCloseTo(shorter[1] as number, 5);
    });

    test("has every frame in its place in an exported video", async ({ page }) => {
      test.setTimeout(120_000);
      const colors = await exportedColors(
        page,
        project([{ file: "moving.gif", start: "0", duration: "4", more: { loop: true } }]),
      );
      // At 30 frames a second: 0.2, 0.3 and 0.5 seconds, four times.
      const once = ["红".repeat(6), "绿".repeat(9), "蓝".repeat(15)].join("");
      expect(colors).toBe(once.repeat(4));
    });

    test("goes round at twice its speed, every frame in its place", async ({ page }) => {
      test.setTimeout(180_000);
      const more = { loop: true, time: { speed: 2 } };
      const folder = project([{ file: "moving.gif", start: "0", duration: "4", more }]);
      // Each frame of the picture is 1/15 of a second of the file, which has 0.2, 0.3 and 0.5.
      const once = ["红".repeat(3), "绿".repeat(5), "蓝".repeat(7)].join("");
      expect(await exportedColors(page, folder)).toBe(once.repeat(8));
      const colors: Readonly<Record<string, Color>> = { 红: RED, 绿: GREEN, 蓝: BLUE };
      // Twice around, and at the end of it all.
      for (const frame of [...Array(30).keys(), 104, 105, 119]) {
        await goTo(page, `0:0${Math.floor(frame / 30)}/${String(frame % 30).padStart(2, "0")}`);
        await expectColor(page, 320, 180, colors[once[frame % 15] as string] as Color);
      }
    });
  });
});

test.describe("drawings", () => {
  test.use({ withProject: false });

  test("are sharp in 4K, and an export is what the preview shows", async ({ page }) => {
    const size = { width: 3840, height: 2160 };
    await openProject(page, project([{ file: "viewbox.svg", start: "0", duration: "4" }], size));
    await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
    await page.getByRole("radio", { name: /^全分辨率/ }).click();
    await expectColor(page, 100, 100, RED);
    // The colors meet in the middle, from one pixel to the next: made larger from 160 pixels
    // across, there would be 24 of something in between.
    const places = [1900, 1917, 1918, 1921, 1922, 1940].map((x) => [x, 1000] as const);
    const wanted = [RED, RED, RED, BLUE, BLUE, BLUE];
    const file = await colorsIn(page, await exportFrame(page), places);
    expect(file.map((color, index) => near(color, wanted[index] as Color))).toEqual(
      wanted.map(() => true),
    );
    for (const [index, [x, y]] of places.entries())
      expect(near(await colorAt(page, x, y), file[index] as never), `${x}`).toBe(true);
  });

  test("run nothing and load nothing, and can be exported whatever is in them", async ({
    page,
    problems,
  }) => {
    const asked: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("outside.example")) asked.push(request.url());
    });
    await openProject(page, project([{ file: "unsafe.svg", start: "0", duration: "4" }]));
    // The half with HTML, and the one without: not moving, it shows in full.
    await expectColor(page, 100, 100, BLUE);
    await expectColor(page, 500, 100, GREEN);
    // Nor the sign of a broken image, where the picture from outside would be.
    await expectColor(page, 340, 40, GREEN);
    const file = await colorsIn(page, await exportFrame(page), [
      [100, 100],
      [500, 100],
    ]);
    expect(near(file[0] as number[], BLUE)).toBe(true);
    expect(near(file[1] as number[], GREEN)).toBe(true);
    expect(asked).toEqual([]);

    await showTab(page, "problems");
    await expect(content(page, "problems")).toContainText("要用字体“没有这个字体”，这台电脑上没有");
    await expect(content(page, "problems")).toContainText("引用了别的图片文件，画面里不显示");
    await expect(content(page, "problems")).toContainText("这张 SVG 里有动画，当图片用时不会动");
    quietAboutReading(problems);
  });

  test("and images that move are what AI sees", async ({ page }) => {
    test.setTimeout(120_000);
    const results: string[] = [];
    const pictures: string[] = [];
    const answers = [
      { name: "aq_project_status", input: {} },
      { name: "aq_render_frames", input: { times: ["0.6", "2"] } },
    ];
    let turn = 0;
    await page.route(ANTHROPIC, async (route) => {
      const answer = (body: string) =>
        route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
          body,
        });
      if (isConnectionTest(route)) return answer(anthropicSays("OK"));
      const { messages } = route.request().postDataJSON() as {
        messages: { content: { type: string; content?: unknown }[] | string }[];
      };
      const last = messages.at(-1)?.content;
      const result = Array.isArray(last) && last.findLast(({ type }) => type === "tool_result");
      if (result) {
        results.push(JSON.stringify(result.content));
        if (Array.isArray(result.content))
          for (const part of result.content as { source?: { data: string } }[])
            if (part.source) pictures.push(part.source.data);
      }
      const next = answers[turn];
      turn += 1;
      return answer(
        next
          ? anthropicCalls([next]).replaceAll("toolu_", `toolu_${turn}_`)
          : anthropicSays("看过了。"),
      );
    });
    await openProject(
      page,
      project([
        { file: "moving.gif", start: "0", duration: "1" },
        { file: "sized.svg", start: "1", duration: "3" },
      ]),
    );
    await addAnthropic(page, "sk-ant-test-0123456789abcdefSECRET", "claude-test");
    await closeSettings(page);
    await showTab(page, "chat");
    const box = content(page, "chat").getByRole("textbox", { name: /给 AI 发消息/ });
    await box.fill("看看画面");
    await box.press("Enter");
    await expect(content(page, "chat").getByTestId("chat-answer")).toHaveText("看过了。", {
      timeout: 60_000,
    });
    expect(results[0]).toMatch(/moving\.gif\W+ image \(moving\) path=\S+ 1s 64x36/);
    expect(results[0]).toMatch(/sized\.svg\W+ image path=\S+ 64x36/);
    expect(pictures).toHaveLength(2);
    const [moving, drawing] = pictures.map((data) => Buffer.from(data, "base64"));
    const [blue] = await colorsIn(page, moving as Buffer, [[300, 200]]);
    expect(near(blue as number[], BLUE, LOSSY)).toBe(true);
    const sides = await colorsIn(page, drawing as Buffer, [
      [200, 200],
      [800, 200],
    ]);
    expect(near(sides[0] as number[], RED, LOSSY)).toBe(true);
    expect(near(sides[1] as number[], BLUE, LOSSY)).toBe(true);
  });
});
