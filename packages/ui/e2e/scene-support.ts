import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  createProject,
  writeProject,
  type NewProject,
  type SceneManifest,
} from "@animaquill/schema";
import type { Frame, Page } from "@playwright/test";
import {
  compositor,
  content,
  devPageOnly,
  expect,
  findCompositor,
  group,
  showTab,
  tab,
  test,
  waitSaved,
} from "./support.ts";

/** Whether the browser of this run can capture. The one that comes with Playwright cannot yet. */
export const canCapture = Boolean(process.env["AQ_CHROME"]);

/**
 * Opens the editor so that scenes run, also in a browser that cannot capture: there they run as
 * normal pages. Only the development page can be told to, so against the site what needs that only
 * runs in a browser that can capture, which `needsPlainStage` says.
 */
export const openForScenes = (page: Page) => page.goto(canCapture ? "/" : "/?sceneStage=plain");
/** The same for the project that is open. */
export async function reopenForScenes(page: Page): Promise<void> {
  if (canCapture) return;
  await waitSaved(page);
  await page.goto(`${new URL(page.url()).pathname}?sceneStage=plain`);
  await expect(tab(page, "preview")).toBeVisible();
}
export const needsPlainStage = () =>
  devPageOnly("?sceneStage=plain, for scenes in a browser that cannot capture", !canCapture);

/** A clip with a scene, on the first video track. */
export interface SceneClip {
  readonly id?: string;
  readonly scene?: string;
  readonly start?: string;
  readonly duration?: string;
  readonly offset?: string;
  readonly properties?: Readonly<Record<string, unknown>>;
  /** On a track above the first one: the same for all that say so, or one for each number. */
  readonly above?: boolean | number;
}

/** Writes a project with scenes to a folder, for what the interface has no way of making yet. */
export function projectFolder(
  scenes: Readonly<Record<string, Readonly<Record<string, string>>>>,
  clips: readonly SceneClip[],
  format?: NewProject["format"],
  /** What goes into `scene.json` of a scene apart from its name and its entry. */
  manifests: Readonly<Record<string, Partial<SceneManifest>>> = {},
): string {
  const written = Object.keys(scenes).map((id): [string, SceneManifest] => [
    id,
    { name: `场景 ${id}`, entry: "index.html", runtime: 1, ...manifests[id] },
  ]);
  const created = createProject({ name: "场景项目", ...(format && { format }) });
  const project = { ...created, scenes: new Map(written) };
  const files = writeProject(project);
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string) as {
    sections: { duration: string }[];
    tracks: { clips: unknown[] }[];
  };
  timeline.sections = timeline.sections.map((section) => ({ ...section, duration: "30" }));
  const placed = clips.map((clip, index) => ({
    id: clip.id ?? `clip${index}`,
    start: clip.start ?? "0",
    duration: clip.duration ?? "10",
    source: { kind: "scene", scene: clip.scene ?? Object.keys(scenes)[0] },
    ...(clip.offset && { offset: clip.offset }),
    ...(clip.properties && { properties: clip.properties }),
  }));
  const on = (above: boolean | number) =>
    placed.filter((_, index) => (clips[index]?.above ?? false) === above);
  (timeline.tracks[0] as { clips: unknown[] }).clips = on(false);
  const others = new Set(clips.flatMap(({ above }) => (above ? [above] : [])));
  const upper = [...others].map((above) => ({
    id: above === true ? "upper" : `upper${above}`,
    kind: "video",
    clips: on(above),
  }));
  timeline.tracks.splice(1, 0, ...(upper as never[]));
  files.set(path, JSON.stringify(timeline));
  for (const [id, sceneFiles] of Object.entries(scenes)) {
    for (const [name, text] of Object.entries(sceneFiles)) files.set(`scenes/${id}/${name}`, text);
  }
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-scene-")), "项目");
  for (const [name, text] of files) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

/** Up to what the editor says about the code in a project. The page has to be on the start page. */
export async function chooseFolder(page: Page, folder: string): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  // From the file menu: the start page offers only new projects.
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "导入项目文件夹" }).click();
  await (await chooser).setFiles(folder);
}

export const openAnyway = (page: Page) =>
  page.getByRole("dialog").getByRole("button", { name: "知道了，打开项目" }).click();

/** Brings a project in the way people do. */
export async function importFolder(page: Page, folder: string): Promise<void> {
  await chooseFolder(page, folder);
  await openAnyway(page);
  await expect(tab(page, "preview")).toBeVisible();
}

/**
 * Puts the code in front of the preview, as people do who drag its tab onto the picture. The page
 * itself still shows, and so nothing tells the preview that nobody sees it.
 */
