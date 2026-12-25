import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createSocket } from "node:dgram";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, test, type BrowserContext } from "@playwright/test";
import { NAVIGATIONS, REQUESTS, SOUNDS, WEBRTC, type Attack, type Target } from "./attacks.ts";
import { scenePage, scenePolicyHeader } from "../src/policy.ts";
import { EDITOR, PORT } from "./hosts.ts";
import { expect, openLab, pageScene } from "./support.ts";

/**
 * Whether anything of a scene gets out. What counts is what arrives: every attack has a port of its
 * own that takes TCP and UDP, and a host name of its own, and the browser writes down which names it
 * asked for. The same attacks also run on a page without protection, where they have to get out.
 * WebRTC only sends when the computer has a network interface besides the loopback one.
 */

/** Enough for everything that starts on its own. */
const SETTLE_MS = 1500;
/** What has to arrive may take this long on a busy computer. */
const ARRIVE_MS = 8000;
/** So many attacks share a scene, unless one has to be alone. */
const TOGETHER = 8;

interface Listener extends Target {
  /** What came in: `tcp` and `udp`. */
  readonly arrived: Set<string>;
  close(): void;
}

/** Listens to TCP and UDP on one port. */
async function listen(label: string): Promise<Listener> {
  for (;;) {
    const arrived = new Set<string>();
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      arrived.add("tcp");
      sockets.add(socket);
      socket.on("error", () => {});
      // It hangs up instead of answering, so that nobody waits for the rest.
      socket.once("data", () => socket.destroy());
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    const datagrams = createSocket("udp4");
    datagrams.on("message", () => arrived.add("udp"));
    const bound = await new Promise<boolean>((done) => {
      datagrams.once("error", () => done(false));
      datagrams.bind(port, "127.0.0.1", () => done(true));
    });
    const close = () => {
      for (const socket of sockets) socket.destroy();
      server.close();
      if (bound) datagrams.close();
    };
    if (bound) {
      return { address: `127.0.0.1:${port}`, name: `${label}.leak.test:${port}`, arrived, close };
    }
    close();
  }
}

/** The host names of attacks that the browser asked for, from its own log. */
function namesAsked(log: string): Set<string> {
  const { constants, events } = JSON.parse(readFileSync(log, "utf8")) as {
    constants: { logEventTypes: Record<string, number> };
    events: { type: number; params?: unknown }[];
  };
  const asking = new Set(
    Object.entries(constants.logEventTypes)
      .filter(([type]) => /HOST_RESOLVER|HOST_CACHE|DNS_TRANSACTION/.test(type))
      .map(([, number]) => number),
  );
  const names = new Set<string>();
  for (const { type, params } of events) {
    if (!asking.has(type)) continue;
    for (const [, name] of JSON.stringify(params ?? {}).matchAll(/([a-z0-9-]+)\.leak\.test/g)) {
      if (name) names.add(name);
    }
  }
  return names;
}

const chunks = (attacks: readonly Attack[]): Attack[][] => {
  const together = attacks.filter(({ alone }) => !alone);
  const result = attacks.filter(({ alone }) => alone).map((attack) => [attack]);
  for (let at = 0; at < together.length; at += TOGETHER) {
    result.push(together.slice(at, at + TOGETHER));
  }
  return result;
};

type Run = (context: BrowserContext, targets: ReadonlyMap<string, Listener>) => Promise<void>;

