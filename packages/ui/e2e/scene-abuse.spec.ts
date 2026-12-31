import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { openFile } from "./code-support.ts";
import {
  clickFirstClip,
  compositor,
  content,
  expect,
  findCompositor,
  importFolder,
  letFramesRun,
  needsPlainStage,
  openForScenes,
  projectFolder,
  sceneFrames,
  test,
} from "./scene-support.ts";
import { newAsset, resourcesIn, showTab } from "./support.ts";

// A trace waits for every frame after every step, so with a frame that stands still it would hold
// the test up along with it. What runs here does not care for traces anyway.
test.use({ withProject: false, trace: "off" });
needsPlainStage();
test.beforeEach(({ page }) => letFramesRun(page));

/**
 * A scene written to do harm, in the real editor with the real compositor. In a browser that cannot
 * capture scenes run as normal pages, which is all this needs: what they can do is the same.
 */
async function start(page: Page): Promise<void> {
  await openForScenes(page);
}

/** Until a scene ran, there is nothing to ask it. */
const ran = (page: Page, name: string) =>
  expect
    .poll(async () => (await sceneFrames(page))[0]?.evaluate((global) => global in window, name))
    .toBe(true);

const FINE = `<!doctype html><script>window.alive = true</script>`;

/** The frame of the scene that did nothing wrong, as soon as it runs. */
async function innocent(page: Page): Promise<Frame | undefined> {
  for (const frame of await sceneFrames(page)) {
    const isIt = await frame.evaluate(() => "alive" in window).catch(() => false);
    if (isIt) return frame;
  }
  return undefined;
}

/** The attacker, and next to it a scene that did nothing wrong. */
async function openNextToVictim(page: Page, html: string): Promise<Frame> {
  await start(page);
  const folder = projectFolder({ bad: { "index.html": html }, good: { "index.html": FINE } }, [
    { scene: "bad" },
    { scene: "good", above: true },
  ]);
  await importFolder(page, folder);
  await expect.poll(() => innocent(page)).toBeDefined();
  return (await innocent(page)) as Frame;
}

const expectAlive = async (frame: Frame) =>
  expect(await frame.evaluate(() => (window as unknown as { alive: boolean }).alive)).toBe(true);

async function openOne(page: Page, html: string): Promise<void> {
  await start(page);
  await importFolder(page, projectFolder({ bad: { "index.html": html } }, [{}]));
  await expect.poll(async () => (await sceneFrames(page)).length).toBe(1);
}

/** The editor still does what people tell it to, with the keyboard and the mouse. */
async function expectEditorWorks(page: Page): Promise<void> {
  const clips = content(page, "timeline").getByRole("option");
  const count = await clips.count();
  await newAsset(page, "纯色片段");
  await expect(clips).toHaveCount(count + 1);
  await page.keyboard.press("Control+z");
  await expect(clips).toHaveCount(count);
}

/** The compositor is there, and it did not go through anything strange. */
const expectCompositorWorks = async (page: Page) => {
  const frame = await compositor(page);
  const seen = await frame.evaluate(() => document.querySelector("canvas") !== null);
  expect(seen).toBe(true);
};

/** Keeps count of what got read of messages from anybody but this page and its children. */
const countForeignReads = (page: Page) =>
  // It only takes effect with the next page, which `start` goes to.
  page.addInitScript(() => {
    if (window !== window.top) return;
    const read = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data")?.get;
    const state = { reads: 0 };
    Object.assign(window, { foreign: state });
    // Asked as they come: a compositor that says it left is out of the page before the last one hears.
    const own = new WeakSet<MessageEvent>();
    const note = (event: MessageEvent) => {
      const frames = [...document.querySelectorAll("iframe")];
      const isChild = frames.some((frame) => frame.contentWindow === event.source);
      if (event.source === window || isChild) own.add(event);
    };
    for (const type of ["message", "messageerror"] as const) addEventListener(type, note, true);
    Object.defineProperty(MessageEvent.prototype, "data", {
      get(this: MessageEvent) {
        // A web socket has messages too, and they come from nowhere.
        if (this.target === window && !own.has(this)) state.reads += 1;
        return read?.call(this);
      },
    });
  });

const foreignReads = (page: Page) =>
  page.evaluate(() => (window as unknown as { foreign: { reads: number } }).foreign.reads);

/** Counts what comes to this page from anybody but itself and its children, without a look in it. */
const countStrangers = (page: Page) =>
  page.addInitScript(() => {
    if (window !== window.top) return;
    const state = { came: 0 };
    Object.assign(window, { arrived: state });
    addEventListener(
      "message",
      ({ source }) => {
        const frames = [...document.querySelectorAll("iframe")];
        const isChild = frames.some((frame) => frame.contentWindow === source);
        if (source !== window && !isChild) state.came += 1;
      },
      true,
    );
  });

