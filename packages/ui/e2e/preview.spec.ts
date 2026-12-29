import { readFileSync } from "node:fs";
import type { Frame, Page } from "@playwright/test";
import {
  chooseFromMenu,
  compositor,
  content,
  expect,
  findCompositor,
  resourcesIn,
  setLength,
  tab,
  test,
  showTab,
} from "./support.ts";

const video = {
  name: "红色.webm",
  mimeType: "video/webm",
  buffer: readFileSync(new URL("./fixtures/red.webm", import.meta.url)),
};

const items = (page: Page) => resourcesIn(page, "assets");

/** The colour in the middle of the picture. */
async function middle(page: Page): Promise<readonly number[]> {
  const frame = await findCompositor(page);
  if (!frame) return [];
  return frame.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const data = canvas
      ?.getContext("2d")
      ?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
    return data ? [...data] : [];
  });
}

const isRed = async (page: Page) => {
  const [red = 0, green = 255, blue = 255] = await middle(page);
  return red > 200 && green < 60 && blue < 60;
};

async function putVideoOnTimeline(page: Page) {
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入" }).click();
  await (await chooser).setFiles(video);
  await items(page).first().dblclick();
}

test("shows the frame of a video at the playhead", async ({ page }) => {
  await putVideoOnTimeline(page);
  await expect.poll(() => isRed(page)).toBe(true);
});

test("goes dark when the clip is gone, and comes back with undo", async ({ page }) => {
  await putVideoOnTimeline(page);
  await expect.poll(() => isRed(page)).toBe(true);
  await page.keyboard.press("Control+z");
  await expect.poll(() => isRed(page)).toBe(false);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => isRed(page)).toBe(true);
});

test("shows the same picture after a reload", async ({ page }) => {
  await putVideoOnTimeline(page);
  await expect.poll(() => isRed(page)).toBe(true);
  await page.reload();
  await expect.poll(() => isRed(page)).toBe(true);
});

test("the picture runs in a sandbox without access to the editor", async ({ page }) => {
  const frame = content(page, "preview").locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
});

test("clicking the picture leaves the keyboard with the editor", async ({ page }) => {
  await putVideoOnTimeline(page);
  await expect.poll(() => isRed(page)).toBe(true);
  await content(page, "preview").locator("iframe").click({ force: true });
  await page.keyboard.press("Control+z");
  await expect.poll(() => isRed(page)).toBe(false);
});

const redBlue = {
  name: "红蓝.webm",
  mimeType: "video/webm",
  buffer: readFileSync(new URL("./fixtures/red-blue.webm", import.meta.url)),
};

/** Eight bits of silence is still sound to the browser, which is all this needs. */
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
  data.fill(128, 44);
  return data;
}

const isBlue = async (page: Page) => {
  const [red = 255, green = 255, blue = 0] = await middle(page);
  return red < 60 && green < 60 && blue > 200;
};

async function importAndPlace(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入" }).click();
  await (await chooser).setFiles(file);
  await items(page).first().dblclick();
}

const button = (page: Page, name: string) =>
  content(page, "preview").getByRole("button", { name, exact: true });

async function goTo(page: Page, time: string) {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "当前时间" }).fill(time);
  await page.keyboard.press("Enter");
}

test("finds frames going forwards and backwards in a video", async ({ page }) => {
  await importAndPlace(page, redBlue);
  await expect.poll(() => isRed(page)).toBe(true);
  await goTo(page, "0:01/15");
  await expect.poll(() => isBlue(page)).toBe(true);
  await goTo(page, "0:00/05");
  await expect.poll(() => isRed(page)).toBe(true);
});

/** Sends the compositor jumps from the editor's side, faster than any hand. */
const jumpTo = (page: Page, places: readonly number[]) =>
  content(page, "preview")
    .locator("iframe")
    .evaluate((element: HTMLIFrameElement, seconds) => {
      for (const place of seconds) {
        element.contentWindow?.postMessage({ type: "seek", seconds: place, jump: true }, "*");
      }
    }, places);

