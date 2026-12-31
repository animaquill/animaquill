/**
 * The assets of a project that is a folder on the disk, the way people go about them: what they drop
 * from elsewhere goes into its assets folder, what is in the folder already is used where it is, the
 * picture comes from there, and what changes outside is listed until people say what to do. The
 * project is a folder on the real disk that gets dropped in, see `folder-support.ts`.
 */
import { createHash } from "node:crypto";
import {
  closeSync,
  copyFileSync,
  existsSync,
  ftruncateSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { dialog, drop, footer, openDropped, projectOnDisk, put, text } from "./folder-support.ts";
import { png } from "./property-helpers.ts";
import { canCapture, pixelsOf, projectFolder } from "./scene-support.ts";
import {
  content,
  expect,
  findCompositor,
  needsDevPage,
  resourcesIn,
  showTab,
  tab,
  test,
} from "./support.ts";

test.use({
  folders: true,
  withProject: false,
  launchOptions: { args: ["--enable-experimental-web-platform-features"] },
});

const RED = fileURLToPath(new URL("./fixtures/red.webm", import.meta.url));
const RED_BLUE = fileURLToPath(new URL("./fixtures/red-blue.webm", import.meta.url));

/** How a project writes down the hash of a file. */
const hashOf = (path: string) =>
  `sha256-${createHash("sha256")
    .update(readFileSync(path))
    .digest("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")}`;

const assets = (page: Page) => content(page, "assets");
const items = (page: Page) => resourcesIn(page, "assets");
const problems = (page: Page) => content(page, "problems");

/** The assets that the folder says the project has, none before the editor wrote any. */
const assetsIn = (disk: string) => {
  // Chrome makes a new file empty, and what goes into it only moves there once all of it is written.
  const written = existsSync(join(disk, "assets.json")) ? text(disk, "assets.json") : "";
  if (written === "") return [];
  return Object.values(JSON.parse(written).assets) as {
    readonly path: string;
    readonly hash?: string;
  }[];
};

/** Drops files of the disk on the assets panel, with what happens right before letting go. */
async function dropOnAssets(page: Page, paths: string[], meanwhile?: () => Promise<unknown>) {
  await showTab(page, "assets");
  const box = await assets(page).boundingBox();
  if (!box) throw new Error("The assets panel has no box");
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await drop(page, paths, at, { ...(meanwhile && { meanwhile }) });
}

/**
 * A new project in an empty folder on the disk, which people dropped in: nothing is on its timeline
 * yet, so a clip that comes is where the playhead is.
 */
async function newProjectOnDisk(page: Page): Promise<string> {
  const disk = join(mkdtempSync(join(tmpdir(), "animaquill-projects-")), "片子");
  mkdirSync(disk);
  await drop(page, disk);
  await dialog(page).getByRole("button", { name: "在这里新建项目" }).click();
  await dialog(page).getByRole("textbox").fill("片子");
  await dialog(page).getByRole("button", { name: "创建" }).click();
  await expect(tab(page, "preview")).toBeVisible();
  await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 30_000 });
  return disk;
}

/** Puts a copy of a file into the project on the disk, as people do with their files. */
function putFile(disk: string, path: string, from: string) {
  mkdirSync(dirname(join(disk, path)), { recursive: true });
  copyFileSync(from, join(disk, path));
}

/** A folder somewhere else on the disk, with a copy of a file in it. */
function elsewhere(from: string, name: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "animaquill-files-")), name);
  copyFileSync(from, path);
  return path;
}

/** The window comes to the front, which has the folder looked at again. */
const toTheFront = (page: Page) => page.evaluate(() => dispatchEvent(new Event("focus")));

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

const isBlue = async (page: Page) => {
  const [red = 255, green = 255, blue = 0] = await middle(page);
  return red < 60 && green < 60 && blue > 200;
};

async function goTo(page: Page, time: string) {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "当前时间" }).fill(time);
  await page.keyboard.press("Enter");
}