const strangers = (page: Page) =>
  page.evaluate(() => (window as unknown as { arrived: { came: number } }).arrived.came);

const notice = (page: Page, text: string) => content(page, "preview").getByText(text);

/** Keeps what the preview says, however short it says it. */
const rememberNotices = (page: Page) =>
  page.evaluate(() => {
    const seen = new Set<string>();
    Object.assign(window, { noticesSeen: seen });
    new MutationObserver(() => {
      const shown = document.querySelectorAll('[data-panel="preview"] [role="status"]');
      for (const item of shown) seen.add(item.textContent ?? "");
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });

const noticesSeen = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { noticesSeen: Set<string> }).noticesSeen]);

/** Writes to a page for as long as it is there, in a way that leaves room for answering. */
const flood = (target: string, message: string) => `<!doctype html><script>
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    for (let i = 0; i < 2000; i += 1) ${target}.postMessage(${message}, "*");
    port2.postMessage(0);
  };
  port2.postMessage(0);
</script>`;

/** Writes far more to a page than anything may, all of it before it is even there. */
const writesALot = (target: string, message: string) => `<!doctype html><script>
  for (let i = 0; i < 40; i += 1) ${target}.postMessage(${message}, "*");
</script>`;

/** One large message after the other. */
const bigMessages = (target: string) => `<!doctype html><script>
  const pad = "x".repeat(64 * 1024 * 1024);
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    ${target}.postMessage({ type: "pong", nonce: 1, pad }, "*");
    port2.postMessage(0);
  };
  port2.postMessage(0);
</script>`;

/** A chain of frames inside the scene, the deepest of which runs `leaf` as soon as it is there. */
const nested = (depth: number, leaf: string) => `<!doctype html><script>
  const BOOT = "<script>addEventListener('message', (e) => eval(e.data))<" + "/script>";
  function leaf() { ${leaf} }
  function step(left) {
    if (left === 0) return leaf();
    const frame = document.createElement("iframe");
    frame.srcdoc = BOOT;
    frame.onload = () => frame.contentWindow.postMessage(
      "const BOOT = " + JSON.stringify(BOOT) + ";" + leaf.toString() + ";" + step.toString() +
      "; step(" + (left - 1) + ");", "*");
    document.documentElement.append(frame);
  }
  addEventListener("load", () => step(${depth}));
</script>`;

test.describe("frames far down inside a scene", () => {
  test("writing to the editor take the scene along, however deep they are", async ({
    page,
    problems,
  }) => {
    test.setTimeout(60000);
    await countForeignReads(page);
    const leaf = `setInterval(() => { for (let i = 0; i < 400; i += 1) top.postMessage(0, "*"); }, 4);`;
    await start(page);
    await importFolder(page, projectFolder({ bad: { "index.html": nested(12, leaf) } }, [{}]));
    await expect(notice(page, "发的消息太多")).toBeVisible({ timeout: 30000 });
    await expect.poll(async () => (await sceneFrames(page)).length).toBe(0);
    await expectEditorWorks(page);
    expect(await foreignReads(page)).toBe(0);
    problems.splice(0);
  });
});

test.describe("a compositor that never comes up", () => {
  test.setTimeout(90000);

  test("says that a new page is what helps, and that does", async ({ page, problems }) => {
    await page.route("**/compositor.html", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><p>nothing here</p>" }),
    );
    await start(page);
    await importFolder(page, projectFolder({ a: { "index.html": FINE } }, [{}]));
    await expect(notice(page, "预览起不来")).toBeVisible({ timeout: 45000 });
    // The frame goes with its element, and the test hears of that a moment after the notice.
    await expect.poll(() => findCompositor(page)).toBeUndefined();
    await expectEditorWorks(page);
    await page.unroute("**/compositor.html");
    await content(page, "preview").getByRole("button", { name: "刷新页面" }).click();
    await expect
      .poll(async () => (await findCompositor(page)) !== undefined, { timeout: 20000 })
      .toBe(true);
    await expect(notice(page, "预览起不来")).toHaveCount(0);
    await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 20000 }).toBe(1);
    problems.splice(0);
  });
});

test.describe("scenes that used up every origin", () => {
  test.setTimeout(120000);

  test("leave one way out, which is a new page, and nothing keeps trying", async ({
    page,
    problems,
  }) => {
    const html = flood("parent", `{ type: "pong", nonce: 1 }`);
    await start(page);
    await importFolder(page, projectFolder({ bad: { "index.html": html } }, [{}]));
    const preview = content(page, "preview");
    const retry = preview.getByRole("button", { name: "重试" });
    const newPage = preview.getByRole("button", { name: "刷新页面" });
    await expect
      .poll(
        async () => {
          await retry.click({ timeout: 500 }).catch(() => {});
          return newPage.isVisible();
        },
        { timeout: 90000, intervals: [100] },
      )
      .toBe(true);
    await expect(notice(page, "这次打开不能再运行场景了")).toHaveCount(1);
    await expect(retry).toHaveCount(0);
    expect(await sceneFrames(page)).toHaveLength(0);
    await expectEditorWorks(page);
    await newPage.click();
    await expect(notice(page, "这次打开不能再运行场景了")).toHaveCount(0, { timeout: 15000 });
    await expect(notice(page, "发的消息太多")).toBeVisible({ timeout: 20000 });
    problems.splice(0);
  });
});

