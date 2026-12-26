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

    /** What every page gets from the stage, for one that is without it. */
    const GIVEN = `html{height:100%;overflow:hidden}
      body{position:relative;width:100%;height:100%;margin:0;overflow:hidden}`;

    /** A picture has to look like what the browser shows of the same page by itself. */
    const expectAsInBrowser = async (page: Page, style: string, content: string) => {
      const html = `<!doctype html><style>${GIVEN}${style}</style>${content}`;
      const view = { width: 320, height: 180 };
      const show = async (stage: "canvas" | "plain") => {
        const scene = await pageScene(page, html, { stage, view });
        await scene.seek(1);
        return scene;
      };
      const scene = await show("canvas");
      const picture = await scene.call<string>("picture");
      expect(await scene.problems()).toEqual([]);
      await scene.call("close");
      const plain = await show("plain");
      const compare = async () => {
        const shown = await page.screenshot({ clip: { x: 0, y: 0, ...view } });
        return page.evaluate(
          async (pictures) => {
            const [one = [], other = []] = await Promise.all(
              pictures.map(async (data) => {
                const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
                const image = await createImageBitmap(new Blob([bytes]));
                const painter = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
                // Where a page has nothing, the browser shows the white of what is around it.
                painter.fillStyle = "#fff";
                painter.fillRect(0, 0, image.width, image.height);
                painter.drawImage(image, 0, 0);
                return [...painter.getImageData(0, 0, image.width, image.height).data];
              }),
            );
            return one.reduce((most, part, at) => Math.max(most, Math.abs(part - other[at]!)), 0);
          },
          [picture, shown.toString("base64")],
        );
      };
      // The page may take a moment to be on the screen.
      await expect.poll(compare, { message: style }).toBeLessThanOrEqual(3);
      await plain.call("close");
    };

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
