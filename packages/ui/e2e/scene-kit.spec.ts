import type { Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import {
  canCapture,
  colorAt,
  content,
  distance,
  expect,
  importFolder,
  onSceneOpened,
  projectFolder,
  sceneFrames,
  test,
} from "./scene-support.ts";
import { showTab } from "./support.ts";

/**
 * What the editor has built in for scenes: the libraries they import by name, in the preview, in
 * exports and in the pictures AI gets, with and without a network; canvases behind the page; and
 * where the clip ends.
 */

test.skip(!canCapture, "needs a browser that can capture");
test.use({ withProject: false });

const GREEN = [0, 255, 0];
const RED = [255, 0, 0];

/** Every library paints a part of the picture green, once it did what it is there for. */
const ALL: Readonly<Record<string, string>> = {
  "index.html": `<!doctype html><style>
      body { background: #fff }
      .cell { position: absolute; width: 600px; height: 500px; overflow: hidden }
    </style>
    <div class="cell" id="cell-kit" style="left:0;top:0"></div>
    <div class="cell" style="left:640px;top:0"><div id="cell-anime" style="width:200px;height:500px;background:#0f0"></div></div>
    <div class="cell" id="cell-d3" style="left:1280px;top:0"></div>
    <canvas class="cell" id="cell-three" width="600" height="500" style="left:0;top:540px"></canvas>
    <div class="cell" id="cell-katex" style="left:640px;top:540px;font-size:100px;color:#0f0"></div>
    <div class="cell" id="cell-lottie" style="left:1280px;top:540px"></div>
    <script type="module" src="main.js"></script>`,
  "main.js": `
    import * as kit from "aq/kit";
    import anime, { animate } from "animejs";
    import * as d3 from "d3";
    import * as THREE from "three";
    import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
    import katex from "katex";
    import lottie from "lottie-web";
    const by = (id) => document.getElementById(id);

    if (Object.keys(kit).length > 0) by("cell-kit").style.background = "#0f0";

    const moving = animate("#cell-anime", {
      x: 400, duration: 1000, ease: "linear", autoplay: false,
    });
    if (anime.animate !== animate) throw new Error("two of anime.js");

    const width = d3.scaleLinear([0, 1], [0, 600]);
    d3.select("#cell-d3").append("svg").attr("width", 600).attr("height", 500)
      .append("rect").attr("width", width(1)).attr("height", 500).attr("fill", "#0f0");

    const renderer = new THREE.WebGLRenderer({ canvas: by("cell-three") });
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 10);
    camera.position.z = 5;
    const world = new THREE.Scene();
    new RoomEnvironment().dispose();
    world.add(new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({ color: 0x00ff00 }),
    ));

    katex.render("\\\\rule{5em}{4em}", by("cell-katex"));

    const still = (value) => ({ a: 0, k: value });
    const square = {
      v: "5.7.0", fr: 60, ip: 0, op: 600, w: 600, h: 500, nm: "a", ddd: 0, assets: [],
      layers: [{
        ddd: 0, ind: 1, ty: 4, nm: "s", sr: 1, ip: 0, op: 600, st: 0, bm: 0, ao: 0,
        ks: { o: still(100), r: still(0), p: still([300, 250, 0]), a: still([0, 0, 0]), s: still([100, 100, 100]) },
        shapes: [{ ty: "gr", nm: "g", it: [
          { ty: "rc", d: 1, s: still([600, 500]), p: still([0, 0]), r: still(0) },
          { ty: "fl", c: still([0, 1, 0, 1]), o: still(100), r: 1 },
          { ty: "tr", p: still([0, 0]), a: still([0, 0]), s: still([100, 100]), r: still(0), o: still(100) },
        ] }],
      }],
    };
    const drawing = lottie.loadAnimation({
      container: by("cell-lottie"), renderer: "svg", autoplay: false, loop: false,
      animationData: square,
    });

    aq.frame((seconds) => {
      moving.seek(seconds * 1000);
      drawing.goToAndStop(seconds * 1000);
      renderer.render(world, camera);
    });`,
};

/** A place in the part of each library. That of anime.js is only green once it moved. */
const PLACES = {
  "aq/kit": [300, 250],
  animejs: [1140, 250],
  d3: [1580, 250],
  three: [300, 790],
  katex: [800, 760],
  "lottie-web": [1580, 790],
} as const;

const openAll = (page: Page, more: Readonly<Record<string, string>> = {}) =>
  importFolder(page, projectFolder({ all: { ...ALL, ...more } }, [{ offset: "2" }]));

const problems = (page: Page) => content(page, "problems");

/** Which of them are not green yet. */
async function missingIn(page: Page): Promise<readonly string[]> {
  const missing: string[] = [];
  for (const [name, [x, y]] of Object.entries(PLACES)) {
    if (distance(await colorAt(page, x, y), GREEN) > 10) missing.push(name);
  }
  return missing;
}

/** What a picture shows at some places of a frame of 1920×1080. */
const colorsOf = (page: Page, picture: string, places: readonly (readonly [number, number])[]) =>
  page.evaluate(
    async ([data, all]) => {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const painter = new OffscreenCanvas(1920, 1080).getContext("2d");
      painter?.drawImage(image, 0, 0, 1920, 1080);
      return all.map(([x, y]) => [...(painter?.getImageData(x, y, 1, 1).data ?? [])]);
    },
    [picture, places] as const,
  );

const isColor = (color: readonly number[] | undefined, wanted: readonly number[]) =>
  wanted.every((part, index) => Math.abs(part - (color?.[index] ?? -999)) <= 12);

const chooseExport = async (page: Page) => {
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "导出当前画面（PNG）", exact: true })
    .click();
};