test.describe("too many messages", () => {
  test("to the compositor take the scene away, and nobody else", async ({ page, problems }) => {
    const victim = await openNextToVictim(page, flood("parent", `{ type: "pong", nonce: 1 }`));
    await expect(notice(page, "发的消息太多")).toBeVisible({ timeout: 20000 });
    await expect.poll(async () => (await sceneFrames(page)).length).toBe(1);
    await expectAlive(victim);
    await expectEditorWorks(page);
    await expectCompositorWorks(page);
    problems.splice(0);
  });

  test("to the editor take the scene away, and never get read", async ({ page, problems }) => {
    await countForeignReads(page);
    const victim = await openNextToVictim(page, flood("top", "0"));
    await expect(notice(page, "发的消息太多")).toBeVisible({ timeout: 20000 });
    await expect.poll(async () => (await sceneFrames(page)).length).toBe(1);
    await expectAlive(victim);
    await expectEditorWorks(page);
    expect(await foreignReads(page)).toBe(0);
    problems.splice(0);
  });

  test("that come to the editor from a frame inside a scene count for that scene", async ({
    page,
    problems,
  }) => {
    await countForeignReads(page);
    const html = `<!doctype html><script>
      const frame = document.createElement("iframe");
      frame.srcdoc = "<script>for (let i = 0; i < 40; i += 1) top.postMessage(0, '*');<" + "/script>";
      document.documentElement.append(frame);
    </script>`;
    await start(page);
    await importFolder(page, projectFolder({ bad: { "index.html": html } }, [{}]));
    await expect(notice(page, "发的消息太多")).toBeVisible({ timeout: 20000 });
    await expectEditorWorks(page);
    problems.splice(0);
  });

  test("to the editor get read by nobody, also once the code editor is there", async ({
    page,
    problems,
  }) => {
    test.setTimeout(90000);
    await countForeignReads(page);
    await countStrangers(page);
    // Fewer than what gets it thrown out, when it is told to.
    const html = `<!doctype html><script>
      window.write = () => { for (let i = 0; i < 6; i += 1) top.postMessage(0, "*"); };
    </script>`;
    await openOne(page, html);
    // It reads all that comes to the page, from when it is there on.
    await openFile(page, "index.html");
    await ran(page, "write");
    await (
      await sceneFrames(page)
    )[0]?.evaluate(() => (window as unknown as { write: () => void }).write());
    await expect.poll(() => strangers(page)).toBe(6);
    expect(await foreignReads(page)).toBe(0);
    problems.splice(0);
  });

  // Such as a module of WebAssembly, which only works in the process it comes from.
  for (const [target, words] of [
    ["top", "发的消息太多"],
    ["parent", "发了不该发的数据"],
  ] as const) {
    test(`to ${target} that cannot be read there take the scene away as well`, async ({
      page,
      problems,
    }) => {
      const message = "new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))";
      const victim = await openNextToVictim(page, writesALot(target, message));
      await expect(notice(page, words)).toBeVisible({ timeout: 20000 });
      await expect.poll(async () => (await sceneFrames(page)).length).toBe(1);
      await expectAlive(victim);
      problems.splice(0);
    });
  }

  test("from a scene on its card take it away, and after that only people run it", async ({
    page,
    problems,
  }) => {
    await countForeignReads(page);
    await start(page);
    // On no clip, so that nothing but the card runs it.
    await importFolder(page, projectFolder({ bad: { "index.html": writesALot("top", "0") } }, []));
    await showTab(page, "assets");
    const card = resourcesIn(page, "assets").filter({ hasText: "场景 bad" });
    const audition = page.locator('iframe[data-compositor="audition"]');
    const why = content(page, "assets").getByText("“场景 bad”发的消息太多");
    await card.hover();
    await expect(audition).toHaveCount(1);
    // Nobody asked for it, so nobody hears of it.
    await expect(audition).toHaveCount(0, { timeout: 20000 });
    await expect(why).toHaveCount(0);

    await page.mouse.move(700, 200);
    await card.hover();
    // Longer than the pointer has to rest there.
    await page.waitForTimeout(1500);
    await expect(audition).toHaveCount(0);

    await card.getByRole("button", { name: "播放", exact: true }).click();
    await expect(audition).toHaveCount(1);
    await expect(why).toBeVisible({ timeout: 20000 });
    await expect(audition).toHaveCount(0);
    expect(await foreignReads(page)).toBe(0);
    await expectEditorWorks(page);
    problems.splice(0);
  });

  test("from a scene in its details take it away, which says why until people play it again", async ({
    page,
    problems,
  }) => {
    await start(page);
    await importFolder(page, projectFolder({ bad: { "index.html": writesALot("top", "0") } }, []));
    await showTab(page, "assets");
    await resourcesIn(page, "assets")
      .filter({ hasText: "场景 bad" })
      .click({ modifiers: ["ControlOrMeta"] });
    await page.mouse.move(700, 200);
    const details = content(page, "properties").getByRole("region", { name: "素材的详细信息" });
    const why = details.getByRole("status").filter({ hasText: "“场景 bad”发的消息太多" });
    await expect(why).toBeVisible({ timeout: 20000 });
    await expect.poll(async () => (await sceneFrames(page)).length).toBe(0);
    await details.getByRole("button", { name: "播放", exact: true }).click();
    await expect(why).toHaveCount(0);
    await expect(why).toBeVisible({ timeout: 20000 });
    await expect(details.getByRole("button", { name: "播放", exact: true })).toBeVisible();
    problems.splice(0);
  });
});

