import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  chromium,
  expect,
  test as base,
  type BrowserContext,
  type Frame,
  type Locator,
  type Page,
} from "@playwright/test";

export { expect };

export const tab = (page: Page, type: string) => page.locator(`[data-tab="${type}"]`);
/** What the assets have of the editor's own, by what the view menu calls it. */
const BUILT_IN = {
  transitions: "转场",
  fades: "声音淡化",
  effects: "效果",
  soundEffects: "声音效果",
} as const;

/** The content of a panel; of a kind of what comes with the editor, the assets, which list it. */
export const content = (page: Page, type: string) =>
  page.locator(`[data-panel="${type in BUILT_IN ? "assets" : type}"]`);

/** Shows one kind of what comes with the editor, as the view menu does. */
export async function showBuiltIn(page: Page, kind: keyof typeof BUILT_IN): Promise<void> {
  await page.getByRole("button", { name: "视图", exact: true }).click();
  await page
    .getByRole("menu", { name: "视图" })
    .getByRole("menuitem", { name: BUILT_IN[kind], exact: true })
    .click();
  const assets = page.locator('[data-panel="assets"]');
  await expect(assets).toBeVisible();
  await expect(assets.getByRole("radio", { name: BUILT_IN[kind], exact: true })).toBeChecked();
}

/**
 * Brings a tab to the front, as a click on it does, and puts the keyboard in it. A click on a tab
 * down a side that shows already folds its group up (as in VS Code), so that one only gets the
 * keyboard, as the click would give it.
 */
export async function showTab(page: Page, type: string): Promise<void> {
  if (type in BUILT_IN) return showBuiltIn(page, type as keyof typeof BUILT_IN);
  // The files and the code are not in the layouts that come with the editor: people open them.
  const fromView = { files: "文件", code: "代码" }[type];
  if (fromView && (await tab(page, type).count()) === 0) {
    await page.getByRole("button", { name: "视图", exact: true }).click();
    await page
      .getByRole("menu", { name: "视图" })
      .getByRole("menuitem", { name: fromView, exact: true })
      .click();
    await expect(content(page, type)).toBeVisible();
    return;
  }
  const shows = await tab(page, type).evaluate((element) => {
    const group = element.closest(".dv-groupview");
    return (
      element.closest(".dv-tab")?.classList.contains("dv-active-tab") === true &&
      group?.querySelector('[data-collapsed="true"]') === null
    );
  });
  if (!shows) {
    await tab(page, type).click();
    return;
  }
  const panel = content(page, type);
  await expect(panel).toBeVisible();
  await panel.focus();
}
/**
 * What a tab of resources lists, each once: those used lately show again in a group of their own
 * first, which this leaves out.
 */
export const resourcesIn = (page: Page, type: string) =>
  content(page, type).locator('[role="group"]:not([data-group="recent"]) [role="option"]');
/**
 * Whether a tab scrolls as a whole, up to the view of its group, which only happens when something in
 * it does not fit: its lists scroll on their own.
 */
export const tabScrolls = (page: Page, type: string) =>
  content(page, type).evaluate((element) => {
    for (let at: HTMLElement | null = element as HTMLElement; at; at = at.parentElement) {
      if (at.scrollHeight > at.clientHeight + 1 || at.scrollWidth > at.clientWidth + 1) return true;
      if (at.classList.contains("dv-view")) return false;
    }
    return false;
  });
/** The layout menu, which is named after the layout on screen. */
export const layoutMenu = (page: Page, name: string) =>
  page.getByRole("button", { name: `布局：${name}`, exact: true });

/**
 * The keyframes and the timeline side by side, each alone in a group with its tabs across the
 * top, for what needs both on screen. The layouts that come with the editor have them in one group.
 */
export async function animateBesideTimeline(page: Page) {
  await tab(page, "timeline").click({ button: "right" });
  await page.getByRole("menuitemradio", { name: "选项卡在上方" }).click();
  const from = await tab(page, "keyframes").boundingBox();
  const target = await group(page, "timeline").boundingBox();
  if (!from || !target) throw new Error("no keyframes");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 3 });
  await page.mouse.move(target.x + target.width - 12, target.y + target.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(content(page, "keyframes")).toBeVisible();
  // The timeline alone in its group, so that closing it gives the keyframes all the room.
  // The list of captions is there too, where the project has any.
  for (const other of ["problems", "captions"])
    if ((await tab(page, other).count()) > 0) await tab(page, other).click({ button: "middle" });
  await expect(content(page, "timeline")).toBeVisible();
  const timeline = await group(page, "timeline").boundingBox();
  const keyframes = await group(page, "keyframes").boundingBox();
  expect(timeline && keyframes && timeline.x < keyframes.x).toBe(true);
}

