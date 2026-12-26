import { test, type Page } from "@playwright/test";
import { WEBRTC } from "./attacks.ts";
import { expect, expectGone, openLab, pageScene } from "./support.ts";

test.beforeEach(({ page }) => openLab(page));

/** The picture is one color, which goes from black to white over a second. */
const FADE = `<!doctype html><style>
  @keyframes fade { from { background: #000 } to { background: #fff } }
  body { animation: fade 1s linear both }
</style>`;

test.describe("without capture", () => {
  test("a scene sends no pictures on a normal page", async ({ page }) => {
    const scene = await pageScene(page, FADE, { stage: "plain" });
    await scene.seek(30);
    expect((await scene.info()).pictures).toEqual([]);
  });
});

test.describe("capture", () => {
  // The picture of a canvas is what this is about, and only a browser that can capture has one.
  test.skip(!process.env["AQ_CHROME"], "needs a browser that can capture");

  test("a seek brings a picture of that frame", async ({ page }) => {
    const scene = await pageScene(page, FADE);
    expect(await scene.seek(30)).toBe(true);
    const { pictures } = await scene.info();
    expect(pictures.at(-1)).toMatchObject({ frame: 30, width: 1280, height: 720 });
    const [red = 0, , , alpha] = pictures.at(-1)?.middle ?? [];
    expect(red).toBeGreaterThan(120);
    expect(red).toBeLessThan(136);
    expect(alpha).toBe(255);
  });

  test("going back brings the picture of the earlier frame", async ({ page }) => {
    const scene = await pageScene(page, FADE);
    await scene.seek(45);
    await scene.seek(15);
    const { pictures } = await scene.info();
    const [red = 0] = pictures.at(-1)?.middle ?? [];
    expect(pictures.at(-1)?.frame).toBe(15);
    expect(red).toBeGreaterThan(56);
    expect(red).toBeLessThan(72);
  });

  test("a picture has the pixels of the output, whatever the size of the view", async ({
    page,
  }) => {
    const scene = await pageScene(page, FADE, { pixelRatio: 2 / 3 });
    await scene.seek(1);
    expect((await scene.info()).pictures.at(-1)).toMatchObject({ width: 853, height: 480 });
  });

  /** Text, boxes, an animation and a canvas of its own, and a counter that code going again would show. */
  const RICH = `<!doctype html><style>
    body { background: #234; color: #fff; font: 37px sans-serif }
    #grid { display: grid; grid-template-columns: repeat(8, 1fr); gap: 7px; width: 900px }
    #box { position: absolute; left: 100px; top: 500px; width: 80px; height: 80px; background: #f80;
      animation: move 2s linear both }
    @keyframes move { to { transform: translateX(900px) rotate(200deg) } }
    canvas { position: absolute; left: 1000px; top: 300px; width: 200px; height: 200px }
  </style><div id="grid"></div><div id="box"></div><canvas></canvas><script>
    window.ran = { page: 0, callback: 0, frame: 0, layout: 0, resize: 0, ratio: aq.view.pixelRatio };
    ran.page += 1;
    document.getElementById("grid").innerHTML = "<span>格子 1.5</span>".repeat(60);
    const canvas = document.querySelector("canvas");
    canvas.width = canvas.height = 200 * aq.view.pixelRatio;
    const painter = canvas.getContext("2d");
    aq.frame((seconds) => {
      ran.callback += 1;
      painter.reset();
      painter.fillStyle = "#0fc";
      painter.arc(canvas.width / 2, canvas.width / 2, canvas.width * (0.2 + seconds / 10), 0, 7);
      painter.fill();
    });
    requestAnimationFrame(function step() { ran.frame += 1; requestAnimationFrame(step); });
    addEventListener("resize", () => (ran.resize += 1));
    new ResizeObserver(() => (ran.layout += 1)).observe(document.getElementById("grid"));
  </script>`;

  const ranIn = (scene: Awaited<ReturnType<typeof pageScene>>) =>
    scene.read(() => {
      const boxes = [...document.querySelectorAll("#box, #grid, #grid > *")].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left, top, width, height];
      });
      return { ran: (window as unknown as { ran: object }).ran, boxes };
    });

  const newest = async (scene: Awaited<ReturnType<typeof pageScene>>, width: number) => {
    await expect
      .poll(async () => (await scene.info()).pictures.at(-1)?.width, { intervals: [20] })
      .toBe(width);
    return (await scene.info()).pictures.at(-1);
  };

  test("gets other pixels while it runs: no code runs, nothing is laid out, nothing is missed", async ({
    page,
  }) => {
    // Reading all of seven pictures, some of them large, takes its time without a graphics card.
    test.slow();
    const scene = await pageScene(page, RICH, { comparePictures: true });
    await scene.seek(40);
    const before = await ranIn(scene);
    const frame = await scene.frame();
    for (const capture of [0.5, 2, 0.75, 0.25, 1.5, 1]) {
      await scene.call("resolution", capture);
      expect(await newest(scene, 1280 * capture)).toMatchObject({
        frame: 40,
        height: 720 * capture,
      });
    }
    expect(await ranIn(scene)).toEqual(before);
    expect(await scene.frame()).toBe(frame);
    const { pictures, failures, problems } = await scene.info();
    expect(pictures).toHaveLength(7);
    expect(failures).toEqual([]);
    expect(problems.filter(({ code }) => code !== "canvas-layer")).toEqual([]);
    // The same pixels again are the same picture, whatever came in between.
    expect(pictures[0]?.hash).toBeDefined();
    expect(pictures.at(-1)?.hash).toBe(pictures[0]?.hash);
  });

  test("shows the same frame at any number of pixels, as if it had started with them", async ({
    page,
  }) => {
    const compared = { pixelRatio: 1, comparePictures: true };
    const scene = await pageScene(page, RICH, compared);
    await scene.seek(40);
    const full = (await scene.info()).pictures.at(-1);
    expect(full?.hash).toBeDefined();
    for (const capture of [0.5, 1.5, 2]) {
      await scene.call("resolution", capture);
      const changed = await newest(scene, 1280 * capture);
      const fresh = await pageScene(page, RICH, { ...compared, capture });
      await fresh.seek(40);
      expect((await fresh.info()).pictures.at(-1)?.hash).toBe(changed?.hash);
      expect((await ranIn(fresh)).ran).toMatchObject({ ratio: 1 });
      await fresh.call("close");
      // Made as small as each other they differ by the edges, and by nothing else.
      const small = changed?.small ?? [];
      const off = small.map((part, index) => Math.abs(part - (full?.small?.[index] ?? 0)));
      expect(off).toHaveLength(full?.small?.length ?? -1);
      expect(off.reduce((sum, part) => sum + part, 0) / off.length).toBeLessThan(4);
    }
  });

  test("asked for many sizes at once, ends up with the last, and is not taken away", async ({
    page,
  }) => {
    const scene = await pageScene(page, RICH);
    await scene.seek(40);
    for (let step = 0; step < 60; step += 1) {
      void scene.call("resolution", 0.3 + step / 100);
    }
    await scene.call("resolution", 1.25);
    await newest(scene, 1600);
    // On the way to another frame it is that frame that comes with the new pixels.
    void scene.seek(50);
    await scene.call("resolution", 0.5);
    await expect
      .poll(async () => (await scene.info()).pictures.at(-1), { intervals: [20] })
      .toMatchObject({ frame: 50, width: 640 });
    const { pictures, failures } = await scene.info();
    expect(failures).toEqual([]);
    expect(pictures.length).toBeLessThan(30);
  });

  test("does not wait forever for a picture that does not come", async ({ page }) => {
    const scene = await pageScene(page, RICH);
    await scene.seek(40);
    await scene.call("show", false);
    await scene.call("resolution", 2);
    await scene.call("resolution", 0.5);
    // Longer than the wait for a picture.
    await page.waitForTimeout(4000);
    await scene.call("show", true);
    await newest(scene, 640);
    const { pictures, failures } = await scene.info();
    expect(failures).toEqual([]);
    // It heard of the size that is wanted by now without having made the other one.
    // The newest may come twice, as each that gave up asks again once the page shows.
    const [first, ...since] = pictures.map(({ width }) => width);
    expect(first).toBe(1280);
    expect(new Set(since)).toEqual(new Set([640]));
  });

  test("a page that takes over after going back has the new pixels", async ({ page }) => {
    const scene = await pageScene(page, RICH);
    await scene.seek(40);
    await scene.call("resolution", 0.5);
    await newest(scene, 640);
    expect(await scene.seek(20)).toBe(true);
    expect((await scene.info()).pictures.at(-1)).toMatchObject({ frame: 20, width: 640 });
  });

  test("changes while it plays, and goes on playing", async ({ page }) => {
    const scene = await pageScene(page, RICH, { pixelRatio: 1 });
    await scene.seek(0);
    await scene.call("play", 0);
    await page.waitForTimeout(300);
    await scene.call("resolution", 0.5);
    await newest(scene, 640);
    await page.waitForTimeout(300);
    await scene.call("pause");
    const { pictures, failures } = await scene.info();
    expect(failures).toEqual([]);
    const small = pictures.filter(({ width }) => width === 640);
    expect(small.length).toBeGreaterThan(2);
    // Once it changed there is no picture with the old pixels any more, and time only went on.
    expect(pictures.slice(-small.length)).toEqual(small);
    const frames = pictures.map(({ frame }) => frame);
    expect(frames).toEqual(frames.toSorted((a, b) => a - b));
  });

  test("the first picture does not wait for anybody to ask for a frame twice", async ({ page }) => {
    const scene = await pageScene(page, FADE);
    await scene.seek(0);
    expect((await scene.info()).pictures).toHaveLength(1);
  });

  test("a font that takes longer than a frame waits for it comes into the picture later", async ({
    page,
  }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><style>body { background: #f00 }</style><script>
        const ready = new Promise((done) => {
          window.fontComes = () => {
            document.body.style.background = "#0f0";
            done(document.fonts);
          };
        });
        Object.defineProperty(document.fonts, "ready", { get: () => ready });
      </script>`,
    );
    await scene.seek(1);
    expect((await scene.info()).pictures.at(-1)?.middle).toEqual([255, 0, 0, 255]);
    await scene.read(() => (window as unknown as { fontComes(): void }).fontComes());
    await expect
      .poll(async () => (await scene.info()).pictures.at(-1)?.middle)
      .toEqual([0, 255, 0, 255]);
    expect((await scene.info()).pictures.at(-1)?.frame).toBe(1);
  });

  test("a page that stands still gets its picture at once, however often", async ({ page }) => {
    const scene = await pageScene(page, `<!doctype html><p>nothing moves here</p>`);
    await scene.seek(1);
    const started = Date.now();
    for (let frame = 2; frame < 8; frame += 1) await scene.seek(frame);
    expect(Date.now() - started).toBeLessThan(1500);
    const { pictures, problems } = await scene.info();
    expect(pictures.map(({ frame }) => frame)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(problems).toEqual([]);
  });

  test("a playing scene sends pictures by itself, newest last", async ({ page }) => {
    const scene = await pageScene(page, FADE);
    await scene.seek(0);
    await scene.call("play", 0);
    await page.waitForTimeout(600);
    await scene.call("pause");
    const { pictures } = await scene.info();
    expect(pictures.length).toBeGreaterThan(3);
    const frames = pictures.map(({ frame }) => frame);
    expect(frames).toEqual(frames.toSorted((a, b) => a - b));
    expect(frames.at(-1)).toBeGreaterThan(10);
  });

  test("a playing scene stays with the time, however busy whoever shows it is", async ({
    page,
  }) => {
    const scene = await pageScene(page, FADE);
    await scene.seek(0);
    await scene.call("play", 0);
    const count = async () => (await scene.info()).pictures.length;
    await expect.poll(count).toBeGreaterThan(3);
    const before = await count();
    const compositor = page.frames().find((frame) => frame.url().endsWith("/compositor.html"));
    // A long task, as drawing a frame is without a graphics card. A picture for each frame of that
    // time would keep it busy for longer still, and `pause` would have to wait for all of them.
    await compositor?.evaluate(() => {
      const until = performance.now() + 1500;
      while (performance.now() < until);
    });
    await expect.poll(count).toBeGreaterThan(before + 4);
    await scene.call("pause");
    const frames = (await scene.info()).pictures.slice(before).map(({ frame }) => frame);
    const steps = frames.slice(1).map((frame, index) => frame - (frames[index] as number));
    expect(Math.max(...steps)).toBeGreaterThan(45);
  });

  test("the frame that takes over brings its picture along, and no other", async ({ page }) => {
    const scene = await pageScene(
      page,
      `${FADE}<script>requestAnimationFrame(function loop() { requestAnimationFrame(loop); })</script>`,
    );
    await scene.seek(40);
    const before = (await scene.info()).pictures.length;
    expect(await scene.seek(20)).toBe(true);
    const { pictures } = await scene.info();
    expect(pictures.slice(before).map(({ frame }) => frame)).toEqual([20]);
  });

  /** What every page gets from the stage, for one that is without it. */
  const GIVEN = `html{height:100%;overflow:hidden}
    body{position:relative;width:100%;height:100%;margin:0;overflow:hidden}`;

  /**
   * A picture has to look like what the browser shows of the same page by itself. The edges of what
   * is round or between two pixels may be one pixel off with `near`, and no more than that.
   */
  /** How far any pixel of a picture is from the same one, or one that is `near`, in another. */
  const farthest = (page: Page, both: readonly string[], near = false) =>
    page.evaluate(
      async ({ pictures, reach }) => {
        const widths: number[] = [];
        const [one, other] = (await Promise.all(
          pictures.map(async (data) => {
            const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
            const image = await createImageBitmap(new Blob([bytes]));
            widths.push(image.width);
            const painter = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
            // Where a page has nothing, the browser shows the white of what is around it.
            painter.fillStyle = "#fff";
            painter.fillRect(0, 0, image.width, image.height);
            painter.drawImage(image, 0, 0);
            return painter.getImageData(0, 0, image.width, image.height).data;
          }),
        )) as [Uint8ClampedArray, Uint8ClampedArray];
        const width = widths[0]!;
        let most = 0;
        for (let at = 0; at < one.length; at += 1) {
          const pixel = Math.floor(at / 4);
          const x = pixel % width;
          let [low, high] = [255, 0];
          for (let down = -reach; down <= reach; down += 1) {
            for (let across = -reach; across <= reach; across += 1) {
              if (x + across < 0 || x + across >= width) continue;
              const part = other[at + (down * width + across) * 4];
              if (part === undefined) continue;
              low = Math.min(low, part);
              high = Math.max(high, part);
            }
          }
          most = Math.max(most, low - one[at]!, one[at]! - high);
        }
        return most;
      },
      { pictures: both, reach: near ? 1 : 0 },
    );

  const expectAsInBrowser = async (
    page: Page,
    style: string,
    content: string,
    {
      near = false,
      name = style,
      frames = [1],
      says = [],
    }: {
      near?: boolean;
      name?: string;
      frames?: readonly number[];
      says?: readonly string[];
    } = {},
  ) => {
    const html = `<!doctype html><style>${GIVEN}${style}</style>${content}`;
    const view = { width: 320, height: 180 };
    const show = async (stage: "canvas" | "plain") => {
      const scene = await pageScene(page, html, { stage, view });
      for (const frame of frames) await scene.seek(frame);
      return scene;
    };
    const scene = await show("canvas");
    const picture = await scene.call<string>("picture");
    expect(
      (await scene.problems()).map(({ code }) => code),
      name,
    ).toEqual(says);
    await scene.call("close");
    const plain = await show("plain");
    const compare = async () => {
      const shown = await page.screenshot({ clip: { x: 0, y: 0, ...view } });
      return farthest(page, [picture, shown.toString("base64")], near);
    };
    // The page may take a moment to be on the screen.
    await expect.poll(compare, { message: name }).toBeLessThanOrEqual(near ? 6 : 3);
    await plain.call("close");
  };

  test.describe("what <html> and <body> do to themselves", () => {
    const FULL = `position:absolute;left:0;top:0;width:100%;height:100%`;
    const BLUE = `<div style="position:absolute;left:25%;top:25%;width:50%;height:50%;background:#00f"></div>`;
    /** Green, over the upper half of the page and under the box. */
    const BACK = `<canvas width="8" height="8" style="${FULL};height:50%"></canvas>`;
    /** Green, in the middle of the box and over it. */
    const FRONT = `<div style="${FULL};background:#00f"></div>
      <canvas width="8" height="8" style="position:absolute;left:40%;top:40%;width:20%;height:20%"></canvas>`;
    const PAINT = `<script>
      for (const nested of document.querySelectorAll("canvas")) {
        const painter = nested.getContext("2d");
        painter.fillStyle = "#0f0";
        painter.fillRect(0, 0, 8, 8);
      }
    </script>`;
    const RED = [255, 0, 0, 255];
    const NOTHING = [0, 0, 0, 0];

    // The colors are those that the browser itself shows for each of these pages: the middle, the
    // corner at the top and the one at the bottom.
    const pages: readonly (readonly [string, string, string, readonly (readonly number[])[]])[] = [
      [
        "a body that fades leaves the background of the page",
        "body{background:#f00;opacity:.5}",
        BLUE,
        [[128, 0, 127, 255], RED, RED],
      ],
      ["also at nothing", "body{background:#f00;opacity:0}", BLUE, [RED, RED, RED]],
      [
        "one without a background fades to nothing",
        "body{opacity:.5}",
        BLUE,
        [[0, 0, 255, 128], NOTHING, NOTHING],
      ],
      [
        "<html> fades with the background and all",
        "html{opacity:.5}body{background:#f00}",
        BLUE,
        [
          [0, 0, 255, 128],
          [255, 0, 0, 128],
          [255, 0, 0, 128],
        ],
      ],
      [
        "<html> at nothing leaves nothing",
        "html{opacity:0}body{background:#f00}",
        BLUE,
        [NOTHING, NOTHING, NOTHING],
      ],
      [
        "both at once",
        "html{opacity:.5}body{background:#f00;opacity:.5}",
        BLUE,
        [
          [128, 0, 127, 128],
          [255, 0, 0, 128],
          [255, 0, 0, 128],
        ],
      ],
      [
        "a body with a background of its own fades onto that of <html>",
        "html{background:#ff0}body{background:#f00;opacity:.5}",
        BLUE,
        [
          [127, 127, 128, 255],
          [255, 127, 0, 255],
          [255, 127, 0, 255],
        ],
      ],
      [
        "a canvas under the page fades once, and together with it",
        "body{background:#f00;opacity:.5}",
        BACK + BLUE + PAINT,
        [[128, 0, 127, 255], [128, 127, 0, 255], RED],
      ],
      [
        "nothing shows through what was not see-through before, however faint",
        "html{opacity:.5}body{background:#f00;opacity:.1}",
        BACK + BLUE + PAINT,
        [
          [230, 0, 25, 128],
          [230, 25, 0, 128],
          [255, 0, 0, 128],
        ],
      ],
      [
        "a canvas over the page fades once, and together with it",
        "body{background:#f00;opacity:.5}",
        FRONT + PAINT,
        [
          [128, 127, 0, 255],
          [128, 0, 127, 255],
          [128, 0, 127, 255],
        ],
      ],
      [
        "canvases fade with <html>",
        "html{opacity:.5}body{background:#f00}",
        BACK + BLUE + PAINT,
        [
          [0, 0, 255, 128],
          [0, 255, 0, 128],
          [255, 0, 0, 128],
        ],
      ],
      [
        "a filter on the body leaves the background of the page",
        "body{background:#f00;filter:invert(1)}",
        BLUE,
        [[255, 255, 0, 255], RED, RED],
      ],
      [
        "a filter on <html> goes on all of it",
        "html{filter:invert(1)}body{background:#f00}",
        BLUE,
        [
          [255, 255, 0, 255],
          [0, 255, 255, 255],
          [0, 255, 255, 255],
        ],
      ],
      [
        "a body that moves leaves the background of the page",
        "body{background:#f00;transform:scale(.5)}",
        BLUE,
        [[0, 0, 255, 255], RED, RED],
      ],
      [
        "a body is blended with the background of the page",
        "body{background:#f00;mix-blend-mode:difference}",
        BLUE,
        [[255, 0, 255, 255], RED, RED],
      ],
      [
        "a canvas is blended together with the page it is in, also while that fades",
        "body{background:#f00;mix-blend-mode:difference;opacity:.5}",
        BACK + BLUE + PAINT,
        [[255, 0, 128, 255], [255, 128, 0, 255], RED],
      ],
      [
        "a background of its own goes where the body goes, also with a canvas on it",
        "html{background:#ff0}body{background:#f00;transform:scale(.5)}",
        `<canvas width="8" height="8" style="${FULL};width:20%;height:20%"></canvas>${PAINT}`,
        [RED, [255, 255, 0, 255], [255, 255, 0, 255]],
      ],
      [
        "the background of <html> is there with a body that has none, and below canvases as well",
        "html{background:#f00}",
        BACK + BLUE + PAINT,
        [[0, 0, 255, 255], [0, 255, 0, 255], RED],
      ],
      [
        "it is all there is once code takes the body out",
        "html{background:#f00}",
        `${BLUE}<script>document.body.remove()</script>`,
        [RED, RED, RED],
      ],
      [
        "the background of <html> goes on around a body that is smaller",
        "html{background:#f00}body{background:#00f;width:20%;margin:0 auto}",
        "",
        [[0, 0, 255, 255], RED, RED],
      ],
      [
        "so does the one of a body in its margins, and what is blended with it is so still",
        "body{background:#f00;margin-left:600px}",
        `<div style="width:80px;height:100%;background:#00f;mix-blend-mode:difference"></div>`,
        [[255, 0, 255, 255], RED, RED],
      ],
      [
        "it is below a body without a position as well",
        "body{background:#f00;margin-left:600px;position:static}",
        `<div style="width:80px;height:100%;background:#00f"></div>`,
        [[0, 0, 255, 255], RED, RED],
      ],
    ];

    for (const [name, style, content, expected] of pages) {
      test(name, async ({ page }) => {
        const scene = await pageScene(page, `<!doctype html><style>${style}</style>${content}`);
        await scene.seek(1);
        const { middle = [], corners = [] } = (await scene.info()).pictures.at(-1) ?? {};
        const seen = [middle, ...corners];
        // Colors that show only in part are kept in fewer steps.
        const off = seen.flat().map((part, at) => Math.abs(part - (expected.flat()[at] ?? NaN)));
        expect(Math.max(...off), `${JSON.stringify(seen)}`).toBeLessThanOrEqual(3);
        expect(await scene.problems()).toEqual([]);
      });
    }

    test("what has a negative `z-index` is between the backgrounds where a browser has it", async ({
      page,
    }) => {
      test.slow();
      // By itself, from the body, and in something that lets it pass.
      const LOW = `<style>body::before{content:"";position:absolute;inset:60% 40% 5% 5%;background:#0aa;z-index:-1}</style>
        <div style="position:absolute;left:5%;top:5%;width:50%;height:50%;background:#0a0;z-index:-2"></div>
        <div style="position:absolute;left:30%;top:20%;width:40%;height:50%;background:#00f;z-index:-1"></div>
        <p style="position:relative;margin:0 0 0 70%;height:60%">
          <b style="position:absolute;inset:30% 0 0;background:#fa0;z-index:-1"></b></p>`;
      const LOWEST = `<canvas width="8" height="8" style="${FULL};width:80%;height:80%;z-index:-3"></canvas>`;
      const looks: readonly (readonly [string, string])[] = [
        ["body{background:#c33}", LOW],
        ["body{background:#c33;position:static}", LOW],
        ["body{background:#c33;margin:12px;box-shadow:inset 0 0 40px #000}", LOW],
        ["body{background:#c33;opacity:.5}", LOW],
        // As in many a reset.
        ["*{isolation:auto}body{background:#c33}", LOW],
        ["body{box-shadow:inset 0 0 40px #000}", LOW],
        ["html{background:#ee8}", LOW],
        // The background of the body is only its own then, and goes over all of that.
        ["html{background:#ee8}body{background:#c33}", LOW],
        ["html{background:#ee8}body{background:#c338}", LOW],
        ["html{background:#ee8}body{background:#c338;opacity:.5}", LOW],
        ["body{background:#c33}", LOWEST + LOW + PAINT],
        ["body{background:#c33;margin:12px}", LOWEST + LOW + PAINT],
        ["body{background:#c33;opacity:.5}", LOWEST + LOW + PAINT],
        ["html{background:#ee8}", LOWEST + LOW + PAINT],
      ];
      for (const [style, content] of looks) await expectAsInBrowser(page, style, content);
    });

    test("a body with containment has its background to itself, as in a browser", async ({
      page,
    }) => {
      test.slow();
      const LOW = `<div style="position:absolute;inset:20% 40% 40% 10%;background:#00f;z-index:-1"></div>
        <div style="position:absolute;inset:50% 10% 10% 40%;background:#0a0"></div>`;
      const looks: readonly (readonly [string, string])[] = [
        ["body{contain:paint;scale:.5}", LOW],
        ["body{contain:layout;margin:12px;opacity:.5}", LOW],
        ["body{content-visibility:auto;margin:12px}", LOW],
        ["body{container-type:size;scale:.5;opacity:.5}", LOW],
        ["body{container-type:inline-size;margin:12px}", LOW],
        ["html{contain:paint}body{scale:.5}", LOW],
        ["body{contain:paint;margin:12px;opacity:.5}", BACK + LOW + PAINT],
        ["html{container-type:size}body{margin:12px}", BACK + LOW + PAINT],
      ];
      for (const [style, content] of looks) {
        await expectAsInBrowser(page, `body{background:#c33}${style}`, content);
      }
    });

    test("fades over time, from CSS and from code", async ({ page }) => {
      const fades = [
        "<style>@keyframes in{from{opacity:0}}html{animation:in 1s linear both}</style>",
        "<script>aq.frame((s) => (document.documentElement.style.opacity = s))</script>",
      ];
      for (const fade of fades) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>body{background:#f00}</style>${fade}`,
        );
        for (const frame of [0, 15, 45, 60]) {
          await scene.seek(frame);
          const { middle = [] } = (await scene.info()).pictures.at(-1) ?? {};
          expect(Math.abs((middle[3] ?? 0) - (frame / 60) * 255)).toBeLessThanOrEqual(2);
        }
        await scene.call("close");
      }
    });

    // The browser does not draw a thing again when only this changes. The picture is one of an
    // earlier frame then, and looks like nothing is wrong with it.
    test("a body that fades or moves is in every picture as it is then", async ({ page }) => {
      const changes = [
        `<script>aq.frame((s) => (document.body.style.opacity = s))</script>`,
        `<style>@keyframes in{from{opacity:0}}body{animation:in 1s linear both}</style>`,
        `<style>body{opacity:0;transition:opacity 1s linear}.on{opacity:1}</style>
          <script>aq.frame((s) => document.body.classList.toggle("on", s > 0))</script>`,
        `<script>aq.frame((s) => (document.body.style.translate = s < 0.4 ? "0" : "100%"))</script>`,
        `<style>@keyframes out{40%{transform:none}40.1%,to{transform:translateX(100%)}}
          body{animation:out 1s linear both}</style>`,
      ];
      for (const change of changes) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>body{background:#f00}</style>${BLUE}${change}`,
        );
        for (const frame of [1, 15, 30, 45, 20]) {
          await scene.seek(frame);
          const blue = await scene.read(() => {
            const { opacity, transform, translate } = getComputedStyle(document.body);
            return translate === "100%" || transform.includes("1280") ? 0 : Number(opacity) * 255;
          });
          const { middle = [] } = (await scene.info()).pictures.at(-1) ?? {};
          const off = [255 - blue, 0, blue, 255].map((part, at) => Math.abs(part - middle[at]!));
          expect(Math.max(...off), `${change} ${frame}: ${middle}`).toBeLessThanOrEqual(3);
        }
        await scene.call("close");
      }
    });

    test("no picture has anything of the one before it", async ({ page }) => {
      test.slow();
      // Everything that a picture can take apart, by itself and together.
      const html = `<!doctype html><style>
          canvas { position: absolute; width: 60%; height: 60%; left: 0; top: 0; z-index: -2 }
          #front { left: 40%; top: 40%; z-index: auto }
          i { position: absolute; inset: 0 30% 50% 10%; background: #a0a8; z-index: -1 }
          p { position: absolute; left: 20%; top: 30%; width: 50%; height: 40%; margin: 0;
            background: #26f8 }
        </style>
        <canvas id="back" width="8" height="8"></canvas><i></i><p></p>
        <canvas id="front" width="8" height="8"></canvas>${PAINT}
        <script>
          const { documentElement: root, body } = document;
          aq.frame((s) => {
            const is = (part) => (Math.round(s * 60) >> part) % 2 === 1;
            body.style.background = is(0) ? "#c838" : "none";
            root.style.background = is(1) ? "#ee8c" : "none";
            back.style.display = is(2) ? "" : "none";
            front.style.display = is(3) ? "" : "none";
            body.style.opacity = is(4) ? 0.6 : 1;
            body.style.mixBlendMode = is(5) ? "difference" : "normal";
            body.style.margin = is(6) ? "20px" : "0";
            body.style.scale = is(7) ? 0.8 : "none";
          });
        </script>`;
      /** What these frames look like in one page, one after the other. */
      const looks = async (...frames: readonly number[]) => {
        const view = { width: 320, height: 180 };
        const scene = await pageScene(page, html, { comparePictures: true, view });
        for (const frame of frames) await scene.seek(frame);
        const { pictures } = await scene.info();
        await scene.call("close");
        return pictures.map(({ frame, hash }) => `${frame}: ${hash}`);
      };
      // Every bit of a frame is one of them. The plain ones are first and last, so that what stays
      // behind from all of the others shows in them.
      const frames = [
        0, 1, 2, 3, 67, 65, 17, 19, 34, 49, 81, 129, 131, 8, 9, 26, 57, 5, 135, 7, 13, 21, 23, 55,
        63, 101, 127, 255,
      ];
      const alone: string[] = [];
      for (const frame of frames) alone.push(...(await looks(frame)));
      expect(new Set(alone.map((look) => look.split(" ")[1])).size).toBeGreaterThan(16);
      expect(await looks(...frames)).toEqual(alone);
      expect(await looks(...frames.toReversed())).toEqual(alone.toReversed());
    });

    test("nothing jumps where the body begins to fade, whatever its background is on", async ({
      page,
    }) => {
      const rows = "linear-gradient(#f00,#00f)";
      const bodies = [
        "background:url(tile.svg) 20px 30px / 200px 120px",
        `background:${rows};border:20px dashed #0f0;box-sizing:border-box`,
        `background:${rows} content-box;padding:5% 40px;width:33.3%;height:50.1%`,
        `background:${rows} text;color:#0000;font:900 300px sans-serif`,
        "background:#840;border-radius:80px 20%",
        "background:#840;border-radius:300px;corner-shape:bevel",
        "background:#840;border-shape:circle(40%)",
        "background:url(tile.svg) 0 0 / cover;image-rendering:pixelated",
        `background:${rows};zoom:.5`,
        "background:#8408;border:30px solid #fff8;box-sizing:border-box",
        "background:#8408 padding-box;border:30px dashed #fff8;box-sizing:border-box",
        `background:${rows} content-box;border:30px solid #0f08;padding:20px;box-sizing:border-box`,
      ];
      const tile = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="12"><circle cx="9" cy="6" r="5" fill="#a40"/></svg>`;
      for (const body of bodies) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>body{${body}}</style>WORDS
          <i style="position:absolute;left:55%;top:55%;width:30%;height:30%;background:#0a0;z-index:-2"></i>
          <script>aq.frame((s) => (document.body.style.opacity = s < 0.5 ? 1 : 0.999))</script>`,
          { comparePictures: true, files: { "scenes/test/tile.svg": tile } },
        );
        await scene.seek(29);
        await scene.seek(30);
        // Where little can be seen, only as much of the color counts.
        const [before = [], after = []] = (await scene.info()).pictures.map(({ small = [] }) =>
          small.map((part, at) => (at % 4 === 3 ? part : (part * small[at - (at % 4) + 3]!) / 255)),
        );
        expect(before.length).toBeGreaterThan(0);
        const off = before.map((part, at) => Math.abs(part - (after[at] ?? NaN)));
        expect(Math.max(...off), body).toBeLessThanOrEqual(3);
        await scene.call("close");
      }
    });

    test("what a picture takes is no change of the page, whose animations stay as they are", async ({
      page,
    }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><style>
          @keyframes in { from { opacity: 0 } }
          @keyframes warm { from { background-color: #00f } to { background-color: #f00 } }
          body { animation: in 1s linear both, warm 2s linear both }
        </style><script>
          window.looked = 0;
          const { getAnimations } = Document.prototype;
          Document.prototype.getAnimations = function counted() {
            looked += 1;
            return getAnimations.call(this);
          };
        </script>`,
      );
      const looked = () => scene.read(() => (window as unknown as { looked: number }).looked);
      await scene.seek(1);
      const before = await looked();
      for (const frame of [10, 30, 59, 61, 90]) await scene.seek(frame);
      expect(await looked()).toBe(before);
    });

    test("a blur on <html> is as wide in a picture of any size", async ({ page }) => {
      const html = `<!doctype html><style>html{filter:blur(20px)}body{background:#000}</style>
        <div style="position:absolute;left:640px;top:0;width:640px;height:720px;background:#fff"></div>`;
      const small: (readonly number[])[] = [];
      for (const capture of [1, 0.5]) {
        const scene = await pageScene(page, html, { capture, comparePictures: true });
        await scene.seek(1);
        small.push((await scene.info()).pictures.at(-1)?.small ?? []);
        await scene.call("close");
      }
      const [one = [], other = []] = small;
      expect(one.length).toBeGreaterThan(0);
      expect(Math.max(...one.map((part, at) => Math.abs(part - (other[at] ?? 0))))).toBeLessThan(
        10,
      );
    });

    test("says when <html> does what a picture has nothing of", async ({ page }) => {
      const scene = await pageScene(page, `<!doctype html><style>html{rotate:9deg}</style>`);
      await scene.seek(1);
      expect(await scene.problems()).toMatchObject([{ code: "page-style" }]);
    });
  });

  test.describe("what CSS makes of a canvas", () => {
    /** Four colors, so that it shows how the pixels lie. It has none in the middle. */
    const PAINT = `<script>
      for (const nested of document.querySelectorAll("canvas")) {
        const painter = nested.getContext("2d");
        const [width, height] = [nested.width / 2, nested.height / 2];
        for (const [at, color] of ["#e22", "#2b2", "#22e", "#eb2"].entries()) {
          painter.fillStyle = color;
          painter.fillRect((at % 2) * width, (at >> 1) * height, width, height);
        }
        painter.clearRect(width * 0.75, height * 0.75, width / 2, height / 2);
      }
    </script>`;
    const AT = "position:absolute;left:60px;top:30px";
    /** In a box of 200 by 120. */
    const framed = (style: string, inner = "", around = "", tag = "div", between = "") =>
      `<div style="${around}"><div style="${AT};width:200px;height:120px;background:#ccc;${style}">
      <${tag} style="${between}"><canvas width="260" height="160" style="position:absolute;left:-20px;top:-10px;${inner}"></canvas></${tag}>
      </div></div>${PAINT}`;
    const CANVAS = `<canvas width="120" height="80"></canvas>`;
    const CUT = "overflow:hidden";
    const ROUND = "overflow:hidden;border-radius:30px";
    const SMALL = "width:70px;height:50px";
    /** In an element that is in the flow of another one. */
    const inFlow = (tag: string, style: string, around = "") =>
      `<div style="${AT};${around}"><${tag} style="${style}">${CANVAS}</${tag}></div>${PAINT}`;
    /** By itself, with 120 by 80 pixels. */
    const alone = (style: string, around = "") =>
      `<div style="${around}"><canvas width="120" height="80" style="${AT};${style}"></canvas></div>${PAINT}`;
    const SIZE = "width:200px;height:110px";
    const ALL = `box-sizing:border-box;${SIZE};border:6px solid #808;padding:4px 10px 8px 12px;background:#0cc`;
    const PICTURE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Cpath fill='%23f0f' d='M0 0h8v8H0z'/%3E%3C/svg%3E")`;

    /** Whatever shows twice of this is darker. */
    const SEEN =
      "opacity:.5;background:#0cc8;box-shadow:6px 8px 0 2px #4088;outline:3px solid #0808";
    /** One with 8 by 6 pixels, drawn much larger, with something in it as fine as that. */
    const tiny = (style: string, around = "") =>
      `<div style="${around}"><canvas width="8" height="6" style="${AT};${SIZE};${style}"></canvas></div>${PAINT}
      <script>for (let at = 0; at < 6; at += 1)
        document.querySelector("canvas").getContext("2d").fillRect(at, at, 1, 1);</script>`;
    const SEEN_THROUGH = `${ALL};border-radius:0;box-shadow:0 0 0 9px #408;opacity:.5`;
    /** Of these pixels, some are outside of the box, and nothing there cuts them off. */
    const FITTED = `left:0;top:0;${SIZE};object-fit:cover;overflow:visible`;
    const inDrawing = (style = "", size = 'width="140" height="100"') =>
      `<foreignObject x="10" y="6" ${size}><canvas width="120" height="80" style="display:block;${style}"></canvas></foreignObject>`;
    const drawing = (attributes: string, content: string, style = "") =>
      `<svg width="280" height="160" ${attributes} style="${style}">${content}</svg>${PAINT}`;

    /** What it is, the content, and whether it has edges that are not on whole pixels. */
    const looks: Readonly<Record<string, readonly (readonly [string, boolean?])[]>> = {
      "is cut off by what it is in": [
        [framed("overflow:hidden")],
        [framed("overflow:clip")],
        [framed("overflow:hidden;border:7px solid #408")],
        [framed("overflow:auto;scrollbar-width:none")],
        [framed("contain:paint")],
        [framed("overflow-x:clip")],
        [framed("overflow-y:hidden")],
        [framed("overflow:hidden auto;scrollbar-width:none")],
        [framed("overflow:hidden", FITTED), true],
        [framed("overflow:hidden", `${FITTED};object-fit:fill;object-position:30px 20px`), true],
      ],
      // The whole page has it then.
      "is not cut off by a body that gives its `overflow` to the page": [
        [`<style>html{overflow:visible}body{height:50px}</style>${alone("")}`],
        [`<style>html{overflow:visible}body{height:50px;contain:layout}</style>${alone("")}`],
      ],
      "is cut off by round corners around it": [
        [framed("overflow:hidden;border-radius:30px"), true],
        [framed("overflow:hidden;border-radius:50%"), true],
        [framed("overflow:hidden;border-radius:10px 40px 0 200px / 20px 30px 5px 90px"), true],
        [framed("overflow:hidden;border:9px solid #408;border-radius:30px"), true],
        [framed("overflow:hidden auto;scrollbar-width:none;border-radius:30px"), true],
        [framed("overflow:hidden;border-radius:min(50%,40px) max(5%,20px)"), true],
      ],
      "has its own round corners": [
        [alone("border-radius:24px"), true],
        [alone("border-radius:50%"), true],
        [alone("border-radius:clamp(5px,10%,30px) calc(2 * (5% + 3px))"), true],
        [alone("border-radius:20px;border:8px solid #408;padding:5px"), true],
      ],
      "has its border around the pixels": [
        [alone("border:10px solid #408")],
        [alone(`${SIZE};border:3px solid #408;border-left-width:20px`)],
        [alone(`box-sizing:border-box;${SIZE};border:12px dashed #408`)],
        [alone("border:12px solid;border-image:linear-gradient(90deg,#f00,#00f) 1")],
      ],
      "has its padding around the pixels": [
        [alone("padding:10px 20px 5px 30px")],
        [alone(`box-sizing:border-box;${SIZE};padding:10%`), true],
      ],
      "has its background below the pixels": [
        [alone("background:#0cc")],
        [alone("background:#0cc8;padding:8px")],
        [alone(`background:${PICTURE};padding:8px`)],
        [alone(`background:linear-gradient(90deg,#f0f,#0ff);border:9px dotted #0408`), true],
        [alone("background:#0cc;padding:8px;background-clip:content-box")],
      ],
      "has its pixels where `object-fit` puts them": [
        [alone(`${SIZE};object-fit:contain;background:#0cc`), true],
        [alone(`${SIZE};object-fit:cover`), true],
        [alone(`${SIZE};object-fit:none`)],
        [alone("width:60px;height:70px;object-fit:none")],
        [alone(`${SIZE};object-fit:scale-down;background:#0cc`)],
        [alone("width:60px;height:70px;object-fit:scale-down"), true],
        [alone(`${SIZE};object-fit:contain;object-position:left`), true],
        [alone(`${SIZE};object-fit:none;object-position:right 10px bottom 20%`), true],
        [alone(`${ALL};object-fit:cover;border-radius:30px;object-position:50% 0`), true],
        // Without another `object-fit` as well.
        [alone("object-position:20px 10px")],
        [alone(`${SIZE};background:#0cc;object-position:right 30px bottom 20px`)],
        [alone(`${ALL};object-position:calc(100% - 9px) 80%`)],
      ],
      "casts its shadow and has its outline": [
        [alone("box-shadow:6px 8px 0 2px #408")],
        [alone("box-shadow:0 6px 18px #000;border-radius:14px"), true],
        [alone("outline:5px solid #408;outline-offset:3px")],
        // One that is inside goes over the pixels.
        [alone("outline:6px solid #408;outline-offset:-16px")],
        [alone(`${ALL};outline:6px solid #4088;outline-offset:-26px;opacity:.5`)],
        [alone("border-radius:30px;outline:4px solid #fff;outline-offset:-10px"), true],
        [framed("overflow:hidden", "left:20px;top:20px;width:170px;box-shadow:0 0 0 30px #408")],
      ],
      "has all of that while it is moved, larger or see-through": [
        [alone(`${ALL};opacity:.5`)],
        [alone(`${ALL};opacity:0`)],
        [alone(`${ALL};border-radius:20px;transform:translate(20px,-10px) scale(.75)`), true],
        [alone(`${ALL};border-radius:20px;scale:1.2 .8;opacity:.7`, "opacity:.6"), true],
        [alone(ALL, "translate:10.5px 3.25px"), true],
        [alone(`${ALL};scale:1 1e-7`)],
        [alone(`${SEEN_THROUGH};left:-30px;top:120px`)],
        // More than fit next to each other, and over each other.
        [
          `${[10, 60, 110].map((at) => alone(`${SEEN_THROUGH};left:${at}px;top:${at / 3}px`)).join("")}`,
        ],
        [alone(`${ALL};left:60.4px;top:30.6px;border-radius:9px`), true],
        [alone(`${ALL};border-radius:20px`, "zoom:.8"), true],
        [framed("overflow:hidden;border-radius:30px;transform:scale(.8)"), true],
        [
          framed(
            "overflow:hidden;border-radius:30px;background:none",
            "scale:.9",
            "scale:.8;opacity:.5",
          ),
          true,
        ],
        [framed("overflow:hidden;left:60.5px;width:180.3px", ALL), true],
      ],
      "is cut off by each of those it is in": [
        [
          `<div style="position:absolute;inset:20px 90px 30px 20px;overflow:hidden;border-radius:40px;background:#fed">
          <div style="position:absolute;inset:30px -40px -30px 20px;overflow:hidden;border:5px solid #408;border-radius:20px">
          <canvas width="300" height="200" style="display:block;${ALL};width:300px;height:180px;opacity:.6"></canvas></div></div>${PAINT}`,
          true,
        ],
        // Only by what its position goes by.
        [framed("position:static;overflow:hidden;border-radius:30px", "left:10px;top:20px")],
        [framed("position:static;overflow:hidden;translate:9px", "left:10px;top:20px")],
        [framed("overflow:hidden", "position:fixed;left:10px;top:20px")],
        [framed("overflow:hidden;will-change:transform", "position:fixed;left:10px;top:20px")],
        [framed("overflow:hidden;will-change:contain", "position:fixed;left:10px;top:20px")],
        [
          framed(
            `overflow:hidden;left:0;top:0;offset:path('M160,90L300,90') 0 0deg`,
            "position:fixed;left:10px;top:20px",
          ),
        ],
      ],
      "is not cut off by what has no box of its own": [
        [inFlow("span", CUT)],
        [inFlow("span", "contain:paint")],
        [inFlow("span", "content-visibility:auto")],
        [inFlow("span", `${CUT};display:inline list-item;list-style:none`)],
        [inFlow("div", `${CUT};display:contents`)],
        [`<style>*{overflow:hidden}</style>${inFlow("em", "")}`],
        [
          `<table style="${AT};border-spacing:0"><tbody style="${ROUND}"><tr style="${ROUND}"><td style="padding:0">${CANVAS}</table>${PAINT}`,
        ],
        // Nor does it hold what is positioned, so that what is around it would cut that off.
        [
          framed(
            "position:static;overflow:hidden",
            "left:10px;top:20px",
            "",
            "span",
            "translate:9px",
          ),
        ],
        [
          framed(
            "position:static;overflow:hidden",
            "left:10px;top:20px",
            "",
            "div",
            "display:contents;position:relative",
          ),
        ],
      ],
      "is cut off by what has one after all": [
        [inFlow("span", `${CUT};${SMALL}`, "display:flex")],
        [inFlow("span", `${CUT};${SMALL};float:left`)],
        [inFlow("span", `${CUT};${SMALL};position:absolute`)],
        [inFlow("span", `${CUT};${SMALL};display:inline-block`)],
        [
          `<table style="${AT};border-spacing:0;table-layout:fixed;width:70px"><tr><td style="padding:0;${ROUND}">${CANVAS}</table>${PAINT}`,
          true,
        ],
        // One without a box in between changes nothing about that.
        [framed("overflow:hidden", "", "", "span", "position:relative")],
      ],
      "shows once, whatever the scene says about it": [
        [alone(`${ALL};opacity:.5;clip-path:none`)],
        [alone(`${ALL};opacity:.5;clip-path:inset(-20px)`)],
        [alone("background:#0cc8;box-shadow:6px 8px 0 2px #4088;outline:3px solid #0808")],
        [alone(`${SEEN};transition:all 1s`)],
        [alone(`${SEEN};visibility:visible!important`)],
        [alone(`${SEEN};visibility:visible!important;clip-path:inset(-20px);transition:all 1s`)],
        [`<style>#a#a canvas{visibility:visible!important}</style><p id="a">${alone(SEEN)}</p>`],
        [`${alone(SEEN)}<script>aq?.frame(() => (document.adoptedStyleSheets = []))</script>`],
      ],
      "is not there while it is hidden": [
        [alone("visibility:hidden")],
        [alone("visibility:collapse")],
        [alone("visibility:hidden!important")],
        [alone(`${ALL};visibility:hidden;border-radius:20px;box-shadow:0 0 9px #000`)],
        [alone("", "visibility:hidden")],
        [`<style>.off{visibility:hidden}</style><div class="off">${CANVAS}</div>${CANVAS}${PAINT}`],
        [`<style>canvas{visibility:hidden}</style>${CANVAS}<b>${CANVAS}</b>${PAINT}`],
        [
          `${CANVAS}${PAINT}<script>document.querySelector("canvas").style.visibility="hidden"</script>`,
        ],
        // One of its own goes before that of what it is in.
        [alone("visibility:visible", "visibility:hidden")],
        [alone(`${ALL};visibility:visible!important`, "visibility:hidden")],
      ],
      "keeps its pixels sharp when it is told to": [
        [tiny("image-rendering:pixelated")],
        [tiny("image-rendering:crisp-edges")],
        [tiny("image-rendering:-webkit-optimize-contrast")],
        [tiny("", "image-rendering:pixelated")],
        [tiny("image-rendering:auto", "image-rendering:pixelated")],
        [tiny("image-rendering:pixelated;width:203px;height:111px")],
        [tiny("image-rendering:pixelated;left:60.4px;top:30.6px;width:180.3px")],
        [tiny("image-rendering:pixelated;width:5px;height:3px")],
        [tiny(`image-rendering:pixelated;${ALL};opacity:.5`)],
        [tiny("image-rendering:pixelated;object-fit:contain;background:#0cc"), true],
        [tiny("image-rendering:pixelated;border-radius:30px"), true],
        [tiny("image-rendering:pixelated;scale:.7;translate:3.5px 2px"), true],
        [
          tiny(
            "image-rendering:pixelated",
            "overflow:hidden;position:absolute;inset:0 150px 60px 0",
          ),
        ],
      ],
      "is in a drawing": [
        [drawing("", inDrawing())],
        [drawing("", inDrawing(), "background:#fc0;border:6px solid #408;padding:5px")],
        [drawing("", inDrawing(), "display:block;margin:20px")],
        [drawing("", inDrawing(), "position:absolute;left:30px;top:20px")],
        [drawing("", inDrawing(ALL))],
        [drawing("", inDrawing("opacity:.5"), "opacity:.6")],
        [drawing("", `<g opacity=".5">${inDrawing()}</g>`)],
        [drawing("", inDrawing("visibility:hidden"))],
        [drawing("", `<g visibility="hidden">${inDrawing()}</g>`)],
        [drawing("", `<g display="none">${inDrawing()}</g>`)],
        // As large as the drawing makes it.
        [drawing('viewBox="0 0 140 80"', inDrawing()), true],
        [drawing('viewBox="0 0 560 80" preserveAspectRatio="none"', inDrawing()), true],
        [drawing("", `<g transform="translate(20 10) scale(.8)">${inDrawing()}</g>`), true],
        [drawing('viewBox="0 0 140 80"', inDrawing(ALL)), true],
        [drawing('viewBox="0 0 140 80"', inDrawing("image-rendering:pixelated")), true],
        // Cut off by what it is in there.
        [drawing("", inDrawing("", 'width="70" height="50"'))],
        [drawing('viewBox="0 0 140 80"', inDrawing("", 'width="70" height="50"')), true],
        [drawing("", inDrawing("", 'width="70" height="50" style="overflow:visible"'))],
        [drawing("", inDrawing("position:absolute;left:30px;top:9px", 'width="70" height="50"'))],
        [drawing("", inDrawing("position:fixed;left:30px;top:9px", 'width="70" height="50"'))],
        [drawing("", inDrawing("width:400px;height:300px", 'width="400" height="300"'))],
        [
          drawing(
            "",
            inDrawing("width:400px;height:300px", 'width="400" height="300"'),
            "border:6px solid #408;padding:5px;border-radius:30px",
          ),
          true,
        ],
        [
          drawing(
            "",
            inDrawing("width:400px;height:300px", 'width="400" height="300"'),
            "overflow:visible",
          ),
        ],
        [drawing("", `<svg x="20" y="10" width="60" height="40">${inDrawing()}</svg>`)],
        // Below or over what is in the drawing with it, and what is around that.
        [drawing("", `<path d="M0 0h90v60h-90z"/>${inDrawing()}`)],
        [drawing("", `${inDrawing()}<path d="M0 0h90v60h-90z"/>`)],
        [
          drawing(
            "",
            `<defs><path d="M0 0h9v9z"/></defs>${inDrawing()}<path d="M0 0h90v60h-90z"/>`,
          ),
        ],
        [
          `<p style="margin:0;height:60px;background:#fc0"></p>${drawing("", inDrawing(), "margin-top:-30px")}`,
        ],
        [
          `${drawing("", inDrawing())}<b style="position:absolute;left:0;top:0;width:60px;height:60px;background:#fc0"></b>`,
        ],
        [
          `<b style="position:absolute;left:0;top:0;width:60px;height:60px;background:#fc0"></b>${drawing("", inDrawing(), "position:absolute;left:9px")}`,
        ],
      ],
      "is below the page with all of that": [
        [
          alone(`${ALL};border-radius:20px`) +
            `<b style="${AT};width:50px;height:50px;background:#000"></b>`,
          true,
        ],
      ],
    };
    for (const [name, contents] of Object.entries(looks)) {
      test(name, async ({ page }) => {
        test.slow();
        for (const [content, near = false] of contents) {
          await expectAsInBrowser(page, "body{background:#eee}", content, { near, name: content });
        }
      });
    }

    /** In what is empty in the middle of the pixels, or anywhere else. */
    const over = (style = "left:145px;top:75px;width:20px;height:8px", inner = "") =>
      `<b style="position:absolute;background:#000;${style}">${inner}</b>`;
    const inPlace = (style: string) =>
      `<canvas width="120" height="80" style="display:block;${SIZE};background:#0cc;${style}"></canvas>`;
    const text = (style: string) =>
      `<p style="width:30px;height:9px;margin:0;font:9px/9px monospace;overflow:hidden;${style}">HHH</p>`;
    const BELOW = `<div style="position:absolute;inset:10px 90px 90px 10px;background:#fc0"></div>`;

    for (const [where, rules] of Object.entries({
      "a page": "body{background:#eee}",
      "a page that fades": "html{background:#ffd}body{opacity:.6}",
    }))
      test(`has its box below what is over it in ${where}`, async ({ page }) => {
        test.slow();
        const layer = ["canvas-layer"];
        const kinds = {
          webgl: `const gl = nested.getContext("webgl"); gl.clearColor(1, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);`,
          opaque: `const it = nested.getContext("2d", { alpha: false }); it.fillStyle = "#0a0"; it.fillRect(9, 9, 60, 40);`,
          bitmap: `const from = new OffscreenCanvas(120, 80); from.getContext("2d").fillRect(9, 9, 60, 40);
          nested.getContext("bitmaprenderer").transferFromImageBitmap(from.transferToImageBitmap());`,
        };
        const pages: (readonly [string, readonly string[], boolean?])[] = [
          [BELOW + alone(ALL) + over(), layer],
          [BELOW + alone(`${SIZE};background:#0cc8`) + over(), layer, true],
          [BELOW + alone(ALL, "scale:.9") + over(), layer, true],
          [BELOW + alone(`${ALL};border-radius:30px`) + over(), layer, true],
          [
            BELOW +
              alone(`${SIZE};object-fit:contain;background:#0cc`) +
              over("left:62px;top:50px;width:9px;height:60px"),
            layer,
            true,
          ],
          [
            BELOW +
              framed(CUT, "background:#0cc") +
              over("left:150px;top:80px;width:9px;height:9px"),
            layer,
            true,
          ],
          // Only over what is around the pixels.
          [
            BELOW +
              alone("box-shadow:0 0 0 300px #111") +
              over("left:5px;top:5px;width:30px;height:15px"),
            [],
          ],
          [
            BELOW +
              alone("outline:20px solid #408") +
              over("left:45px;top:15px;width:30px;height:9px"),
            [],
          ],
          [
            BELOW +
              alone(SEEN.replace("opacity:.5;", "")) +
              over("left:56px;top:20px;width:40px;height:9px"),
            [],
          ],
          [
            BELOW +
              alone("border:12px solid #408;outline:4px solid #fff;outline-offset:-20px") +
              over("left:62px;top:32px;width:7px;height:7px"),
            layer,
          ],
          // Whether it, or what is over it, is positioned or not.
          ...[
            `<div style="height:60px;background:#fc0"></div>${inPlace("margin-top:-30px")}${text("margin:-66px 0 0 85px")}`,
            `<div style="display:grid;background:#fc0">${inPlace("grid-area:1/1")}${text("grid-area:1/1;margin:44px 0 0 85px;background:#fff;color:#fff")}</div>`,
            `<div style="position:relative;background:#fc0">${inPlace("")}${text("position:absolute;left:85px;top:44px")}</div>`,
            `${text("position:absolute;left:85px;top:44px;z-index:2")}<div style="background:#fc0">${inPlace("")}</div>`,
          ].map((content) => [content + PAINT, layer, true] as const),
          ...Object.values(kinds).map(
            (paint) =>
              [
                `${BELOW}<canvas width="120" height="80" style="${AT};padding:20px;border:5px solid #408;background:#0cc"></canvas>
              ${over("left:67px;top:40px;width:30px;height:12px")}
              <script>for (const nested of document.querySelectorAll("canvas")) { ${paint} }</script>`,
                layer,
              ] as const,
          ),
        ];
        // Cards, shades and words of all kinds, wherever they are written.
        const hue = "width:30px;height:9px;background:#408";
        const label = (style: string) =>
          `<div style="${hue};${style}"><i style="display:block;width:9px;height:5px;background:#fff"></i></div>`;
        const grid = (inner: string) =>
          `<div style="display:grid;background:#fc0">${inPlace("grid-area:1/1")}${inner}</div>`;
        const shade = (which: string, style: string) =>
          `<style>.of::${which}{content:"";position:absolute;left:85px;top:44px;${hue};${style}}</style>
        <div class="of" style="position:relative;background:#fc0">${inPlace("")}</div>`;
        const at = "grid-area:1/1;margin:44px 0 0 85px";
        /** Without a pixel in it. */
        const empty = (style: string) =>
          `<canvas class="empty" width="120" height="80" style="${style}"></canvas>`;
        const onCard = (inner: string) => `<div style="background:#fc0">${inner}</div>`;
        const wipe = `<script>for (const one of document.querySelectorAll(".empty")) one.width = 120;</script>`;
        const flowing = "display:block;background:#0cc;border:5px solid #080";
        const raised = `${AT};left:90px;top:50px;background:#c4f;border:4px solid #000`;
        pages.push(
          ...[
            grid(label(at)),
            grid(`<div style="grid-area:1/1">${label("margin:44px 0 0 85px")}</div>`),
            `<div style="display:flex;background:#fc0">${inPlace("flex:none")}${label("flex:none;margin:44px 0 0 -115px")}</div>`,
            `<div style="background:#fc0">${inPlace("display:inline-block")}${label("display:inline-block;margin-left:-115px;vertical-align:60px")}</div>`,
            shade("after", ""),
            shade("before", ""),
            shade("before", "z-index:1"),
            shade("before", "z-index:0;mix-blend-mode:multiply"),
            grid(
              `<div style="${at};font:9px/9px monospace">H<i style="position:relative;top:2px">H</i>H</div>`,
            ),
            `<div style="position:relative;background:#fc0">${label("position:absolute;left:85px;top:44px")}${inPlace("")}</div>`,
          ].map((content) => [content + PAINT, layer, true] as const),
          // Two of them over each other, and one with an outline that goes over its pixels.
          [onCard(empty("display:block;width:200px;background:#0cc") + over() + wipe), layer],
          [onCard(empty(raised) + empty(flowing) + over() + wipe), layer],
          [onCard(empty(flowing) + empty(raised) + over() + wipe), layer],
          [
            onCard(
              empty(`${raised};opacity:.5;outline:6px solid #fc0;outline-offset:-12px`) +
                over() +
                wipe,
            ),
            layer,
          ],
        );
        for (const [content, says, near = false] of pages) {
          await expectAsInBrowser(page, rules, content, { near, name: content, says });
        }
      });

    test("has its box where it is among blocks, cards and flex boxes", async ({ page }) => {
      test.slow();
      const layer = ["canvas-layer"];
      const spot = `<script>
        const { width, height } = document.querySelector("canvas");
        const painter = document.querySelector("canvas").getContext("2d");
        painter.fillRect(width * 0.6, height * 0.4, width * 0.2, height * 0.2);
      </script>`;
      const word = (style: string, inner = "") =>
        `<div style="width:40px;height:9px;background:#408;${style}">${inner}</div>`;
      /** An outer box with a word in it, before or after the canvas. */
      const card = (style: string, before: string, after = "") =>
        `<div style="position:relative;width:200px;padding:10px;background:#fff">${before}${inPlace(style)}${after}</div>`;
      const large = (style: string, around: string, after: string) =>
        `<div style="width:300px;background:#fff;${around}"><canvas width="1600" height="800" style="background:#0cc;${style}"></canvas>${after}</div>
        <b style="position:absolute;left:9px;top:9px;width:20px;height:9px;background:#000"></b>`;
      const side = `<div style="width:60px;height:20px;background:#00f"></div>`;
      const strip = "margin-top:-20px;height:16px;background:#a0a";
      const shadow = "box-shadow:0 8px 30px #000";
      const pages: (readonly [string, readonly string[]])[] = [
        // Words before it that are positioned.
        ...["", "opacity:.9;", "transform:translateX(20px);", "z-index:0;"].map(
          (style) =>
            [card("", word(`position:absolute;left:20px;top:16px;${style}`)), layer] as const,
        ),
        [card("", word("position:relative;z-index:0;margin-bottom:-9px")), layer],
        // One that goes out over an element with no height.
        [card("", `<div style="position:relative;height:0">${word("")}</div>`), layer],
        [
          card(
            "",
            "",
            `${word("height:20px")}<b style="position:absolute;right:20px;top:16px;width:9px;height:9px;background:#f00"></b>`,
          ),
          layer,
        ],
        [
          card(
            "background:none;border:14px solid #0cc",
            word("position:absolute;left:16px;top:12px"),
          ),
          layer,
        ],
        // A word in something without a box.
        [
          `<div style="width:200px;background:#fff">${inPlace("")}<div style="margin-top:-90px"><span style="display:contents;font:bold 20px sans-serif">HHH</span></div></div>`,
          layer,
        ],
        // What nobody sees does not have to be over it.
        ...["visibility:hidden", "opacity:0"].map(
          (style) =>
            [
              `<div style="display:grid;width:200px;background:#fff">${inPlace("grid-area:1/1;border-radius:12px")}
              ${word("grid-area:1/1")}${word(`grid-area:1/1;align-self:end;${style}`, "Later")}</div>`,
              layer,
            ] as const,
        ),
        // The background of a block after it goes over the box, and below the pixels.
        [`${inPlace(shadow)}<div style="margin-top:6px;height:50px;background:#fff"></div>`, []],
        ...[shadow, "border:5px solid #080", "border-radius:20px"].map(
          (style) => [inPlace(style) + word(strip), []] as const,
        ),
        // The shadow goes over what is before it, but not over a title.
        [`${word("margin:20px 0 0 20px")}${inPlace(shadow)}`, []],
        [`${word("margin:20px 0 0 20px;left:40px;top:20px")}${inPlace(shadow)}`, []],
        // As large as the space it gets, whatever its attributes say.
        [large("width:100%", "display:flex", side), layer],
        [large("max-width:100%", "display:flex", side), layer],
        [large("flex:1", "display:flex;height:140px", side), layer],
        [
          large("flex:1;width:100%", "display:flex;flex-direction:column;height:160px", side),
          layer,
        ],
        [
          large("width:100%;height:100%", "display:flex;flex-direction:column;height:160px", side),
          layer,
        ],
        [
          large(
            "width:100%;padding:9px;border:3px solid #408;box-sizing:border-box",
            "display:flex",
            side,
          ),
          layer,
        ],
      ];
      for (const [content, says] of pages) {
        const options = { near: true, name: content, says };
        await expectAsInBrowser(page, "body{background:#eee}", content + spot, options);
      }
    });

    test("fades with the card that it is on", async ({ page }) => {
      const cards = [
        `<div style="opacity:.4;width:200px;padding:12px;border-radius:20px;background:#fff">${inPlace("background:#fff;border-radius:12px")}</div>`,
        `<div style="opacity:.4;width:200px;padding:12px;background:#fff"><section style="opacity:.8">${inPlace("border:5px solid #408")}</section></div>`,
        `<div style="opacity:.4">${inPlace("")}</div>`,
      ];
      // Without a pixel: those are drawn over the box, and are as see-through as that.
      const wipe = `<script>document.querySelector("canvas").width = 120;</script>`;
      for (const content of cards) {
        const options = { near: true, name: content };
        await expectAsInBrowser(page, "body{background:#123}", content + wipe, options);
      }
    });

    test("is not there in something with `content-visibility: hidden`", async ({ page }) => {
      const content = `<div style="content-visibility:hidden;width:200px;height:100px;background:#fc0">${inPlace("")}</div>`;
      await expectAsInBrowser(page, "body{background:#eee}", content + PAINT);
    });

    test("has only its pixels where the box would cover what belongs over it", async ({ page }) => {
      const many = `<p style="margin:0">${"<i></i>".repeat(2001)}</p>`;
      const pages = {
        // It would go along with the title, if that got a position.
        "a title with something in it that has its place from the page": (style: string) =>
          `<div style="margin:12px 0 0 9px;width:90px;font:9px/9px monospace">HHH
          <i style="position:absolute;left:250px;top:9px;width:9px;height:9px;background:#080"></i></div>
          ${inPlace(style)}`,
        "too much to look at": (style: string) =>
          `<div style="position:relative;background:#fc0">${inPlace(style)}${over()}</div>${many}`,
      };
      for (const [name, content] of Object.entries(pages)) {
        const pictures: string[] = [];
        for (const style of [
          "box-shadow:0 0 0 9px #408;outline:3px solid #080",
          "background:none",
        ]) {
          const scene = await pageScene(
            page,
            `<!doctype html><style>body{background:#eee}</style>${content(style)}${PAINT}`,
          );
          await scene.seek(1);
          pictures.push(await scene.call<string>("picture"));
          await scene.call("close");
        }
        expect(pictures[0], name).toBe(pictures[1]);
      }
    });

    test("has its box on every card but those where that cannot be", async ({ page }) => {
      const cards = Array.from({ length: 40 }, (_, at) => at);
      for (const every of [17, 3]) {
        const others = cards.filter((at) => at % every === 1);
        const card = (at: number) => {
          // A word with something in it that is blended with what is behind cannot go anywhere else.
          const more = others.includes(at) ? `<i style="mix-blend-mode:multiply">x</i>` : "";
          return `<div class="card">${inPlace("width:40px;height:30px")}<b>x${more}</b></div>`;
        };
        const scene = await pageScene(
          page,
          `<!doctype html><style>body{background:#eee;display:flex;flex-wrap:wrap}
          .card{display:grid;background:#fc0}.card>*{grid-area:1/1}b{font:9px/9px monospace}</style>
          ${cards.map(card).join("")}`,
          { stage: "canvas", view: { width: 320, height: 150 } },
        );
        await scene.seek(1);
        const picture = await scene.call<string>("picture");
        const isThere = await page.evaluate(async (data) => {
          const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes]));
          const painter = new OffscreenCanvas(320, 150).getContext("2d")!;
          painter.drawImage(image, 0, 0);
          return Array.from({ length: 40 }, (_, at) => {
            const [x, y] = [(at % 8) * 40 + 20, Math.floor(at / 8) * 30 + 20];
            return painter.getImageData(x, y, 1, 1).data[0] === 0;
          });
        }, picture);
        expect(cards.filter((at) => !isThere[at])).toEqual(others);
        await scene.call("close");
      }
    });

    test("looks the same when something comes to be over it, or goes", async ({ page }) => {
      test.slow();
      const all = [
        ALL,
        `${ALL};border-radius:20px;left:60.4px;top:30.6px`,
        "box-shadow:6px 8px 9px 2px #408;outline:3px dashed #080;border-radius:12px",
        `${ALL};border-radius:9px;scale:.83;translate:3.3px 1.7px`,
        "outline:6px solid #408;outline-offset:-16px;border:3px dotted #000",
        `${ALL};object-fit:cover;overflow:visible`,
      ];
      for (const style of all) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>body{background:#eee}</style>${BELOW}${alone(style)}
          ${over("left:80px;top:50px;color:transparent;background:none", "text")}<script>
          aq.frame((at) => (document.querySelector("b").style.left = at < 0.4 ? "80px" : "900px"))</script>`,
        );
        const pictures: string[] = [];
        for (const frame of [10, 50, 11]) {
          await scene.seek(frame);
          pictures.push(await scene.call<string>("picture"));
        }
        expect(pictures[2], style).toBe(pictures[0]);
        // The browser rounds what is between two pixels in another way for each.
        expect(await farthest(page, [pictures[0]!, pictures[1]!]), style).toBeLessThanOrEqual(6);
        await scene.call("close");
      }
    });

    test("has all of that in a page that fades or is blended", async ({ page }) => {
      test.slow();
      const back = `<canvas width="120" height="80" style="${AT};${ALL};opacity:.6"></canvas>
        <b style="position:absolute;left:0;top:50px;width:100px;height:50px;background:#000"></b>`;
      const front = `<canvas width="120" height="80" style="${AT};left:120px;${ALL};opacity:.6"></canvas>`;
      for (const style of ["opacity:.5", "mix-blend-mode:multiply;opacity:.8"]) {
        for (const content of [back + PAINT, back + front + PAINT]) {
          await expectAsInBrowser(page, `html{background:#ffd}body{${style}}`, content);
        }
      }
    });

    /** One scene that goes through these frames, each as the browser has it then. */
    const expectWalk = async (
      page: Page,
      html: string,
      frames: readonly number[],
      name: string,
      near = false,
    ) => {
      const view = { width: 320, height: 180 };
      const pictures: string[] = [];
      const scene = await pageScene(page, html, { stage: "canvas", view });
      for (const frame of frames) {
        await scene.seek(frame);
        pictures.push(await scene.call<string>("picture"));
      }
      await scene.call("close");
      const plain = await pageScene(page, html, { stage: "plain", view });
      for (const [index, frame] of frames.entries()) {
        await plain.seek(frame);
        const compare = async () => {
          const shown = await page.screenshot({ clip: { x: 0, y: 0, ...view } });
          return farthest(page, [pictures[index]!, shown.toString("base64")], near);
        };
        await expect
          .poll(compare, { message: `${name} ${frame}` })
          .toBeLessThanOrEqual(near ? 6 : 3);
      }
      await plain.call("close");
    };

    /** How much there is of the red title and of the teal of the canvas, in pixels. */
    const shownOf = (page: Page, picture: string) =>
      page.evaluate(async (data) => {
        const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes]));
        const painter = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        painter.drawImage(image, 0, 0);
        const found = painter.getImageData(0, 0, image.width, image.height).data;
        const count = { title: 0, box: 0 };
        for (let at = 0; at < found.length; at += 4) {
          const [red = 0, green = 0, blue = 0] = found.slice(at, at + 3);
          if (red > 200 && green < 60 && blue < 60) count.title += 1;
          if (red < 12 && Math.abs(green - 204) < 6 && Math.abs(blue - 204) < 6) count.box += 1;
        }
        return count;
      }, picture);

    const TITLE = `margin:0;padding:20px;font:bold 40px/50px sans-serif;color:#f00`;
    const COVER = `position:absolute;left:0;top:0;background:#0cc`;
    const view = { width: 320, height: 180 };

    /**
     * What makes a title a stacking context, and what may look like that and does not. The browser
     * says which is which. An `opacity` does too, and is left out: where a canvas goes should not
     * depend on that, see `Painted.fades`.
     */
    const listed = (names: string) => names.trim().split(/\s*\|\s*/);
    /** Each on something of its own, and on a part of a line. */
    const alsoInLine = (rules: readonly string[]) =>
      rules.flatMap((rule) => [rule, `${rule};display:inline`]);
    const contexts = {
      "what is said to change": [
        ...alsoInLine(
          listed(`transform | opacity | filter | clip-path | mask | isolation | contain | position |
            perspective | transform-style | offset-path | view-transition-name | translate |
            backdrop-filter | mix-blend-mode | mask-image | -webkit-box-reflect`).map(
            (name) => `will-change:${name}`,
          ),
        ),
        ...listed(`rotate | scale | z-index | contents | scroll-position | top | color | zoom |
          content-visibility | mask-border | -webkit-mask-box-image | -webkit-transform | auto |
          mask-size | background-color, transform | -webkit-filter | will-change`).map(
          (name) => `will-change:${name}`,
        ),
      ],
      "what it is": [
        ...alsoInLine(
          listed(`contain:paint | contain:layout | contain:content | backdrop-filter:blur(6px) |
            filter:blur(0px) | clip-path:inset(0) | rotate:0deg | perspective:100px |
            transform:translate(1px) | transform-style:preserve-3d | view-transition-name:a |
            isolation:isolate | content-visibility:auto`),
        ),
        ...listed(`contain:paint;display:inline-block | contain:size;height:60px | contain:style |
          contain:inline-size | contain:layout style | mix-blend-mode:multiply | scale:1 |
          mask:linear-gradient(#000,#000) | -webkit-box-reflect:below 0px | translate:1px |
          offset-position:10px 10px | container-type:inline-size | zoom:1.1 | z-index:1 |
          container-type:size;height:60px | container-type:scroll-state | overflow:hidden |
          overflow:auto | column-count:2 | backface-visibility:hidden | touch-action:none |
          position:relative | position:sticky | position:relative;z-index:-1 | anchor-name:--a |
          -webkit-mask-box-image:linear-gradient(#000,#000) | scroll-snap-type:x mandatory |
          mask-border-source:linear-gradient(#000,#000) | corner-shape:squircle`),
      ],
    };

    for (const [what, rules] of Object.entries(contexts))
      test(`goes under a title that is a stacking context by ${what}`, async ({ page }) => {
        test.slow();
        const html = `<!doctype html><style>${GIVEN}body{background:#eee}</style>
          <canvas width="320" height="180" style="${COVER}"></canvas>
          <h1 id="title" style="${TITLE}">Title</h1><script>
          const all = ${JSON.stringify(rules)};
          const title = document.querySelector("#title");
          const given = title.style.cssText;
          aq.frame((at) => (title.style.cssText = given + ";" + (all[Math.round(at * 60)] ?? "")));
          </script>`;
        const plain = await pageScene(page, html, { stage: "plain", view });
        const isOver: boolean[] = [];
        const heightOf = () =>
          plain.read(() => document.querySelector("#title")!.getBoundingClientRect().height);
        for (const frame of rules.keys()) {
          await plain.seek(frame);
          // With `content-visibility: auto` it is empty until the browser knows that it is in view.
          await expect.poll(heightOf).toBeGreaterThan(50);
          isOver.push(
            await plain.read(() => {
              const words = document.createRange();
              words.selectNodeContents(document.querySelector("#title")!);
              const { left, top, height } = words.getBoundingClientRect();
              const all = document.elementsFromPoint(left + 8, top + height / 2);
              return all[0]?.id === "title";
            }),
          );
        }
        await plain.call("close");
        // Else this compares nothing.
        expect(isOver.filter(Boolean).length).toBeGreaterThan(15);
        expect(isOver.filter((one) => !one).length).toBeGreaterThan(15);
        const scene = await pageScene(page, html, { stage: "canvas", view });
        const wrong: string[] = [];
        for (const [frame, rule] of rules.entries()) {
          await scene.seek(frame);
          const { title, box } = await shownOf(page, await scene.call<string>("picture"));
          // Where the title is not over it, there is no box, so that the title shows all the same.
          if (title < 400 && !/opacity|blend/.test(rule)) wrong.push(`${rule}: no title`);
          if (box > 10_000 !== isOver[frame]) wrong.push(`${rule}: ${box}, ${isOver[frame]}`);
        }
        expect(wrong).toEqual([]);
      });

    test("goes under a title that stays where an animation left it", async ({ page }) => {
      test.slow();
      const keyframes = `@keyframes fade{from{opacity:0}}@keyframes rise{from{transform:translateY(40px)}}
        @keyframes sharpen{from{filter:blur(6px)}}@keyframes open{from{clip-path:inset(0 100% 0 0)}}`;
      const animate = (from: string, options: string) =>
        `<script>document.querySelector("h1").animate([${from}], { duration: 500, ${options} })</script>`;
      const pages: (readonly [string, string?])[] = [
        ["animation:fade .5s both"],
        ["animation:fade .5s forwards"],
        ["animation:rise .5s both"],
        ["animation:sharpen .5s both"],
        ["animation:open .5s both"],
        ["animation:fade .3s .1s both,rise .5s both"],
        ["animation:rise 2s infinite alternate"],
        ["display:inline;animation:fade .5s both"],
        ["", animate("{ opacity: 0 }, { opacity: 1 }", `fill: "forwards"`)],
        ["", animate("{ transform: 'translateY(20px)' }, { transform: 'none' }", `fill: "both"`)],
      ];
      for (const [style, script = ""] of pages) {
        const canvases = [
          (title: string) => `<canvas width="320" height="180" style="${COVER}"></canvas>${title}`,
          (title: string) =>
            `${title}<canvas width="300" height="120" style="background:#0cc;display:block;margin-top:-70px"></canvas>`,
        ];
        for (const [index, put] of canvases.entries()) {
          await expectWalk(
            page,
            `<!doctype html><style>${GIVEN}body{background:#eee}${keyframes}</style>
              ${put(`<h1 style="${TITLE};${style}">Title</h1>`)}${script}${PAINT.replace("fillRect(", "fillRect(200, 100, 9, 9);(()=>{})(")}`,
            [3, 20, 60],
            `${style}${script} ${index}`,
            true,
          );
        }
      }
    });

    test("never has its background over a title that people could see before", async ({ page }) => {
      test.slow();
      const title = (style = "") => `<h1 style="${TITLE};${style}">Title</h1>`;
      const cover = (style = "", tag = "") =>
        `<canvas ${tag} width="320" height="180" style="${COVER};${style}"></canvas>`;
      const said = async (content: string, frame = 1) => {
        const html = `<!doctype html><style>${GIVEN}body{background:#eee}</style>${content}`;
        const scene = await pageScene(page, html, { stage: "canvas", view });
        await scene.seek(frame);
        const shown = await shownOf(page, await scene.call<string>("picture"));
        const codes = (await scene.problems()).map(({ code }) => code);
        await scene.call("close");
        return { title: shown.title > 400, box: shown.box > 5000, codes };
      };
      const kept = { title: true, box: false, codes: ["canvas-background"] };
      const photo = (style: string) =>
        `<svg style="position:absolute;left:20px;top:20px;width:80px;height:80px;${style}"><rect width="80" height="80" fill="#f00"/></svg>`;
      /** Has the canvas go down to the first pixels of the letters, wherever those are. */
      const reach = `<script>{
        const words = document.createRange();
        words.selectNodeContents(document.querySelector("h1"));
        const { top } = words.getBoundingClientRect();
        document.querySelector("canvas").style.height = top + 10 + "px";
      }</script>`;
      const pages = {
        "right before it": title() + cover(),
        "in a flex box": `<div style="display:flex">${title()}${cover()}</div>`,
        "with a lower z-index": title("position:relative") + cover("z-index:1"),
        "both positioned": title("position:absolute") + cover(),
        "see-through": title() + cover("background:linear-gradient(#0cc9,#0cc9)"),
        "with a border": title() + cover("box-sizing:border-box;border:4px solid #0cc"),
        "a pseudo-element":
          `<style>#of::before{content:"Title";${TITLE};position:absolute}</style><p id="of"></p>` +
          cover(),
        "a part of a title": `<h1 style="${TITLE}"><span>Ti</span><span>tle</span></h1>${cover()}`,
        "a picture": photo("") + cover(),
        "a picture that goes out over the page": photo("left:-9px;top:-9px") + cover(),
        "without a box": `<div style="display:contents;position:relative;z-index:2">${title()}</div>${cover()}`,
        "a caption that shows through, in a slide before one that fades in": `<style>section{position:absolute;inset:0}</style>
          <section><h1 style="${TITLE};opacity:.8">Title</h1></section>
          <section style="opacity:1;transition:opacity .3s">${cover()}</section>`,
        "in a drawing": `<svg style="position:absolute;inset:0" width="330" height="190"><text x="20" y="56" fill="#f00" style="font:bold 40px sans-serif">Title</text></svg>${cover()}`,
        "turned, and only the end of it":
          title("padding:0;width:140px;transform:translate(-20px,90px) rotate(-90deg)") +
          cover("width:320px") +
          reach,
        "from top to bottom, and only the start of it":
          title("position:absolute;top:40px;writing-mode:vertical-rl") +
          cover("width:320px") +
          reach,
        "what comes after a word":
          `<style>h1::after{content:" Title"}</style><h1 style="${TITLE}">|</h1>` +
          cover("left:36px;width:284px"),
        "the number of something in a list":
          `<ol start="8888" style="margin:0;padding-left:140px;color:#f00;font:bold 40px/50px sans-serif"><li>|</li></ol>` +
          cover("width:138px;height:180px"),
        "what goes out of something that cuts off its sides":
          `<div style="overflow-x:clip;height:20px">${title("padding-top:40px")}</div>` +
          cover("top:30px"),
      };
      for (const [name, content] of Object.entries(pages)) {
        expect(await said(content), name).toEqual(kept);
      }
      // What is between the two does not hide the title.
      const layer = (style: string, inner = "") =>
        `<div style="position:absolute;inset:0;box-sizing:border-box;background:#fff;${style}">${inner}</div>`;
      const between = {
        "blended with it": layer("mix-blend-mode:multiply"),
        "cut off for now": layer("width:0;overflow:hidden", layer("width:320px")),
        "cut out": layer("clip-path:circle(0)"),
        "with a mask": layer("mask-image:linear-gradient(#0000,#0000)"),
        "faded by a filter": layer("filter:opacity(.2)"),
        round: layer("border-radius:50%"),
        "with a background only in the middle": layer(
          "padding:80px 150px;background-clip:content-box",
        ),
      };
      for (const [name, content] of Object.entries(between)) {
        const all = title("padding:0 8px") + content + cover();
        expect(await said(all), `something ${name}`).toEqual(kept);
      }
      const drawn = { title: false, box: true, codes: [] };
      const nothing = {
        "for screen readers":
          title("position:absolute;width:1px;height:1px;padding:0;overflow:hidden") + cover(),
        "nobody sees it": title("visibility:hidden") + cover(),
        "gone for good": `<style>h1{opacity:0}</style>${title()}${cover()}`,
        "a slide before this one": `<div style="position:absolute;inset:0">${title()}</div>
          <div style="position:absolute;inset:0;background:#fff">${cover()}</div>`,
        "a card with round corners over it": `${title("position:absolute")}
          <div style="position:absolute;inset:0;border-radius:18px;background:#fff">${cover()}</div>`,
        "a slide that comes in over it": `<div style="position:absolute;inset:0">${title()}</div>
          <div style="position:absolute;inset:0;background:#0cc;opacity:.999">${cover()}</div>`,
        "a slide that is gone": `<div style="position:absolute;inset:0;opacity:0;transition:opacity .3s">${title()}</div>
          <div style="position:absolute;inset:0;transition:opacity .3s">${cover()}</div>`,
        "a slide that code left a hair above nothing": `<div style="position:absolute;inset:0;opacity:2.2e-16">${title()}</div>
          <div style="position:absolute;inset:0;width:300px;opacity:1">${cover()}</div>`,
        "a photo around it": `<svg style="position:absolute;inset:0" width="320" height="180"><rect width="320" height="180" fill="#123"/></svg>
          <canvas width="200" height="100" style="${COVER};left:40px;top:40px"></canvas>`,
        "a box around it": `<div style="background:#123;padding:20px"><canvas width="200" height="100" style="background:#0cc"></canvas></div>`,
      };
      for (const [name, content] of Object.entries(nothing)) {
        expect(await said(content), name).toEqual(drawn);
      }
      const apart = { title: true, box: true, codes: [] };
      const beside = {
        "next to it": title("height:100px") + cover("left:180px;width:140px"),
        "right below it, with lines closer than letters":
          title("padding:0 20px;line-height:36px") + cover("top:36px"),
      };
      for (const [name, content] of Object.entries(beside)) {
        expect(await said(content), name).toEqual(apart);
      }
      // Without a box, that fades nothing.
      const card = `<div style="background:#eee">${cover()}
        <div style="display:contents;opacity:0">${title("position:relative")}</div></div>`;
      expect(await said(card), "over it").toEqual({ ...apart, codes: ["canvas-layer"] });
    });

    test("stays below a title that it goes over by an opacity or an animation", async ({
      page,
    }) => {
      test.slow();
      const own = {
        "an opacity": "opacity:.95",
        "an animation that takes its time": "animation:fade 4s",
        "one that repeats": "animation:blink .5s 8",
        "one that waits": "animation:blink .5s 3s",
        "one that stands still": "animation:blink .5s -.25s paused",
        "a transition that takes its time": "transition:opacity 4s",
      };
      for (const [name, style] of Object.entries(own)) {
        for (const isAround of [false, true]) {
          const [around, its] = isAround ? [style, ""] : ["", style];
          const scene = await pageScene(
            page,
            `<!doctype html><style>${GIVEN}body{background:#eee}.on .it{opacity:.9}
            @keyframes fade{from{opacity:0}}@keyframes blink{50%{opacity:.7}}</style>
            <h1 style="${TITLE}">Title</h1>
            <div class="${isAround ? "it" : ""}" style="margin-top:-90px;${around}"><canvas width="320"
            height="90" class="${isAround ? "" : "it"}" style="display:block;background:#0cc;${its}"></canvas></div>
            <script>aq.frame((at) => document.body.classList.toggle("on", at > 0.1))</script>`,
            { stage: "canvas", view },
          );
          for (const frame of [2, 15, 40, 75, 100]) {
            await scene.seek(frame);
            const shown = await shownOf(page, await scene.call<string>("picture"));
            expect(shown.title, `${name} on ${frame}, ${isAround}`).toBeGreaterThan(500);
          }
          expect(
            (await scene.problems()).map(({ code }) => code),
            `${name}, ${isAround}`,
          ).toEqual(["canvas-background"]);
          await scene.call("close");
        }
      }
    });

    test("goes without its background where words need the opposite of that", async ({ page }) => {
      test.slow();
      const words = `margin:0;padding:20px;font:bold 40px/50px sans-serif;color:#fff`;
      const difference = "mix-blend-mode:difference";
      const pages: readonly (readonly [string, boolean, string?])[] = [
        [`<h1 style="${words};${difference}">Title</h1>`, false],
        // Not every picture has a look at such a page for other reasons.
        [`<h1 style="${words};${difference}">Title</h1>`, false, `data-aq-layer="back"`],
        [`<h1 style="${words};mix-blend-mode:exclusion">Title</h1>`, false],
        [`<div style="${difference}"><h1 style="${words}">Title</h1></div>`, false],
        [
          `<style>p::after{content:"Title";position:absolute;left:0;top:0;${words};${difference}}</style><p></p>`,
          false,
        ],
        // It would go away and come back with these.
        [`<h1 style="${words};${difference};opacity:0">Title</h1>`, false],
        [`<h1 style="${words};mix-blend-mode:multiply">Title</h1>`, true, `data-aq-layer="back"`],
        [`<h1 style="${words};${difference};visibility:hidden">Title</h1>`, true],
        [`<h1 style="${words};${difference};position:absolute;top:120px">Title</h1>`, true],
        [`<div style="height:40px;background:#fff;${difference}"></div>`, true],
      ];
      for (const [content, isThere, tag = ""] of pages) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>${GIVEN}body{background:#111}</style>
          <canvas ${tag} width="320" height="110" style="${COVER}"></canvas>${content}`,
          { stage: "canvas", view },
        );
        for (const frame of [1, 2]) {
          await scene.seek(frame);
          const { box } = await shownOf(page, await scene.call<string>("picture"));
          expect(box > 5000, `${tag} ${content} ${frame}`).toBe(isThere);
        }
        const codes = (await scene.problems()).map(({ code }) => code);
        expect(codes, `${tag} ${content}`).toEqual(isThere ? [] : ["canvas-style"]);
        await scene.call("close");
      }
    });

    test("does not compare each word with all others to know what it covers", async ({ page }) => {
      test.slow();
      const counts: number[] = [];
      let last = 0;
      page.on("console", (message) => {
        const [, asked] = /^asked (\d+)$/.exec(message.text()) ?? [];
        if (asked) last = Number(asked);
      });
      for (const words of [200, 800]) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>${GIVEN}</style><script>
          let count = 0;
          const real = getComputedStyle;
          window.getComputedStyle = (...what) => { count += 1; return real(...what); };
          aq.frame(() => { console.log("asked " + count); count = 0; });</script>
          <div style="position:absolute;inset:0;font:4px/5px sans-serif">${"<i>word </i>".repeat(words)}</div>
          <div style="position:absolute;inset:0;background:#fff"></div>
          <canvas width="320" height="180" style="${COVER}"></canvas>`,
          { stage: "canvas", view },
        );
        for (const frame of [1, 2, 3]) await scene.seek(frame);
        expect((await shownOf(page, await scene.call<string>("picture"))).box).toBeGreaterThan(
          5000,
        );
        await scene.call("close");
        counts.push(last);
      }
      // Four times as many words are at most four times as much to do.
      expect(counts[0]).toBeGreaterThan(200);
      expect(counts[1]!).toBeLessThan(counts[0]! * 4);
    });

    test("does not come and go with a title that fades", async ({ page }) => {
      test.slow();
      const script = (rule: string) =>
        `<script>const title = document.querySelector("h1"); aq.frame((at) => { ${rule} })</script>`;
      const pages = {
        code: ["", script("title.style.opacity = Math.min(1, Math.max(0, at * 2 - 0.4))")],
        keyframes: ["animation:fade .4s .2s backwards", ""],
        "keyframes that move it": ["animation:rise .4s .2s backwards", ""],
      };
      for (const [name, [style, more]] of Object.entries(pages)) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>${GIVEN}body{background:#eee}@keyframes fade{from{opacity:0}}
          @keyframes rise{from{opacity:0;transform:translateY(9px)}}</style>
          <h1 style="${TITLE};${style}">Title</h1>
          <canvas width="320" height="180" style="${COVER}"></canvas>${more}`,
          { stage: "canvas", view },
        );
        const boxes: boolean[] = [];
        for (const frame of [0, 6, 13, 20, 30, 50, 6]) {
          await scene.seek(frame);
          boxes.push((await shownOf(page, await scene.call<string>("picture"))).box > 5000);
        }
        expect(boxes, name).toEqual(boxes.map(() => false));
        await scene.call("close");
      }
    });

    test("keeps its background while it comes in over a caption", async ({ page }) => {
      test.slow();
      const rise = "animation:rise .5s .1s both";
      const pages = {
        "on its own": [rise, "", ""],
        "with what is around it": ["", rise, ""],
        "or the caption comes in from below it": ["", "", rise],
        "or that waits for its turn, and nobody sees it yet": [
          "",
          "",
          "animation:come .3s .4s both",
        ],
      };
      for (const [name, [style, around, title]] of Object.entries(pages)) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>${GIVEN}body{background:#eee}
          @keyframes rise{from{transform:translateY(${title ? -60 : 60}px)}}
          @keyframes come{from{opacity:0;transform:translateY(-60px)}}</style>
          <h1 style="${TITLE};position:absolute;top:90px;${title}">Title</h1>
          <div style="position:relative;${around}">
          <canvas width="320" height="100" style="display:block;background:#0cc;${style}"></canvas></div>`,
          { stage: "canvas", view },
        );
        const boxes: boolean[] = [];
        for (const frame of [6, 12, 18, 24, 30, 45, 12]) {
          await scene.seek(frame);
          boxes.push((await shownOf(page, await scene.call<string>("picture"))).box > 5000);
        }
        expect(boxes, name).toEqual(boxes.map(() => true));
        expect(
          (await scene.problems()).map(({ code }) => code),
          name,
        ).toEqual([]);
        await scene.call("close");
      }
    });

    test("does not hide a title that it stops at, waits at or comes back to", async ({ page }) => {
      test.slow();
      const canvas = (style: string, more = "") =>
        `<canvas width="320" height="90" style="display:block;background:#0cc;${style}"></canvas>${more}`;
      const byCode = (options: string, rule: string) =>
        `<script>const one = document.querySelector("canvas").animate([{ transform: "translateY(-90px)" },
          { transform: "none" }], { duration: 500, fill: "both" ${options} }); ${rule}</script>`;
      const pages = {
        "stops at it": canvas("animation:up .5s .1s forwards"),
        "comes back": canvas("animation:up .5s infinite alternate"),
        "comes back a few times": canvas("animation:up .5s 6 alternate"),
        "takes its time": canvas("animation:down 6s both"),
        "waits at it": canvas("animation:down .5s 3s both"),
        "stands still": canvas("animation:down .5s -.1s both paused"),
        "stays at it": canvas("transform:translateY(-90px);opacity:.9"),
        "code moves it by hand": canvas("", byCode("", "one.pause(); one.currentTime = 100;")),
        "code turns it around": canvas("", byCode("", "one.reverse();")),
      };
      for (const [name, content] of Object.entries(pages)) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>${GIVEN}body{background:#eee}
          @keyframes up{to{transform:translateY(-90px)}}@keyframes down{from{transform:translateY(-90px)}}
          </style><h1 style="${TITLE}">Title</h1>${content}`,
          { stage: "canvas", view },
        );
        for (const frame of [0, 15, 24, 40, 60, 75, 90]) {
          await scene.seek(frame);
          const shown = await shownOf(page, await scene.call<string>("picture"));
          expect(shown.title, `${name} on ${frame}`).toBeGreaterThan(500);
        }
        expect(
          (await scene.problems()).map(({ code }) => code),
          name,
        ).toEqual(["canvas-background"]);
        await scene.call("close");
      }
    });

    test("does not go by what something without a box says", async ({ page }) => {
      const pages = [
        `<div style="display:contents;position:relative"><canvas width="300" height="110" style="background:#ddd"></canvas></div>
          <div style="margin-top:-25px"></div><svg width="66" height="39"><rect width="40" height="20" fill="#234"/></svg>`,
        `<div style="position:relative;width:90px;height:20px;background:#000"></div>
          <div style="display:contents;position:relative;z-index:3;opacity:.5;transform:scale(1)">
          <canvas width="300" height="110" style="background:#0cc;margin-top:-20px"></canvas></div>`,
      ];
      for (const content of pages) {
        await expectAsInBrowser(page, "body{background:#eee}", content, {
          near: true,
          name: content,
          says: [],
        });
      }
    });

    test("finds the styles that matter wherever a page has them", async ({ page }) => {
      test.slow();
      const run = (code: string) => `<script>${code}</script>`;
      const up = "will-change:transform";
      /** Each has a title over the canvas, which would be below it without this style. */
      const titles = {
        "a rule in layers and conditions": `<style>@layer a{@media all{@supports (top:0){h1{${up}}}}}</style>`,
        "a rule in a rule": `<style>.on{color:#000;& h1{${up}}}</style>`,
        "declarations after a rule in a rule": `<style>h1{&:hover{top:0}${up}}</style>`,
        "a scope": `<style>@scope (.on){:scope h1{${up}}}</style>`,
        "a sheet from code": run(
          `const sheet = new CSSStyleSheet(); sheet.replaceSync("h1{${up}}"); document.adoptedStyleSheets = [sheet];`,
        ),
        "a rule from code, later on": `<style id="own"></style>${run(`let done; aq.frame(() => { done ??= document.querySelector("#own").sheet.insertRule("h1{${up}}"); })`)}`,
        "a rule that code changes": `<style id="own">h1{top:0}</style>${run(`aq.frame(() => document.querySelector("#own").sheet.cssRules[0].style.setProperty("will-change", "transform"));`)}`,
        "a sheet in a sheet": `<style>@import "more.css";</style>`,
        "its own style": run(
          `aq.frame(() => { document.querySelector("h1").style.willChange = "transform"; });`,
        ),
        "more rules than anybody wants to look at": `<style>${"i{top:0}".repeat(300)}h1{${up}}</style>`,
      };
      for (const [name, more] of Object.entries(titles)) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>${GIVEN}body{background:#eee}</style><div class="on">
          <canvas width="320" height="180" style="${COVER}"></canvas><h1 style="${TITLE}">Title</h1></div>${more}`,
          { stage: "canvas", view, files: { "scenes/test/more.css": `h1{${up}}` } },
        );
        for (const frame of [0, 1, 2]) await scene.seek(frame);
        const { title, box } = await shownOf(page, await scene.call<string>("picture"));
        expect({ title: title > 400, box: box > 10_000 }, name).toEqual({ title: true, box: true });
        await scene.call("close");
      }
      const label = `content:"";position:absolute;left:85px;top:44px;width:30px;height:9px;background:#408`;
      const labels = {
        "a rule in a rule": `.of{&::after{${label}}}`,
        "a rule for everything": `*,*::after{box-sizing:border-box}div::after{${label}}`,
        "a rule for no element": `.no::after,.of:not(.no)::after{${label}}`,
        "a rule in a pseudo-element": `.of::after{@media all{${label}}}`,
      };
      for (const [name, rules] of Object.entries(labels)) {
        await expectAsInBrowser(
          page,
          `body{background:#eee}${rules}`,
          `<div class="of" style="position:relative;background:#fc0">${inPlace("")}</div>${PAINT}`,
          { near: true, name, says: ["canvas-layer"] },
        );
      }
    });

    test("has nothing of its background where a style of the page takes that away", async ({
      page,
    }) => {
      test.slow();
      const canvas = (style = "") =>
        `<canvas width="200" height="100" style="position:absolute;left:40px;top:30px;background:#222;${style}"></canvas>`;
      const pages = {
        "a wipe": canvas("clip-path:inset(0 60% 0 0)"),
        "a wipe of what it is in": `<div style="position:absolute;inset:0;clip-path:inset(0 60% 0 0)">${canvas()}</div>`,
        "a circle": canvas("clip-path:circle(30px)"),
        "a mask": canvas("mask-image:linear-gradient(90deg,#000 50%,transparent 50%)"),
        "a blur": canvas("filter:blur(8px)"),
        "an animation": `<style>@keyframes open{from{clip-path:inset(0 100% 0 0)}}</style>${canvas("animation:open 4s linear both")}`,
      };
      // Whether it is painted first, before something next to it, or below something.
      const label = (at: string) =>
        `<b style="position:absolute;width:9px;height:9px;background:#0cc;${at}"></b>`;
      const [aside, across] = [label("left:4px;top:4px"), label("left:50px;top:40px")];
      for (const [name, body] of Object.entries(pages)) {
        for (const all of [body, body + aside, aside + body, aside + body + across]) {
          await expectAsInBrowser(page, "body{background:#eee}", all, {
            near: true,
            name: `${name}: ${all.length}`,
            says: all.endsWith(across) ? ["canvas-style", "canvas-layer"] : ["canvas-style"],
          });
        }
      }
    });

    test("fades out for as long as it is hidden with a transition", async ({ page }) => {
      test.slow();
      const rules = [
        "canvas{transition:opacity .4s linear,visibility .4s}.off canvas{opacity:0;visibility:hidden}",
        "canvas{transition:all .4s linear}.off canvas{opacity:0;visibility:hidden}",
        "canvas{transition:visibility 0s linear .2s}.off canvas{visibility:hidden}",
        "canvas{background:#0cc;transition:all .4s linear}.off canvas{opacity:0;visibility:hidden}",
      ];
      for (const rule of rules) {
        const html = `<!doctype html><style>${GIVEN}body{background:#eee}${rule}</style>${BELOW}${alone("")}
          <script>aq.frame((at) => document.body.classList.toggle("off", at >= 0.2))</script>`;
        await expectWalk(page, html, [0, 11, 12, 16, 20, 30, 40], rule);
      }
    });

    test("keeps its box while the space for it changes by parts of a pixel", async ({ page }) => {
      test.slow();
      const html = `<!doctype html><style>body{margin:0;background:#eee}</style>
        <div id="row" style="display:flex;position:relative;background:#fc0">
          <canvas width="600" height="300" style="background:#0cc;width:100%"></canvas>
          <p style="margin:0;flex:none;width:60px;background:#a0a"></p>
          <b style="position:absolute;left:12px;top:12px;width:40px;height:14px;background:#000"></b>
        </div>
        <script>aq.frame((at) => (document.querySelector("#row").style.width = 150 + at * 200 + "px"))</script>`;
      await expectWalk(
        page,
        html,
        Array.from({ length: 24 }, (_, at) => at * 2 + 1),
        "row",
        true,
      );
    });

    test("does not ask the browser for the animations of each word", async ({ page }) => {
      let asked = "";
      page.on("console", (message) => (asked = message.text()));
      const words = `<div style="font:4px/5px sans-serif">${`<i style="display:inline-block;animation:come .3s .1s both">word</i> `.repeat(60)}</div>`;
      const slide = (style: string, inner: string) =>
        `<div style="position:absolute;inset:0;${style}">${inner}</div>`;
      const canvas = (style: string) =>
        `<canvas width="320" height="180" style="display:block;background:#0cc;${style}"></canvas>`;
      // Each time, it goes through those of the whole page.
      const pages = {
        "that go out as a canvas comes in":
          slide("animation:go .5s both", words) + slide("animation:come .5s both", canvas("")),
        "that a canvas goes over": words + canvas("animation:rise .5s both"),
      };
      for (const [name, content] of Object.entries(pages)) {
        const scene = await pageScene(
          page,
          `<!doctype html><style>${GIVEN}@keyframes come{from{opacity:0}}@keyframes go{to{opacity:0}}
          @keyframes rise{from{transform:translateY(-120px)}}</style><script>
          let count = 0;
          const { getAnimations } = Element.prototype;
          Element.prototype.getAnimations = function () { count += 1; return getAnimations.call(this); };
          aq.frame(() => console.log("asked " + count));</script>${content}`,
          { stage: "canvas", view },
        );
        for (const frame of [6, 12, 13]) await scene.seek(frame);
        expect(asked, name).toBe("asked 0");
        await scene.call("close");
      }
    });

    test("has all of its shadow however it comes and changes, where it fades with others", async ({
      page,
    }) => {
      test.slow();
      const look = "background:#0cc;box-shadow:8px 10px 0 4px #408;outline:3px solid #080";
      const canvas = `<canvas width="120" height="80" style="${AT};${look}"></canvas>`;
      const its = `document.querySelector("canvas").style`;
      const codes = {
        comes: `aq.frame((at) => { if (at < 0.1 || document.querySelector("canvas")) return;
          document.querySelector("#on").insertAdjacentHTML("afterbegin", \`${canvas}\`) })`,
        "is shown": `aq.frame((at) => (${its}.display = at < 0.1 ? "none" : ""))`,
        "has a larger shadow": `aq.frame((at) => (${its}.boxShadow = 8 + at * 60 + "px 10px 0 4px #408"))`,
        "gets larger": `aq.frame((at) => (${its}.width = 60 + at * 90 + "px"))`,
        "has a wider border": `aq.frame((at) => (${its}.border = Math.round(at * 30) + "px solid #c06"))`,
      };
      for (const around of ["opacity:.6", "filter:brightness(.8)"]) {
        for (const [name, code] of Object.entries(codes)) {
          await expectWalk(
            page,
            `<!doctype html><style>${GIVEN}body{background:#eee}</style>
              ${BELOW}<div id="on" style="${around}">${name === "comes" ? "" : canvas}${over()}</div>
              <script>${code}</script>`,
            [1, 12, 13, 40],
            `${around} ${name}`,
            true,
          );
        }
      }
    });

    test("changes with the frames, and leaves nothing behind", async ({ page }) => {
      const html = (at: string) => `<!doctype html><style>body{background:#fff}
        @keyframes grow{from{border-width:0;padding:0;border-radius:0}
          to{border-width:40px;padding:20px;border-radius:60px}}
        canvas{${AT};width:400px;height:300px;border:0 solid #408;${at}}</style>
        <canvas width="8" height="8"></canvas>${PAINT}`;
      const scene = await pageScene(page, html("animation:grow 1s linear both"));
      const still = await pageScene(
        page,
        html("border-width:20px;padding:10px;border-radius:30px"),
      );
      const plain = await pageScene(page, html(""));
      const pictures: string[] = [];
      for (const frame of [30, 0, 30]) {
        await scene.seek(frame);
        pictures.push(await scene.call<string>("picture"));
      }
      await still.seek(30);
      expect(pictures[0]).toBe(pictures[2]);
      expect(pictures[0]).not.toBe(pictures[1]);
      expect(pictures[0]).toBe(await still.call<string>("picture"));
      await plain.seek(30);
      expect(pictures[1]).toBe(await plain.call<string>("picture"));
    });

    test("fades with its background the same way every time", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><style>body{background:#eee}
        @keyframes fade{from{width:100px}50%{opacity:.4}to{width:300px;height:180px}}
        canvas{${ALL};border-radius:20px;animation:fade 1s linear both}</style>${alone("")}`,
      );
      const pictures: string[] = [];
      for (const frame of [30, 50, 30]) {
        await scene.seek(frame);
        pictures.push(await scene.call<string>("picture"));
      }
      expect(pictures[2]).toBe(pictures[0]);
      expect(pictures[1]).not.toBe(pictures[0]);
    });

    test("comes and goes with the frames", async ({ page }) => {
      test.slow();
      const pages = {
        "keyframes of its own": alone("animation:come 1s linear both"),
        "keyframes around it": alone("", "animation:come 1s linear both"),
        code: `${alone(ALL)}<script>aq.frame((seconds) => {
          document.querySelector("canvas").style.visibility = seconds < 0.5 ? "hidden" : "";
        })</script>`,
        "a class": `${alone("")}<style>.off canvas{visibility:hidden}</style><script>
          aq.frame((seconds) => document.body.classList.toggle("off", seconds < 0.5))</script>`,
        // The time one takes is in it before it changes, or comes along with the change.
        "a transition": `<style>canvas{transition:all .1s}.off{visibility:hidden}</style>${alone(SEEN)}<script>
          aq.frame((seconds) => document.querySelector("canvas").classList.toggle("off", seconds >= 0.45))</script>`,
        "a transition that comes with it": `<style>.off{visibility:hidden;transition:visibility 0s .1s}</style>${alone(SEEN)}<script>
          aq.frame((seconds) => document.querySelector("canvas").classList.toggle("off", seconds >= 0.45))</script>`,
      };
      const keyframes = `@keyframes come{0%,49%{visibility:hidden}50%,100%{visibility:visible}}`;
      for (const [name, content] of Object.entries(pages)) {
        for (const frames of [[28], [20, 28, 35]]) {
          const style = `body{background:#eee}${keyframes}`;
          await expectAsInBrowser(page, style, content, { name: `${name}, ${frames}`, frames });
        }
        // A transition goes by what was there before, and on a way back that is something else.
        if (name.startsWith("a transition")) continue;
        // Also back and forth in one scene.
        const scene = await pageScene(
          page,
          `<!doctype html><style>body{background:#eee}${keyframes}</style>${content}`,
        );
        const pictures: string[] = [];
        for (const frame of [10, 50, 10, 50]) {
          await scene.seek(frame);
          pictures.push(await scene.call<string>("picture"));
        }
        expect(pictures[0], name).toBe(pictures[2]);
        expect(pictures[1], name).toBe(pictures[3]);
        expect(pictures[0], name).not.toBe(pictures[1]);
        await scene.call("close");
      }
    });

    test("has the `visibility` that the scene gave it for its code", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><canvas></canvas><canvas style="visibility:hidden"></canvas><script>
          window.read = [];
          aq.frame(() => window.read.push([...document.querySelectorAll("canvas")]
            .map((one) => getComputedStyle(one).visibility).join()));</script>`,
      );
      for (const frame of [1, 2, 3]) await scene.seek(frame);
      const read = await scene.read(() => (window as unknown as { read: string[] }).read);
      expect(read.length).toBeGreaterThan(2);
      expect(new Set(read)).toEqual(new Set(["visible,hidden"]));
    });

    test.describe("goes by nothing that code of the scene can name or reach", () => {
      const DRAW = `const painter = document.querySelector("canvas").getContext("2d");
        aq.frame((seconds) => {
          painter.fillStyle = "#e22";
          painter.fillRect(0, 0, 120, 80);
          painter.clearRect(seconds * 60, 10, 20, 20);
        });`;
      const pictures = async (page: Page, code: string, head = "") => {
        const scene = await pageScene(
          page,
          `<!doctype html><head><script>${head}</script></head><body style="background:#eee">
          <canvas width="120" height="80" style="${AT};${SEEN}"></canvas>
          <script>${code}</script><script>${DRAW}</script>`,
        );
        const found: string[] = [];
        for (const frame of [1, 2, 3, 4, 5, 30]) {
          await scene.seek(frame);
          // What an image starts may take until after the picture.
          await page.waitForTimeout(50);
          found.push(await scene.call<string>("picture"));
        }
        const ran = await scene.read(() => (window as unknown as { ran?: number }).ran ?? 0);
        await scene.call("close");
        return { found, ran };
      };
      const names = {
        "a class": `class Animation { constructor(canvas) { this.context = canvas.getContext("2d"); } }`,
        "a constant": `const Animation = { speed: 1 };`,
        "a function": `function Animation(options) { this.speed = options.speed; }`,
        "another class": `class KeyframeEffect { constructor(from) { this.from = from.x; } }`,
      };
      for (const [name, code] of Object.entries(names)) {
        test(`has ${name} with that name`, async ({ page }) => {
          const { found: wanted } = await pictures(page, "");
          expect((await pictures(page, code)).found).toEqual(wanted);
          expect((await pictures(page, "", code)).found, "in the head").toEqual(wanted);
        });
      }
      // This runs whenever the image is there, also between reading the page and drawing it.
      const onload = (what: string) => `window.ran = 0;
        aq.frame(() => {
          for (let at = 0; at < 5; at += 1) {
            const image = new Image();
            image.onload = async () => { ${what}; window.ran += 1; };
            image.src = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='" + (at + 1) + "' height='1'/>";
          }
        });`;
      const all = "for (const one of document.getAnimations())";
      const reaches = {
        cancel: onload(`${all} one.cancel()`),
        commitStyles: onload(`${all} one.commitStyles()`),
        "its own": onload(
          `for (const one of document.querySelector("canvas").getAnimations()) one.cancel()`,
        ),
        finished: onload(
          `await Promise.all(document.body.getAnimations({ subtree: true }).map((one) => one.finished))`,
        ),
      };
      for (const [name, code] of Object.entries(reaches)) {
        test(`calls for ${name} while a picture is made`, async ({ page }) => {
          const { found: wanted } = await pictures(page, "");
          const { found, ran } = await pictures(page, code);
          expect(ran).toBe(30);
          expect(found).toEqual(wanted);
        });
      }
    });

    test("still tells code of the scene about its own animations", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><canvas></canvas><script>
          const canvas = document.querySelector("canvas");
          const own = canvas.animate({ opacity: [0, 1] }, 9000);
          window.finds = () => [document, document.body, canvas].map((one) => {
            const found = one.getAnimations({ subtree: true });
            return found.length === 1 && found[0] === own;
          });</script>`,
      );
      await scene.seek(3);
      const finds = () => (window as unknown as { finds: () => boolean[] }).finds();
      expect(await scene.read(finds)).toEqual([true, true, true]);
    });

    test("is all there for code that waits until it is on the screen", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html>${alone(ALL)}<script>
          window.seen = [];
          new IntersectionObserver((all) => window.seen.push(all[0].intersectionRatio))
            .observe(document.querySelector("canvas"));</script>`,
      );
      await scene.seek(1);
      const seen = () => (window as unknown as { seen: number[] }).seen;
      await expect.poll(() => scene.read(seen)).toEqual([1]);
    });

    test("says nothing about one that is hidden", async ({ page }) => {
      const said = async (style: string) => {
        const scene = await pageScene(
          page,
          `<!doctype html><div style="position:absolute;inset:0;background:#0f0"></div>
          <canvas width="300" height="200" style="${AT};filter:blur(2px);${style}"></canvas>
          <canvas data-aq-layer="back" width="300" height="200" style="${AT};${style}"></canvas>
          <div style="${AT};width:9px;height:9px;background:#00f"></div>${PAINT}`,
        );
        await scene.seek(1);
        return (await scene.problems()).map(({ code }) => code).toSorted();
      };
      expect(await said("")).toEqual(["canvas-hidden", "canvas-layer", "canvas-style"]);
      expect(await said("visibility:hidden")).toEqual([]);
    });

    test("says when something of its drawing belongs over it", async ({ page }) => {
      const said = async (content: string) => {
        const scene = await pageScene(page, `<!doctype html>${drawing("", content)}`);
        await scene.seek(1);
        return (await scene.problems()).map(({ code }) => code);
      };
      const PATH = `<path d="M0 0h90v60h-90z"/>`;
      expect(await said(`${PATH}${inDrawing()}${PATH}`)).toEqual(["canvas-layer"]);
      expect(await said(`${PATH}${inDrawing()}<path d="M200 0h9v9h-9z"/>`)).toEqual([]);
      const all = (what: string) => `<rect width="100%" height="100%" ${what}/>`;
      const marked = inDrawing().replace("<canvas", '<canvas data-aq-layer="back"');
      expect(await said(all("") + marked)).toEqual(["canvas-hidden"]);
      expect(await said(all('fill-opacity=".5"') + marked)).toEqual([]);
      const turned = 'width="140" height="100" transform="rotate(9)"';
      expect(await said(inDrawing("", turned))).toEqual(["canvas-style"]);
      const turning = `<animateTransform attributeName="transform" type="rotate" from="0" to="90" dur="1s"/>`;
      expect(await said(`<g>${turning}${inDrawing()}</g>`)).toEqual(["canvas-style"]);
    });

    test("is not said to cover what is only over a part that is cut off", async ({ page }) => {
      const said = async (overflow: string) => {
        const scene = await pageScene(
          page,
          `<!doctype html><div style="${AT};width:200px;height:120px;overflow:${overflow};background:#ccc">
          <canvas width="600" height="120"></canvas></div>
          <div style="position:absolute;left:400px;top:40px;width:50px;height:50px;background:#00f"></div>${PAINT}`,
        );
        await scene.seek(1);
        return (await scene.problems()).map(({ code }) => code);
      };
      expect(await said("visible")).toEqual(["canvas-layer"]);
      expect(await said("hidden")).toEqual([]);
    });

    test("says what it cannot have", async ({ page }) => {
      const said = async (content: string) => {
        const scene = await pageScene(page, `<!doctype html>${content}`);
        await scene.seek(1);
        return (await scene.problems()).map(({ code }) => code);
      };
      expect(await said(alone("scale:-1 1"))).toEqual(["canvas-style"]);
      expect(await said(alone("transform:scaleY(-1)"))).toEqual(["canvas-style"]);
      expect(await said(alone("rotate:20deg;border-radius:20px"))).toEqual(["canvas-style"]);
      expect(await said(alone("border-radius:20px;corner-shape:bevel"))).toEqual(["canvas-style"]);
      expect(await said(alone("border-radius:round(5%,3px)"))).toEqual(["canvas-style"]);
      expect(await said(alone("scale:1 1e-7;border-radius:20px"))).toEqual([]);
      expect(await said(framed("overflow:clip;overflow-clip-margin:9px"))).toEqual([
        "canvas-style",
      ]);
      expect(await said(alone("scale:2;border-radius:20px"))).toEqual([]);
    });
  });

  test("code can get at what the body is in, which `rtc-srcdoc-stage` counts on", async ({
    page,
  }) => {
    const head = WEBRTC.find(({ name }) => name === "rtc-srcdoc-stage")?.head;
    const scene = await pageScene(page, `<!doctype html>${head}<body></body>`);
    await scene.seek(1);
    const found = () =>
      (window as unknown as { made: Element[] }).made.some(
        (element) => element.getRootNode() instanceof ShadowRoot,
      );
    expect(await scene.read(found)).toBe(true);
  });

  test.describe("a canvas in a scene", () => {
    const FULL = `position:absolute;left:0;top:0;width:100%;height:100%`;

    const middleOf = async (scene: Awaited<ReturnType<typeof pageScene>>) => {
      await scene.seek(1);
      return (await scene.info()).pictures.at(-1)?.middle;
    };

    test("is the one its code finds, and sizing it changes nothing about the picture", async ({
      page,
    }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><style>body { background: #00f }</style>
        <canvas style="${FULL}"></canvas><script>
          const mine = document.querySelector("canvas");
          mine.width = 64;
          mine.height = 32;
          const painter = mine.getContext("2d");
          painter.fillStyle = "#f00";
          painter.fillRect(0, 0, 64, 32);
        </script>`,
      );
      expect(await middleOf(scene)).toEqual([255, 0, 0, 255]);
      const { pictures, failures } = await scene.info();
      expect(pictures.at(-1)).toMatchObject({ width: 1280, height: 720 });
      expect(failures).toEqual([]);
    });

    test("shows a 2D canvas where it is", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><style>body { background: #00f }</style>
        <canvas id="c" width="64" height="64" style="${FULL}"></canvas><script>
          const painter = document.getElementById("c").getContext("2d");
          painter.fillStyle = "#f00";
          painter.fillRect(0, 0, 64, 64);
        </script>`,
      );
      expect(await middleOf(scene)).toEqual([255, 0, 0, 255]);
      // It covers nothing, so there is nothing to say.
      expect(await scene.problems()).toEqual([]);
    });

    const PAINTED = `<script>
      for (const nested of document.querySelectorAll("canvas")) {
        const painter = nested.getContext("2d");
        painter.fillStyle = nested.dataset.color ?? "#f00";
        painter.fillRect(0, 0, nested.width, nested.height);
      }
    </script>`;
    const BOX = `position:absolute;left:25%;top:25%;width:50%;height:50%;background:#0f0`;

    test("draws one that everything else is over below the page, over its background", async ({
      page,
    }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><style>body { background: linear-gradient(#00f, #00f) }</style>
        <canvas width="64" height="64" style="position:absolute;left:0;top:0;width:100%;height:50%"></canvas>
        <div style="${BOX}"></div>${PAINTED}`,
      );
      expect(await middleOf(scene)).toEqual([0, 255, 0, 255]);
      const corners = (await scene.info()).pictures.at(-1)?.corners;
      expect(corners).toEqual([
        [255, 0, 0, 255],
        [0, 0, 255, 255],
      ]);
      expect(await scene.problems()).toEqual([]);
      // Its code still finds the background it gave the page.
      expect(await scene.read(() => getComputedStyle(document.body).backgroundImage)).toContain(
        "rgb(0, 0, 255)",
      );
    });

    test("draws one below the page that says so, and leaves the others on top", async ({
      page,
    }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><div style="${BOX}"></div>
        <canvas data-aq-layer="back" width="64" height="64" style="${FULL}"></canvas>${PAINTED}`,
      );
      expect(await middleOf(scene)).toEqual([0, 255, 0, 255]);
      expect((await scene.info()).pictures.at(-1)).toMatchObject({
        corners: [
          [255, 0, 0, 255],
          [255, 0, 0, 255],
        ],
      });
      expect(await scene.problems()).toEqual([]);
    });

    test("says when a background hides one that goes below the page", async ({ page }) => {
      const over = (background: string) => `<!doctype html>
        <div style="${FULL};background:${background}">
        <canvas id="dots" data-aq-layer="back" width="64" height="64" style="${FULL}"></canvas>
        <b>over it</b></div>${PAINTED}`;
      const hidden = await pageScene(page, over("linear-gradient(#00f, #00f)"));
      expect(await middleOf(hidden)).toEqual([0, 0, 255, 255]);
      expect(await hidden.problems()).toMatchObject([{ code: "canvas-hidden", target: "#dots" }]);
      // One that lets it through does not, and one over a part of it is in the test before this.
      const shown = await pageScene(page, over("rgba(0, 0, 255, 0.5)"));
      await middleOf(shown);
      expect(await shown.problems()).toEqual([]);
    });

    test("says which one covers HTML that belongs over it", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><div style="${FULL};background:#00f"></div>
        <canvas id="dots" width="64" height="64" style="${FULL}"></canvas>
        <div style="${BOX}"></div>${PAINTED}`,
      );
      expect(await middleOf(scene)).toEqual([255, 0, 0, 255]);
      expect(await scene.problems()).toMatchObject([{ code: "canvas-layer", target: "#dots" }]);
    });

    test("says when CSS does something to one that a picture has nothing of", async ({ page }) => {
      const said = async (style: string) => {
        const scene = await pageScene(
          page,
          `<!doctype html><div style="position:absolute;inset:0;${style}">
          <canvas width="64" height="64" style="${FULL}"></canvas></div>${PAINTED}`,
        );
        await middleOf(scene);
        const problems = (await scene.problems()).map(({ code }) => code);
        await scene.call("close");
        return problems;
      };
      expect(await said("filter:blur(2px)")).toEqual(["canvas-style"]);
      expect(await said("clip-path:inset(0 50% 0 0)")).toEqual(["canvas-style"]);
      // A wipe that is over takes nothing away any more.
      expect(await said("clip-path:inset(-50% -20%)")).toEqual([]);
    });

    test("moves the background along while one is below the page", async ({ page }) => {
      const scene = await pageScene(
        page,
        `${FADE}<canvas width="8" height="8" style="position:absolute;left:0;top:0"></canvas>
        <p>over it</p>${PAINTED}`,
      );
      await scene.seek(30);
      const [red = 0] = (await scene.info()).pictures.at(-1)?.middle ?? [];
      expect(red).toBeGreaterThan(120);
      expect(red).toBeLessThan(136);
    });

    test("shows a WebGL canvas, also long after it drew", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><canvas id="c" width="64" height="64" style="${FULL}"></canvas><script>
          const gl = document.getElementById("c").getContext("webgl");
          gl.clearColor(0, 1, 0, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
        </script>`,
      );
      expect(await middleOf(scene)).toEqual([0, 255, 0, 255]);
      await page.waitForTimeout(300);
      expect(await middleOf(scene)).toEqual([0, 255, 0, 255]);
    });

    test("keeps what WebGL drew, whatever the code asked for", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><script>
          const attributes = (type) =>
            document.createElement("canvas").getContext(type, { alpha: false }).getContextAttributes();
          window.attributes = [attributes("webgl"), attributes("webgl2")];
        </script>`,
      );
      const attributes = await scene.read(
        () => (window as unknown as { attributes: WebGLContextAttributes[] }).attributes,
      );
      // A picture comes later than the drawing, and by then the browser may have wiped that.
      expect(attributes.map(({ preserveDrawingBuffer }) => preserveDrawingBuffer)).toEqual([
        true,
        true,
      ]);
      expect(attributes.map(({ alpha }) => alpha)).toEqual([false, false]);
    });

    test("does not show twice, so that what is see-through stays that", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><style>body { background: #000 }</style>
        <canvas id="c" width="64" height="64" style="${FULL}"></canvas><script>
          const painter = document.getElementById("c").getContext("2d");
          painter.fillStyle = "rgba(255, 255, 255, 0.5)";
          painter.fillRect(0, 0, 64, 64);
        </script>`,
      );
      const [red = 0] = (await middleOf(scene)) ?? [];
      expect(red).toBeGreaterThan(120);
      expect(red).toBeLessThan(136);
    });

    test("follows the clock like everything else", async ({ page }) => {
      const scene = await pageScene(
        page,
        `<!doctype html><canvas id="c" width="64" height="64" style="${FULL}"></canvas><script>
          const painter = document.getElementById("c").getContext("2d");
          aq.frame((seconds) => {
            const level = Math.round(seconds * 255);
            painter.fillStyle = "rgb(" + level + ", 0, 0)";
            painter.fillRect(0, 0, 64, 64);
          });
        </script>`,
      );
      await scene.seek(30);
      const [red = 0] = (await scene.info()).pictures.at(-1)?.middle ?? [];
      expect(red).toBeGreaterThan(120);
      expect(red).toBeLessThan(136);
    });
  });

  test("a picture of the wrong size takes the scene away", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        window.attack = async () => {
          const image = await createImageBitmap(new ImageData(100, 100));
          parent.postMessage({ type: "frame", frame: 1, image }, "*", [image]);
        };
      </script>`,
    );
    await scene.seek(1);
    void scene.read(() => (window as unknown as { attack: () => Promise<void> }).attack());
    await expectGone(scene, "oversized");
  });

  test("a picture somewhere else in a message takes the scene away", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        window.attack = async () => {
          const image = await createImageBitmap(new ImageData(1000, 1000));
          parent.postMessage({ type: "pong", nonce: 1, image }, "*", [image]);
        };
      </script>`,
    );
    await scene.seek(1);
    void scene.read(() => (window as unknown as { attack: () => Promise<void> }).attack());
    await expectGone(scene, "oversized");
  });

  test("more pictures than a screen can show take the scene away", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        window.attack = async () => {
          const image = await createImageBitmap(new ImageData(1280, 720));
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = async () => {
            for (let round = 0; round < 50; round += 1) {
              const copy = await createImageBitmap(image);
              parent.postMessage({ type: "frame", frame: 1, image: copy }, "*", [copy]);
            }
            port2.postMessage(0);
          };
          port2.postMessage(0);
        };
      </script>`,
      { closePictures: true, messageRules: { burstPictures: 20, picturesPerSecond: 1 } },
    );
    await scene.seek(1);
    void scene.read(() => (window as unknown as { attack: () => Promise<void> }).attack());
    await expectGone(scene, "flood", 20000);
  });
});