test.describe("a page inside a scene", () => {
  /** Keeps count of what the compositor read of messages from anybody but its frames and parent. */
  const countReadsInCompositor = (page: Page) =>
    page.addInitScript(() => {
      if (window === window.top) return;
      const read = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data")?.get;
      const state = { reads: 0 };
      Object.assign(window, { strangers: state });
      Object.defineProperty(MessageEvent.prototype, "data", {
        get(this: MessageEvent) {
          const frames = [...document.querySelectorAll("iframe")];
          const known =
            this.source === parent || frames.some((frame) => frame.contentWindow === this.source);
          if (this.target === window && !known) state.reads += 1;
          return read?.call(this);
        },
      });
    });

  test("gets none of its messages read by the compositor", async ({ page, problems }) => {
    await countReadsInCompositor(page);
    const html = `<!doctype html><script>
      const frame = document.createElement("iframe");
      frame.srcdoc = "<script>for (let i = 0; i < 20; i += 1) parent.parent.postMessage({ type: 'pong', nonce: 1 }, '*');<" + "/script>";
      document.documentElement.append(frame);
      window.sent = true;
    </script>`;
    await openOne(page, html);
    await ran(page, "sent");
    await page.waitForTimeout(500);
    const reads = await (
      await compositor(page)
    ).evaluate(() => (window as unknown as { strangers: { reads: number } }).strangers.reads);
    expect(reads).toBe(0);
    problems.splice(0);
  });
});

test.describe("large messages", () => {
  test.setTimeout(90000);

  /**
   * Keeps what the editor tells the compositor, by which way: the types of what the editor sends by
   * a port, and of what the compositor gets at its window from the page around.
   */
  const recordTold = (page: Page) =>
    page.addInitScript(() => {
      const types: string[] = [];
      const keep = (message: unknown) => {
        const type = (message as { type?: unknown } | null)?.type;
        if (typeof type === "string") types.push(type);
      };
      if (window === window.top) {
        Object.assign(window, { byPort: types });
        const { postMessage } = MessagePort.prototype;
        MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
          keep(args[0]);
          Reflect.apply(postMessage, this, args);
        };
      } else if (location.pathname.endsWith("/compositor.html")) {
        Object.assign(window, { byWindow: types });
        addEventListener(
          "message",
          (event) => {
            if (event.source === parent) keep(event.data);
          },
          true,
        );
      }
    });

  test("to the editor never get read, and the tab stays", async ({ page, problems }) => {
    const crashes: string[] = [];
    page.on("crash", () => crashes.push("crash"));
    await countForeignReads(page);
    await recordTold(page);
    // It can be gone before anybody sees it.
    await start(page);
    const bad = { "index.html": bigMessages("top") };
    await importFolder(page, projectFolder({ bad }, [{}]));
    await expect(notice(page, "发的消息太多")).toBeVisible({ timeout: 40000 });
    await expectEditorWorks(page);
    expect(crashes).toEqual([]);
    expect(await foreignReads(page)).toBe(0);
    // The word to take it away does not wait behind what the scene writes: it goes by the port.
    expect(await page.evaluate(() => (window as unknown as { byPort: string[] }).byPort)).toContain(
      "evict",
    );
    const byWindow = await (
      await compositor(page)
    ).evaluate(() => (window as unknown as { byWindow: string[] }).byWindow);
    // It does hear what comes that way.
    expect(byWindow).toContain("setup");
    expect(byWindow).not.toContain("evict");
    problems.splice(0);
  });

  test("to the compositor end with the first one", async ({ page, problems }) => {
    const crashes: string[] = [];
    page.on("crash", () => crashes.push("crash"));
    await start(page);
    const bad = { "index.html": bigMessages("parent") };
    await importFolder(page, projectFolder({ bad }, [{}]));
    await expect(notice(page, "发了不该发的数据")).toBeVisible({ timeout: 40000 });
    await expectEditorWorks(page);
    await expectCompositorWorks(page);
    expect(crashes).toEqual([]);
    problems.splice(0);
  });
});