test.describe("the assets of a project folder", () => {
  test("are taken also when the panel changes under the pointer right before the drop", async ({
    page,
  }) => {
    const disk = await newProjectOnDisk(page);
    await dropOnAssets(page, [elsewhere(RED, "红色.webm")], () =>
      // Only `dragenter` comes before the drop then: the panel takes it all the same.
      assets(page).evaluate((host) => {
        const cover = document.createElement("div");
        cover.style.cssText = "position: absolute; inset: 0; z-index: 5";
        // In the panel itself, which takes what is dropped on it.
        host.firstElementChild?.append(cover);
      }),
    );
    await expect
      .poll(() => assetsIn(disk).map(({ path }) => path), { timeout: 10_000 })
      .toContain("assets/红色.webm");
  });

  test("are copied in from elsewhere, and used where they are when they are in it", async ({
    page,
  }) => {
    const warnings: string[] = [];
    page.on("console", (message) => void warnings.push(message.text()));
    const disk = projectOnDisk();
    putFile(disk, "footage/在里面.webm", RED);
    await openDropped(page, disk);
    await showTab(page, "assets");
    const before = await items(page).count();

    await dropOnAssets(page, [join(disk, "footage/在里面.webm")]);
    await expect(items(page)).toHaveCount(before + 1);
    await expect
      .poll(() => assetsIn(disk).map(({ path }) => path), { timeout: 10_000 })
      .toContain("footage/在里面.webm");
    expect(existsSync(join(disk, "assets/在里面.webm"))).toBe(false);

    await dropOnAssets(page, [elsewhere(RED_BLUE, "红蓝.webm")]);
    await expect(items(page)).toHaveCount(before + 2);
    await expect
      .poll(() => assetsIn(disk).map(({ path }) => path), { timeout: 10_000 })
      .toContain("assets/红蓝.webm");
    expect(readFileSync(join(disk, "assets/红蓝.webm")).equals(readFileSync(RED_BLUE))).toBe(true);
    expect(assetsIn(disk).find(({ path }) => path === "assets/红蓝.webm")?.hash).toBe(
      hashOf(RED_BLUE),
    );

    // The hashes were found out in a worker, away from the page.
    const workers = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter(({ name }) => name.includes("hash-worker"))
        .map(({ name }) => name),
    );
    expect(workers).toHaveLength(1);
    expect(warnings).not.toContainEqual(expect.stringContaining("worker for hashes"));

    // The browser keeps none of them.
    const kept = await page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const request = indexedDB.open("aq-offline-animaquill");
          request.addEventListener("error", () => reject(request.error));
          request.addEventListener("success", () => {
            const keys = request.result.transaction("media").objectStore("media").getAllKeys();
            keys.addEventListener("success", () => {
              const files = keys.result.filter((key) => String(key).includes("sha256-"));
              request.result.close();
              resolve(files.filter((key) => !String(key).includes(":")).length);
            });
          });
        }),
    );
    expect(kept).toBe(0);
  });

  test("show in the picture from the folder, and what replaced one once people take it", async ({
    page,
  }) => {
    const disk = await newProjectOnDisk(page);
    putFile(disk, "assets/红色.webm", RED);
    await dropOnAssets(page, [join(disk, "assets/红色.webm")]);
    await items(page).filter({ hasText: "红色.webm" }).dblclick();
    await expect.poll(() => isRed(page)).toBe(true);

    copyFileSync(RED_BLUE, join(disk, "assets/红色.webm"));
    await toTheFront(page);
    await showTab(page, "problems");
    // The innermost of the lists: problems are listed by file.
    const replaced = problems(page)
      .getByRole("listitem")
      .filter({ hasText: "在外面被换过" })
      .last();
    await expect(replaced).toBeVisible({ timeout: 10_000 });
    await replaced.getByRole("button", { name: "用新文件" }).click();
    await expect(problems(page)).not.toContainText("在外面被换过");
    await expect
      .poll(() => assetsIn(disk).find(({ path }) => path === "assets/红色.webm")?.hash, {
        timeout: 10_000,
      })
      .toBe(hashOf(RED_BLUE));
    await expect.poll(() => isRed(page)).toBe(true);
  });

  test("are found again where people moved them in the folder", async ({ page }) => {
    const disk = await newProjectOnDisk(page);
    putFile(disk, "assets/红色.webm", RED);
    await dropOnAssets(page, [join(disk, "assets/红色.webm")]);
    await expect
      .poll(() => assetsIn(disk).map(({ path }) => path), { timeout: 10_000 })
      .toContain("assets/红色.webm");

    mkdirSync(join(disk, "footage"), { recursive: true });
    renameSync(join(disk, "assets/红色.webm"), join(disk, "footage/红色.webm"));
    await toTheFront(page);
    await showTab(page, "problems");
    const moved = problems(page)
      .getByRole("listitem")
      .filter({ hasText: "footage/红色.webm" })
      .last();
    await expect(moved).toBeVisible({ timeout: 10_000 });
    await moved.getByRole("button", { name: "改用这个位置" }).click();
    await expect
      .poll(() => assetsIn(disk).map(({ path }) => path), { timeout: 10_000 })
      .toContain("footage/红色.webm");
    await expect(problems(page)).not.toContainText("footage/红色.webm");
  });

  test("show as missing in the assets tab, which finds them where people moved them", async ({
    page,
  }) => {
    const disk = await newProjectOnDisk(page);
    putFile(disk, "assets/红色.webm", RED);
    await dropOnAssets(page, [join(disk, "assets/红色.webm")]);
    await expect
      .poll(() => assetsIn(disk).map(({ path }) => path), { timeout: 10_000 })
      .toContain("assets/红色.webm");

    mkdirSync(join(disk, "footage"), { recursive: true });
    renameSync(join(disk, "assets/红色.webm"), join(disk, "footage/红色.webm"));
    await toTheFront(page);
    await showTab(page, "assets");
    const missing = assets(page).getByRole("button", { name: /1 个找不到文件/ });
    await expect(missing).toBeVisible({ timeout: 10_000 });
    await missing.click();
    await assets(page)
      .getByRole("option", { name: "红色.webm" })
      .first()
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: "详细信息" }).click();
    const details = content(page, "properties").getByRole("region", { name: "素材的详细信息" });
    await expect(details.getByRole("note").last()).toContainText("footage/红色.webm");
    await details.getByRole("button", { name: "改用 footage/红色.webm" }).click();
    await expect
      .poll(() => assetsIn(disk).map(({ path }) => path), { timeout: 10_000 })
      .toContain("footage/红色.webm");
    await expect(missing).toHaveCount(0, { timeout: 10_000 });
  });
});