/** Switches layouts from the title bar. */
export async function chooseLayout(page: Page, name: string) {
  await page.getByRole("button", { name: /^布局：/ }).click();
  await page.getByRole("menu").getByRole("menuitemradio", { name, exact: true }).click();
  await expect(layoutMenu(page, name)).toBeVisible();
}

export const group = (page: Page, type: string) =>
  page.locator(".dv-groupview").filter({ has: tab(page, type) });

const previews = new WeakMap<Page, Frame>();
/** Those that have a picture to read. Until the code of the page ran, it is empty. */
const running = new WeakSet<Frame>();

/**
 * The compositor of the preview, once it runs. Thumbnails and sounds have compositors of their own,
 * at the same address, so the address does not say which one it is: the element does. There is none
 * for a moment while a project opens, after a reload, or when a new one takes over.
 */
export async function findCompositor(page: Page): Promise<Frame | undefined> {
  // Tests read the picture over and over while it moves, so finding it again has to cost nothing.
  // A frame stays the same while its element does, and goes away with it.
  let frame = previews.get(page);
  if (!frame || frame.isDetached()) {
    frame = await previewFrame(page);
    if (frame) previews.set(page, frame);
  }
  // Before it goes to its address it is an empty page too, where nothing a test reads is.
  if (!frame?.url().includes("compositor")) return undefined;
  if (!running.has(frame)) {
    // Far from the site, its code comes a good while after its page.
    const hasPicture = () => document.querySelector("canvas") !== null;
    if (!(await frame.evaluate(hasPicture).catch(() => false))) return undefined;
    running.add(frame);
  }
  return frame;
}

async function previewFrame(page: Page): Promise<Frame | undefined> {
  const element = await page.$('iframe[data-compositor="preview"]');
  if (!element) return undefined;
  const frame = await element.contentFrame().catch(() => null);
  await element.dispose().catch(() => {});
  return frame ?? undefined;
}

/** Waits for the compositor of the preview, which takes a moment, as said above. */
export async function compositor(page: Page): Promise<Frame> {
  let found: Frame | undefined;
  await expect
    .poll(async () => (found = await findCompositor(page)) !== undefined, {
      message: "No compositor",
    })
    .toBe(true);
  return found as Frame;
}

/**
 * Makes the window so large that there is room for all the pixels of an export in the preview, one
 * for one, for whoever compares the two: it only draws the pixels it has on the screen.
 */
export async function previewAtFullSize(page: Page): Promise<void> {
  await page.setViewportSize({ width: 4000, height: 2400 });
  const frame = await compositor(page);
  const isFull = () =>
    frame.evaluate(() => {
      const canvas = document.querySelector("canvas");
      return canvas?.width === 1920 && canvas.height === 1080 && canvas.clientWidth === 1920;
    });
  // The picture gets larger once all that is in it is there as large. Of a video that plays
  // backwards that takes decoding from the key frame before, which can be hundreds of frames.
  await expect.poll(isFull, { timeout: 30_000 }).toBe(true);
}

/**
 * Waits until the editor is on the page. `page.goto` and `page.reload` are over at the load event,
 * and the editor comes after that: it starts once what the browser keeps is read, see
 * `mountEditor`. Until it shows, nothing of it listens, so what a test drops in goes nowhere, and
 * the hooks of the development page are not there yet. On a busy machine that takes a while.
 */
export const editorReady = (page: Page) =>
  expect(page.locator("header").first()).toBeVisible({ timeout: 0 });

/**
 * Waits until the project that is opening is there to work on. All of the editor is on the page
 * before that, but where opening takes a while its steps cover it, see `OpeningView`: a click with
 * the mouse goes to them then, and nothing comes of it.
 */
export async function projectOpen(page: Page, within?: { timeout: number }): Promise<void> {
  await expect(tab(page, "preview")).toBeVisible(within);
  // It waits for what it reads for up to 15 seconds, see `OPENING_TIMING`.
  await expect(page.locator("[data-opening]")).toHaveCount(0, { timeout: 20_000 });
}

/**
 * Chooses `item` from the menu `menu` of the title bar, also in a narrow window, where the menus are
 * in one button, "菜单".
 */
export async function chooseFromMenu(page: Page, menu: string, item: string) {
  const header = page.locator("header");
  const folded = header.getByRole("button", { name: "菜单", exact: true });
  if (await folded.isVisible()) {
    await folded.click();
    await page.getByRole("menu", { name: "菜单" }).getByRole("menuitem", { name: menu }).click();
    await page
      .getByRole("menu", { name: menu })
      .getByRole("menuitem", { name: item, exact: true })
      .click();
    return;
  }
  await header.getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: item, exact: true }).click();
}

