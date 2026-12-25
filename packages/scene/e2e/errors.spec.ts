import { test, type Page } from "@playwright/test";
import { SCENES } from "./hosts.ts";
import { expect, expectGone, openLab, openScene, pageScene, type TestScene } from "./support.ts";

test.beforeEach(({ page }) => openLab(page));

const errors = async (scene: TestScene) =>
  (await scene.problems())
    .filter(({ kind }) => kind === "error" || kind === "rejection")
    .map(({ kind, message, file, line, column }) => ({ kind, message, file, line, column }));

const PAGE = "scenes/test/index.html";

test.describe("says where the project went wrong", () => {
  test("in a classic script", async ({ page }) => {
    const scene = await pageScene(page, `<!doctype html><script src="a.js"></script>`, {
      files: {
        "scenes/test/a.js": `\n\nfunction boom() {\n  throw new Error("classic");\n}\nboom();\n`,
      },
    });
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "Error: classic", file: "scenes/test/a.js", line: 4, column: 9 },
    ]);
    const [problem] = await scene.problems();
    expect(problem?.stack).toContain("scenes/test/a.js:4:9");
    expect(problem?.stack).toContain("scenes/test/a.js:6:1");
    expect(problem?.stack).not.toContain("blob:");
  });

  test("in a module", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script type="module" src="a.js"></script>`,
      {
        files: {
          "scenes/test/a.js": `import { b } from "./b.js";\nb();\n`,
          "scenes/test/b.js": `export function b() {\n  throw new TypeError("in b");\n}\n`,
        },
      },
    );
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "TypeError: in b", file: "scenes/test/b.js", line: 2, column: 9 },
    ]);
  });

  test("on the first line of a module that was changed in front", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script type="module" src="a.js"></script>`,
      {
        files: { "scenes/test/a.js": `const a = import.meta.url; throw new Error("first");` },
      },
    );
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "Error: first", file: "scenes/test/a.js", line: 1, column: 34 },
    ]);
  });

  test("in the head of the page", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html>\n<html>\n<head>\n<script>\n  const a = 1;\n  throw new Error("in head");\n</script>\n</head>`,
    );
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "Error: in head", file: PAGE, line: 6, column: 9 },
    ]);
  });

  test("in the body of the page", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html>\n<body>\n\n<p>a</p>\n  <script>throw new Error("in body");</script>\n<p id="after">b</p>`,
    );
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "Error: in body", file: PAGE, line: 5, column: 17 },
    ]);
    expect(await scene.read(() => document.getElementById("after")?.textContent)).toBe("b");
  });

  test("in a module in the page", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html>\n<script type="module">\n\n  throw new Error("inline module");\n</script>`,
    );
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "Error: inline module", file: PAGE, line: 4, column: 9 },
    ]);
  });

  test("with a syntax error", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script src="a.js"></script><script type="module" src="b.js"></script>`,
      {
        files: {
          "scenes/test/a.js": `\nlet = = 1;\n`,
          "scenes/test/b.js": `\n\nexport const a = ;\n`,
        },
      },
    );
    const seen = await errors(scene);
    expect(seen.map(({ file, line }) => [file, line]).toSorted()).toEqual([
      ["scenes/test/a.js", 2],
      ["scenes/test/b.js", 3],
    ]);
  });

  test("with an import that does not exist", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script type="module" src="a.js"></script>`,
      {
        files: {
          "scenes/test/a.js": `import { nothing } from "./b.js";\nimport "./gone.js";`,
          "scenes/test/b.js": `export const b = 1;`,
        },
      },
    );
    const problems = await scene.problems();
    expect(problems.find(({ code }) => code === "missing-file")).toMatchObject({
      file: "scenes/test/a.js",
      line: 2,
      target: "./gone.js",
    });
  });

  test("when a frame callback throws", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>\nrequestAnimationFrame(() => {\n  throw new Error("in a frame");\n});\n</script>`,
    );
    await scene.seek(3);
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "Error: in a frame", file: PAGE, line: 3, column: 9 },
    ]);
    const [problem] = await scene.problems();
    expect(problem?.frame).toBe(0);
    expect(problem?.stack).not.toContain("blob:");
  });

  test("when a timer throws, with the frame it happened on", async ({ page }) => {
    const scene = await pageScene(page, `<!doctype html><script src="a.js"></script>`, {
      files: {
        "scenes/test/a.js": `setTimeout(() => {\n  throw new RangeError("late");\n}, 1000);`,
      },
    });
    await scene.seek(120);
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "RangeError: late", file: "scenes/test/a.js", line: 2, column: 9 },
    ]);
    expect((await scene.problems())[0]?.frame).toBeGreaterThanOrEqual(59);
  });

  test("when aq.frame code throws", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>aq.frame(() => {\n  throw new Error("each frame");\n});</script>`,
    );
    await scene.seek(3);
    await scene.seek(4);
    expect(await errors(scene)).toEqual([
      { kind: "error", message: "Error: each frame", file: PAGE, line: 2, column: 9 },
    ]);
  });

  test("when a promise is rejected", async ({ page }) => {
    const scene = await pageScene(page, `<!doctype html><script src="a.js"></script>`, {
      files: {
        "scenes/test/a.js": `\nPromise.reject(new Error("no one listens"));\nPromise.reject("just a string");`,
      },
    });
    await expect.poll(async () => (await errors(scene)).length).toBe(2);
    expect(await errors(scene)).toEqual([
      {
        kind: "rejection",
        message: "Error: no one listens",
        file: "scenes/test/a.js",
        line: 2,
        column: 16,
      },
      {
        kind: "rejection",
        message: "just a string",
        file: undefined,
        line: undefined,
        column: undefined,
      },
    ]);
  });

  test("when a worker fails", async ({ page }) => {
    const scene = await pageScene(page, `<!doctype html><script>new Worker("w.js")</script>`, {
      files: { "scenes/test/w.js": `\n\nthrow new Error("in a worker");` },
    });
    await expect.poll(async () => (await errors(scene)).length).toBe(1);
    expect(await errors(scene)).toEqual([
      {
        kind: "error",
        message: "Uncaught Error: in a worker",
        file: "scenes/test/w.js",
        line: 3,
        column: 7,
      },
    ]);
  });

  test("when a module in a worker fails", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>new Worker("w.js", { type: "module" })</script>`,
      { files: { "scenes/test/w.js": `\n\nthrow new Error("in a module worker");` } },
    );
    await expect.poll(async () => (await errors(scene)).length).toBe(1);
    expect((await errors(scene))[0]).toMatchObject({
      file: "scenes/test/w.js",
      line: 3,
      column: 7,
    });
  });

  test("when a resource cannot be read", async ({ page }) => {
    const scene = await pageScene(page, `<!doctype html><img id="a" src="broken.png">`, {
      files: { "scenes/test/broken.png": "this is not a picture" },
    });
    const resources = (await scene.problems()).filter(({ kind }) => kind === "resource");
    expect(resources).toHaveLength(1);
  });

  test("and the project's own onerror still runs", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        window.seen = [];
        addEventListener("error", ({ message }) => seen.push(message));
        setTimeout(() => { throw new Error("from a timer"); }, 0);
      </script>`,
    );
    await scene.seek(1);
    expect(await scene.read(() => (window as unknown as { seen: string[] }).seen)).toEqual([
      "Uncaught Error: from a timer",
    ]);
  });
});

test("a scene that fails goes on working, and so does everything around it", async ({ page }) => {
  const other = await pageScene(page, `<!doctype html><p>fine</p>`);
  const scene = await pageScene(
    page,
    `<!doctype html><style>
      @keyframes mv { to { translate: 1000px } }
      #a { animation: mv 1000ms linear both }
    </style><div id="a"></div><script>
      throw new Error("at load");
    </script><script>
      requestAnimationFrame(function again() {
        requestAnimationFrame(again);
        throw new Error("every frame");
      });
      setInterval(() => { throw new Error("every timer"); }, 10);
    </script>`,
  );
  expect(await scene.seek(30)).toBe(true);
  const x = await scene.read(
    () => getComputedStyle(document.getElementById("a") as Element).translate,
  );
  expect(x).toBe("500px");
  expect((await scene.info()).state).toBe("ready");
  expect(await other.seek(5)).toBe(true);
  expect(await page.evaluate(() => window.lab.call("alive"))).toBe(true);
});

test("one problem is one report, however often it happens", async ({ page }) => {
  const scene = await pageScene(
    page,
    `<!doctype html><script>
      requestAnimationFrame(function again() {
        requestAnimationFrame(again);
        throw new Error("every frame");
      });
    </script>`,
  );
  await scene.seek(120);
  expect(await errors(scene)).toHaveLength(1);
});

test.describe("a scene that hangs", () => {
  const LIMITS = { hello: 2500, loading: 2500, running: 2500 };

  test("while loading is noticed, tried again, and then left alone", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await openScene(page, {
      entry: "index.html",
      files: { "index.html": `<!doctype html><script>for (;;);</script>` },
      watchdog: LIMITS,
    });
    const info = await scene.info();
    expect(info.state).toBe("stopped");
    expect(info.failures).toEqual([
      { reason: "silent", phase: "loading", frame: 0, retrying: true },
      { reason: "silent", phase: "loading", frame: 0, retrying: true },
      { reason: "silent", phase: "loading", frame: 0, retrying: false },
    ]);
    expect(info.frames).toBe(0);
    expect(await page.evaluate(() => window.lab.call("alive"))).toBe(true);
  });

  test("is left alone after the first time where that is asked for", async ({ page }) => {
    const scene = await openScene(page, {
      entry: "index.html",
      files: { "index.html": `<!doctype html><script>for (;;);</script>` },
      watchdog: LIMITS,
      onlyOnce: true,
    });
    const info = await scene.info();
    expect(info.state).toBe("stopped");
    expect(info.failures).toEqual([
      { reason: "silent", phase: "loading", frame: 0, retrying: false },
    ]);
  });

  test("on a later frame is noticed the same way", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>setTimeout(() => { for (;;); }, 1000);</script>`,
      { watchdog: LIMITS },
    );
    expect(await scene.seek(30)).toBe(true);
    expect(await scene.seek(120)).toBe(false);
    const info = await scene.info();
    expect(info.state).toBe("stopped");
    expect(info.failures).toHaveLength(3);
    expect(info.failures[0]).toMatchObject({
      reason: "silent",
      phase: "seeking",
      frame: 30,
      target: 120,
      retrying: true,
    });
  });

  test("gets a new frame on another origin, which takes over where it was", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>window.hang = () => { for (;;); };</script>`,
      { watchdog: LIMITS },
    );
    await scene.seek(30);
    const before = await scene.info();
    const frame = await scene.frame();
    void frame.evaluate(() => (window as unknown as { hang: () => void }).hang()).catch(() => {});
    await expect.poll(async () => (await scene.info()).failures.length, { timeout: 10000 }).toBe(1);
    await expect.poll(() => scene.read(() => performance.now()), { timeout: 10000 }).toBe(500);
    const after = await scene.info();
    expect(after.origin).not.toBe(before.origin);
    expect(after.state).toBe("ready");
    expect(after.frames).toBe(1);
    expect(after.failures[0]).toMatchObject({ phase: "running", frame: 30, retrying: true });
    expect(await scene.seek(60)).toBe(true);
  });

  test("does not take the scene next to it along", async ({ page }) => {
    test.setTimeout(30000);
    const other = await pageScene(page, `<!doctype html><p>fine</p>`);
    const scene = await pageScene(
      page,
      `<!doctype html><script>
      window.hang = () => { for (;;); };
    </script>`,
      { watchdog: LIMITS },
    );
    void scene.read(() => (window as unknown as { hang: () => void }).hang()).catch(() => {});
    await page.waitForTimeout(300);
    for (let round = 0; round < 5; round += 1) {
      expect(await other.seek(round * 10 + 1)).toBe(true);
      await page.waitForTimeout(100);
    }
    expect(await page.evaluate(() => window.lab.call("alive"))).toBe(true);
  });
});

test.describe("an origin where something hung", () => {
  test.setTimeout(60000);

  const HANGS = `<!doctype html><script>window.hang = () => { for (;;); };</script>`;
  const FINE = `<!doctype html><p>a</p>`;
  /** A hang on one origin, gone in a moment: nothing here takes as long as a real one. */
  const FLOOD = `<!doctype html><script>
    for (let i = 0; i < 100000; i += 1) parent.postMessage({ type: "progress", frame: i }, "*");
  </script>`;

  const hang = async (scene: TestScene) => {
    const frame = await scene.frame();
    void frame.evaluate(() => (window as unknown as { hang: () => void }).hang()).catch(() => {});
  };

  /** More scenes than there are origins, one after the other: going round finds them all. */
  async function originsAfterThat(page: Page): Promise<ReadonlySet<string | undefined>> {
    const origins = new Set<string | undefined>();
    for (let round = 0; round <= SCENES.length; round += 1) {
      const scene = await pageScene(page, FINE);
      origins.add((await scene.info()).origin);
      await scene.call("close");
    }
    return origins;
  }

  /** As many scenes as there are origins, all there at once: each gets one of its own. */
  async function originsAtOnce(page: Page): Promise<readonly (string | undefined)[]> {
    const origins: (string | undefined)[] = [];
    for (let round = 0; round < SCENES.length; round += 1) {
      const info = await (await pageScene(page, FINE)).info();
      expect(info).toMatchObject({ state: "ready", failures: [] });
      origins.push(info.origin);
    }
    return origins;
  }

  test("stays out of use, also for what opens later", async ({ page }) => {
    const scene = await pageScene(page, HANGS, { watchdog: { running: 2500 } });
    const { origin } = await scene.info();
    await hang(scene);
    await expect.poll(async () => (await scene.info()).failures.length, { timeout: 8000 }).toBe(1);
    await expect.poll(async () => (await scene.info()).state, { timeout: 8000 }).toBe("ready");
    expect((await scene.info()).origin).not.toBe(origin);
    await scene.call("close");
    const origins = await originsAfterThat(page);
    expect(origins).not.toContain(origin);
    expect(origins.size).toBe(SCENES.length - 1);
  });

  test("is left out while there are others, when a scene goes before anybody called it hung", async ({
    page,
  }) => {
    const scene = await pageScene(page, HANGS, { watchdog: { running: 40000 } });
    const { origin } = await scene.info();
    await hang(scene);
    await page.waitForTimeout(3000);
    expect((await scene.info()).failures).toEqual([]);
    await scene.call("close");
    expect(await originsAfterThat(page)).not.toContain(origin);
  });

  test("comes last where a scene went without a word, and works again", async ({ page }) => {
    const silent = await pageScene(page, HANGS, { watchdog: { running: 40000 } });
    const { origin } = await silent.info();
    await hang(silent);
    await page.waitForTimeout(3000);
    expect((await silent.info()).failures).toEqual([]);
    await silent.call("close");
    const origins = await originsAtOnce(page);
    expect(new Set(origins).size).toBe(SCENES.length);
    expect(origins.at(-1)).toBe(origin);
  });

  test("lets go of a scene that waits to start there, as soon as it is out", async ({ page }) => {
    const hung = await pageScene(page, HANGS, { watchdog: { running: 2500 }, onlyOnce: true });
    const { origin } = await hung.info();
    // One on each of the others, so that the next one has to share.
    for (let round = 1; round < SCENES.length; round += 1) await pageScene(page, FINE);
    await hang(hung);
    const started = Date.now();
    const waiting = await pageScene(page, FINE);
    expect(Date.now() - started).toBeLessThan(12000);
    const { failures, state, origin: now } = await waiting.info();
    expect(failures).toEqual([{ reason: "silent", phase: "hello", frame: 0, retrying: true }]);
    expect(state).toBe("ready");
    expect(now).not.toBe(origin);
    expect((await hung.info()).failures).toMatchObject([{ reason: "silent", phase: "running" }]);
  });

  test("still starts what waits there for its page, where another only talked too much", async ({
    page,
  }) => {
    const talker = await pageScene(
      page,
      `<!doctype html><script>
        window.talk = () => {
          for (let i = 0; i < 10000; i += 1) parent.postMessage({ type: "progress", frame: i }, "*");
        };
      </script>`,
    );
    const { origin } = await talker.info();
    for (let round = 1; round < SCENES.length; round += 1) await pageScene(page, FINE);
    let send = () => {};
    const isAsked = new Promise<void>((resolve) => {
      void page.route(`${origin}/**`, async (route) => {
        resolve();
        await new Promise<void>((done) => (send = done));
        await route.continue();
      });
    });
    const opening = pageScene(page, FINE);
    await isAsked;
    const frame = await talker.frame();
    void frame.evaluate(() => (window as unknown as { talk: () => void }).talk()).catch(() => {});
    await expectGone(talker, "flood");
    // Time enough for a few checks.
    await page.waitForTimeout(500);
    send();
    const info = await (await opening).info();
    expect(info).toMatchObject({ state: "ready", failures: [], origin });
  });

  test("is not given up on for a scene that works and goes", async ({ page }) => {
    const scene = await pageScene(page, FINE);
    const { origin } = await scene.info();
    await page.waitForTimeout(2500);
    await scene.call("close");
    expect(await originsAfterThat(page)).toContain(origin);
  });

  test("is not given up on when the page did not get there, which is the network", async ({
    page,
  }) => {
    const [first] = SCENES;
    await page.route(`${first}/**`, (route) => route.abort());
    const scene = await pageScene(page, FINE, { watchdog: { hello: 2500 } });
    expect((await scene.info()).failures).toMatchObject([{ reason: "silent", phase: "hello" }]);
    expect((await scene.info()).origin).not.toBe(first);
    await scene.call("close");
    await page.unroute(`${first}/**`);
    // Others go first from now on, and where there are no more, it is as good as ever.
    expect((await originsAtOnce(page)).at(-1)).toBe(first);
  });

  test("is left soon when the browser shows a page of its own there instead", async ({ page }) => {
    await page.route(`${SCENES[0]}/**`, (route) => route.abort());
    const started = Date.now();
    const scene = await pageScene(page, FINE);
    expect(Date.now() - started).toBeLessThan(12000);
    expect((await scene.info()).failures).toMatchObject([{ reason: "silent", phase: "hello" }]);
    expect((await scene.info()).state).toBe("ready");
  });

  test("is not given up on for a scene that could say what is wrong", async ({ page }) => {
    for (let round = 0; round <= SCENES.length; round += 1) {
      const scene = await pageScene(page, FINE, { entry: "scenes/test/gone.html" });
      expect((await scene.info()).failures).toMatchObject([{ reason: "failed" }]);
    }
    expect((await originsAfterThat(page)).size).toBe(SCENES.length);
  });

  test("when none are left, a scene says so at once and nothing tries again", async ({ page }) => {
    for (let round = 0; round < SCENES.length; round += 1) {
      await expectGone(await pageScene(page, FLOOD), "flood");
    }
    const scene = await pageScene(page, FINE);
    const { state, origin, frames, failures } = await scene.info();
    expect({ state, origin, frames }).toEqual({ state: "stopped", origin: undefined, frames: 0 });
    expect(failures).toEqual([{ reason: "no-origin", phase: "hello", frame: 0, retrying: false }]);
    await page.waitForTimeout(1000);
    const later = await scene.info();
    expect(later.failures).toHaveLength(1);
    expect(later.frames).toBe(0);
    expect(await page.evaluate(() => window.lab.call("alive"))).toBe(true);
  });

  test("the last frame to go on stops the scene, with nothing left to run it", async ({ page }) => {
    for (let round = 0; round < SCENES.length - 1; round += 1) {
      await expectGone(await pageScene(page, FLOOD), "flood");
    }
    const scene = await pageScene(page, HANGS, { watchdog: { running: 2500 } });
    await hang(scene);
    await expect.poll(async () => (await scene.info()).state, { timeout: 8000 }).toBe("stopped");
    const { failures, frames } = await scene.info();
    expect(failures.map(({ reason, retrying }) => [reason, retrying])).toEqual([
      ["silent", true],
      ["no-origin", false],
    ]);
    expect(frames).toBe(0);
  });
});

test("takes new curves without tripping over them", async ({ page }) => {
  const scene = await pageScene(page, `<!doctype html><p>a</p>`);
  expect(await scene.seek(600)).toBe(true);
  await scene.call("channels", "layer-1", { "param.size": { keys: [] } });
  expect(await scene.seek(3)).toBe(true);
  expect(await scene.problems()).toEqual([]);
});

// One picture for each of these would take far longer than a scene may leave a question open.
test.describe("a scene that is slow to draw", () => {
  const SLOW = `<!doctype html><p id="x"></p><script>
    const box = aq.object("box", { properties: { x: 0 } });
    window.drawn = 0;
    aq.frame(() => {
      let sum = 0;
      for (let step = 0; step < 3e8; step += 1) sum += Math.sqrt(step);
      window.drawn += sum > 0 ? 1 : 0;
      document.getElementById("x").textContent = box.at().x;
    });
  </script>`;
  const drawn = (scene: TestScene) =>
    scene.read(() => (window as unknown as { drawn: number }).drawn);
  const times = Array.from({ length: 40 }, (_, index) => index);

  test("keeps up with a value that people drag", async ({ page }) => {
    test.setTimeout(60000);
    const scene = await pageScene(page, SLOW);
    expect(await scene.seek(3)).toBe(true);
    const before = await drawn(scene);
    await Promise.all(times.map((x) => scene.call("channels", "clip", { "object.box.x": x })));
    const shown = () => scene.read(() => document.getElementById("x")?.textContent);
    await expect.poll(shown, { timeout: 20000 }).toBe("39");
    expect(await scene.seek(3)).toBe(true);
    expect((await scene.info()).failures).toEqual([]);
    expect((await drawn(scene)) - before).toBeLessThan(8);
  });

  test("keeps up with people who look for a frame, forwards and back", async ({ page }) => {
    test.setTimeout(60000);
    const scene = await pageScene(page, SLOW);
    expect(await scene.seek(3)).toBe(true);
    const before = await drawn(scene);
    const there = await Promise.all([...times, ...times.toReversed()].map((at) => scene.seek(at)));
    expect(there).not.toContain(false);
    const { failures, frames } = await scene.info();
    expect({ failures, frames }).toEqual({ failures: [], frames: 1 });
    expect((await drawn(scene)) - before).toBeLessThan(8);
  });

  test("plays with the few frames it gets to, and stops when it is told", async ({ page }) => {
    test.setTimeout(90000);
    const scene = await pageScene(page, SLOW);
    expect(await scene.seek(3)).toBe(true);
    await scene.call("play", 3);
    const positions = async () => (await scene.info()).positions.length;
    await expect.poll(positions, { timeout: 40000 }).toBeGreaterThan(2);
    await scene.call("pause");
    expect(await scene.seek(1000)).toBe(true);
    const { failures, frames } = await scene.info();
    expect({ failures, frames }).toEqual({ failures: [], frames: 1 });
    expect((await drawn(scene)) - (await positions())).toBeLessThan(5);
  });
});

test.describe("what a scene claims is not taken at its word", () => {
  const LIMITS = { hello: 2500, loading: 2500, running: 2500 };

  test("saying it got somewhere does not make up for hanging", async ({ page }) => {
    test.setTimeout(40000);
    const scene = await openScene(page, {
      entry: "index.html",
      files: {
        // What a script sends only leaves when it ends, so the hanging has to come a task later.
        "index.html": `<!doctype html><script>
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => { for (;;); };
          parent.postMessage({ type: "seeked", request: 0, frame: 0, stateful: false }, "*");
          port2.postMessage(0);
        </script>`,
      },
      watchdog: LIMITS,
    });
    const info = await scene.info();
    expect(info.state).toBe("stopped");
    expect(info.failures.map(({ retrying }) => retrying)).toEqual([true, true, false]);
  });

  test("an answer right before it hangs does not either", async ({ page }) => {
    test.setTimeout(40000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        // Does what it was asked, for real, every time, and goes down right after that.
        addEventListener("load", () => {
          const send = parent.postMessage.bind(parent);
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = () => { for (;;); };
          document.open();
          addEventListener("message", ({ data }) => {
            if (data?.type !== "seek") return;
            send({ type: "seeked", request: data.request, frame: data.frame }, "*");
            port2.postMessage(0);
          });
        });
      </script>`,
      { watchdog: LIMITS },
    );
    expect(await scene.seek(5)).toBe(true);
    await expect.poll(async () => (await scene.info()).state, { timeout: 30000 }).toBe("stopped");
    const { failures } = await scene.info();
    expect(failures.map(({ retrying }) => retrying)).toEqual([true, true, false]);
  });

  test("asking for a new frame without reason ends the seek and the scene", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        addEventListener("message", ({ data }) => {}, true);
        // What the runtime would say to an ordinary seek, had it any reason to.
        const say = (request, frame) =>
          parent.postMessage({ type: "needs-replay", request, frame }, "*");
        for (let request = 1; request < 50; request += 1) say(request, 5);
        requestAnimationFrame(function again() {
          for (let request = 1; request < 50; request += 1) say(request, 5);
          requestAnimationFrame(again);
        });
      </script>`,
    );
    const started = Date.now();
    const seen: string[] = [];
    page.on("frameattached", () => seen.push("attached"));
    const reached = await scene.seek(5);
    await page.waitForTimeout(500);
    expect(Date.now() - started).toBeLessThan(8000);
    const info = await scene.info();
    expect(seen).toEqual([]);
    expect(reached).toBe(false);
    expect(info.state).toBe("stopped");
    expect(info.failures).toEqual([
      { reason: "replay", phase: "running", frame: 0, retrying: false },
    ]);
  });

  test("a new frame that asks for another one goes the same way", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        // Every seek gets the answer that it would take a new frame, starting with the second.
        let seeks = 0;
        const realSend = parent.postMessage.bind(parent);
        addEventListener("load", () => {
          document.open();
          addEventListener("message", ({ data }) => {
            if (data?.type === "ping") realSend({ type: "pong", nonce: data.nonce }, "*");
            if (data?.type !== "seek") return;
            seeks += 1;
            if (seeks === 1) realSend({ type: "seeked", request: data.request, frame: data.frame }, "*");
            else realSend({ type: "needs-replay", request: data.request, frame: data.frame }, "*");
          });
        });
      </script>`,
    );
    expect(await scene.seek(10)).toBe(true);
    const seen: string[] = [];
    page.on("frameattached", () => seen.push("attached"));
    // The second seek gets a new frame, which behaves on its first seek, so this ends there.
    expect(await scene.seek(20)).toBe(true);
    expect(seen).toHaveLength(1);
  });

  test("starting over again and again has a limit too", async ({ page }) => {
    test.setTimeout(40000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        // Goes along with the first seek of a new frame, and wants another one for the next.
        addEventListener("load", () => {
          const send = parent.postMessage.bind(parent);
          let seeks = 0;
          document.open();
          addEventListener("message", ({ data }) => {
            if (data?.type === "ping") send({ type: "pong", nonce: data.nonce }, "*");
            if (data?.type !== "seek") return;
            seeks += 1;
            const type = seeks === 1 ? "seeked" : "needs-replay";
            send({ type, request: data.request, frame: data.frame }, "*");
          });
        });
      </script>`,
      { watchdog: { replayBurst: 2, replaysPerSecond: 0.5 } },
    );
    await scene.seek(1);
    const started = Date.now();
    // The first two come right away, and each of the others takes two seconds to come up.
    for (const frame of [2, 3, 4, 5]) expect(await scene.seek(frame)).toBe(true);
    expect(Date.now() - started).toBeGreaterThan(3000);
  });

  test("a frame number that was not asked for is not an answer", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        addEventListener("load", () => {
          const send = parent.postMessage.bind(parent);
          document.open();
          addEventListener("message", ({ data }) => {
            if (data?.type === "ping") send({ type: "pong", nonce: data.nonce }, "*");
            if (data?.type === "seek") send({ type: "seeked", request: data.request, frame: 999 }, "*");
          });
        });
      </script>`,
      { watchdog: { seekStallMs: 2500 } },
    );
    expect(await scene.seek(5)).toBe(false);
    expect((await scene.info()).failures.at(-1)).toMatchObject({ reason: "stuck", target: 5 });
  });

  test("a scene that has no answers for anything is told from one that works", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        window.attack = () => {
          for (const request of [1, 2, 3, 999]) {
            parent.postMessage({ type: "seeked", request, frame: 1, stateful: false }, "*");
            parent.postMessage({ type: "needs-replay", request, frame: 1 }, "*");
          }
        };
      </script>`,
    );
    const { origin } = await scene.info();
    await scene.read(() => (window as unknown as { attack: () => void }).attack());
    await page.waitForTimeout(100);
    expect(await scene.seek(30)).toBe(true);
    const info = await scene.info();
    expect(info.frames).toBe(1);
    expect(info.origin).toBe(origin);
  });

  test("a playing position only counts while it plays", async ({ page }) => {
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        window.attack = () => parent.postMessage({ type: "position", frame: 5000 }, "*");
      </script>`,
    );
    await scene.seek(10);
    await scene.read(() => (window as unknown as { attack: () => void }).attack());
    await page.waitForTimeout(100);
    expect((await scene.info()).positions).toEqual([]);
  });
});

test.describe("a seek that does not get there", () => {
  /** Keeps answering pings like a scene that is fine, and never goes anywhere. */
  const ZOMBIE = `<!doctype html><script>
    addEventListener("load", () => {
      const send = parent.postMessage.bind(parent);
      document.open();
      addEventListener("message", ({ data }) => {
        if (data?.type === "ping") send({ type: "pong", nonce: data.nonce }, "*");
      });
    });
  </script>`;

  test("has a result, and says what it was doing", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(page, ZOMBIE, { watchdog: { seekStallMs: 2500 } });
    const started = Date.now();
    expect(await scene.seek(30)).toBe(false);
    expect(Date.now() - started).toBeLessThan(15000);
    const info = await scene.info();
    expect(info.state).toBe("stopped");
    expect(info.failures).toEqual([
      { reason: "stuck", phase: "seeking", frame: 0, target: 30, retrying: true },
      { reason: "stuck", phase: "seeking", frame: 0, target: 30, retrying: true },
      { reason: "stuck", phase: "seeking", frame: 0, target: 30, retrying: false },
    ]);
  });

  test("a long way is fine as long as it gets further", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>
        // About 20 ms of real work on each frame, for many more frames than the limit allows.
        const { port1, port2 } = new MessageChannel();
        (function loop() {
          const until = new Worker(URL.createObjectURL(new Blob([""])));
          until.terminate();
          for (let spin = 0; spin < 3000000; spin += 1);
          requestAnimationFrame(loop);
        })();
      </script>`,
      { watchdog: { seekStallMs: 2500 } },
    );
    expect(await scene.seek(400)).toBe(true);
    expect((await scene.info()).failures).toEqual([]);
  });

  test("talking does not make a load any shorter", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await openScene(page, {
      entry: "index.html",
      files: {
        // A worker keeps real time. A timer in here would wait for a clock that stands still.
        "index.html": `<!doctype html><script type="module">
          const code = "setInterval(() => postMessage(0), 100)";
          const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
          new Worker(url).onmessage = () => parent.postMessage({ type: "pong", nonce: 1 }, "*");
          await new Promise(() => {});
        </script>`,
      },
      watchdog: { loading: 2500 },
    });
    const info = await scene.info();
    expect(info.failures.map(({ reason, phase }) => [reason, phase])).toEqual([
      ["silent", "loading"],
      ["silent", "loading"],
      ["silent", "loading"],
    ]);
    expect(info.state).toBe("stopped");
  });

  test("gets nowhere after a load that takes too long", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await openScene(page, {
      entry: "index.html",
      files: {
        // Without the limit, this would go on after ten seconds without what it was waiting for.
        "index.html": `<!doctype html><script type="module">await new Promise(() => {});</script>`,
      },
      watchdog: { loading: 2500 },
    });
    const info = await scene.info();
    const silent = { reason: "silent", phase: "loading", frame: 0 };
    expect(info.failures).toEqual([
      { ...silent, retrying: true },
      { ...silent, retrying: true },
      { ...silent, retrying: false },
    ]);
    expect(info.state).toBe("stopped");
  });
});

test.describe("what the compositor does to itself", () => {
  test("a long task there is not the scene's fault", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(page, `<!doctype html><p>fine</p>`);
    await scene.seek(5);
    const { origin } = await scene.info();
    await page.evaluate(() => window.lab.call("block", 6000));
    await page.waitForTimeout(1500);
    const info = await scene.info();
    expect(info.failures).toEqual([]);
    expect(info.origin).toBe(origin);
    expect(await scene.seek(10)).toBe(true);
  });

  test("a hang is still found after one", async ({ page }) => {
    test.setTimeout(30000);
    const scene = await pageScene(
      page,
      `<!doctype html><script>window.hang = () => { for (;;); };</script>`,
      { watchdog: { running: 2500 } },
    );
    await page.evaluate(() => window.lab.call("block", 3000));
    const frame = await scene.frame();
    void frame.evaluate(() => (window as unknown as { hang: () => void }).hang()).catch(() => {});
    await expect.poll(async () => (await scene.info()).failures.length, { timeout: 10000 }).toBe(1);
  });
});

test.describe("closing a scene from what tells about its end", () => {
  test("after a hang leaves no frame behind", async ({ page }) => {
    test.setTimeout(30000);
    const opening = openScene(page, {
      entry: "index.html",
      files: { "index.html": `<!doctype html><script>for (;;);</script>` },
      watchdog: { loading: 2500 },
      closeOnFailure: true,
    });
    await opening;
    await page.waitForTimeout(3500);
    expect(await page.evaluate(() => window.lab.call("frames"))).toBe(0);
  });

  test("after a failure stays closed", async ({ page }) => {
    const scene = await openScene(page, {
      entry: "scenes/test/index.html",
      files: {},
      closeOnFailure: true,
    });
    const info = await scene.info();
    expect(info.state).toBe("closed");
    expect(info.frames).toBe(0);
    expect(info.failures).toHaveLength(1);
  });
});

test("after a hang a scene goes back to where it played to, not to the last seek", async ({
  page,
}) => {
  test.setTimeout(30000);
  const scene = await pageScene(
    page,
    `<!doctype html><script>
      window.hang = () => { for (;;); };
      (function loop() { requestAnimationFrame(loop); })();
    </script>`,
    { watchdog: { running: 2500 } },
  );
  await scene.seek(10);
  await scene.call("play", 10);
  await page.waitForTimeout(600);
  await scene.call("pause");
  await page.waitForTimeout(100);
  const { positions, origin } = await scene.info();
  const last = positions.at(-1) as number;
  expect(last).toBeGreaterThan(15);
  const frame = await scene.frame();
  void frame.evaluate(() => (window as unknown as { hang: () => void }).hang()).catch(() => {});
  await expect.poll(async () => (await scene.info()).origin, { timeout: 10000 }).not.toBe(origin);
  await expect
    .poll(() => scene.read(() => performance.now()), { timeout: 10000 })
    .toBe((last * 1000) / 60);
});