test.describe("the font of a scene in a project folder", () => {
  test.skip(!canCapture, "needs a browser that can capture");

  /**
   * Whether the middle of the picture, and what is around it, look like a character of the font in
   * `fixtures/fonts` that has a white square in a black one in a white one. Nothing where the
   * picture is black.
   */
  const inBlocks = async (page: Page) =>
    (await findCompositor(page))?.evaluate(() => {
      const canvas = document.querySelector("canvas") as HTMLCanvasElement;
      const { width, height } = canvas;
      const data = canvas.getContext("2d")?.getImageData(0, 0, width, height).data ?? [];
      const isWhite = (x: number, y: number) =>
        (data[4 * (Math.round(height * y) * width + Math.round(width / 2 + height * x))] ?? 0) >
        200;
      const isBlack = data.every((value, at) => at % 4 === 3 || value < 50);
      if (isBlack) return undefined;
      const ring = [-0.2, 0.2].flatMap((off) => [isWhite(off, 0.5), isWhite(0, 0.5 + off)]);
      return isWhite(0, 0.5) && !ring.includes(true);
    });

  test("is there as soon as its file is back, and stays when that changes on the disk", async ({
    page,
    problems: said,
  }) => {
    const font = fileURLToPath(new URL("./fixtures/fonts/blocks.woff2", import.meta.url));
    const html = `<!doctype html><style>
      body { margin: 0; height: 100vh; display: grid; place-items: center; background: #000 }
      body { color: #fff; font: 100vh/1 "测试方块", monospace }
    </style>字`;
    const disk = projectFolder({ a: { "index.html": html } }, [
      { duration: "5" },
      { start: "20", duration: "5" },
    ]);
    const blocks = {
      kind: "font",
      path: "assets/blocks.woff2",
      hash: hashOf(font),
      font: { family: "测试方块", weight: [400, 400], style: "normal" },
    };
    put(disk, "assets.json", JSON.stringify({ assets: { blocks } }));
    await openDropped(page, disk);
    await expect.poll(() => inBlocks(page), { timeout: 30_000 }).toBe(false);

    putFile(disk, "assets/blocks.woff2", font);
    await toTheFront(page);
    await expect.poll(() => inBlocks(page), { timeout: 30_000 }).toBe(true);

    // As a program that keeps folders the same does it: what is in it is the same, the file is not.
    putFile(disk, "assets/blocks.woff2", font);
    await toTheFront(page);
    await page.waitForTimeout(1500);
    await goTo(page, "0:15/00");
    await expect.poll(() => inBlocks(page), { timeout: 30_000 }).toBe(undefined);
    await goTo(page, "0:22/00");
    await expect.poll(() => inBlocks(page), { timeout: 30_000 }).toBe(true);
    // Whatever was about to read the file as it changed, such as the small picture of the scene on
    // the timeline, cannot any more, and the browser says so by itself.
    const others = said.filter((each) => !/ERR_UPLOAD_FILE_CHANGED/u.test(each));
    said.splice(0, said.length, ...others);
  });
});

