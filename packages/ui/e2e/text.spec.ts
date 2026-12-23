import { readFile } from "node:fs/promises";
import { chromium, type Download, type Frame, type Page } from "@playwright/test";
import { ALL_FORMATS, BufferSource, Input } from "mediabunny";
import { canCapture, goTo, importFolder, projectFolder } from "./scene-support.ts";
import { chooseFromMenu, content, devPageOnly, editorReady, expect, tab, test } from "./support.ts";
import { COMPUTERS, computerWith } from "./font-support.ts";

/**
 * Titles and captions on the picture: the preview, a still and a video are drawn by the same code
 * from the same plan, in the fonts of the project or the editor, never in one of the computer.
 */

devPageOnly("window.aqExecute");
test.setTimeout(180_000);

const FONT_FILES = /\/fonts\/[^/]+@\d+\.(woff2|ttf)$/;

type Properties = Readonly<Record<string, unknown>>;

interface TextClip {
  readonly id: string;
  readonly text: string;
  readonly second?: string;
  readonly emphasis?: readonly string[];
  readonly words?: readonly { readonly text: string; readonly time: string }[];
  readonly track?: string;
  readonly start?: string;
  readonly duration?: string;
  readonly properties?: Properties;
}

const run = (page: Page, type: string, params: object) =>
  page.evaluate(
    (call) => {
      const result = (
        window as unknown as {
          aqExecute(call: unknown): { readonly ok: boolean; readonly error?: unknown };
        }
      ).aqExecute(call);
      if (!result.ok) throw new Error(JSON.stringify(result.error));
    },
    { type, params: { timeline: "main", ...params } },
  );

const addTrack = (page: Page, id: string, kind: "video" | "caption") =>
  run(page, "track.add", { id, kind });

async function addTexts(page: Page, clips: readonly TextClip[]): Promise<void> {
  for (const { id, track = "words", start = "0", duration = "5", properties, ...text } of clips) {
    await run(page, "clip.add", {
      track,
      id,
      start,
      duration,
      source: { kind: "text", ...text },
      ...(properties && { properties }),
    });
  }
}

const previewFrame = async (page: Page): Promise<Frame> => {
  const element = await content(page, "preview").locator("iframe").elementHandle();
  const frame = await element?.contentFrame();
  if (!frame) throw new Error("No compositor");
  return frame;
};

const bytesOf = async (download: Download): Promise<Buffer> => readFile(await download.path());

async function exportFrame(page: Page): Promise<Buffer> {
  const download = page.waitForEvent("download");
  await chooseFromMenu(page, "文件", "导出当前帧");
  return bytesOf(await download);
}

interface Seen {
  /** The largest difference of any part of any pixel between the file and the preview. */
  readonly difference: number;
  /** How many pixels are not black, and where they are, as shares of the picture. */
  readonly ink: number;
  readonly left: number;
  readonly right: number;
  /** The rows of the picture with something in them, from and to, as shares of its height. */
  readonly rows: readonly (readonly [number, number])[];
  readonly sum: number;
}

