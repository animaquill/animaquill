import { test } from "@playwright/test";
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
      const scene = await pageScene(
        page,
        `<!doctype html><div style="position:absolute;inset:0;filter:blur(2px)">
        <canvas width="64" height="64" style="${FULL}"></canvas></div>${PAINTED}`,
      );
      await middleOf(scene);
      expect(await scene.problems()).toMatchObject([{ code: "canvas-style" }]);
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