/** Frames come late: the first after `first` milliseconds, each next `each` after the one before. */
const slowDecoder = (frame: Frame, first: number, each: number) =>
  frame.evaluate(
    ([firstMs = 0, eachMs = 0]) => {
      const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const { VideoDecoder: Real } = window;
      window.VideoDecoder = class extends Real {
        line: Promise<unknown> = pause(firstMs);

        constructor(init: VideoDecoderInit) {
          super({
            ...init,
            output: (decoded) => {
              this.line = this.line
                .then(() => pause(eachMs))
                .then(() => {
                  if (this.state === "closed") decoded.close();
                  else init.output(decoded);
                });
            },
          });
        }

        override async flush() {
          await super.flush();
          await this.line;
        }
      };
    },
    [first, each],
  );

test("a jump gets past a decode that is still going to the last place", async ({ page }) => {
  await importAndPlace(page, redBlue);
  await expect(items(page).first().locator("canvas")).toBeVisible();
  await goTo(page, "0:01/15");
  await expect.poll(() => isBlue(page)).toBe(true);
  const frame = await compositor(page);
  // From now on the decoder takes forever, like a 4K video feels. Only leaving can help.
  await frame.evaluate(() => {
    const { VideoDecoder: Real } = window;
    const state = window as unknown as { realDecoder: typeof Real; stalled: number };
    state.realDecoder = Real;
    state.stalled = 0;
    window.VideoDecoder = class extends Real {
      constructor(init: VideoDecoderInit) {
        super({ ...init, output: (decoded) => decoded.close() });
        state.stalled += 1;
      }

      override flush() {
        return new Promise<void>(() => {});
      }
    };
  });
  const stalled = () => frame.evaluate(() => (window as unknown as { stalled: number }).stalled);
  await goTo(page, "0:01/10");
  await expect.poll(stalled).toBe(1);
  await goTo(page, "0:00/05");
  await expect.poll(stalled).toBe(2);
  // A frame given up leaves no trace: the old picture stays until the new one is whole.
  expect(await isBlue(page)).toBe(true);
  await frame.evaluate(() => {
    const state = window as unknown as { realDecoder: typeof VideoDecoder };
    window.VideoDecoder = state.realDecoder;
  });
  await goTo(page, "0:00/03");
  await expect.poll(() => isRed(page)).toBe(true);
});

test("after many quick jumps the picture is from the last place", async ({ page }) => {
  await importAndPlace(page, redBlue);
  await expect.poll(() => isRed(page)).toBe(true);
  await jumpTo(page, [1.5, 0.1, 1.6, 0.2, 1.7]);
  await expect.poll(() => isBlue(page)).toBe(true);
  await jumpTo(page, [0.1, 1.5, 0.2, 1.6, 0.3]);
  await expect.poll(() => isRed(page)).toBe(true);
  await page.waitForTimeout(300);
  expect(await isRed(page)).toBe(true);
});