/**
 * Opens one of the menus inside the menu of the timeline, such as "标记和段落", and resolves to it.
 * What people do all the time is right in the menu; the rest is in these by what it is about.
 */
export async function openTimelineMenu(page: Page, inside: string): Promise<Locator> {
  await page.locator("header").getByRole("button", { name: "时间轴", exact: true }).click();
  await page
    .getByRole("menu", { name: "时间轴", exact: true })
    .getByRole("menuitem", { name: inside, exact: true })
    .click();
  const menu = page.getByRole("menu", { name: inside, exact: true });
  await expect(menu).toBeVisible();
  return menu;
}

/**
 * Watches part of the page from now on for what people see for a moment only, and gives what says
 * all of it that was there since, by its name or else its words. On a busy computer it is over
 * before a test gets to look, all the more once it looked for something else first.
 */
export async function watchFor(
  part: Locator,
  moment: string,
): Promise<() => Promise<readonly string[]>> {
  const seen = await part.evaluateHandle((element, wanted) => {
    const told = new Set<string>();
    const look = () => {
      for (const each of element.querySelectorAll(wanted))
        if (each.checkVisibility()) told.add(each.getAttribute("aria-label") ?? each.textContent);
    };
    const changes = { subtree: true, childList: true, characterData: true, attributes: true };
    new MutationObserver(look).observe(element, changes);
    return told;
  }, moment);
  return () => seen.evaluate((told) => [...told]);
}

/** The same for the clips that light up on the timeline, by their place in it. */
export async function watchForLights(page: Page): Promise<() => Promise<readonly number[]>> {
  const timeline = content(page, "timeline");
  // One that is still lit up from before does not count.
  await expect(timeline.locator('[role="option"][data-flash]')).toHaveCount(0);
  const lit = await timeline.evaluateHandle((panel) => {
    const places = new Set<number>();
    const look = () => {
      for (const [place, clip] of panel.querySelectorAll('[role="option"]').entries())
        if (clip.getAttribute("data-flash") === "true") places.add(place);
    };
    // One that was just added comes with it.
    const changes = { subtree: true, childList: true, attributeFilter: ["data-flash"] };
    new MutationObserver(look).observe(panel, changes);
    return places;
  });
  return () => lit.evaluate((places) => [...places].toSorted((a, b) => a - b));
}

/** Opens the menu with what every program has there: copying, deleting, taking back. */
export async function openEditMenu(page: Page): Promise<Locator> {
  await page.locator("header").getByRole("button", { name: "编辑", exact: true }).click();
  const menu = page.getByRole("menu", { name: "编辑", exact: true });
  await expect(menu).toBeVisible();
  return menu;
}

/** Creates a project the way people do. */
export async function createProject(page: Page, name = "测试项目") {
  await page.getByRole("button", { name: "新建项目" }).click();
  await page.getByRole("textbox", { name: "项目名称" }).fill(name);
  await page.keyboard.press("Enter");
  await projectOpen(page);
}

/** The requests to the outside that reached the network, by context. */
const outside = new WeakMap<BrowserContext, string[]>();
const MODELS_DEV = readFileSync(new URL("fixtures/models-dev.json", import.meta.url), "utf8");

/**
 * Answers models.dev with the copy in `fixtures/models-dev.json`, and notes every other request to
 * a host that is not this computer, the site under test, or one of `allowed` (`*.example.com` is
 * that name and every name under it), to fail the test.
 * A route of a page comes before these, so a test that answers a request itself is not counted.
 */
async function watchOutside(
  context: BrowserContext,
  baseURL: string | undefined,
  allowed: readonly string[],
) {
  const seen: string[] = [];
  outside.set(context, seen);
  const own = baseURL ? new URL(baseURL).hostname : "";
  await context.route(
    (url) => {
      if (url.protocol !== "http:" && url.protocol !== "https:") return false;
      const host = url.hostname;
      return !(
        host === "localhost" ||
        host.endsWith(".localhost") ||
        host === "127.0.0.1" ||
        host === "[::1]" ||
        host === own ||
        allowed.some((each) =>
          each.startsWith("*.")
            ? host.endsWith(each.slice(1)) || host === each.slice(2)
            : host === each,
        )
      );
    },
    async (route) => {
      const url = route.request().url();
      if (url === "https://models.dev/api.json") {
        await route.fulfill({
          status: 200,
          headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
          body: MODELS_DEV,
        });
        return;
      }
      seen.push(`${route.request().method()} ${url}`);
      await route.continue();
    },
  );
}