/** What the preview shows, and how far a file is from it. */
const look = async (page: Page, png?: Buffer): Promise<Seen> =>
  (await previewFrame(page)).evaluate(async (base64) => {
    const pixelsOf = async (source: CanvasImageSource) => {
      const frame = new VideoFrame(source, { timestamp: 0 });
      const pixels = new Uint8Array(frame.allocationSize({ format: "RGBA" }));
      await frame.copyTo(pixels, { format: "RGBA" });
      frame.close();
      return pixels;
    };
    const canvas = document.querySelector("canvas") as HTMLCanvasElement;
    const { width, height } = canvas;
    const shown = await pixelsOf(canvas);
    let difference = base64 === undefined ? 0 : 255;
    if (base64 !== undefined) {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const file = await pixelsOf(await createImageBitmap(new Blob([bytes])));
      if (file.length === shown.length) {
        difference = 0;
        for (let index = 0; index < file.length; index += 1) {
          difference = Math.max(difference, Math.abs((file[index] ?? 0) - (shown[index] ?? 0)));
        }
      }
    }
    let [ink, left, right, sum] = [0, width, 0, 0];
    const rows: [number, number][] = [];
    for (let y = 0; y < height; y += 1) {
      let some = false;
      for (let x = 0; x < width; x += 1) {
        const at = (y * width + x) * 4;
        const [r = 0, g = 0, b = 0] = [shown[at], shown[at + 1], shown[at + 2]];
        sum = Math.imul(sum ^ (r | (g << 8) | (b << 16)), 0x01000193);
        if (Math.max(r, g, b) < 60) continue;
        some = true;
        ink += 1;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
      const last = rows.at(-1);
      if (!some) continue;
      if (last && last[1] === y / height) last[1] = (y + 1) / height;
      else rows.push([y / height, (y + 1) / height]);
    }
    return { difference, ink, left: left / width, right: right / width, rows, sum };
  }, png?.toString("base64"));

/** Waits until the preview shows something that stays, with its fonts. */
async function settled(page: Page): Promise<Seen> {
  let last: Seen | undefined;
  await expect
    .poll(
      async () => {
        const before = last;
        last = await look(page).catch(() => undefined);
        return last !== undefined && last.ink > 0 && last.sum === before?.sum;
      },
      { intervals: [700], timeout: 60_000 },
    )
    .toBe(true);
  return last as Seen;
}

const quality = async (page: Page, name: string) => {
  await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
  await page.getByRole("radio", { name: new RegExp(`^${name}`) }).click();
};

const at = (x: number, y: number, more: Properties = {}): Properties => ({
  "transform.x": x,
  "transform.y": y,
  ...more,
});

/** One of each of what a text can have. */
const BOARD: readonly TextClip[] = [
  {
    id: "stroke",
    text: "描边 Stroke 叠叠叠",
    properties: at(-480, -400, {
      "text.size": 90,
      "text.stroke.color": "#e0245e",
      "text.stroke.width": 10,
      "text.spacing": -0.04,
    }),
  },
  {
    id: "clear",
    text: "半透明描边 WWW",
    properties: at(480, -400, {
      "text.size": 90,
      "text.stroke.color": "#22c55e80",
      "text.stroke.width": 12,
      "text.spacing": -0.08,
    }),
  },
  {
    id: "shadow",
    text: "阴影\n第二行",
    properties: at(-600, -170, {
      "text.size": 90,
      "text.color": "#3070ff",
      "text.shadow.color": "#ffffffcc",
      "text.shadow.x": 12,
      "text.shadow.y": 12,
      "text.shadow.blur": 10,
    }),
  },
  {
    id: "block",
    text: "整块背景\n两行长短不一样",
    properties: at(0, -170, {
      "text.size": 60,
      "text.background.color": "#dc262699",
      "text.background.padding": 24,
      "text.background.radius": 24,
    }),
  },
  {
    id: "line",
    text: "每行背景\n\n中间空一行，最长",
    properties: at(560, -150, {
      "text.size": 50,
      "text.background.color": "#2563eb99",
      "text.background.shape": "line",
      "text.background.radius": 10,
    }),
  },
  {
    id: "two",
    text: "双语字幕，突出重点",
    second: "Two languages, one point",
    emphasis: ["重点", "one point"],
    properties: at(-480, 90, { "text.size": 70, "text.second.size": 44 }),
  },
  {
    id: "emoji",
    text: "表情 😀👨‍👩‍👧🇨🇳 ❤️",
    properties: at(480, 90, {
      "text.size": 80,
      "text.stroke.color": "#e0245e",
      "text.stroke.width": 6,
    }),
  },
  {
    id: "rare",
    text: "啰𬭊 ffi AVATAR To",
    properties: at(-480, 260, { "text.size": 80, "text.font": "Noto Sans SC" }),
  },
  {
    id: "leans",
    text: "斜体 Italic 得意黑",
    properties: at(480, 260, { "text.size": 80, "text.italic": true, "text.font": "得意黑" }),
  },
  {
    id: "said",
    text: "跟着声音变色",
    words: [
      { text: "跟着", time: "0" },
      { text: "声音", time: "0.5" },
      { text: "变色", time: "4" },
    ],
    properties: at(-480, 420, { "text.size": 80, "text.spoken.color": "#facc15" }),
  },
  {
    id: "turned",
    text: "转过的 Turned",
    properties: at(480, 420, { "text.size": 70, "transform.rotation": -6 }),
  },
];

/** All of them at once, each on a track of its own. */
async function addBoard(page: Page): Promise<void> {
  for (const text of BOARD) {
    await addTrack(page, `track-${text.id}`, "video");
    await addTexts(page, [{ ...text, track: `track-${text.id}` }]);
  }
}

test("texts are in a still of a frame as they are in the preview, whatever they have", async ({
  page,
}) => {
  await addBoard(page);
  await goTo(page, "0:01/00");
  await quality(page, "全分辨率");
  await settled(page);
  const png = await exportFrame(page);
  expect((await look(page, png)).difference).toBeLessThanOrEqual(2);
});

test("a text that moves, grows and turns is the same in a still", async ({ page }) => {
  await addTrack(page, "words", "video");
  const curve = (from: number, to: number) => ({
    keys: [
      { time: "0", value: from },
      { time: "3", value: to },
    ],
  });
  await addTexts(page, [
    {
      id: "moving",
      text: "一直在动 Moving",
      properties: {
        "transform.x": curve(-300, 300),
        "transform.scale": curve(0.4, 2.2),
        "transform.rotation": curve(0, 12),
        "text.stroke.color": "#e0245e",
        "text.stroke.width": 6,
        "text.color": {
          keys: [
            { time: "0", value: "#ffffff" },
            { time: "3", value: "#22c55e" },
          ],
        },
      },
    },
  ]);
  await quality(page, "全分辨率");
  for (const time of ["0:00/10", "0:01/07", "0:02/20"]) {
    await goTo(page, time);
    await settled(page);
    const png = await exportFrame(page);
    expect((await look(page, png)).difference, time).toBeLessThanOrEqual(2);
  }
});

test("lines break at the same places whatever the preview draws at", async ({ page }) => {
  await addTrack(page, "captions", "caption");
  await addTexts(page, [
    {
      id: "long",
      track: "captions",
      text: "这是一句很长的字幕，长到在任何画质下都一定要自动换行，而且每一档画质都要在同一个地方换行，Even with some words in English here。",
    },
  ]);
  await goTo(page, "0:01/00");
  const seen: Seen[] = [];
  for (const name of ["全分辨率", "1/2", "1/4"]) {
    await quality(page, name);
    seen.push(await settled(page));
  }
  const [full, ...others] = seen as [Seen, ...Seen[]];
  expect(full.rows.length).toBeGreaterThan(0);
  for (const other of others) {
    expect(Math.abs(other.left - full.left)).toBeLessThan(0.005);
    expect(Math.abs(other.right - full.right)).toBeLessThan(0.005);
    expect(Math.abs((other.rows[0]?.[0] ?? 0) - (full.rows[0]?.[0] ?? 1))).toBeLessThan(0.01);
    expect(Math.abs((other.rows.at(-1)?.[1] ?? 0) - (full.rows.at(-1)?.[1] ?? 1))).toBeLessThan(
      0.01,
    );
  }
});

test("a font with one weight is not made bolder", async ({ page }) => {
  await addTrack(page, "words", "video");
  await addTexts(page, [
    {
      id: "title",
      text: "让想法动起来 Aa1",
      properties: { "text.font": "得意黑", "text.weight": 700 },
    },
  ]);
  await goTo(page, "0:01/00");
  const bold = await settled(page);
  await run(page, "property.edit", {
    edits: [{ owner: { clip: "title" }, path: "text.weight", op: "write", time: "0", value: 400 }],
  });
  // Another picture would come within this, and here none does.
  await page.waitForTimeout(1500);
  expect((await settled(page)).sum).toBe(bold.sum);
});

test("captions are in front of every video track, also of one that is added later", async ({
  page,
}) => {
  await addTrack(page, "captions", "caption");
  await addTexts(page, [{ id: "caption", track: "captions", text: "字幕在最前面" }]);
  await addTrack(page, "front", "video");
  await run(page, "clip.add", {
    track: "front",
    id: "wall",
    start: "0",
    duration: "5",
    source: { kind: "color", color: "#003060" },
  });
  await goTo(page, "0:01/00");
  await settled(page);
  const white = async () =>
    (await previewFrame(page)).evaluate(() => {
      const canvas = document.querySelector("canvas") as HTMLCanvasElement;
      const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d");
      copy?.drawImage(canvas, 0, 0);
      const data = copy?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      let count = 0;
      for (let index = 0; index < data.length; index += 4) if ((data[index] ?? 0) > 240) count += 1;
      return count;
    });
  await expect.poll(white).toBeGreaterThan(500);
});

test("effects and transitions work on captions, and past the edges of their box", async ({
  page,
}) => {
  await addTrack(page, "captions", "caption");
  await addTexts(page, [
    {
      id: "caption",
      track: "captions",
      text: "模糊的字幕",
      properties: { "text.size": 120, "text.stroke.color": "#e0245e", "text.stroke.width": 10 },
    },
  ]);
  await goTo(page, "0:01/00");
  await quality(page, "全分辨率");
  const sharp = await settled(page);
  await run(page, "effect.add", {
    clip: "caption",
    type: "blur",
    id: "blur",
    values: { radius: 12 },
  });
  await expect.poll(async () => (await look(page)).sum).not.toBe(sharp.sum);
  const blurred = await settled(page);
  const png = await exportFrame(page);
  expect((await look(page, png)).difference).toBeLessThanOrEqual(2);
  // It goes on past where the letters end, on every side, rather than get cut off at the box.
  expect(blurred.left).toBeLessThan(sharp.left);
  expect(blurred.right).toBeGreaterThan(sharp.right);

  await run(page, "effect.remove", { clip: "caption", effects: ["blur"] });
  await run(page, "clip.setTransition", {
    clip: "caption",
    enter: { type: "fade", duration: "2" },
  });
  const brightest = async () => (await look(page)).ink;
  await goTo(page, "0:03/00");
  await expect.poll(brightest).toBe(sharp.ink);
  await goTo(page, "0:00/06");
  await expect.poll(brightest).toBeLessThan(sharp.ink);
});

test("a text without its font is in the default one, no still is made, and it comes with the font", async ({
  page,
  problems: said,
}) => {
  await page.route(/\/fonts\/smiley-sans@/, (route) => route.abort());
  await addTrack(page, "words", "video");
  await addTexts(page, [
    { id: "title", text: "让想法动起来", properties: { "text.font": "得意黑" } },
  ]);
  await goTo(page, "0:01/00");
  const byDefault = await settled(page);
  await chooseFromMenu(page, "文件", "导出当前帧");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("用的字体“得意黑”没有取到", { timeout: 60_000 });
  await dialog.getByRole("button", { name: "关闭" }).last().click();

  await page.unroute(/\/fonts\/smiley-sans@/);
  const started = page.waitForEvent("download");
  await chooseFromMenu(page, "文件", "导出当前帧");
  await started;
  // The preview asks again a while after it failed, with the next picture it draws.
  await expect
    .poll(
      async () => {
        await goTo(page, "0:01/10");
        await goTo(page, "0:01/00");
        return (await look(page)).sum;
      },
      { intervals: [2000], timeout: 40_000 },
    )
    .not.toBe(byDefault.sum);
  expect(said.splice(0).filter((text) => !text.includes("ERR_FAILED"))).toEqual([]);
});

test("nothing shows, and nothing breaks, while there is no font at all", async ({
  page,
  problems: said,
}) => {
  await page.route(FONT_FILES, (route) => route.abort());
  await addTrack(page, "words", "video");
  await addTexts(page, [{ id: "title", text: "没有字体" }]);
  await goTo(page, "0:01/00");
  await page.waitForTimeout(1500);
  expect((await look(page)).ink).toBe(0);
  expect(said.splice(0).filter((text) => !text.includes("ERR_FAILED"))).toEqual([]);
});

test("a title and captions are in a video as they are in the preview", async ({ page }) => {
  // The dialog of the browser for where to save cannot be answered here.
  await page.addInitScript(() => {
    const pick = async () =>
      (await navigator.storage.getDirectory()).getFileHandle("chosen-video", { create: true });
    Object.assign(window, { showSaveFilePicker: pick });
  });
  await page.reload();
  await expect(tab(page, "preview")).toBeVisible();
  await addTrack(page, "words", "video");
  await addTrack(page, "captions", "caption");
  await addTexts(page, [
    {
      id: "title",
      text: "片头标题",
      duration: "3",
      properties: { "text.font": "得意黑", "text.size": 150 },
    },
    { id: "one", track: "captions", text: "第一句字幕", start: "0", duration: "1" },
    { id: "two", track: "captions", text: "第二句，更长一点", start: "1", duration: "1" },
    { id: "three", track: "captions", text: "第三句", start: "2", duration: "1" },
  ]);
  const section = await page.evaluate(() => {
    const { timelines } = (
      window as unknown as {
        aqState(): { timelines: { main: { sections: Record<string, unknown> } } };
      }
    ).aqState();
    return Object.keys(timelines.main.sections)[0] as string;
  });
  await run(page, "section.update", { section, duration: "3" });
  await goTo(page, "0:01/15");
  await quality(page, "全分辨率");
  await settled(page);
  const png = await exportFrame(page);
  expect((await look(page, png)).difference).toBeLessThanOrEqual(2);

  await chooseFromMenu(page, "文件", "导出视频…");
  const dialog = page.getByRole("dialog");
  await expect(dialog).not.toContainText("字幕不会出现在视频里");
  await dialog.getByRole("button", { name: "导出", exact: true }).click();
  await expect(page.getByRole("status").getByText("已导出“chosen-video”")).toBeVisible({
    timeout: 120_000,
  });
  const saved = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const written = await (await root.getFileHandle("chosen-video")).getFile();
    return new Promise<string>((done) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => done(String(reader.result).split(",")[1] ?? ""));
      reader.readAsDataURL(written);
    });
  });
  const file = Buffer.from(saved, "base64");
  const input = new Input({ source: new BufferSource(file), formats: ALL_FORMATS });
  const { fps } = await page.evaluate(
    () =>
      (window as unknown as { aqState(): { manifest: { formats: { fps: string }[] } } }).aqState()
        .manifest.formats[0] as { fps: string },
  );
  expect(Number(fps)).toBe(30);
  expect(await input.computeDuration()).toBeCloseTo(3, 1);
  // Played as anybody would, and next to the still.
  const seen = await page.evaluate(
    async ([video64, png64]) => {
      const blobOf = (text: string, type: string) =>
        new Blob([Uint8Array.from(atob(text), (char) => char.charCodeAt(0))], { type });
      const video = document.createElement("video");
      video.muted = true;
      video.src = URL.createObjectURL(blobOf(video64 as string, "video/mp4"));
      await new Promise((done, failed) => {
        video.addEventListener("loadeddata", done);
        video.addEventListener("error", () => failed(new Error(video.error?.message)));
      });
      video.currentTime = 1.5 + 1 / 60;
      await new Promise((done) => video.addEventListener("seeked", done));
      const still = await createImageBitmap(blobOf(png64 as string, "image/png"));
      const pixelsOf = (source: CanvasImageSource) => {
        const painter = new OffscreenCanvas(still.width, still.height).getContext("2d");
        painter?.drawImage(source, 0, 0, still.width, still.height);
        return painter?.getImageData(0, 0, still.width, still.height).data as Uint8ClampedArray;
      };
      const [a, b] = [pixelsOf(video), pixelsOf(still)];
      let [square, ink] = [0, 0];
      for (let index = 0; index < a.length; index += 4) {
        square += ((a[index] ?? 0) - (b[index] ?? 0)) ** 2;
        if ((a[index] ?? 0) > 200) ink += 1;
      }
      return { psnr: 10 * Math.log10(255 ** 2 / (square / (a.length / 4))), ink };
    },
    [file.toString("base64"), png.toString("base64")],
  );
  expect(seen.ink).toBeGreaterThan(5000);
  expect(seen.psnr).toBeGreaterThan(32);
});

test.describe("on other computers", () => {
  test.use({ withProject: false });

  test("texts look the same whatever fonts the computer has", async ({ baseURL }) => {
    test.skip(!canCapture, "needs a Chrome of its own");
    test.setTimeout(400_000);
    let first: number | undefined;
    for (const [name, rules] of Object.entries(COMPUTERS)) {
      const browser = await chromium.launch({
        executablePath: process.env["AQ_CHROME"] as string,
        ...(rules !== undefined && { env: computerWith(rules) }),
      });
      const context = await browser.newContext({
        baseURL: baseURL as string,
        viewport: { width: 1440, height: 900 },
      });
      const page = await context.newPage();
      await page.addInitScript(() => {
        if (window === window.top) localStorage.setItem("animaquill.projectsInBrowser", "yes");
      });
      await page.goto("/");
      await editorReady(page);
      await importFolder(page, projectFolder({ a: { "index.html": "<p>A</p>" } }, []));
      await addBoard(page);
      await goTo(page, "0:01/00");
      const { sum } = await settled(page);
      first ??= sum;
      expect(sum, name).toBe(first);
      await browser.close();
    }
  });
});