test("the picture keeps up while dragging backwards over a slow decoder", async ({ page }) => {
  await importAndPlace(page, redBlue);
  await expect(items(page).first().locator("canvas")).toBeVisible();
  await goTo(page, "0:01/25");
  await expect.poll(() => isBlue(page)).toBe(true);
  const frame = await compositor(page);
  await slowDecoder(frame, 100, 0);
  await frame.evaluate(() => {
    const state = window as unknown as { pictures: number };
    state.pictures = 0;
    const { prototype } = CanvasRenderingContext2D;
    prototype.drawImage = new Proxy(prototype.drawImage, {
      apply(draw, context, args) {
        state.pictures += 1;
        Reflect.apply(draw, context, args);
      },
    });
  });
  // Each move comes sooner than a decode can finish, like a hand on the playhead.
  await content(page, "preview")
    .locator("iframe")
    .evaluate(async (element: HTMLIFrameElement) => {
      for (let seconds = 1.8; seconds > 0; seconds -= 0.03) {
        element.contentWindow?.postMessage({ type: "seek", seconds, jump: true }, "*");
        // oxlint-disable-next-line no-await-in-loop -- the moves take their time
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    });
  const pictures = await frame.evaluate(() => (window as unknown as { pictures: number }).pictures);
  expect(pictures).toBeGreaterThanOrEqual(3);
  await expect.poll(() => isRed(page)).toBe(true);
});

test("jumping leaves no decoded frame open", async ({ page }) => {
  await importAndPlace(page, redBlue);
  await expect(items(page).first().locator("canvas")).toBeVisible();
  await expect.poll(() => isRed(page)).toBe(true);
  const frame = await compositor(page);
  await frame.evaluate(() => {
    const state = window as unknown as { openFrames: number };
    state.openFrames = 0;
    const { VideoDecoder: Real, VideoFrame: Frame } = window;
    const { close } = Frame.prototype;
    Frame.prototype.close = function counted() {
      state.openFrames -= 1;
      close.call(this);
    };
    window.VideoDecoder = class extends Real {
      constructor(init: VideoDecoderInit) {
        super({
          ...init,
          output: (decoded) => {
            state.openFrames += 1;
            init.output(decoded);
          },
        });
      }
    };
  });
  await slowDecoder(frame, 0, 20);
  for (let round = 0; round < 10; round += 1) {
    // The first walks forwards and is still under way when the second leaves it for good.
    // oxlint-disable-next-line no-await-in-loop -- each round has to overtake the one before
    await jumpTo(page, [1.5, 0.1]);
    // oxlint-disable-next-line no-await-in-loop -- see above
    await page.waitForTimeout(400);
  }
  await jumpTo(page, [0.1]);
  await expect.poll(() => isRed(page)).toBe(true);
  // With the clip gone nothing holds a frame any more. Those from before counting make this below 0.
  await page.keyboard.press("Control+z");
  await expect.poll(() => isRed(page)).toBe(false);
  await expect
    .poll(() => frame.evaluate(() => (window as unknown as { openFrames: number }).openFrames))
    .toBeLessThanOrEqual(0);
});

test("time going on while playing is not a jump, and moving the playhead is", async ({ page }) => {
  // The few frames a busy machine shows of one clip are not enough to tell.
  await setLength(page, "0:10/00");
  await importAndPlace(page, redBlue);
  await expect.poll(() => isRed(page)).toBe(true);
  await (
    await compositor(page)
  ).evaluate(() => {
    const state = window as unknown as { seeks: boolean[] };
    state.seeks = [];
    addEventListener("message", ({ data }: MessageEvent<{ type: string; jump: boolean }>) => {
      if (data.type === "seek") state.seeks.push(data.jump);
    });
  });
  const seeks = async () =>
    (await compositor(page)).evaluate(() => (window as unknown as { seeks: boolean[] }).seeks);
  await button(page, "播放").click();
  await expect.poll(async () => (await seeks()).length).toBeGreaterThan(10);
  await button(page, "暂停").click();
  // The first step of playing has nothing to compare with. It is short either way.
  expect((await seeks()).filter(Boolean).length).toBeLessThanOrEqual(1);
  await goTo(page, "0:00/05");
  await expect.poll(async () => (await seeks()).at(-1)).toBe(true);
});

test("asks for a new frame at every refresh, also with sound that goes on in large steps", async ({
  page,
}) => {
  const footer = page.getByRole("contentinfo");
  await footer.getByRole("button", { name: "项目帧率" }).click();
  await page.getByRole("radio", { name: "60", exact: true }).click();
  await page.getByRole("button", { name: "改成 60" }).click();
  await expect(footer.getByRole("button", { name: "项目帧率" })).toHaveText("60 帧");
  await setLength(page, "0:30/00");
  await importAndPlace(page, redBlue);
  await page.evaluate(() => {
    // A device that takes 2048 samples at a time: the clock moves every 43 ms, as over Bluetooth.
    const clock = Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, "currentTime");
    Object.defineProperty(BaseAudioContext.prototype, "currentTime", {
      get(this: BaseAudioContext) {
        const block = 2048 / this.sampleRate;
        return Math.floor((clock?.get?.call(this) as number) / block) * block;
      },
    });
    const state = window as unknown as { refreshes: number[] };
    state.refreshes = [];
    const next = (at: number) => {
      state.refreshes.push(at);
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
  const frame = await compositor(page);
  await frame.evaluate(() => {
    const state = window as unknown as { places: number[] };
    state.places = [];
    addEventListener("message", ({ data }: MessageEvent<{ type: string; seconds: number }>) => {
      if (data.type === "seek") state.places.push(data.seconds);
    });
  });
  const start = async () => {
    await frame.evaluate(() => void ((window as unknown as { places: number[] }).places = []));
    await page.evaluate(() => {
      const state = window as unknown as { refreshes: number[] };
      state.refreshes = state.refreshes.slice(-1);
    });
  };
  await button(page, "播放").click();
  // The device takes a moment to get going.
  await page.waitForTimeout(1500);
  await start();
  await page.waitForTimeout(3000);
  const [refreshes, places] = await Promise.all([
    page.evaluate(() => (window as unknown as { refreshes: number[] }).refreshes),
    frame.evaluate(() => (window as unknown as { places: number[] }).places),
  ]);
  await button(page, "暂停").click();
  // What a clock without steps would ask for at those refreshes: on a slow computer not every frame.
  const [first = 0] = refreshes;
  const could = new Set(refreshes.map((at) => Math.round(((at - first) * 60) / 1000))).size;
  expect(could).toBeGreaterThan(30);
  expect(new Set(places).size / could).toBeGreaterThan(0.9);
});

/**
 * Looks at the picture on every refresh of the page, and remembers. Polling from outside waits
 * longer and longer between looks, and blue only lasts about a second.
 */
const watchForBlue = (frame: Frame) =>
  frame.evaluate(() => {
    const state = window as unknown as { sawBlue: boolean };
    state.sawBlue = false;
    const look = () => {
      const canvas = document.querySelector("canvas");
      const [red = 255, green = 255, blue = 0] =
        canvas?.getContext("2d")?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data ??
        [];
      if (red < 60 && green < 60 && blue > 200) state.sawBlue = true;
      else requestAnimationFrame(look);
    };
    look();
  });

test("the picture changes while playing", async ({ page }) => {
  await importAndPlace(page, redBlue);
  // Playing skips frames it has no time for. On a busy machine that can be all the blue of one
  // clip, so there are three to go through. A picture that never changes still fails.
  await items(page).first().dblclick();
  await items(page).first().dblclick();
  await expect(content(page, "timeline").getByRole("option")).toHaveCount(3);
  await expect.poll(() => isRed(page)).toBe(true);
  const frame = await compositor(page);
  await watchForBlue(frame);
  await button(page, "播放").click();
  await expect
    .poll(() => frame.evaluate(() => (window as unknown as { sawBlue: boolean }).sawBlue), {
      timeout: 15_000,
    })
    .toBe(true);
});

test("plays sound, and stops when paused", async ({ page }) => {
  // Counts the samples the page hands to the mixer in the audio thread.
  await page.addInitScript(() => {
    const { postMessage } = MessagePort.prototype;
    const counter = window as unknown as { sounds: number };
    counter.sounds = 0;
    MessagePort.prototype.postMessage = function count(this: MessagePort, ...args: unknown[]) {
      if ((args[0] as { kind?: string } | undefined)?.kind === "chunk") counter.sounds += 1;
      return (postMessage as (...all: unknown[]) => void).apply(this, args);
    };
  });
  await page.reload();
  await importAndPlace(page, { name: "配音.wav", mimeType: "audio/wav", buffer: wav(10) });
  const sounds = () => page.evaluate(() => (window as unknown as { sounds: number }).sounds);
  await button(page, "播放").click();
  await expect.poll(sounds).toBeGreaterThan(0);
  await button(page, "暂停").click();
  await page.waitForTimeout(300);
  const stopped = await sounds();
  await page.waitForTimeout(500);
  expect(await sounds()).toBe(stopped);
});

test("says so when this browser cannot play sound at all", async ({ page, problems }) => {
  // The mixer of the audio thread does not load, as in a browser without audio worklets.
  await page.route(/mixer-worklet/, (route) => route.abort());
  await page.reload();
  await importAndPlace(page, { name: "配音.wav", mimeType: "audio/wav", buffer: wav(10) });
  await button(page, "播放").click();
  await expect(page.getByText("这个浏览器放不出预览的声音")).toBeVisible();
  await button(page, "暂停").click();
  await button(page, "播放").click();
  await page.waitForTimeout(300);
  await expect(page.getByText("这个浏览器放不出预览的声音")).toHaveCount(1);
  // The worklet that did not load, on purpose.
  const left = problems.filter((problem) => !/Failed to load resource/.test(problem));
  problems.splice(0, problems.length, ...left);
});

test("a video shows its frames on the clip and in the list, also after a reload", async ({
  page,
}) => {
  await importAndPlace(page, redBlue);
  const clip = content(page, "timeline").getByRole("option").first();
  await expect(clip).toBeVisible();
  const canvas = content(page, "timeline").locator("canvas");
  /** How much red and how much blue there is at both ends of the clip. */
  const ends = async () => {
    const box = await clip.boundingBox();
    const area = await canvas.boundingBox();
    if (!box || !area) return false;
    return canvas.evaluate(
      (element: HTMLCanvasElement, { left, right, y }) => {
        const ratio = element.width / element.clientWidth;
        const context = element.getContext("2d");
        const at = (x: number) => context?.getImageData(x * ratio, y * ratio, 1, 1).data ?? [];
        const [leftRed = 0, , leftBlue = 0] = at(left);
        const [rightRed = 0, , rightBlue = 0] = at(right);
        return leftRed > leftBlue + 60 && rightBlue > rightRed + 60;
      },
      {
        left: box.x - area.x + 12,
        right: box.x - area.x + box.width - 12,
        y: box.y - area.y + box.height - 8,
      },
    );
  };
  await expect.poll(ends).toBe(true);
  await expect(items(page).first().locator("canvas")).toBeVisible();
  await page.reload();
  await expect(clip).toBeVisible();
  await expect.poll(ends).toBe(true);
});

test("frames appear with the preview tab closed", async ({ page }) => {
  await tab(page, "preview").click({ button: "middle" });
  await expect(tab(page, "preview")).toHaveCount(0);
  await importAndPlace(page, redBlue);
  await expect(items(page).first().locator("canvas")).toBeVisible();
});

/**
 * Opens the project again and counts from the start how often a page reads what is on a canvas, until
 * the preview has shown its first picture. Gives what says so, of the editor and of the compositor.
 */
async function openCounting(page: Page) {
  await page.addInitScript(() => {
    const noted = { reads: 0, painted: false };
    Object.assign(globalThis, { noted });
    for (const { prototype } of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) {
      const { getImageData } = prototype;
      prototype.getImageData = function (this: unknown, ...given: unknown[]) {
        noted.reads += 1;
        return Reflect.apply(getImageData, this, given);
      } as never;
    }
    if (window !== window.top) return;
    addEventListener("message", ({ source, data }) => {
      const preview = document.querySelector<HTMLIFrameElement>(
        'iframe[data-compositor="preview"]',
      );
      if (source === preview?.contentWindow && data?.type === "painted") noted.painted = true;
    });
  });
  await page.reload();
  const noted = (frame: Frame) =>
    frame.evaluate(
      () =>
        Reflect.get(globalThis, "noted") as { readonly reads: number; readonly painted: boolean },
    );
  await expect
    .poll(async () => (await noted(page.mainFrame())).painted, { timeout: 30_000 })
    .toBe(true);
  return async (frame: Frame) => (await noted(frame)).reads;
}

// Reading waits until the graphics card has done all it has to do. While a page opens that is the
// whole editor, which kept people from seeing anything for seconds.
test("nothing is read from the graphics card before the first picture is there", async ({
  page,
}) => {
  const reads = await openCounting(page);
  expect(await reads(await compositor(page))).toBe(0);
  expect(await reads(page.mainFrame())).toBe(0);
});

test("the editor does not wait for the graphics card when the preview goes", async ({ page }) => {
  const reads = await openCounting(page);
  await page.evaluate(() => {
    const told = new Promise((resolve) =>
      addEventListener("message", ({ data }) => data?.type === "left" && resolve(true)),
    );
    Object.assign(globalThis, { told });
  });
  await chooseFromMenu(page, "文件", "关闭项目");
  // Told to leave, and answered: only then the editor would ask the card.
  await page.evaluate(() => Reflect.get(globalThis, "told"));
  await expect(page.locator("iframe[data-leaving]")).toHaveCount(0);
  // It draws on itself alone, so there is no picture of it that the editor could still be taking.
  expect(await reads(page.mainFrame())).toBe(0);
});

test("the status bar says how many frames the preview really shows", async ({ page }) => {
  // It goes on playing while the pointer goes there.
  await setLength(page, "0:30/00");
  await importAndPlace(page, redBlue);
  await items(page).first().dblclick();
  await items(page).first().dblclick();
  await expect(content(page, "timeline").getByRole("option")).toHaveCount(3);
  const status = page.getByRole("contentinfo").getByLabel(/^预览帧率/);
  await expect(status).toHaveCount(0);
  await button(page, "播放").click();
  // A number only comes from frames that reached the canvas, so a preview that draws nothing shows 0.
  await expect(status).toHaveText(/^预览 [1-9]\d*\/30 帧$/);
  await status.hover();
  await expect(
    page.getByText(/最近 1 秒实际画出 \d+ 帧，该有 30 帧，丢了 \d+ 帧。点击修改画质。$/),
  ).toBeVisible();
  // It opens the same choices as the preview does.
  await status.click();
  await expect(page.getByRole("dialog", { name: "预览画质" })).toBeVisible();
  await page.keyboard.press("Escape");
  // Without a preview there is nothing to count.
  await button(page, "暂停").click();
  await expect(status).toHaveCount(0);
});

test.describe("the quality of the preview", () => {
  const canvasSize = async (page: Page) =>
    (await compositor(page)).evaluate(() => {
      const canvas = document.querySelector("canvas");
      const room = canvas?.getBoundingClientRect();
      return {
        width: canvas?.width ?? 0,
        height: canvas?.height ?? 0,
        // How large it is on the screen, which takes the picture at full quality.
        shown: Math.round(Math.min(room?.width ?? 0, ((room?.height ?? 0) * 16) / 9)),
      };
    });

  async function choose(page: Page, name: string) {
    await content(page, "preview").getByRole("button", { name: "预览画质" }).click();
    await page.getByRole("radio", { name: new RegExp(`^${name}`) }).click();
  }

  test("plays with fewer pixels, says so, and stays that way after a reload", async ({ page }) => {
    // Room for more than a half of the picture.
    await page.setViewportSize({ width: 2400, height: 1500 });
    await putVideoOnTimeline(page);
    await expect.poll(() => isRed(page)).toBe(true);
    const full = await canvasSize(page);
    expect(full.width).toBe(full.shown);
    expect(full.width).toBeGreaterThan(1000);
    const playing = { ...full, width: 960, height: 540 };
    const play = () => page.keyboard.press("Space");
    const opener = content(page, "preview").getByRole("button", { name: "预览画质" });
    await expect(opener).toHaveText("画质 全分辨率");

    await choose(page, "1/2");
    // One that stands still is as sharp as ever.
    expect(await canvasSize(page)).toEqual(full);
    await play();
    await expect.poll(() => canvasSize(page)).toEqual(playing);
    await play();
    await expect.poll(() => canvasSize(page)).toEqual(full);
    await expect(opener).toHaveText("画质 1/2");

    await page.reload();
    await expect.poll(() => canvasSize(page)).toEqual(full);
    await expect(opener).toHaveText("画质 1/2");
    await play();
    await expect.poll(() => canvasSize(page)).toEqual(playing);
    await play();

    await choose(page, "全分辨率");
    await expect.poll(() => canvasSize(page)).toEqual(full);
    await expect(opener).toHaveText("画质 全分辨率");
  });

  test.describe("left to the editor", () => {
    test.use({ quality: "auto" });

    test("is automatic, and says that decoding videos does not get any faster", async ({
      page,
    }) => {
      // What automatic stands for only shows while that is less than all of it.
      const opener = content(page, "preview").getByRole("button", { name: "预览画质" });
      await expect(opener).toHaveText("画质 自动");
      await opener.click();
      await expect(page.getByText(/视频解码的还是原片/)).toBeVisible();
      await expect(page.getByRole("radio", { name: /^自动（现在 全分辨率）/ })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    });
  });
});