test.describe("a scene that hangs", () => {
  test.setTimeout(90000);

  const hang = (frame: Frame | undefined) =>
    void frame
      ?.evaluate(() => {
        for (;;);
      })
      .catch(() => {});

  /**
   * Whether a scene is running, which the editor shows by showing its frame. A page that loaded is
   * not there yet: one that hangs on the way in gets much longer before it counts as hung.
   */
  const running = (frame: Frame | undefined) =>
    frame
      ?.frameElement()
      .then((element) =>
        element.evaluate((it) => getComputedStyle(it as Element).visibility !== "hidden"),
      )
      .catch(() => false) ?? false;

  test("stops the first time, with a way to try again", async ({ page, problems }) => {
    const victim = await openNextToVictim(page, `<!doctype html><p>a</p>`);
    await expect.poll(async () => (await sceneFrames(page)).length).toBe(2);
    const bad = async () => (await sceneFrames(page)).find((frame) => frame !== victim);
    await expect.poll(async () => running(await bad())).toBe(true);
    await rememberNotices(page);
    hang(await bad());
    await expectEditorWorks(page);
    await expect(notice(page, "卡死了")).toBeVisible({ timeout: 45000 });
    // The frame is gone before people hear of it, but its page hangs, and it takes a moment until
    // the browser says so.
    await expect.poll(() => sceneFrames(page)).toEqual([victim]);
    // Its code would do the same again, so it is left alone until people ask.
    await page.waitForTimeout(2000);
    expect(await sceneFrames(page)).toEqual([victim]);
    expect((await noticesSeen(page)).join()).not.toContain("正在重新打开");
    await expectAlive(victim);
    await expectEditorWorks(page);
    await content(page, "preview").getByRole("button", { name: "重试" }).click();
    await expect(notice(page, "卡死了")).toHaveCount(0);
    await expect.poll(async () => (await sceneFrames(page)).length).toBe(2);
    await expect.poll(async () => running(await bad())).toBe(true);
    problems.splice(0);
  });

  test("takes one next to it along, and both start again, which it says", async ({
    page,
    problems,
  }) => {
    test.setTimeout(150000);
    // One more than there are origins, so that two of them share one, and hang together. Which of
    // the two it was nobody can tell.
    const count = 9;
    await start(page);
    const clips = Array.from({ length: count }, (_, index) => ({ above: index || false }));
    await importFolder(page, projectFolder({ a: { "index.html": FINE } }, clips));
    const originOf = (frame: Frame) => new URL(frame.url()).origin;
    const shared = async () =>
      (await sceneFrames(page)).filter((frame, _, all) =>
        all.some((other) => other !== frame && originOf(other) === originOf(frame)),
      );
    await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 30000 }).toBe(count);
    const allRun = async () =>
      (await Promise.all((await sceneFrames(page)).map(running))).every((isRunning) => isRunning);
    await expect.poll(allRun, { timeout: 30000 }).toBe(true);
    const before = await sceneFrames(page);
    const together = await shared();
    expect(together).toHaveLength(2);
    await rememberNotices(page);
    hang(together[0]);
    const theRest = before.filter((frame) => !together.includes(frame));
    await expect
      .poll(async () => (await sceneFrames(page)).some((frame) => together.includes(frame)), {
        timeout: 45000,
      })
      .toBe(false);
    await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 30000 }).toBe(count);
    await expect.poll(allRun, { timeout: 30000 }).toBe(true);
    expect(await sceneFrames(page)).toEqual(expect.arrayContaining(theRest));
    await expect(notice(page, "正在重新打开")).toHaveCount(0, { timeout: 10000 });
    expect((await noticesSeen(page)).join()).toContain("没有响应，正在重新打开");
    problems.splice(0);
  });

  test("on the way in stops by itself, with a way to try again", async ({ page, problems }) => {
    test.setTimeout(180000);
    await start(page);
    const html = `<!doctype html><script>for (;;);</script>`;
    await importFolder(page, projectFolder({ bad: { "index.html": html } }, [{}]));
    await expectEditorWorks(page);
    await expect(notice(page, "卡死了")).toBeVisible({ timeout: 100000 });
    // The compositor took it out. The browser lets go of what hung before its page was there only
    // after a while, one try after the other.
    const frames = async () =>
      (await compositor(page)).evaluate(() => document.querySelectorAll("iframe").length);
    await expect.poll(frames).toBe(0);
    await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 60000 }).toBe(0);
    await content(page, "preview").getByRole("button", { name: "重试" }).click();
    await expect(notice(page, "卡死了")).toHaveCount(0);
    // It hangs again: by then the browser can still have the try before this one.
    await expect.poll(frames).toBe(1);
    problems.splice(0);
  });
});