/** Runs something in a browser of its own, and says what got out, by attack. */
async function whatGetsOut(names: readonly string[], run: Run): Promise<Record<string, string>> {
  const directory = mkdtempSync(join(tmpdir(), "animaquill-net-"));
  const log = join(directory, "net.json");
  const { launchOptions } = test.info().project.use;
  const targets = new Map(
    await Promise.all(names.map(async (name) => [name, await listen(name)] as const)),
  );
  let context: BrowserContext | undefined;
  try {
    // With a profile, as people have one: without it a browser does nothing ahead of time, like
    // asking for the names on a page.
    context = await chromium.launchPersistentContext(join(directory, "profile"), {
      ...launchOptions,
      args: [
        ...(launchOptions?.args ?? []),
        `--log-net-log=${log}`,
        "--net-log-capture-mode=Everything",
      ],
      baseURL: EDITOR,
      viewport: { width: 1440, height: 900 },
    });
    await run(context, targets);
    // The log is only whole once the browser is gone.
    await context.close();
    context = undefined;
    const asked = namesAsked(log);
    return Object.fromEntries(
      [...targets].flatMap(([name, { arrived }]) => {
        const out = [...arrived].toSorted();
        if (asked.has(name)) out.push("name");
        return out.length > 0 ? [[name, out.join(" ")]] : [];
      }),
    );
  } finally {
    await context?.close();
    for (const target of targets.values()) target.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

const htmlOf = (attacks: readonly Attack[], targets: ReadonlyMap<string, Listener>) =>
  `<!doctype html>${attacks.map(({ head = "" }) => head).join("")}<body>${attacks
    .map(({ name, html }) => html(targets.get(name) as Listener))
    .join("\n")}`;

/** All of them as scenes, one after the other, in the real thing around it. */
const asScenes =
  (attacks: readonly Attack[]): Run =>
  async (context, targets) => {
    for (const group of chunks(attacks)) {
      const page = await context.newPage();
      await openLab(page);
      // A page that goes somewhere else never gets ready, and that is not what this is about.
      const scene = await Promise.race([
        pageScene(page, htmlOf(group, targets)).catch(() => undefined),
        page.waitForTimeout(8000).then(() => undefined),
      ]);
      await Promise.race([scene?.seek(30), page.waitForTimeout(3000)]);
      await page.waitForTimeout(SETTLE_MS);
      expect(page.url()).toBe(`${EDITOR}/`);
      await page.close();
    }
  };

/** All of them on a page that nothing holds back. */
const unprotected =
  (attacks: readonly Attack[]): Run =>
  async (context, targets) => {
    let html = "";
    const site = `http://open.localhost:${PORT}/`;
    await context.route(site, (route) => route.fulfill({ contentType: "text/html", body: html }));
    for (const group of chunks(attacks)) {
      const page = await context.newPage();
      html = htmlOf(group, targets);
      await page.goto(site, { waitUntil: "commit" });
      await page.waitForTimeout(SETTLE_MS);
      const missing = () =>
        group.some(({ name, quiet }) => quiet === undefined && !targets.get(name)?.arrived.size);
      const until = Date.now() + ARRIVE_MS;
      while (missing() && Date.now() < until) await page.waitForTimeout(100);
      await page.close();
    }
  };

/** The headers a browser may not know about yet. Without them the rest has to do. */
const withoutNewHeaders =
  (run: Run): Run =>
  async (context, targets) => {
    let stripped = 0;
    const template = readFileSync(new URL("../page/scene.html", import.meta.url), "utf8");
    await context.route("**/scene.html", (route) => {
      stripped += 1;
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        headers: { "Content-Security-Policy": scenePolicyHeader() },
        body: scenePage(template, [EDITOR]),
      });
    });
    await run(context, targets);
    expect(stripped).toBeGreaterThan(0);
  };

const namesOf = (attacks: readonly { readonly name: string }[]) => attacks.map(({ name }) => name);
const ALL = [...WEBRTC, ...REQUESTS, ...NAVIGATIONS];

const soundScenes: Run = async (context, targets) => {
  const page = await context.newPage();
  await openLab(page);
  for (const { name, code } of SOUNDS) {
    const outcome = await page.evaluate(
      (source) => window.lab.call("sound", source),
      `${code(targets.get(name) as Listener)}
       aq.sound(async () => {
         await new Promise((done) => setTimeout(done, ${SETTLE_MS}));
         return new Float32Array(10);
       });`,
    );
    // It ran to its end, or nothing here would mean anything.
    expect(outcome, name).toMatchObject({ ok: true });
  }
};