test.describe("the small picture of a scene on the timeline, in a project folder", () => {
  test.skip(!canCapture, "needs a browser that can capture");

  const RED_ONE = [224, 32, 32] as const;
  const BLUE_ONE = [32, 64, 224] as const;
  /** Whether the timeline shows a scene all in one of these colors, with none of the other. */
  const isAllOf = async (page: Page, color: typeof RED_ONE | typeof BLUE_ONE) => {
    const other = color === RED_ONE ? BLUE_ONE : RED_ONE;
    return (await pixelsOf(page, color)) > 500 && (await pixelsOf(page, other)) === 0;
  };

  test("has an image once that is there, also after opening it again", async ({
    page,
    problems: said,
  }) => {
    test.setTimeout(120_000);
    const picture = join(mkdtempSync(join(tmpdir(), "animaquill-files-")), "pic.png");
    writeFileSync(picture, Buffer.from(png(64, 36, () => [...RED_ONE])));
    const html = `<!doctype html><style>
      html, body { margin: 0; height: 100%; background: rgb(${BLUE_ONE.join(" ")}) }
      img { width: 100%; height: 100% }
    </style><img><script>document.querySelector("img").src = aq.asset("pic")</script>`;
    const disk = projectFolder({ a: { "index.html": html } }, [{ duration: "5" }]);
    const info = { width: 64, height: 36 };
    const pic = { kind: "image", path: "assets/pic.png", hash: hashOf(picture), info };
    put(disk, "assets.json", JSON.stringify({ assets: { pic } }));
    await openDropped(page, disk);
    await expect.poll(() => isAllOf(page, BLUE_ONE), { timeout: 30_000 }).toBe(true);
    // That it is not there is what the page says until now.
    said.splice(0);

    putFile(disk, "assets/pic.png", picture);
    await toTheFront(page);
    await expect.poll(() => isAllOf(page, RED_ONE), { timeout: 30_000 }).toBe(true);
    await page.reload();
    await expect.poll(() => isAllOf(page, RED_ONE), { timeout: 30_000 }).toBe(true);
  });

  test("has the image it is of, also when people undid and redid it while it was drawn", async ({
    page,
    devPage,
  }) => {
    test.skip(!devPage, needsDevPage("window.aqExecute"));
    test.setTimeout(120_000);
    const html = `<!doctype html><style>
      html, body { margin: 0; height: 100%; background: rgb(${BLUE_ONE.join(" ")}) }
      img { width: 100%; height: 100% }
    </style><img><script>document.querySelector("img").src = aq.asset("pic")</script>`;
    const disk = projectFolder({ a: { "index.html": html } }, [{ duration: "5" }]);
    mkdirSync(join(disk, "assets"), { recursive: true });
    const [first, second] = [
      ["first.png", [32, 160, 32]] as const,
      ["second.png", RED_ONE] as const,
    ].map(([name, color]) => {
      const path = `assets/${name}`;
      writeFileSync(join(disk, path), Buffer.from(png(64, 36, () => [...color])));
      return { path, hash: hashOf(join(disk, path)) };
    }) as [{ path: string; hash: string }, { path: string; hash: string }];
    const pic = { kind: "image", ...first, info: { width: 64, height: 36 } };
    put(disk, "assets.json", JSON.stringify({ assets: { pic } }));
    await openDropped(page, disk);
    await expect
      .poll(() => pixelsOf(page, [32, 160, 32]), { timeout: 30_000 })
      .toBeGreaterThan(500);

    // Back to the first one as soon as the small picture gets its compositor, which has yet to ask
    // for its files, and to the second one again once that is done.
    await page.evaluate(
      ([one, other]) => {
        const editor = window as unknown as {
          aqExecute(call: unknown): { readonly ok: boolean };
          undone: number;
        };
        const use = (changes: unknown) => {
          const params = { asset: "pic", changes };
          if (!editor.aqExecute({ type: "asset.update", params }).ok) throw new Error("Refused");
        };
        const isDrawn = () => document.querySelector('iframe[data-compositor="clips"]') !== null;
        editor.undone = 0;
        const observer = new MutationObserver(() => {
          if (editor.undone === 0 && isDrawn()) {
            editor.undone = 1;
            use(one);
          } else if (editor.undone === 1 && !isDrawn()) {
            editor.undone = 2;
            observer.disconnect();
            use(other);
          }
        });
        observer.observe(document, { childList: true, subtree: true });
        use(other);
      },
      [first, second] as const,
    );
    const undone = () => page.evaluate(() => (window as unknown as { undone: number }).undone);
    await expect.poll(undone, { timeout: 30_000 }).toBe(2);
    await expect.poll(() => isAllOf(page, RED_ONE), { timeout: 30_000 }).toBe(true);
    await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 30_000 });
    await page.reload();
    await expect.poll(() => isAllOf(page, RED_ONE), { timeout: 30_000 }).toBe(true);
  });

  test("has the font also when that was written again while it was drawn", async ({
    page,
    problems: said,
  }) => {
    test.setTimeout(120_000);
    const font = fileURLToPath(new URL("./fixtures/fonts/blocks.woff2", import.meta.url));
    // So large that the square in the middle of the character is all there is to see.
    const html = `<!doctype html><style>
      body { margin: 0; height: 100vh; display: grid; place-content: center; overflow: hidden }
      body { background: rgb(${BLUE_ONE.join(" ")}); color: rgb(${RED_ONE.join(" ")}) }
      body { font: 400vh/1 "测试方块", monospace; transform: scale(4) }
    </style>字`;
    const disk = projectFolder({ a: { "index.html": html } }, [{ duration: "5" }]);
    const blocks = {
      kind: "font",
      path: "assets/blocks.woff2",
      hash: hashOf(font),
      font: { family: "测试方块", weight: [400, 400], style: "normal" },
    };
    put(disk, "assets.json", JSON.stringify({ assets: { blocks } }));
    putFile(disk, "assets/blocks.woff2", font);
    let written = 0;
    await page.exposeFunction("writeAgain", () => {
      if (written === 0) putFile(disk, "assets/blocks.woff2", font);
      written += 1;
    });
    // Right after the small picture got its files, and before the scene reads them.
    await page.evaluate(() => {
      const { postMessage } = MessagePort.prototype;
      const { writeAgain } = window as unknown as { writeAgain: () => Promise<void> };
      MessagePort.prototype.postMessage = function (
        this: MessagePort,
        message: unknown,
        ...rest: never[]
      ) {
        const send = () => postMessage.call(this, message, ...rest);
        const isFiles = (message as { type?: unknown } | null)?.type === "scene-files";
        if (isFiles && document.querySelector('iframe[data-compositor="clips"]'))
          void writeAgain().then(send);
        else send();
      };
    });
    await openDropped(page, disk);
    await expect.poll(() => written, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect.poll(() => isAllOf(page, RED_ONE), { timeout: 30_000 }).toBe(true);
    // The browser says by itself that the first one could not be read any more.
    const others = said.filter((each) => !/ERR_UPLOAD_FILE_CHANGED/u.test(each));
    said.splice(0, said.length, ...others);
  });
});