/**
 * What a test sets on the window of the editor to hear each message to it before the editor does.
 * Whoever starts to listen later hears nothing of strangers, and of a compositor that says it left
 * only when it is out of the page: see `guardPage` in the scene package.
 */
export interface HearsFirst {
  hears?: ((event: MessageEvent) => void) | undefined;
}

/**
 * Opens the editor for every test, with a project unless the test says otherwise, and fails the
 * test when anything was logged as an error.
 */
export const test = base.extend<{
  problems: string[];
  withProject: boolean;
  onDisk: boolean;
  trying: boolean;
  quality: "auto" | "full";
  devPage: boolean;
  folders: boolean;
  layout: "edit" | "first";
  allowExternal: string[];
}>({
  /**
   * The hosts outside this computer that a test may reach for real. Any other request to the
   * outside fails the test, listed by address: a test must not depend on the internet, whose
   * answers change (models.dev did, in the evening of 2026-11-25). Answer it with `page.route`
   * (that one is not counted), or name the host here with `test.use`.
   */
  allowExternal: [[], { option: true }],
  withProject: [true, { option: true }],
  /**
   * Whether projects are folders on the disk, as in Chrome and Edge. Off for everything that is not
   * about that: then projects stay in the browser, as in Firefox, because a test cannot answer the
   * browser's dialog for a folder. See `PROJECTS_HERE_KEY` in the host.
   */
  folders: [false, { option: true }],
  /**
   * The layout tests begin in: "剪辑", with room for every panel on both sides, which most tests go
   * by. "first" is what somebody new gets, see `create-layout.spec.ts`.
   */
  layout: ["edit", { option: true }],
  /**
   * Whether this is the development page, which has things for tests that the site does not:
   * `window.aqExecute`, `window.aqAudio`, `?soundLimit=` and `?sceneStage=plain`, see
   * `dev/main.tsx`, and the version `dev`. `scripts/e2e-prod` turns this off, and what needs them
   * skips itself, see `needsDevPage`.
   */
  devPage: [true, { option: true }],
  /** Whether changes wait for people to save them ("试改"), which they turn on in the settings. */
  trying: [false, { option: true }],
  /**
   * Full by default: the automatic quality follows how fast the machine is, and a test that reads
   * pixels must not depend on that. Only a first value: what a test chooses stays through a reload.
   */
  quality: ["full", { option: true }],
  /**
   * Keeps what the browser saves on the disk, as for people. Normally a test runs in something like
   * a private window, with IndexedDB in memory and little room in it.
   */
  onDisk: [false, { option: true }],
  context: async ({ context, onDisk, baseURL, viewport, allowExternal }, use) => {
    if (!onDisk) {
      await watchOutside(context, baseURL, allowExternal);
      await use(context);
      return;
    }
    const folder = mkdtempSync(join(tmpdir(), "animaquill-profile-"));
    const persistent = await chromium.launchPersistentContext(folder, {
      channel: "chromium",
      acceptDownloads: true,
      ...(baseURL ? { baseURL } : {}),
      viewport,
    });
    await watchOutside(persistent, baseURL, allowExternal);
    await use(persistent);
    await persistent.close();
    rmSync(folder, { recursive: true, force: true });
  },
  problems: [
    async ({ page, withProject, trying, quality, folders, layout }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => {
        if (message.type() !== "error") return;
        const text = message.text();
        // Looking for the relay of AI tools on this computer finds closed ports, which the browser
        // says in the console whatever the page does (local-ai/bridge/bridge.ts).
        if (/^WebSocket connection to 'ws:\/\/127\.0\.0\.1:\d+\/page\?/.test(text)) return;
        const { url } = message.location();
        if (/^http:\/\/127\.0\.0\.1:\d+\/ping$/.test(url)) return;
        // Which resource, where the browser only says that one failed.
        problems.push(text.startsWith("Failed to load resource") && url ? `${text} ${url}` : text);
      });
      // The console does not show every violation. The build of the development page has the
      // policies of the site (vite.config.ts); its server for development, `pnpm dev`, has none.
      await page.addInitScript(() => {
        document.addEventListener("securitypolicyviolation", (event) => {
          console.error(`CSP violation: ${event.violatedDirective} ${event.blockedURI}`);
        });
        if (window !== window.top) return;
        addEventListener("message", (event) => (window as HearsFirst).hears?.(event), true);
      });
      if (!folders) {
        await page.addInitScript(() => {
          if (window !== window.top) return;
          // A scene opened directly has no origin and no storage: its sandbox works.
          try {
            localStorage.setItem("animaquill.projectsInBrowser", "yes");
          } catch {}
          // The browser has agreed to keep the projects (the notice that it did not is no part of
          // the other tests; there is none to see in a test browser that has not been asked).
          try {
            navigator.storage.persisted = async () => true;
            navigator.storage.persist = async () => true;
          } catch {}
        });
      }
      if (layout === "edit") {
        await page.addInitScript(() => {
          if (window !== window.top) return;
          try {
            if (localStorage.getItem("animaquill.layout") !== null) return;
            const saved = { version: 3, current: "edit", custom: [], states: {} };
            localStorage.setItem("animaquill.layout", JSON.stringify(saved));
            localStorage.setItem("aq-offline-animaquill.layout.createOffered", "true");
          } catch {}
        });
      }
      if (trying) {
        // This runs in every frame, and the sandbox of the compositor has no storage.
        await page.addInitScript(() => {
          if (window !== window.top) return;
          try {
            // Only to begin with: what a test sets stays set after a reload.
            const key = "aq-offline-animaquill.trial";
            if (localStorage.getItem(key) === null) {
              localStorage.setItem(key, '{"version":1,"enabled":true}');
            }
          } catch {}
        });
      }
      if (quality !== "auto") {
        await page.addInitScript((choice) => {
          if (window !== window.top) return;
          const key = "aq-offline-animaquill.previewQuality";
          try {
            if (localStorage.getItem(key) === null) {
              localStorage.setItem(key, JSON.stringify({ version: 1, choice }));
            }
          } catch {
            // A page in a sandbox of its own, like a scene opened directly, has no storage at all.
          }
        }, quality);
      }
      await page.goto("/");
      await editorReady(page);
      if (withProject) await createProject(page);
      await use(problems);
      expect(problems).toEqual([]);
      expect(outside.get(page.context()) ?? [], "requests to the internet").toEqual([]);
    },
    { auto: true },
  ],
});