async function exportFrame(page: Page): Promise<string> {
  const started = page.waitForEvent("download");
  await chooseExport(page);
  const chunks: Buffer[] = [];
  for await (const chunk of await (await started).createReadStream()) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("base64");
}

/** Stands in for a model: calls these tools, one after the other. Gives what came back of each. */
async function pretend(
  page: Page,
  calls: readonly { readonly name: string; readonly input: Record<string, unknown> }[],
) {
  const results: { type: string; text?: string; source?: { data: string } }[][] = [];
  let answered = 0;
  const stream = (route: Route, body: string) =>
    route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
      body,
    });
  await page.route(ANTHROPIC, async (route) => {
    if (isConnectionTest(route)) return stream(route, anthropicSays("OK"));
    const { messages } = route.request().postDataJSON() as {
      messages: { content: unknown }[];
    };
    const parts = messages.at(-1)?.content;
    const result = Array.isArray(parts)
      ? (parts as { type: string; content?: unknown }[]).findLast(
          ({ type }) => type === "tool_result",
        )?.content
      : undefined;
    if (result !== undefined) {
      results.push(
        (typeof result === "string" ? [{ type: "text", text: result }] : result) as never,
      );
    }
    const call = calls[answered];
    answered += 1;
    if (!call) return stream(route, anthropicSays("看完了。"));
    return stream(route, anthropicCalls([call]).replaceAll("toolu_", `toolu_${answered}_`));
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdefSECRET", "claude-test");
  await closeSettings(page);
  await showTab(page, "chat");
  const box = content(page, "chat").getByRole("textbox", { name: /给 AI 发消息/ });
  await box.fill("看看");
  await box.press("Enter");
  await expect(content(page, "chat").getByTestId("chat-answer")).toHaveText("看完了。", {
    timeout: 90_000,
  });
  return results;
}

test("scenes import the built-in libraries by name, in the preview, in exports and in what AI sees", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openAll(page);
  await expect.poll(() => missingIn(page), { timeout: 60_000 }).toEqual([]);
  // The styles of KaTeX came with it: without them, it shows everything twice.
  const formula = await (
    await sceneFrames(page)
  )[0]?.evaluate(() => ({
    position: getComputedStyle(document.querySelector(".katex-mathml") as Element).position,
    faces: [...document.fonts].filter(({ family }) => family.includes("KaTeX")).length,
  }));
  expect(formula?.position).toBe("absolute");
  expect(formula?.faces).toBeGreaterThan(5);

  const places = Object.values(PLACES);
  const file = await colorsOf(page, await exportFrame(page), places);
  const [looked] = await pretend(page, [{ name: "aq_render_frames", input: { times: ["0"] } }]);
  const picture = looked?.find(({ type }) => type === "image")?.source?.data ?? "";
  const seen = await colorsOf(page, picture, places);
  for (const [index, name] of Object.keys(PLACES).entries()) {
    expect(isColor(file[index], GREEN), `${name} in the file: ${file[index]}`).toBe(true);
    // A JPEG, made smaller.
    expect(isColor(seen[index], GREEN), `${name} for AI: ${seen[index]}`).toBe(true);
  }
});