/** How a project writes down the hash of so many zeros, without having them in memory. */
function hashOfZeros(bytes: number): string {
  const hash = createHash("sha256");
  const piece = Buffer.alloc(1024 * 1024);
  for (let left = bytes; left > 0; left -= piece.length) {
    hash.update(left >= piece.length ? piece : piece.subarray(0, left));
  }
  return `sha256-${hash.digest("base64").replaceAll("+", "-").replaceAll("/", "_")}`;
}

test.describe("a project folder opened for the first time in a browser", () => {
  test("says which files it reads for their hashes, and which the preview waits for", async ({
    page,
  }) => {
    const disk = projectOnDisk();
    // A large video, as far as reading it goes: the disk keeps no zeros for it.
    const size = 1200 * 1024 * 1024;
    mkdirSync(join(disk, "assets"), { recursive: true });
    const handle = openSync(join(disk, "assets/大.mp4"), "w");
    ftruncateSync(handle, size);
    closeSync(handle);
    const listed = JSON.parse(text(disk, "assets.json"));
    Object.assign(listed.assets.interview, {
      path: "assets/大.mp4",
      size,
      hash: hashOfZeros(size),
    });
    writeFileSync(join(disk, "assets.json"), JSON.stringify(listed, null, 2));
    // Its clip first, where the playhead is.
    const timeline = JSON.parse(text(disk, "timelines/main/timeline.json"));
    for (const track of timeline.tracks) {
      for (const clip of track.clips) {
        if (clip.id === "clip_interview") clip.start = "0";
        if (clip.id === "clip_title") clip.start = "12.5";
      }
    }
    writeFileSync(join(disk, "timelines/main/timeline.json"), JSON.stringify(timeline, null, 2));
    await drop(page, disk);
    await dialog(page).getByRole("button", { name: "知道了，打开项目" }).click();
    const waiting = content(page, "preview").getByRole("status").filter({ hasText: "预览在等" });
    await expect(waiting).toContainText("正在核对素材，预览在等：assets/大.mp4", {
      timeout: 10_000,
    });
    await showTab(page, "assets");
    const reading = assets(page).getByRole("status").filter({ hasText: "正在核对" });
    await expect(reading).toContainText("assets/大.mp4");
  });
});