export async function coverPreview(page: Page): Promise<void> {
  await showTab(page, "code");
  const from = await tab(page, "code").boundingBox();
  const to = await group(page, "preview").boundingBox();
  if (!from || !to) throw new Error("No tab to drag");
  const [x, y] = [from.x + from.width / 2, from.y + from.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 8, y + 8, { steps: 3 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  await expectCovered(page);
}

export async function expectCovered(page: Page): Promise<void> {
  await expect(content(page, "code")).toBeVisible();
  await expect(content(page, "preview")).toBeHidden();
}

/** Opens a project that has one scene from this page on the timeline, from the start of it. */
export const openScene = (page: Page, html: string, clip: SceneClip = {}) =>
  importFolder(page, projectFolder({ a: { "index.html": html } }, [clip]));

export { compositor, findCompositor };

/**
 * Whether it is only there until it said that it left, see `Farewell`, or gone by now. The page
 * around it can be stuck, and answers nothing then.
 */
const isLeaving = (frame: Frame): Promise<boolean> =>
  Promise.race([
    frame
      .frameElement()
      .then((element) => element.getAttribute("data-leaving"))
      .then((leaving) => leaving !== null)
      .catch(() => true),
    new Promise<boolean>((done) => setTimeout(done, 5000, false)),
  ]);

/** No scene opens from now on, until it is let. */
export async function holdScenes(page: Page): Promise<() => void> {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  await page.route("**/scene.html*", async (route) => {
    await opened;
    await route.continue();
  });
  return open;
}

/** Tells of each scene that opens: which compositor it is in, and the site it runs on. */
export function onSceneOpened(
  page: Page,
  opened: (compositor: string, site: string) => void,
): void {
  page.on("framenavigated", (frame) => {
    if (!frame.url().includes("/scene.html")) return;
    const { host } = new URL(frame.url());
    void frame
      .parentFrame()
      ?.frameElement()
      .then((element) => element.getAttribute("data-compositor"))
      .then((name) => opened(name ?? "", host))
      // It is gone already.
      .catch(() => {});
  });
}

/** The frames scenes run in, right now, without those on their way out. */
export async function sceneFrames(page: Page): Promise<readonly Frame[]> {
  const frames = page
    .frames()
    .filter(
      (frame) => frame.url().includes("/scene.html") && frame.parentFrame()?.name() !== "clips",
    );
  const leaving = await Promise.all(
    frames.map(async (frame) => {
      const around = frame.parentFrame();
      return (await isLeaving(frame)) || (around?.parentFrame() ? isLeaving(around) : false);
    }),
  );
  return frames.filter((_, index) => !leaving[index]);
}

export type Color = readonly [red: number, green: number, blue: number, alpha: number];

/** What there is to see as long as there is no compositor. It is no color at all. */
const NO_COLOR: Color = [-999, -999, -999, -999];

/**
 * The color at a place of the picture, in pixels of an export, which is `across` of them wide: the
 * preview has fewer, as many as it covers on the screen. Reading it is for tests: nothing in the
 * product does.
 */
export const colorAt = async (page: Page, x: number, y: number, across = 1920): Promise<Color> => {
  const read = (await findCompositor(page))?.evaluate(
    ([left = 0, top = 0, wide = 1]) => {
      const canvas = document.querySelector("canvas");
      if (!canvas) return undefined;
      const scale = canvas.width / wide;
      const data = canvas.getContext("2d")?.getImageData(left * scale, top * scale, 1, 1).data;
      return data ? ([...data] as unknown as Color) : undefined;
    },
    [x, y, across],
  );
  return (await read?.catch(() => undefined)) ?? NO_COLOR;
};

/** How many pixels of the timeline have a color, or nearly: scenes fill their pictures with it. */
export const pixelsOf = (page: Page, color: readonly [number, number, number]) =>
  content(page, "timeline")
    .locator("canvas")
    .evaluateAll((canvases, [red, green, blue]) => {
      let count = 0;
      for (const canvas of canvases as HTMLCanvasElement[]) {
        if (canvas.width === 0 || canvas.height === 0) continue;
        const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext("2d");
        copy?.drawImage(canvas, 0, 0);
        const data = copy?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
        for (let at = 0; at < data.length; at += 4) {
          const off =
            Math.abs((data[at] ?? 0) - red) +
            Math.abs((data[at + 1] ?? 0) - green) +
            Math.abs((data[at + 2] ?? 0) - blue);
          if (off < 24) count += 1;
        }
      }
      return count;
    }, color);

/** How far a color is from another, as the largest difference of its parts. */
export const distance = (a: Color, b: readonly number[]) =>
  Math.max(...b.map((part, index) => Math.abs(part - (a[index] as number))));

export async function goTo(page: Page, time: string): Promise<void> {
  await page.getByRole("contentinfo").getByRole("button", { name: "当前时间和总时长" }).click();
  await page.getByRole("textbox", { name: "当前时间" }).fill(time);
  await page.keyboard.press("Enter");
}

/** Clicks the first clip, on the canvas, where the list of clips says it is. */
export async function clickFirstClip(page: Page): Promise<void> {
  const box = await content(page, "timeline").getByRole("option").first().boundingBox();
  if (!box) throw new Error("No clip");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

export const previewButton = (page: Page, name: string) =>
  content(page, "preview").getByRole("button", { name, exact: true });

export { content, expect, tab, test };

/**
 * Lets the frames of a scene run code. The runtime keeps them from it, but only the headers of the
 * page are a promise, so what is around a scene has to cope with a frame that does run some.
 */
export async function letFramesRun(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const { observe } = MutationObserver.prototype;
    MutationObserver.prototype.observe = function (target, options) {
      if (!options?.attributeFilter?.includes("sandbox")) observe.call(this, target, options);
    };
    const { write } = Document.prototype;
    Document.prototype.write = function (...texts) {
      write.apply(
        this,
        texts.map((text) => String(text).replaceAll(" sandbox=on", "")),
      );
    };
  });
}