/** Why a test does not run against the site: `test.skip(!devPage, needsDevPage("…"))`. */
export const needsDevPage = (what: string) => `only the development page has ${what}`;

/** Skips the tests around it against the site, for what only the development page has. */
export function devPageOnly(what: string, when = true): void {
  test.skip(({ devPage }) => when && !devPage, needsDevPage(what));
}

/**
 * Waits until what the open project changed is in this browser. A project only in this browser says
 * nothing of being saved while it is (only the failing is told), so it is the log that is looked at:
 * its length stays the same for a moment.
 */
export async function waitSaved(page: Page) {
  let last = -1;
  await expect
    .poll(
      async () => {
        const count = await page.evaluate(async () => {
          const name = "aq-offline-animaquill";
          if (!(await indexedDB.databases()).some((one) => one.name === name)) return 0;
          return new Promise<number>((resolve) => {
            const open = indexedDB.open(name);
            open.addEventListener("error", () => resolve(0));
            open.addEventListener("success", () => {
              const database = open.result;
              if (!database.objectStoreNames.contains("updates")) {
                database.close();
                resolve(0);
                return;
              }
              const request = database.transaction("updates").objectStore("updates").count();
              request.addEventListener("success", () => {
                database.close();
                resolve(request.result);
              });
              request.addEventListener("error", () => {
                database.close();
                resolve(0);
              });
            });
          });
        });
        const same = count === last;
        last = count;
        return same;
      },
      { intervals: [400], timeout: 10_000 },
    )
    .toBe(true);
}

/**
 * Makes the timeline that long from now on, in the bubble of its status bar, for tests of moments
 * on it: a new one is only as long as its clips.
 */
export async function setLength(page: Page, length = "0:10/00") {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "总时长" }).fill(length);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "总时长" })).toHaveCount(0);
}

/**
 * Makes something new from the "新建" menu of the assets tab: a scene, a clip of a colour at the
 * playhead, or a sound made by code
 */
export async function newAsset(page: Page, item: "场景" | "纯色片段" | "代码生成的声音") {
  await content(page, "assets").getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
  if (item !== "场景") return;
  await pickScene(page, "空白");
  // Out of its words, which people type next, and back where it was asked for.
  await expect(page.locator(":focus")).toHaveAccessibleName("标题");
  await page.keyboard.press("Escape");
  await showTab(page, "assets");
}

/** The panel that every "new scene" opens. */
export const scenePicker = (page: Page) =>
  page.getByRole("dialog", { name: /^(新建场景|换样子)$/ });

/** Picks what a new scene looks like: one of the templates, or the blank one. */
export async function pickScene(page: Page, name: string) {
  await scenePicker(page).getByRole("option", { name, exact: true }).click();
  await expect(scenePicker(page)).toHaveCount(0);
}
