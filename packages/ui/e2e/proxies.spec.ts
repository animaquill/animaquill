/**
 * Proxies of large videos in a project folder, the way people meet them: made in the folder of the
 * project when people ask, from the menu of the video or when the preview offers it because the
 * video decodes too slowly, what the preview decodes unless its quality is full, at the same frame
 * as the video, never what an export gets, made again when people take them away, stopped when
 * people say so, and nothing that a reload halfway leaves is ever taken for one. The project is a
 * folder on the real disk that gets dropped in, see `folder-support.ts`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { PROXY_FOLDER, partOf, proxyName } from "../src/proxy/spec.ts";
import { dialog, footer } from "./folder-support.ts";
import {
  BITS,
  decodedFrame,
  encodeIn,
  factsOf,
  kindIn,
  openProject,
  projectWith,
  stateIn,
} from "./proxy-support.ts";
import {
  content,
  expect,
  findCompositor,
  needsDevPage,
  resourcesIn,
  test,
  showTab,
} from "./support.ts";

test.use({
  folders: true,
  withProject: false,
  // What people have: proxies are for every quality but the full one.
  quality: "auto",
  launchOptions: { args: ["--enable-experimental-web-platform-features"] },
});
test.setTimeout(180_000);

const FORMAT = { id: "small", name: "小屏", width: 320, height: 180, fps: "30" };
/** Half of the project, at its rate: the video is larger and faster. */
const SPEC = { width: 160, height: 90, fps: { num: 30, den: 1 } };
const VIDEO = { width: 640, height: 360, fps: 60 };

/** A project folder with a video of numbered frames, larger and faster than the project. */
const numbered = async (page: Page) =>
  projectWith(await encodeIn(page, VIDEO, 180), { seconds: 3, format: FORMAT, shape: VIDEO });

/** What the compositor shows: which frame, by its bars, and whether a stand-in is what it decodes. */
async function shown(page: Page) {
  const frame = await findCompositor(page);
  if (!frame) return { index: -1, standIns: "?", green: false };
  return frame.evaluate((bits) => {
    const canvas = document.querySelector("canvas");
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return { index: -1, standIns: "?", green: false };
    let index = 0;
    for (let bit = 0; bit < bits; bit += 1) {
      const x = Math.floor(((bit + 0.5) * canvas.width) / bits);
      const [red = 0] = context.getImageData(x, Math.floor(canvas.height / 2), 1, 1).data;
      if (red > 128) index |= 1 << bit;
    }
    const [r = 0, g = 0, b = 0] = context.getImageData(
      canvas.width / 2,
      canvas.height / 2,
      1,
      1,
    ).data;
    return {
      index,
      standIns: document.documentElement.dataset["standIns"] ?? "0",
      green: g > 150 && r < 100 && b < 100,
    };
  }, BITS);
}

async function goTo(page: Page, time: string) {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "当前时间" }).fill(time);
  await page.keyboard.press("Enter");
}

/** Asks for the proxy of the video, from its menu in the assets tab, as people do. */
async function askForProxy(page: Page) {
  await showTab(page, "assets");
  await resourcesIn(page, "assets").filter({ hasText: "数字.mp4" }).click({
    button: "right",
  });
  await page.getByRole("menuitem", { name: "生成代理文件" }).click();
}

async function quality(page: Page, name: string) {
  await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
  await page.getByRole("radio", { name: new RegExp(`^${name}`) }).click();
}

/**
 * The decoder of the preview takes so long for each frame of a large video, as on a computer that 4K
 * is too much for, and no time for those of a proxy, which are no wider than `proxyWidth`. See
 * `holdDecoder` for one that gives nothing at all.
 */