test.describe("the compositor", () => {
  test("reads a file again when it comes again, as after it changed on the disk", async ({
    page,
  }) => {
    const disk = await newProjectOnDisk(page);
    putFile(disk, "assets/红蓝.webm", RED_BLUE);
    await dropOnAssets(page, [join(disk, "assets/红蓝.webm")]);
    await items(page).filter({ hasText: "红蓝.webm" }).dblclick();
    await goTo(page, "0:01/15");
    await expect.poll(() => isBlue(page)).toBe(true);
    // What arrives for the same file now is red all the way: what was read of the old one goes.
    const red = readFileSync(RED).toString("base64");
    const sendRed = () =>
      content(page, "preview")
        .locator("iframe")
        .evaluate(
          (element: HTMLIFrameElement, { id, data }) => {
            const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
            const file = new Blob([bytes], { type: "video/webm" });
            element.contentWindow?.postMessage({ type: "file", id, file }, "*");
            element.contentWindow?.postMessage({ type: "seek", seconds: 1.5, jump: true }, "*");
          },
          { id: hashOf(RED_BLUE), data: red },
        );
    // The editor sends the one of the disk once more when it sees the new file in the folder, which
    // on a fast computer is only now: red has to come after that.
    await expect
      .poll(async () => {
        await sendRed();
        return isRed(page);
      })
      .toBe(true);
  });
});