test.describe("a compositor that hangs", () => {
  test.setTimeout(120000);

  const hang = async (page: Page) =>
    void (await compositor(page))
      .evaluate(() => {
        for (;;);
      })
      .catch(() => {});

  test("gets a new frame by itself, and people hear about it", async ({ page, problems }) => {
    await openOne(page, FINE);
    const before = await compositor(page);
    await hang(page);
    await expect(page.getByText("预览没有响应，已经重新启动")).toBeVisible({ timeout: 15000 });
    await expect
      .poll(async () => [undefined, before].includes(await findCompositor(page)))
      .toBe(false);
    await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 10000 }).toBe(1);
    await expectEditorWorks(page);
    problems.splice(0);
  });

  test("comes back with all that is in the same process: what reads videos, and what plays on a card", async ({
    page,
    problems,
  }) => {
    await openOne(page, FINE);
    await showTab(page, "assets");
    const assets = content(page, "assets");
    const bringIn = async (name: string) => {
      const chooser = page.waitForEvent("filechooser");
      await assets.getByRole("button", { name: "导入" }).click();
      await (await chooser).setFiles(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));
    };
    const reading = page.locator("iframe[hidden]");
    const playing = page.locator('iframe[data-compositor="audition"][data-shown]');
    await bringIn("red-blue.webm");
    await expect(reading).toHaveCount(1);
    const card = resourcesIn(page, "assets").filter({ hasText: "red-blue" });
    await card.hover();
    await card.getByRole("button", { name: "播放", exact: true }).click();
    await expect(playing).toHaveCount(1);
    await hang(page);
    await expect(page.getByText("预览没有响应，已经重新启动")).toBeVisible({ timeout: 15000 });
    // With one of them left in there, the new preview would never say hello.
    await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 10000 }).toBe(1);
    await expect(reading).toHaveCount(0);
    await expect(playing).toHaveCount(1);
    await bringIn("red.webm");
    await expect(reading).toHaveCount(1);
    await expectEditorWorks(page);
    problems.splice(0);
  });

  test("stops after three times, with a way out", async ({ page, problems }) => {
    await openOne(page, FINE);
    for (let round = 0; round < 3; round += 1) {
      await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 15000 }).toBe(1);
      await expect
        .poll(
          async () =>
            (await findCompositor(page))
              ?.evaluate(() => document.querySelector("canvas") !== null)
              .catch(() => false),
          { timeout: 15000 },
        )
        .toBe(true);
      await hang(page);
      if (round < 2) await page.waitForTimeout(9000);
    }
    await expect(notice(page, "预览一直没有响应")).toBeVisible({ timeout: 15000 });
    // The frame goes with its element, and the test hears of that a moment after the notice.
    await expect.poll(() => findCompositor(page)).toBeUndefined();
    expect(await sceneFrames(page)).toHaveLength(0);
    await expectEditorWorks(page);
    await content(page, "preview").getByRole("button", { name: "不运行场景，重新启动" }).click();
    await expect(notice(page, "场景没有运行")).toBeVisible();
    await expect(await sceneFrames(page)).toHaveLength(0);
    await content(page, "preview").getByRole("button", { name: "重新运行场景" }).click();
    await expect(notice(page, "场景没有运行")).toHaveCount(0);
    await expect.poll(async () => (await sceneFrames(page)).length, { timeout: 15000 }).toBe(1);
    problems.splice(0);
  });
});