const slowDecoder = (page: Page, frameMs: number, proxyWidth = 400) =>
  page.addInitScript(
    ({ each, small }) => {
      if (window === window.top || typeof VideoDecoder === "undefined") return;
      const Real = VideoDecoder;
      window.VideoDecoder = class extends Real {
        constructor(init: VideoDecoderInit) {
          let line: Promise<unknown> = Promise.resolve();
          super({
            ...init,
            output: (decoded) => {
              const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
              const isHeld = () => document.documentElement.hasAttribute("data-held");
              line = line
                .then(async () => {
                  if (decoded.codedWidth <= small) return;
                  if (each > 0) await pause(each);
                  while (isHeld() && this.state !== "closed") await pause(20);
                })
                .then(() => {
                  if (this.state === "closed") decoded.close();
                  else init.output(decoded);
                });
            },
          });
          Object.assign(this, { aqLine: () => line });
        }

        override async flush() {
          await super.flush();
          await (this as unknown as { aqLine: () => Promise<unknown> }).aqLine();
        }
      };
    },
    { each: frameMs, small: proxyWidth },
  );

/** After `slowDecoder`: the preview gets nothing more of a large video, until it is let go. */
async function holdDecoder(page: Page, isHeld: boolean) {
  const frame = await findCompositor(page);
  await frame?.evaluate((on) => document.documentElement.toggleAttribute("data-held", on), isHeld);
}

const proxyPath = (disk: string, hash: string) => join(disk, PROXY_FOLDER, proxyName(hash, SPEC));
const inFolder = (disk: string) =>
  existsSync(join(disk, PROXY_FOLDER)) ? readdirSync(join(disk, PROXY_FOLDER)).toSorted() : [];