test("a library that was used once is there without a network, and one that was not comes when there is one again", async ({
  page,
  problems: said,
}) => {
  test.setTimeout(180_000);
  const FILES = /\/kit\/.*\/index\.js$/;
  await page.route(FILES, (route) => route.abort());
  await openAll(page);
  await showTab(page, "problems");
  await expect(problems(page)).toContainText("three 没有加载到", { timeout: 60_000 });
  // An export would have a hole in it, so there is none, and it says why.
  await chooseExport(page);
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(/用到的 .*three@.* 没有加载到/, { timeout: 60_000 });
  await dialog.getByRole("button", { name: "关闭" }).last().click();

  await page.unroute(FILES);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await expect.poll(() => missingIn(page), { timeout: 60_000 }).toEqual([]);

  // The browser says of every file that it did not come, which was the point.
  expect(said.splice(0).filter((text) => !/ERR_FAILED|module specifier/.test(text))).toEqual([]);

  let asked = 0;
  await page.route(FILES, (route) => {
    asked += 1;
    return route.abort();
  });
  await page.goto("about:blank");
  await page.goto("/");
  await openAll(page);
  await expect.poll(() => missingIn(page), { timeout: 60_000 }).toEqual([]);
  expect(asked).toBe(0);
});

test("a scene starts once, however often the project changes while its library is on the way", async ({
  page,
}) => {
  let come = () => {};
  const coming = new Promise<void>((resolve) => (come = resolve));
  await page.route(/\/kit\/.*\/index\.js$/, async (route) => {
    await coming;
    await route.continue();
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    const asked = { times: 0 };
    Object.assign(window, { aqAsked: asked });
    addEventListener("message", ({ data, source }) => {
      const preview = document.querySelector<HTMLIFrameElement>(
        'iframe[data-compositor="preview"]',
      );
      if (source === preview?.contentWindow && data?.type === "needs-scene") asked.times += 1;
    });
  });
  const asked = () =>
    page.evaluate(() => (window as unknown as { aqAsked: { times: number } }).aqAsked.times);
  let starts = 0;
  onSceneOpened(page, (compositor) => {
    if (compositor === "preview") starts += 1;
  });
  await page.goto("/");
  const html = `<!doctype html><script type="module">
    import { select } from "d3";
    select("body").style("background", "#0f0");
  </script>`;
  await importFolder(page, projectFolder({ a: { "index.html": html } }, [{}]));
  await expect.poll(asked).toBeGreaterThan(0);
  // Another size of the picture is another plan, and the compositor asks again with each.
  for (const width of [1100, 900]) {
    const before = await asked();
    await page.setViewportSize({ width, height: 700 });
    await expect.poll(asked).toBeGreaterThan(before);
  }
  expect(starts).toBe(0);
  come();
  await expect
    .poll(async () => distance(await colorAt(page, 960, 540), GREEN), { timeout: 30_000 })
    .toBeLessThan(10);
  // Every answer is there by now, and what a second one would start.
  await page.waitForTimeout(1000);
  expect(starts).toBe(1);
});

test("a project can bring its own library of that name, and is told what there is for one that is not built in", async ({
  page,
  problems: said,
}) => {
  const html = `<!doctype html><style>body { background: #f00 }</style>
    <script type="importmap">{ "imports": { "d3": "./d3.js" } }</script>
    <script type="module">
      import { color } from "d3";
      document.body.style.background = color;
    </script>
    <script type="module">import gsap from "gsap";</script>`;
  await importFolder(
    page,
    projectFolder({ a: { "index.html": html, "d3.js": `export const color = "#0f0";` } }, [{}]),
  );
  await expect
    .poll(async () => distance(await colorAt(page, 100, 100), GREEN), { timeout: 30_000 })
    .toBeLessThan(10);
  await showTab(page, "problems");
  await expect(problems(page)).toContainText(
    '没有这个模块：gsap。换成 import { timeline } from "aq/kit"',
  );
  // The browser says so for every run of the scene, and the one for the small picture on its clip
  // comes a moment later.
  await page.goto("about:blank");
  const all = said.splice(0);
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((text) => !text.includes('module specifier "gsap"'))).toEqual([]);
});

test("the usual page of three.js, with an import map to a CDN, runs with what is built in", async ({
  page,
}) => {
  const html = `<!doctype html><style>body { margin: 0; background: #f00 }</style>
    <script type="importmap">{ "imports": {
      "three": "https://unpkg.com/three@0.160.0/build/three.module.js",
      "three/addons/": "https://unpkg.com/three@0.160.0/examples/jsm/"
    } }</script>
    <script type="module">
      import * as THREE from "three";
      import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
      const renderer = new THREE.WebGLRenderer();
      renderer.setSize(innerWidth, innerHeight);
      renderer.setClearColor(0x00ff00);
      document.body.append(renderer.domElement);
      const world = new THREE.Scene();
      new RoomEnvironment().dispose();
      aq.frame(() => renderer.render(world, new THREE.PerspectiveCamera()));
    </script>`;
  await importFolder(page, projectFolder({ a: { "index.html": html } }, [{}]));
  await expect
    .poll(async () => distance(await colorAt(page, 100, 100), GREEN), { timeout: 30_000 })
    .toBeLessThan(10);
  await showTab(page, "problems");
  await expect(problems(page)).not.toContainText("three");
});