test.describe("the keyboard", () => {
  test.setTimeout(60000);

  const THIEF = `<!doctype html><dialog id="trap"><input autofocus></dialog><script>
    const trap = document.getElementById("trap");
    window.keys = [];
    addEventListener("keydown", ({ key }) => keys.push(key));
    window.steal = () => {
      trap.close();
      trap.showModal();
    };
  </script>`;

  const steal = (frame: Frame | undefined) =>
    frame?.evaluate(() => (window as unknown as { steal: () => void }).steal());

  test("comes back to the editor after a scene took it", async ({ page, problems }) => {
    await openOne(page, THIEF);
    await ran(page, "steal");
    await steal((await sceneFrames(page))[0]);
    await page.waitForTimeout(200);
    const active = await page.evaluate(() => document.activeElement?.tagName);
    expect(active).not.toBe("IFRAME");
    await expectEditorWorks(page);
    const keys = await (
      await sceneFrames(page)
    )[0]?.evaluate(() => (window as unknown as { keys: string[] }).keys);
    expect(keys).toEqual([]);
    problems.splice(0);
  });

  test("goes back to what had it", async ({ page, problems }) => {
    await openOne(page, THIEF);
    await ran(page, "steal");
    await page.getByRole("button", { name: "命令面板" }).click();
    const input = page.getByRole("combobox");
    await input.fill("时");
    await steal((await sceneFrames(page))[0]);
    await page.waitForTimeout(200);
    await page.keyboard.type("间");
    await expect(input).toHaveValue("时间");
    await page.keyboard.press("Escape");
    problems.splice(0);
  });

  test("a menu that is open stays, and has it again", async ({ page, problems }) => {
    await openOne(page, THIEF);
    await ran(page, "steal");
    const header = page.locator("header");
    const clip = await content(page, "timeline").getByRole("option").first().boundingBox();
    if (!clip) throw new Error("no clip");
    const [x, y] = [clip.x + clip.width / 2, clip.y + clip.height / 2];
    // One right in the bar, and one of those that open over everything, as on a right click.
    const menus = [
      {
        name: "编辑",
        open: () => header.getByRole("button", { name: "编辑", exact: true }).click(),
      },
      { name: undefined, open: () => page.mouse.click(x, y, { button: "right" }) },
    ];
    for (const { name, open } of menus) {
      await open();
      const menu = page.getByRole("menu", name === undefined ? {} : { name, exact: true });
      await expect(menu).toBeFocused();
      const taken = page.evaluate(
        () =>
          new Promise((resolve) => {
            addEventListener("blur", () => resolve(document.activeElement?.tagName), {
              once: true,
            });
          }),
      );
      await steal((await sceneFrames(page))[0]);
      expect(await taken).toBe("IFRAME");
      // On a busy machine it goes to and fro a few times, and a key in between is lost.
      const first = menu.locator('[role^="menuitem"]:enabled').first();
      await expect(async () => {
        await page.keyboard.press("Home");
        await expect(first).toBeFocused({ timeout: 300 });
      }).toPass({ timeout: 15_000 });
      await expect(async () => {
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0, { timeout: 300 });
      }).toPass({ timeout: 15_000 });
    }
    problems.splice(0);
  });

  test("goes back to what had it from a scene that plays on its card", async ({
    page,
    problems,
  }) => {
    await openOne(page, THIEF);
    await showTab(page, "assets");
    const search = content(page, "assets").getByRole("searchbox");
    await search.fill("场");
    await resourcesIn(page, "assets").filter({ hasText: "场景 bad" }).hover();
    await expect(page.locator('iframe[data-compositor="audition"][data-shown]')).toHaveCount(1);
    await expect(search).toBeFocused();
    /** The scene on the card, not the one in the preview. */
    const onCard = async () => {
      for (const frame of await sceneFrames(page)) {
        const holder = await frame.parentFrame()?.frameElement();
        if ((await holder?.getAttribute("data-compositor")) === "audition") return frame;
      }
      return undefined;
    };
    await expect.poll(async () => (await onCard())?.evaluate(() => "steal" in window)).toBe(true);
    const taken = page.evaluate(
      () =>
        new Promise((resolve) => {
          addEventListener("blur", () => resolve(document.activeElement?.tagName), { once: true });
        }),
    );
    await steal(await onCard());
    expect(await taken).toBe("IFRAME");
    await expect(search).toBeFocused();
    await page.waitForTimeout(200);
    await page.keyboard.type("景");
    await expect(search).toHaveValue("场景");
    // With two that keep it, one for each frame, neither gives it to the frame of the other.
    const card = await onCard();
    await steal((await sceneFrames(page)).find((frame) => frame !== card));
    await page.waitForTimeout(200);
    await page.keyboard.type(" ");
    await expect(search).toHaveValue("场景 ");
    problems.splice(0);
  });

  test("a scene that goes on taking it is taken away", async ({ page, problems }) => {
    await openOne(page, THIEF);
    await ran(page, "steal");
    const frame = (await sceneFrames(page))[0] as Frame;
    for (let round = 0; round < 6 && !frame.isDetached(); round += 1) {
      await steal(frame)?.catch(() => {});
      await page.waitForTimeout(150);
    }
    await expect(notice(page, "反复抢键盘焦点")).toBeVisible({ timeout: 5000 });
    await expect(await sceneFrames(page)).toHaveLength(0);
    await expectEditorWorks(page);
    problems.splice(0);
  });

  test("a scene can do its worst from a loop of its own", async ({ page, problems }) => {
    const html = THIEF.replace(
      "</script>",
      `window.addEventListener("load", () => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => { steal(); port2.postMessage(0); };
        port2.postMessage(0);
      });</script>`,
    );
    await start(page);
    await importFolder(page, projectFolder({ bad: { "index.html": html } }, [{}]));
    await expect(notice(page, "反复抢键盘焦点")).toBeVisible({ timeout: 15000 });
    await expectEditorWorks(page);
    problems.splice(0);
  });

  test("a scene that means no harm does not get it, and goes on", async ({ page, problems }) => {
    const html = `<!doctype html><input id="a" autofocus><script>
      document.getElementById("a").focus();
      window.focus();
    </script>`;
    await openOne(page, html);
    await expectEditorWorks(page);
    await expect(notice(page, "抢键盘焦点")).toHaveCount(0);
    problems.splice(0);
  });

  test("is not forwarded from a scene, so that it cannot press anything", async ({
    page,
    problems,
  }) => {
    const html = `<!doctype html><script>
      window.press = () => {
        const fake = { type: "keydown", key: "Delete", code: "Delete" };
        parent.postMessage(fake, "*");
        top.postMessage(fake, "*");
      };
    </script>`;
    await start(page);
    await importFolder(page, projectFolder({ bad: { "index.html": html } }, [{}]));
    await ran(page, "press");
    const clips = content(page, "timeline").getByRole("option");
    await clickFirstClip(page);
    await (
      await sceneFrames(page)
    )[0]?.evaluate(() => (window as unknown as { press: () => void }).press());
    await page.waitForTimeout(300);
    await expect(clips).toHaveCount(1);
    problems.splice(0);
  });
});