test.describe("the proxy of a large video", () => {
  test.beforeEach(({ devPage }) => {
    test.skip(!devPage, needsDevPage("window.aqProxies"));
  });

  test("is made in the project folder, and the preview decodes it at the same frames", async ({
    page,
  }) => {
    const { disk, hash } = await numbered(page);
    await openProject(page, disk);
    // Nothing gets made until people ask.
    await expect.poll(() => kindIn(page, hash)).toBe("none");
    expect(inFolder(disk)).toEqual([]);
    await askForProxy(page);
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    const facts = await factsOf(readFileSync(proxyPath(disk, hash)));
    expect(facts).toMatchObject({ codec: "avc", width: 160, height: 90 });
    // Every other frame of the video, at 30 a second, and the one at the moment it ends.
    expect(facts.frames).toBe(91);
    // One every half a second.
    expect(facts.keys).toBe(7);
    expect(facts.duration).toBeCloseTo(91 / 30, 2);
    expect(inFolder(disk)).toEqual([proxyName(hash, SPEC)]);
    expect(readFileSync(join(disk, ".animaquill/.gitignore"), "utf8")).toBe("*\n");
    // The preview decodes it now, and shows the frame the video shows at each moment.
    await expect.poll(async () => (await shown(page)).standIns).toBe("1");
    for (const [time, index] of [
      ["0:01/15", 90],
      ["0:02/07", 134],
      ["0:00/01", 2],
    ] as const) {
      await goTo(page, time);
      await expect.poll(async () => (await shown(page)).index).toBe(index);
    }
    await showTab(page, "assets");
    await expect(content(page, "assets").getByText("代理", { exact: true })).toBeVisible();
  });

  test("gives way to the video at full quality, at the same frame, and comes back", async ({
    page,
  }) => {
    const { disk, hash } = await numbered(page);
    await openProject(page, disk);
    await askForProxy(page);
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    await goTo(page, "0:01/15");
    await expect.poll(() => shown(page)).toEqual({ index: 90, standIns: "1", green: false });
    await quality(page, "全分辨率");
    await expect.poll(() => shown(page)).toEqual({ index: 90, standIns: "0", green: false });
    await quality(page, "1/2");
    await expect.poll(() => shown(page)).toEqual({ index: 90, standIns: "1", green: false });
    await goTo(page, "0:02/07");
    await expect.poll(async () => (await shown(page)).index).toBe(134);
    await quality(page, "全分辨率");
    await expect.poll(() => shown(page)).toEqual({ index: 134, standIns: "0", green: false });
  });

  test("never goes to an export, which has the video itself", async ({ page }) => {
    // Where the dialog for saving would put the file: the private folder of the site.
    await page.context().addInitScript(() => {
      const pick = async () =>
        (await navigator.storage.getDirectory()).getFileHandle("chosen-video", { create: true });
      Object.assign(window, { showSaveFilePicker: pick });
    });
    await page.reload();
    const { disk, hash } = await numbered(page);
    // A proxy of another colour, so that it shows where it is used.
    const green = await encodeIn(page, { width: 160, height: 90, fps: 30 }, 91, {
      look: { colour: "#00ff00" },
    });
    mkdirSync(join(disk, PROXY_FOLDER), { recursive: true });
    writeFileSync(proxyPath(disk, hash), green);
    await openProject(page, disk);
    await expect.poll(() => kindIn(page, hash)).toBe("ready");
    await goTo(page, "0:01/15");
    await expect.poll(async () => (await shown(page)).green).toBe(true);
    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await page.getByRole("menu").getByRole("menuitem", { name: "导出…", exact: true }).click();
    await dialog(page).getByLabel("存到").selectOption("ask");
    await dialog(page).getByRole("button", { name: "导出", exact: true }).click();
    await expect(page.getByRole("status").getByText("已导出“")).toBeVisible({ timeout: 60_000 });
    const exported = await page.evaluate(async () => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle("chosen-video");
      const bytes = new Uint8Array(await (await handle.getFile()).arrayBuffer());
      let text = "";
      for (let at = 0; at < bytes.length; at += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      }
      return btoa(text);
    });
    // The frame at one and a half seconds, decoded as a player would: the video, never the proxy.
    const pixels = await decodedFrame(page, Buffer.from(exported, "base64"), 45);
    expect(pixels.green).toBe(false);
    expect(pixels.index).toBe(90);
    // And the preview goes on with the proxy.
    expect((await shown(page)).green).toBe(true);
  });

  test("is made again when people take it away, and the preview has the video meanwhile", async ({
    page,
  }) => {
    await page.goto("/?proxyFrameMs=40");
    const { disk, hash } = await numbered(page);
    await openProject(page, disk);
    await askForProxy(page);
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    await expect.poll(async () => (await shown(page)).standIns).toBe("1");
    rmSync(join(disk, ".animaquill"), { recursive: true });
    // People come back to the window from their files.
    await page.evaluate(() => dispatchEvent(new Event("focus")));
    await expect.poll(() => kindIn(page, hash)).toBe("making");
    await expect.poll(async () => (await shown(page)).standIns).toBe("0");
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    expect((await factsOf(readFileSync(proxyPath(disk, hash)))).frames).toBe(91);
    expect(readFileSync(join(disk, ".animaquill/.gitignore"), "utf8")).toBe("*\n");
    await expect.poll(async () => (await shown(page)).standIns).toBe("1");
  });

  test("can be stopped, leaves nothing, and is made when people ask", async ({ page }) => {
    await page.goto("/?proxyFrameMs=60");
    const { disk, hash } = await numbered(page);
    await openProject(page, disk);
    await askForProxy(page);
    const status = page
      .getByRole("contentinfo")
      .getByRole("status")
      .filter({ hasText: "代理文件" });
    await expect(status).toContainText("正在生成代理文件", { timeout: 30_000 });
    await page.getByRole("contentinfo").getByRole("button", { name: "停止生成代理文件" }).click();
    await expect.poll(() => kindIn(page, hash)).toBe("stopped");
    await expect(status).toHaveCount(0);
    await expect.poll(() => inFolder(disk)).toEqual([]);
    expect((await shown(page)).standIns).toBe("0");
    await askForProxy(page);
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    expect(inFolder(disk)).toEqual([proxyName(hash, SPEC)]);
  });

  test("is offered when the video decodes too slowly to keep up, and made when people say so", async ({
    page,
  }) => {
    // The decoder of the preview takes longer for each frame than a frame lasts, as 4K can: two
    // frames of the video for each of the project, 40 milliseconds each.
    await page.addInitScript(() => {
      if (window === window.top || typeof VideoDecoder === "undefined") return;
      const Real = VideoDecoder;
      window.VideoDecoder = class extends Real {
        constructor(init: VideoDecoderInit) {
          let line: Promise<unknown> = Promise.resolve();
          super({
            ...init,
            output: (decoded) => {
              line = line
                .then(() => new Promise((resolve) => setTimeout(resolve, 40)))
                .then(() => {
                  if (this.state === "closed") decoded.close();
                  else init.output(decoded);
                });
            },
          });
          Object.assign(this, { aqLine: () => line });
        }

        override async flush() {
          await super.flush();
          await (this as unknown as { aqLine: () => Promise<unknown> }).aqLine();
        }
      };
    });
    const { disk, hash } = projectWith(await encodeIn(page, VIDEO, 360), {
      seconds: 6,
      format: FORMAT,
      shape: VIDEO,
    });
    await openProject(page, disk);
    await expect.poll(() => kindIn(page, hash)).toBe("none");
    const preview = content(page, "preview");
    await preview.getByRole("button", { name: "播放", exact: true }).click();
    const offer = page.getByRole("status").filter({ hasText: "“数字.mp4”解码太慢" });
    await expect(offer).toBeVisible({ timeout: 30_000 });
    // Unless it got to the end meanwhile.
    const pause = preview.getByRole("button", { name: "暂停", exact: true });
    if (await pause.isVisible()) await pause.click();
    // Nothing gets made before people say so.
    expect(await kindIn(page, hash)).toBe("none");
    await offer.getByRole("button", { name: "生成代理", exact: true }).click();
    await expect(offer).toHaveCount(0);
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    expect(inFolder(disk)).toEqual([proxyName(hash, SPEC)]);
  });

  test("ends what the ruler shows of a video that is too large to decode in time", async ({
    page,
  }) => {
    await slowDecoder(page, 40);
    const { disk, hash } = projectWith(await encodeIn(page, VIDEO, 360), {
      seconds: 6,
      format: FORMAT,
      shape: VIDEO,
    });
    await openProject(page, disk);
    await expect.poll(() => kindIn(page, hash)).toBe("none");
    const bar = content(page, "timeline").getByRole("group", { name: "播放得不好的地方" });
    const playThrough = async () => {
      await goTo(page, "0");
      const preview = content(page, "preview");
      await preview.getByRole("button", { name: "播放", exact: true }).click();
      await expect(preview.getByRole("button", { name: "暂停", exact: true })).toBeVisible();
      await expect(preview.getByRole("button", { name: "播放", exact: true })).toBeVisible({
        timeout: 30_000,
      });
    };
    await expect(bar).toHaveCount(0);
    // Seconds in which the page stood still say nothing, which may be all of them on a busy computer.
    const stretch = bar.getByRole("button").first();
    await expect(async () => {
      await playThrough();
      await expect(stretch).toHaveAccessibleName(/^掉帧 · /, { timeout: 2000 });
    }).toPass({ timeout: 60_000 });
    // The line is on the ruler, which has the pointer.
    await stretch.press("Enter");
    const words = page.getByRole("dialog", { name: /^掉帧/ });
    await expect(words.getByText("数字.mp4 解码跟不上")).toBeVisible();
    await words.getByRole("button", { name: "生成代理", exact: true }).click();
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    // What was known is of the video itself, and playing the proxy finds nothing wrong.
    await expect(words).toHaveCount(0);
    await expect(bar).toHaveCount(0);
    // On a computer that is busy with other tests even the proxy is late now and then, and playing
    // again takes that back. The video itself is late however often it plays.
    await expect(async () => {
      await playThrough();
      expect((await shown(page)).standIns).toBe("1");
      await expect(bar).toHaveCount(0, { timeout: 2000 });
    }).toPass({ timeout: 60_000 });
  });

  for (const [what, waits, stops] of [
    ["stops and goes elsewhere", true, true],
    ["goes elsewhere while it plays", true, false],
    ["does not wait for the picture of there to play", false, true],
  ] as const) {
    test(`is offered for all that plays badly where somebody ${what}`, async ({ page }) => {
      await slowDecoder(page, 0);
      const shape = { ...VIDEO, fps: 10 };
      const { disk, hash } = projectWith(await encodeIn(page, shape, 60), {
        seconds: 6,
        format: FORMAT,
        shape,
      });
      await openProject(page, disk);
      await expect.poll(() => kindIn(page, hash)).toBe("none");
      // The automatic one goes down meanwhile, and a second in which it does says nothing.
      await quality(page, "1/2");
      const preview = content(page, "preview");
      const pause = preview.getByRole("button", { name: "暂停", exact: true });
      const lines = content(page, "timeline")
        .getByRole("group", { name: "播放得不好的地方" })
        .getByRole("button");
      await expect(async () => {
        await holdDecoder(page, false);
        await goTo(page, "0:00/05");
        await expect.poll(async () => (await shown(page)).index).toBe(1);
        await holdDecoder(page, true);
        if (!waits) await goTo(page, "0:01/00");
        await preview.getByRole("button", { name: "播放", exact: true }).click();
        // Until more than half of a second is over: nothing is said of less.
        await page.waitForTimeout(3500);
        // On a busy computer it may have got to the end by itself, and then it plays again.
        if (stops) await pause.click({ timeout: 1000 });
        await goTo(page, "0:00/10");
        if (!stops) await pause.click({ timeout: 1000 });
        // Seconds in which the page stood still say nothing, which may be all on a busy computer.
        await expect(lines.first()).toBeVisible({ timeout: 2000 });
      }).toPass({ timeout: 60_000 });
      const words = page.getByRole("dialog", { name: /^掉帧/ });
      for (const line of await lines.all()) {
        await line.press("Enter");
        await expect(words.getByText("数字.mp4 解码跟不上")).toBeVisible();
        await expect(words.getByRole("button")).toHaveText(["生成代理"]);
        await page.keyboard.press("Escape");
        await expect(words).toHaveCount(0);
      }
    });
  }

  test("leaves nothing on the ruler where somebody turns to it while the video plays", async ({
    page,
  }) => {
    // Where the playhead is as the preview hears of the other file.
    await page.addInitScript(() => {
      let at = 0;
      addEventListener("message", ({ data }) => {
        if (data?.type === "seek") at = data.seconds;
        if (data?.type === "file" && data.standIn)
          document.documentElement.dataset["turnedAt"] = String(at);
      });
    });
    await slowDecoder(page, 0, 800);
    // Half of this is more than the preview has room for, so only the file changes with the quality.
    const format = { ...FORMAT, width: 1600, height: 900 };
    const shape = { width: 1920, height: 1080, fps: 10 };
    const { disk, hash } = projectWith(await encodeIn(page, shape, 60, { codec: "avc1.640028" }), {
      seconds: 6,
      format,
      shape,
    });
    await openProject(page, disk);
    await expect.poll(() => kindIn(page, hash)).toBe("none");
    await askForProxy(page);
    await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
    const preview = content(page, "preview");
    const play = preview.getByRole("button", { name: "播放", exact: true });
    const time = page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" });
    let turnedAt = 0;
    await expect(async () => {
      await holdDecoder(page, false);
      await quality(page, "全分辨率");
      await goTo(page, "0:00/05");
      await expect.poll(() => shown(page)).toMatchObject({ index: 1, standIns: "0" });
      await holdDecoder(page, true);
      await play.click();
      await preview.getByRole("button", { name: "预览画质" }).click();
      await expect
        .poll(() => time.innerText(), { intervals: [50], timeout: 5000 })
        .toMatch(/^0:02\/(0[7-9]|1\d)/);
      await page.getByRole("radio", { name: /^1\/2/ }).click();
      await expect(play).toBeVisible({ timeout: 10_000 });
      const frame = await findCompositor(page);
      turnedAt = Number(await frame?.evaluate(() => document.documentElement.dataset["turnedAt"]));
      // Nothing got to the screen for so much of that second that it would show.
      expect(turnedAt % 1).toBeGreaterThan(0.25);
    }).toPass({ timeout: 90_000 });
    // On a computer that is busy with other tests even the proxy is late, and that is said of it.
    const ofThen = new RegExp(`^掉帧 · 0:0${Math.floor(turnedAt)}`);
    const bar = content(page, "timeline").getByRole("group", { name: "播放得不好的地方" });
    await expect(bar.getByRole("button", { name: ofThen })).toHaveCount(0);
  });

  test("is offered also when one frame takes longer than playing lasts, as on a busy computer", async ({
    page,
  }) => {
    // The decoder of the preview keeps up, but halfway through the video it is held up once for
    // two and a half seconds, as a busy computer can: the frame of the project asked for then
    // reaches the screen only after playing got to the end, and it took longer than the two seconds
    // the preview goes by.
    await page.addInitScript(() => {
      if (window === window.top || typeof VideoDecoder === "undefined") return;
      const Real = VideoDecoder;
      window.VideoDecoder = class extends Real {
        constructor(init: VideoDecoderInit) {
          let line: Promise<unknown> = Promise.resolve();
          let heldUp = false;
          super({
            ...init,
            output: (decoded) => {
              const ms = !heldUp && decoded.timestamp >= 1_500_000 ? 2500 : 0;
              if (ms > 0) heldUp = true;
              line = line
                .then(() => new Promise((resolve) => setTimeout(resolve, ms)))
                .then(() => {
                  if (this.state === "closed") decoded.close();
                  else init.output(decoded);
                });
            },
          });
          Object.assign(this, { aqLine: () => line });
        }

        override async flush() {
          await super.flush();
          await (this as unknown as { aqLine: () => Promise<unknown> }).aqLine();
        }
      };
    });
    const { disk, hash } = projectWith(await encodeIn(page, VIDEO, 180), {
      seconds: 3,
      format: FORMAT,
      shape: VIDEO,
    });
    await openProject(page, disk);
    await expect.poll(() => kindIn(page, hash)).toBe("none");
    await content(page, "preview").getByRole("button", { name: "播放", exact: true }).click();
    const offer = page.getByRole("status").filter({ hasText: "“数字.mp4”解码太慢" });
    await expect(offer).toBeVisible({ timeout: 30_000 });
    expect(await kindIn(page, hash)).toBe("none");
  });

  test("is never what a reload halfway, or a file that is no proxy, leaves", async ({ page }) => {
    await page.goto("/?proxyFrameMs=60");
    const { disk, hash } = await numbered(page);
    const name = proxyName(hash, SPEC);
    // Something at its name that is no proxy, as half of one would be.
    mkdirSync(join(disk, PROXY_FOLDER), { recursive: true });
    writeFileSync(proxyPath(disk, hash), Buffer.alloc(4096, 7));
    // What people put there themselves stays as it is.
    const theirs = {
      ".animaquill/.gitignore": "自己的规则\n",
      [`${PROXY_FOLDER}/笔记.txt`]: "笔记",
    };
    for (const [path, text] of Object.entries(theirs)) writeFileSync(join(disk, path), text);
    await openProject(page, disk);
    await askForProxy(page);
    await expect
      .poll(async () => (await stateIn(page, hash)).percent ?? 0, { timeout: 30_000 })
      .toBeGreaterThan(20);
    // On its way it has a name of its own, and the preview has the video.
    expect(inFolder(disk)).not.toContain(name);
    expect(inFolder(disk)).toContain(partOf(name));
    expect((await shown(page)).standIns).toBe("0");
    // The page goes away in the middle of it, and comes back, where people ask again.
    await page.reload();
    await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => kindIn(page, hash)).toBe("none");
    await askForProxy(page);
    // Whatever is at its name from now on is a whole proxy.
    const seen: number[] = [];
    await expect
      .poll(
        async () => {
          if (existsSync(proxyPath(disk, hash))) {
            const facts = await factsOf(readFileSync(proxyPath(disk, hash))).catch(() => undefined);
            seen.push(facts?.frames ?? -1);
          }
          return kindIn(page, hash);
        },
        { timeout: 60_000 },
      )
      .toBe("ready");
    seen.push((await factsOf(readFileSync(proxyPath(disk, hash)))).frames);
    expect(new Set(seen)).toEqual(new Set([91]));
    expect(inFolder(disk)).toEqual([name, "笔记.txt"].toSorted());
    for (const [path, text] of Object.entries(theirs)) {
      expect(readFileSync(join(disk, path), "utf8")).toBe(text);
    }
    await expect.poll(async () => (await shown(page)).standIns).toBe("1");
  });
});