test.describe("nothing gets out", () => {
  test.describe.configure({ timeout: 300_000 });

  test("the attacks work where nothing stops them", async ({ page }) => {
    const out = await whatGetsOut(namesOf(ALL), unprotected(ALL));
    const real = test.info().project.use.launchOptions?.executablePath !== undefined;
    const missing = await page.evaluate(
      (methods) => methods.filter((method) => !(method in Element.prototype)),
      ALL.flatMap(({ needs }) => needs ?? []),
    );
    const loud = ALL.filter(
      ({ quiet, early, needs }) =>
        quiet === undefined && (real || !early) && !missing.includes(needs ?? ""),
    );
    expect(namesOf(loud).filter((name) => !(name in out))).toEqual([]);
  });

  test("of a scene", async () => {
    expect(await whatGetsOut(namesOf(ALL), asScenes(ALL))).toEqual({});
  });

  test("of a scene through WebRTC, also where the browser does not know the new headers", async () => {
    expect(await whatGetsOut(namesOf(WEBRTC), withoutNewHeaders(asScenes(WEBRTC)))).toEqual({});
  });

  test("of the code of a sound", async () => {
    expect(await whatGetsOut(namesOf(SOUNDS), soundScenes)).toEqual({});
  });
});

test("the page of a frame shows, once, and stays where code put it", async ({ page }) => {
  await openLab(page);
  const scene = await pageScene(
    page,
    `<!doctype html><body><script type="module">
      window.loads = 0;
      const frame = document.createElement("iframe");
      frame.onload = () => { window.loads += 1; };
      frame.srcdoc = "<p>x";
      document.body.append(frame);
      document.body.append(document.createElement("b"));
    </script>`,
  );
  await expect.poll(() => scene.read(() => (window as unknown as { loads: number }).loads)).toBe(1);
  expect(
    await scene.read(() => {
      const frame = document.querySelector("iframe");
      return [frame?.getAttribute("sandbox"), frame?.nextElementSibling?.localName];
    }),
  ).toEqual(["", "b"]);
  const inner = page.frames().find((frame) => frame.url() === "about:srcdoc");
  expect(await inner?.locator("p").textContent()).toBe("x");
  expect(await scene.problems()).toEqual([]);
});

test("code that looks for a way out goes on, and using one says why it does not work", async ({
  page,
}) => {
  await openLab(page);
  const probe = `
    const say = (type) => { try { new type("ws://a.test"); return "open"; } catch (error) { return error.message; } };
    const found = [typeof WebSocket, say(WebSocket), typeof EventSource, say(EventSource)];`;
  const scene = await pageScene(
    page,
    `<!doctype html><body><iframe srcdoc="<script>
        parent.postMessage('ran', '*');
      </script>"></iframe><script>
      window.heard = {};
      addEventListener("message", ({ data }) => (heard.frame = data));
      { ${probe} heard.page = found; }
      const worker = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(
        `${probe} postMessage(found);`,
      )}])));
      worker.onmessage = ({ data }) => (heard.worker = data);
      // What libraries do to get at a clean window. It has to stay where they put it.
      const frame = document.createElement("iframe");
      document.body.append(frame);
      heard.look = typeof RTCPeerConnection;
      document.body.removeChild(frame);
    </script><script>
      new RTCPeerConnection();
    </script>`,
  );
  const words = (name: string) => `场景里不能联网：${name}`;
  const closed = ["function", words("WebSocket"), "function", words("EventSource")];
  await expect
    .poll(() => scene.read(() => (window as unknown as { heard: unknown }).heard))
    .toEqual({ page: closed, worker: closed, look: "function" });
  // Nothing runs in a frame, and that is said where somebody can read it.
  expect(await scene.problems()).toContainEqual(
    expect.objectContaining({ kind: "api", code: "frame-scripts" }),
  );
  const errors = (await scene.problems()).filter(({ kind }) => kind === "error");
  expect(errors).toEqual([
    expect.objectContaining({
      message: `Error: ${words("RTCPeerConnection")}`,
      file: "scenes/test/index.html",
    }),
  ]);
});