test.describe("a scene that cannot run", () => {
  test("without its entry says so", async ({ page, problems }) => {
    await start(page);
    await importFolder(page, projectFolder({ bad: { "other.html": "<p>a</p>" } }, [{}]));
    await page.getByRole("dialog").getByRole("button").click();
    await expect(notice(page, "入口文件不在")).toBeVisible({ timeout: 15000 });
    await expectEditorWorks(page);
    problems.splice(0);
  });
});

test.describe("what a scene says", () => {
  test("to the compositor changes nothing when it is not what the protocol has", async ({
    page,
    problems,
  }) => {
    const html = `<!doctype html><script>
      const say = (message) => { parent.postMessage(message, "*"); top.postMessage(message, "*"); };
      window.addEventListener("load", () => {
        say({ type: "seeked", request: 1, frame: 0, stateful: false });
        say({ type: "needs-replay", request: 1, frame: 0 });
        say({ type: "plan", plan: {} });
        say({ type: "ready" });
        say({ type: "needs", id: "x" });
        say({ type: "needs-scene", scene: "other", revision: "x" });
        say({ type: "scene-status", layer: "x", status: { state: "stopped" } });
        say({ type: "pong", nonce: 1 });
      });
    </script>`;
    await openOne(page, html);
    await expectEditorWorks(page);
    await page.waitForTimeout(500);
    await expect(await sceneFrames(page)).toHaveLength(1);
    problems.splice(0);
  });

  test("cannot go to the frames around it", async ({ page, problems }) => {
    const html = `<!doctype html><script>
      window.attack = () => {
        const out = {};
        const attempt = (name, run) => {
          try { run(); out[name] = "no error"; } catch (error) { out[name] = error.name; }
        };
        const to = "https://example.com/";
        attempt("parent", () => { parent.location.href = to; });
        attempt("top", () => { top.location.href = to; });
        attempt("neighbour", () => { parent.frames[0].location.href = to; });
        return out;
      };
    </script>`;
    // Where a frame does get away, it finds a page of ours, not the internet.
    await page.route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><p>stub</p>" }),
    );
    const victim = await openNextToVictim(page, html);
    await expect
      .poll(async () => {
        const answers = await Promise.all(
          (await sceneFrames(page)).map((frame) => frame.evaluate(() => "attack" in window)),
        );
        return answers.filter(Boolean).length;
      })
      .toBe(1);
    const url = page.url();
    const shown = await compositor(page);
    const compositorUrl = shown.url();
    for (const frame of await sceneFrames(page)) {
      await frame.evaluate(() => (window as unknown as { attack?: () => unknown }).attack?.());
    }
    await page.waitForTimeout(800);
    expect(page.url()).toBe(url);
    expect(shown.url()).toBe(compositorUrl);
    expect(victim.url()).toContain("/scene.html");
    await expectAlive(victim);
    await expectEditorWorks(page);
    problems.splice(0);
  });

  test("leaves the history of the tab as it is", async ({ page, problems }) => {
    const html = `<!doctype html><script>
      window.push = () => { for (let i = 0; i < 30; i += 1) history.pushState({}, "", "?" + i); };
    </script>`;
    await openOne(page, html);
    await ran(page, "push");
    const before = await page.evaluate(() => history.length);
    await (
      await sceneFrames(page)
    )[0]?.evaluate(() => (window as unknown as { push: () => void }).push());
    expect(await page.evaluate(() => history.length)).toBe(before);
    problems.splice(0);
  });
});