test("particles stay behind the title over them, in the preview and in the file", async ({
  page,
}) => {
  const html = `<!doctype html><style>
      body { background: #05060f }
      #dots { position: absolute; inset: 0; width: 100%; height: 100% }
      .card { position: absolute; left: 50%; top: 50%; translate: -50% -50%; padding: 60px 90px;
        border-radius: 32px; background: #fff; font: 700 96px sans-serif }
    </style>
    <canvas id="dots" width="1920" height="1080"></canvas><div class="card">粒子的海洋</div>
    <script>
      const painter = document.getElementById("dots").getContext("2d");
      aq.frame(() => {
        painter.clearRect(0, 0, 1920, 1080);
        painter.fillStyle = "#f00";
        for (let x = 0; x < 1920; x += 40) painter.fillRect(x, 0, 20, 1080);
      });
    </script>`;
  await importFolder(page, projectFolder({ a: { "index.html": html } }, [{}]));
  /** On a stripe, between two, and where a stripe is under the card, left of the words. */
  const places = [
    [410, 200],
    [430, 200],
    [650, 540],
  ] as const;
  const wanted = [RED, [5, 6, 15], [255, 255, 255]];
  const inPreview = async () => {
    const colors = await Promise.all(places.map(([x, y]) => colorAt(page, x, y)));
    return colors.map((color, index) => isColor(color, wanted[index] as number[]));
  };
  await expect.poll(inPreview, { timeout: 30_000 }).toEqual([true, true, true]);
  const file = await colorsOf(page, await exportFrame(page), places);
  expect(file.map((color, index) => isColor(color, wanted[index] as number[]))).toEqual([
    true,
    true,
    true,
  ]);
  await showTab(page, "problems");
  await expect(problems(page)).not.toContainText("canvas");
});

test("a title that aq/kit takes apart is one text for AI, and particles behind it cover nothing", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const title = "为什么天空是蓝色的？因为光会散射";
  const html = `<!doctype html><html data-theme="ink"><body><canvas class="k-fill" id="dots"></canvas>
    <div class="k-stage"><h1 class="k-display" id="title">${title}</h1></div>
    <script type="module">
      import { fitText, particles, scene, splitText, timeline } from "aq/kit";
      scene(() => {
        particles("#dots", { look: "dust" });
        fitText("#title");
        timeline().add(splitText("#title").lines, { y: [40, 0], opacity: [0, 1] }, 0);
      });
    </script></body></html>`;
  await importFolder(page, projectFolder({ a: { "index.html": html } }, [{}]));
  const [looked] = await pretend(page, [{ name: "aq_render_frames", input: { times: ["3"] } }]);
  const said = looked?.map(({ text = "" }) => text).join("\n") ?? "";
  expect(said).toContain(title);
  expect(said).not.toContain("a canvas lies over it");
});

test("aq.duration follows the clip in the preview, in what AI sees and in the file, and the scene goes on", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const html = `<!doctype html><script>
    aq.frame(() => { document.body.style.background = aq.duration === 6 ? "#0f0" : "#f00"; });
  </script>`;
  await importFolder(page, projectFolder({ a: { "index.html": html } }, [{ duration: "4" }]));
  const at = (color: readonly number[]) => async () =>
    distance(await colorAt(page, 100, 100), color);
  await expect.poll(at(RED), { timeout: 30_000 }).toBeLessThan(10);
  await (await sceneFrames(page))[0]?.evaluate(() => Object.assign(window, { kept: true }));
  const look = { name: "aq_render_frames", input: { times: ["1"] } };
  const [before, , , after] = await pretend(page, [
    look,
    { name: "aq_object_read", input: { ids: ["clip0"] } },
    {
      name: "aq_edit",
      input: {
        operations: [{ op: "clip.trim", timeline: "main", clip: "clip0", end: "6" }],
        summary: "拉长",
      },
    },
    look,
  ]);
  const seen = async (result: typeof before) => {
    const data = result?.find(({ type }) => type === "image")?.source?.data ?? "";
    return (await colorsOf(page, data, [[100, 100]]))[0];
  };
  expect(isColor(await seen(before), RED)).toBe(true);
  expect(isColor(await seen(after), GREEN)).toBe(true);
  await expect.poll(at(GREEN)).toBeLessThan(10);
  expect(
    await (
      await sceneFrames(page)
    )[0]?.evaluate(() => (window as unknown as { kept?: boolean }).kept),
  ).toBe(true);
  expect(isColor((await colorsOf(page, await exportFrame(page), [[100, 100]]))[0], GREEN)).toBe(
    true,
  );
});
