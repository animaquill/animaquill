import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { TestScene } from "../../scene/e2e/support.ts";
import { differences, kit, openKit, pageAsText, problemsOf, SHAPES, shuffled } from "./support.ts";

const page = (body: string, script: string, head = "") =>
  `<!doctype html><html data-theme="ink"><head>${head}</head><body>${body}` +
  `<script type="module">import * as kit from "aq/kit";const { scene, timeline, stagger, spring, springs, ` +
  `splitText, fitText, phrases, countUp, drawPath, followPath, morphPath, connect, camera, ` +
  `progress, mix, random, particles, leave, sway } = kit;\n${script}</script></body></html>`;

const FRAMES = [0, 3, 8, 14, 21, 30, 44, 60, 89];

async function looksOf(scene: TestScene, frames: readonly number[]) {
  const frame = await scene.frame();
  const looks = new Map<number, string>();
  for (const at of frames) {
    expect(await scene.seek(at)).toBe(true);
    looks.set(at, await frame.evaluate(pageAsText));
  }
  return looks;
}

/** That every one of these frames looks as it did. */
function expectSame(looks: ReadonlyMap<number, string>, before: ReadonlyMap<number, string>) {
  const found = [...looks].flatMap(([at, look]) =>
    differences(before.get(at), look).map((difference) => `frame ${at}: ${difference}`),
  );
  expect(found).toEqual([]);
}

const SVG = `<svg viewBox="0 0 800 400" width="800">
  <path id="wave" class="k-path" d="M50 200 C200 0 300 400 500 200 S700 100 750 200" />
  <path id="blob" fill="red" d="M100 100 L200 100 L200 200 L100 200 Z" />
  <circle id="ball" r="12" /><rect id="bar" x="20" y="300" width="60" height="40" />
</svg>`;
const BOXES = `<div class="k-stage"><div class="k-grid"><div class="k-card" id="a">一</div><div class="k-card" id="b">二</div><div class="k-card" id="c">三</div></div></div>`;
const TITLE = `<div class="k-stage"><h1 class="k-title">为什么天空是蓝色的？因为光会散射。</h1></div>`;

/** Every call of the kit, on its own. */
const CASES: Readonly<
  Record<string, { readonly body: string; readonly script: string; readonly duration?: number }>
> = {
  "timeline, stagger": {
    body: BOXES,
    script: `timeline().add(".k-card", { y: [80, 0], rotate: [-20, 0], opacity: [0, 1], delay: stagger(0.1, { from: "center" }) }, 0.2)
      .set("#a", { color: "#ff0000" }, 1).label("end", 1.2)
      .add("#b", { scale: [1, 1.4, 1], backgroundColor: "#224466", duration: 0.6, ease: "inOutQuad" }, "end+=0.1");`,
  },
  "timelines, one to come in and one to go": {
    body: BOXES,
    script: `scene(() => { timeline().add(".k-card", { y: [80, 0], opacity: [0, 1], delay: stagger(0.1) }, 0.2);
      timeline().add(".k-card", { y: [0, -40], opacity: [1, 0] }, 2); });`,
  },
  "timeline that is not written in the order of time": {
    body: BOXES,
    script: `scene(() => { timeline().add(".k-card", { y: [0, -40], opacity: [1, 0] }, 2).set("#a", { color: "#ff0000" }, 2)
      .add(".k-card", { y: [80, 0], opacity: [0, 1], delay: stagger(0.3, { from: "random" }) }, 0.2).set("#a", { color: "#00ff00" }, 0.5);
      timeline().add("#b", { y: [0, 30, 0], duration: 0.5 }, 0.8); });`,
  },
  "timeline with moves on top of each other": {
    body: BOXES,
    script: `timeline().add("#a", { x: [0, 400], duration: 1 }, 0).add("#a", { x: [400, -100], duration: 1 }, 0.5).add("#a", { x: 50 }, 2)
      .add(".k-card", { scale: [0, 1], delay: stagger(0.5) }, 0).add(".k-card", { scale: [1, 1.2, 1] }, 0.7);`,
  },
  "timeline with stagger from random": {
    body: BOXES,
    script: `scene(() => { timeline().add(".k-card", { x: stagger([-80, 80]), opacity: [0, 1], delay: stagger(0.2, { from: "random" }) }); });`,
  },
  "timeline that loops": {
    body: BOXES,
    script: `timeline({ ease: "linear", duration: 0.4 }).add("#a", { x: [0, 100], loop: true, alternate: true }, 0)
      .add("#b", { rotate: [0, 360], loop: 2, loopDelay: 0.1 }).add("#c", { opacity: [0, 1] });`,
  },
  "spring, springs": {
    body: BOXES,
    script: `timeline().add("#a", { scale: [0, 1], ease: spring({ bounce: 0.6, duration: 0.5 }) }, 0.1)
      .add("#b", { y: [200, 0], ease: springs.soft }, 0.2).add("#c", { y: [200, 0], ease: springs.bouncy }, 0.3);`,
  },
  "splitText, chars": {
    body: TITLE,
    script: `const { chars } = splitText("h1"); timeline().add(chars, { y: ["0.6em", 0], opacity: [0, 1], delay: stagger(0.04) }, 0.1);`,
  },
  "splitText, words behind a mask": {
    body: TITLE,
    script: `const { words, chars } = splitText("h1", { mask: true }); timeline().add(chars, { y: ["100%", "0%"], delay: stagger(0.03) }).add(words, { color: "#ffcc00", delay: stagger(0.1) }, 1);`,
  },
  "fitText, splitText, lines": {
    body: TITLE,
    script: `fitText("h1"); const { lines } = splitText("h1"); timeline().add(lines, { x: [-200, 0], opacity: [0, 1], delay: stagger(0.2) }, 0.1);`,
  },
  phrases: {
    body: `<p id="p" style="width:300px">浏览器会在任何两个字之间断行，这样读起来很累。</p>`,
    script: `phrases("#p"); timeline().add("#p", { opacity: [0, 1] });`,
  },
  countUp: {
    body: `<p class="k-num" id="n"></p><p class="k-num" id="m"></p>`,
    script: `countUp("#n", { to: 128400, at: 0.3, suffix: " 人" }); countUp("#m", { from: 100, to: 3.25, duration: 2, ease: "linear" });`,
  },
  drawPath: {
    body: SVG,
    script: `drawPath("path, #ball", { at: 0.2, duration: 1, stagger: 0.3 });`,
  },
  followPath: {
    body: `${SVG}<div id="dot" style="width:40px;height:20px;background:red"></div>`,
    script: `followPath("#ball", "#wave", { at: 0.1, duration: 2 }); followPath("#bar", "#wave", { rotate: true }); followPath("#dot", "#wave", { at: 0.4, rotate: true });`,
  },
  morphPath: {
    body: SVG,
    script: `morphPath("#blob", "M150 80 L230 220 L70 220 Z", { at: 0.2 }); morphPath("#wave", "M50 100 L750 300", { at: 0.5, ease: "linear" });`,
  },
  connect: {
    body: BOXES,
    script: `connect("#a", "#b", { at: 0.2 }); connect("#b", "#c", { at: 0.8, line: "elbow", arrow: false }); timeline().add(".k-card", { y: [100, 0] });`,
  },
  camera: {
    body: `<div class="k-world">${BOXES}</div>`,
    script: `camera().focus("#a", { at: 0.2, duration: 0.8 }).to({ x: 200, zoom: 1.5, rotate: 8 }, { at: 0.9 }).reset({ duration: 0.5 });`,
  },
  "progress, mix, random": {
    body: `<div id="a" style="width:50px;height:50px;background:red"></div>`,
    script: `const next = random(3); const [x, y] = [next() * 500, next() * 300]; aq.frame((s) => { a.style.translate = mix(0, x, progress(s, 0.2, 1, "outBack")) + "px " + mix(0, y, progress(s, 0.5, 1, springs.pop)) + "px"; });`,
  },
  ...Object.fromEntries(
    ["dust", "snow", "stars", "bubbles", "confetti"].map((look) => [
      `particles, ${look}`,
      {
        body: `<canvas class="k-fill"></canvas>`,
        script: `particles("canvas", { look: "${look}", count: 60, seed: 5 });`,
      },
    ]),
  ),
  "particles, draw": {
    body: `<canvas class="k-fill"></canvas>`,
    script: `particles("canvas", { count: 40, colors: ["#f00", "#0f0"], draw(ctx, { x, y, a, color }, s, { width, u }) { ctx.fillStyle = color; ctx.fillRect((x + s * 50 * a) % width, y, 8 * u, 8 * u); } });`,
  },
  leave: {
    body: BOXES,
    duration: 3,
    script: `timeline().add(".k-card", { y: [100, 0], opacity: [0, 0.8] }, 0); leave(".k-card", { before: 1.4, x: 40, scale: 0.8, stagger: 0.2 });`,
  },
  sway: {
    body: BOXES,
    script: `timeline().add(".k-card", { y: [100, 0], rotate: [30, 4], scale: [0, 1] }, 0); sway(".k-card", { x: 6, y: 10, rotate: 3, scale: 0.02, period: 2 });`,
  },
};

for (const [name, { body, script, duration }] of Object.entries(CASES)) {
  test(`${name}: a frame is the same whichever came before`, async ({ page: tab }) => {
    const scene = await openKit(tab, page(body, script), duration ? { duration } : {});
    const frame = await scene.frame();
    const looks = await looksOf(scene, FRAMES);
    expect(new Set(looks.values()).size).toBeGreaterThan(name === "phrases" ? 3 : 4);
    for (const order of [FRAMES.toReversed(), shuffled(FRAMES)]) {
      expectSame(await looksOf(scene, order), looks);
    }
    // Nothing of that opened the scene again.
    expect(await scene.frame()).toBe(frame);
    expect(await problemsOf(scene)).toEqual([]);
  });
}

test("a scene that opens in the middle looks like one that got there", async ({ page: tab }) => {
  const html = page(
    TITLE,
    `fitText("h1"); const { chars } = splitText("h1"); timeline().add(chars, { y: [80, 0], opacity: [0, 1], delay: stagger(0.05) }, 0.2); sway("h1");`,
  );
  const one = await openKit(tab, html);
  const looks = await looksOf(one, [0, 10, 20]);
  const other = await openKit(tab, html);
  expectSame(await looksOf(other, [20]), looks);
});

test("where things are in between", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      `<div id="a" style="position:absolute;left:100px;top:100px;width:100px;height:100px"></div>${SVG}`,
      `timeline({ ease: "linear", duration: 1 }).add("#a", { x: [0, 200] }, 1).add("#a", { y: [0, 100] });
       followPath("#ball", "#wave", { duration: 1, ease: "linear" });`,
    ),
    { view: { width: 3840, height: 2160 } },
  );
  const at = () =>
    scene.read(() => {
      const { x, y } = document.querySelector("#a")!.getBoundingClientRect();
      const wave = document.querySelector<SVGPathElement>("#wave")!;
      const ball = document.querySelector("#ball")!.getBoundingClientRect();
      const end = wave.getPointAtLength(wave.getTotalLength());
      const { a, e, f } = wave.getScreenCTM()!;
      const off = [
        ball.x + ball.width / 2 - (end.x * a + e),
        ball.y + ball.height / 2 - (end.y * a + f),
      ];
      return { x, y, off: Math.hypot(...(off as [number, number])) };
    });
  await scene.seek(45);
  // 100 u is 200 pixels in a picture twice as large.
  expect(await at()).toMatchObject({ x: 300, y: 100 });
  // Without a position, one comes after the other.
  await scene.seek(75);
  expect(await at()).toMatchObject({ x: 500, y: 200 });
  expect((await at()).off).toBeLessThan(1);
});

test("every move has its time, whichever timeline it is on and whatever comes first", async ({
  page: tab,
}) => {
  const title = (script: string) =>
    page(
      `<div class="k-stage"><h1 class="k-title">标题</h1>${"<i class='dot'></i>".repeat(1000)}</div>`,
      script,
    );
  const shown = async (html: string, selector = "h1") => {
    const scene = await openKit(tab, html);
    const found: string[] = [];
    // Before, on the way in, there, on the way out, gone. Then some of them again.
    for (const at of [0, 33, 75, 123, 170, 75, 0, 33]) {
      await scene.seek(at);
      const frame = await scene.frame();
      const opacity = await frame.evaluate(
        (one) => Number(getComputedStyle([...document.querySelectorAll(one)].at(-1)!).opacity),
        selector,
      );
      found.push(opacity === 0 ? "gone" : opacity === 1 ? "there" : "between");
    }
    expect(await problemsOf(scene)).toEqual([]);
    return found.join(" ");
  };
  const WANTED = "gone between there between gone there gone between";
  const [enter, leaves] = [
    `.add(".x", { opacity: [0, 1], y: [40, 0] }, 1)`,
    `.add(".x", { opacity: [1, 0], y: [0, -40] }, 4)`,
  ].map((text) => text.replace(".x", "h1")) as [string, string];
  expect(await shown(title(`timeline()${enter}; timeline()${leaves};`))).toBe(WANTED);
  expect(await shown(title(`timeline()${leaves}; timeline()${enter};`))).toBe(WANTED);
  expect(await shown(title(`timeline()${leaves}${enter};`))).toBe(WANTED);
  expect(
    await shown(title(`scene(() => { timeline()${enter}; }); scene(() => timeline()${leaves});`))
      .then(() => "nothing said")
      .catch(String),
  ).toContain("put both in one scene()");
  // So many that anime by itself no longer looks at what else moves them.
  const dots = [enter, leaves].map((text) => text.replace('"h1"', '".dot"')).join("");
  expect(await shown(title(`timeline()${dots};`), ".dot")).toBe(WANTED);
});

test("a bar stands on its ground while it grows, wherever it grows from", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      `<svg viewBox="0 0 1920 1080" style="position:absolute;inset:0"><rect id="a" x="100" y="300" width="60" height="200" /><rect id="b" x="300" y="300" width="60" height="200" /></svg>
       <div id="c" style="position:absolute;left:500px;top:300px;width:60px;height:200px"></div>`,
      `timeline({ ease: "linear", duration: 1 })
         .add("#a", { scaleY: [0, 1], transformOrigin: "50% 100%" }, 0)
         .add("#b, #c", { scaleY: [0, 1], transformOrigin: ["50% 0%", "50% 100%"], delay: stagger(0.2) }, 0)
         .add("#a", { scaleX: [1, 0], transformOrigin: "0% 50%" }, 2);`,
    ),
  );
  const boxes = () =>
    scene.read(() =>
      [..."abc"].map((id) => {
        const { left, right, top, bottom } = document.getElementById(id)!.getBoundingClientRect();
        return [left, right, top, bottom].map(Math.round);
      }),
    );
  for (const frame of [75, 15, 24, 75, 9]) {
    await scene.seek(frame);
    const found = await boxes();
    if (frame === 75) {
      expect(found[0]).toEqual([100, 130, 300, 500]);
      continue;
    }
    for (const [index, [, , top = 0, bottom]] of found.entries()) {
      expect(bottom, `${index}, frame ${frame}`).toBe(500);
      expect(top, `${index}, frame ${frame}`).toBeGreaterThan(300);
    }
  }
  expect(await problemsOf(scene)).toEqual([]);
});

test("positions", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      BOXES,
      `const at = []; const t = timeline({ duration: 1 });
       t.add("#a", { x: [0, 1], delay: 0.5 }, 1); at.push(t.duration);
       t.add("#b", { x: [0, 1] }, "<<+=0.25"); at.push(t.duration);
       t.add("#c", { x: [0, 1] }, "<"); at.push(t.duration);
       t.label("later", "+=1").add("#a", { y: [0, 1] }, "later+=0.5"); at.push(t.duration);
       t.add(".k-card", { rotate: [0, 1] }, stagger(0.5, { start: 5 })); at.push(t.duration);
       t.add("#b", { y: [0, 1], loop: true }); t.add("#c", { y: [0, 1] }); at.push(t.duration);
       t.add("#c", { scale: [0, 1] }, "latter"); window.at = at;`,
    ),
  );
  await scene.seek(0);
  expect(await scene.read(() => (window as unknown as { at: number[] }).at)).toEqual([
    2.5, 2.75, 3.75, 6.25, 7, 8,
  ]);
  expect((await problemsOf(scene)).join()).toContain('there is no position \\"latter\\"');
});

test("lengths are in u, and words in a line move too", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      `<div id="bar" style="height:40px;width:0"></div><div id="at" style="position:absolute;left:0"></div>
       <p class="k-body">价格<span class="k-hl" id="word">翻倍</span>了</p><p><b id="gone">走</b></p>${SVG}`,
      `timeline({ duration: 1 }).add("#bar", { width: [0, 500], borderRadius: 12, opacity: [0, 1] }, 0).add("#at", { left: { to: 300 }, lineHeight: 2 }, 0)
         .add("#word", { scale: [1, 2], y: [0, -40] }, 0).add("#bar", { height: ["40px", "50px"] }, 0).add("#blob", { x: 100 }, 0);
       sway("#gone", { y: 0, x: 30 });`,
    ),
    { view: { width: 3840, height: 2160 } },
  );
  await scene.seek(0);
  const boxOf = () =>
    scene.read(() => {
      const { top, height } = document.querySelector("#word")!.getBoundingClientRect();
      return { top, height, gone: document.querySelector("#gone")!.getBoundingClientRect().x };
    });
  const before = await boxOf();
  await scene.seek(40);
  const after = await boxOf();
  expect(after.height).toBeCloseTo(before.height * 2, 0);
  expect(after.top).toBeLessThan(before.top - 80);
  expect(after.gone).not.toBeCloseTo(before.gone, 0);
  expect(
    await scene.read(() => {
      const of = (id: string) => getComputedStyle(document.querySelector(id)!);
      const { width, height, borderRadius } = of("#bar");
      return [width, height, borderRadius, of("#at").left, of("#blob").transform];
    }),
  ).toEqual(["1000px", "50px", "24px", "600px", "matrix(1, 0, 0, 1, 100, 0)"]);
  expect(await problemsOf(scene)).toEqual([]);
});

test("particles take the colors of the theme", async ({ page: tab }) => {
  for (const [look, colors] of [
    ["dust", `["var(--accent)"]`],
    ["snow", `["--accent"]`],
    ["confetti", `["color-mix(in srgb, var(--accent) 100%, white)"]`],
  ] as const) {
    const scene = await openKit(
      tab,
      page(
        `<canvas class="k-fill"></canvas>`,
        `particles("canvas", { look: "${look}", colors: ${colors} });`,
        `<style>:root { --accent: rgb(250, 40, 20); }</style>`,
      ),
    );
    await scene.seek(30);
    const [red, green, blue] = await scene.read(() => {
      const canvas = document.querySelector("canvas")!;
      const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      const sum = [0, 0, 0, 0];
      for (let at = 0; at < data.length; at += 4) {
        if (data[at + 3]! < 60) continue;
        for (const part of [0, 1, 2]) sum[part]! += data[at + part]!;
        sum[3]! += 1;
      }
      return sum.slice(0, 3).map((part) => part / sum[3]!);
    });
    expect(Math.abs(red! - 250), look).toBeLessThan(8);
    expect(Math.abs(green! - 40), look).toBeLessThan(8);
    expect(Math.abs(blue! - 20), look).toBeLessThan(8);
    expect(await problemsOf(scene)).toEqual([]);
  }
  const wrong = await openKit(
    tab,
    page(`<canvas></canvas>`, `particles("canvas", { colors: ["acent"] });`),
  );
  await wrong.seek(1);
  expect((await problemsOf(wrong)).join()).toContain("is not a color");
});

for (const shape of ["tall", "square", "wide"] as const) {
  test(`a card has room for any number, ${shape}`, async ({ page: tab }) => {
    const card = (number: string, name: string, text = "") =>
      `<div class="k-card"><p class="k-num">${number}</p><h3>${name}</h3>${text && `<p class="k-body">${text}</p>`}</div>`;
    const scene = await openKit(
      tab,
      page(
        `<div class="k-stage"><div class="k-grid">${card("1957", "第一颗卫星", "苏联发射斯普特尼克一号。")}${card("99.9%", "只有名字")}${card("3", "一位数", "说明文字")}</div></div>`,
        "",
      ),
      { view: SHAPES[shape] },
    );
    await scene.seek(0);
    const cards = await scene.read(() =>
      [...document.querySelectorAll(".k-card")].map((one) => {
        const box = (element: Element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect();
        };
        const [number, ...rest] = [...one.children].map(box) as [DOMRect, ...DOMRect[]];
        const all = one.getBoundingClientRect();
        return {
          // Boxes of text are higher than what one sees of it.
          apart: rest.every(({ left, top }) => left >= number.right || top >= number.bottom - 24),
          inside: [number, ...rest].every(
            ({ right, bottom }) => right <= all.right && bottom <= all.bottom,
          ),
          // How far the middle of the number, and that of the rest, are from the middle of the card.
          off: [number.top + number.bottom, rest[0]!.top + rest.at(-1)!.bottom].map((sum) =>
            Math.abs((sum - all.top - all.bottom) / 2),
          ),
        };
      }),
    );
    for (const { apart, inside, off } of cards) {
      expect({ apart, inside }).toEqual({ apart: true, inside: true });
      if (shape !== "wide") for (const far of off) expect(far).toBeLessThan(6);
    }
  });
}

test.describe("a parameter", () => {
  const params = [
    { id: "title", type: "text", default: "为什么天空是蓝色的？" },
    { id: "count", type: "number", default: 3 },
  ] as unknown as NonNullable<Parameters<typeof openKit>[2]>["params"] & object;
  const HTML = page(
    `<div class="k-stage"><h1 class="k-display"></h1><ul class="k-grid"></ul><p id="now"></p></div>`,
    `window.builds = 0;
     scene(() => {
      window.builds += 1;
      document.querySelector("h1").textContent = aq.param("title");
      for (let i = 0; i < aq.param("count"); i++) document.querySelector("ul").insertAdjacentHTML("beforeend", "<li class=k-card>" + Math.random().toFixed(6) + "</li>");
      fitText("h1", { max: 140 });
      const { chars } = splitText("h1", { mask: true });
      timeline().add(chars, { y: ["100%", "0%"], delay: stagger(0.04) }, 0.1).add("li", { y: [60, 0], opacity: [0, 1], delay: stagger(0.1, { from: "random" }) }, 0.4);
      connect("li:first-child", "li:last-child", { at: 0.5 });
      sway("li");
      aq.frame((seconds) => { now.textContent = aq.param("title").length + " " + seconds.toFixed(2); });
     });`,
  );
  test("that changes builds it again, just as if it had always been that", async ({
    page: tab,
  }) => {
    const scene = await openKit(tab, HTML, { params });
    await looksOf(scene, [0, 12, 40]);
    const frame = await scene.frame();
    for (const [title, count] of [
      ["停止内耗，从今天开始", 4],
      ["短", 2],
      ["为什么天空是蓝色的？", 3],
    ] as const) {
      await scene.call("channels", "layer", { "param.title": title, "param.count": count });
      await expect
        .poll(() => scene.read(() => document.querySelector("h1")!.textContent))
        .toBe(title);
      const looks = await looksOf(scene, [40, 12, 20]);
      const other = await tab.context().newPage();
      const fresh = await openKit(other, HTML, {
        params,
        values: { "param.title": title, "param.count": count },
      });
      expectSame(looks, await looksOf(fresh, [12, 20, 40]));
      await other.close();
    }
    expect(await scene.frame()).toBe(frame);
    expect(await problemsOf(scene)).toEqual([]);
  });

  test("that stays the same builds nothing again", async ({ page: tab }) => {
    const scene = await openKit(tab, HTML, { params });
    await looksOf(scene, [0, 12, 40, 3]);
    await scene.call("channels", "layer", { "param.title": "为什么天空是蓝色的？" });
    await looksOf(scene, [5, 6]);
    expect(await scene.read(() => (window as unknown as { builds: number }).builds)).toBe(1);
  });
});

test("a font that comes later has the text measured again", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      TITLE,
      `scene(() => { fitText("h1", { max: 300 }); const { lines } = splitText("h1"); timeline().add(lines, { x: [-50, 0] }); window.runs = (window.runs ?? 0) + 1; });`,
    ),
  );
  const looks = await looksOf(scene, [4, 30]);
  await scene.read(async () => {
    document.fonts.dispatchEvent(new FontFaceSetLoadEvent("loadingdone"));
    await Promise.resolve();
  });
  expect(await scene.read(() => (window as unknown as { runs: number }).runs)).toBe(2);
  expect(await (await scene.frame()).evaluate(pageAsText)).toBe(looks.get(30));
  expectSame(await looksOf(scene, [4]), looks);
});

test("what leaves is gone on the last frame, wherever the clip ends", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      BOXES,
      `timeline().add(".k-card", { opacity: [0, 1], duration: 0.2 }, 0); leave(".k-card", { stagger: 0.1 });`,
    ),
    { duration: 2 },
  );
  const shown = () =>
    scene.read(() =>
      [...document.querySelectorAll(".k-card")].map((one) => Number(getComputedStyle(one).opacity)),
    );
  await scene.seek(40);
  expect(await shown()).toEqual([1, 1, 1]);
  await scene.seek(59);
  expect(await shown()).toEqual([0, 0, 0]);
  await scene.call("duration", 4);
  await scene.seek(58);
  expect(await shown()).toEqual([1, 1, 1]);
  await scene.seek(119);
  expect(await shown()).toEqual([0, 0, 0]);
});

test("what the clip says about an element wins, and goes together with the rest", async ({
  page: tab,
}) => {
  const scene = await openKit(
    tab,
    page(
      `<h1 id="t" class="k-title">标题</h1>`,
      `timeline({ ease: "linear" }).add("#t", { opacity: [0, 1], y: [0, 100], duration: 2 }); sway("#t");`,
    ),
  );
  await scene.call("channels", "layer", { "element.t.opacity": 0.25 });
  for (const at of [30, 6, 50]) {
    await scene.seek(at);
    expect(await scene.read(() => getComputedStyle(document.querySelector("#t")!).opacity)).toBe(
      "0.25",
    );
  }
  expect(await problemsOf(scene)).toEqual([]);
});

test.describe("styles", () => {
  const colors = (scene: TestScene) =>
    scene.read(() => {
      const of = (selector: string) => getComputedStyle(document.querySelector(selector)!);
      return { page: of("html").backgroundColor, title: of("h1").color, size: of("h1").fontSize };
    });

  test("whatever the scene says wins over the kit", async ({ page: tab }) => {
    const scene = await openKit(
      tab,
      page(TITLE, "", `<style>h1 { font-size: 33px; color: rgb(1, 2, 3); }</style>`),
    );
    expect(await colors(scene)).toMatchObject({ title: "rgb(1, 2, 3)", size: "33px" });
  });

  test("code/theme.css holds in every scene", async ({ page: tab }) => {
    const own = {
      files: { "code/theme.css": `:root { --bg: rgb(9, 8, 7); --fg: rgb(200, 201, 202); }` },
    };
    const scene = await openKit(tab, page(TITLE, ""), own);
    expect(await colors(scene)).toMatchObject({
      page: "rgb(9, 8, 7)",
      title: "rgb(200, 201, 202)",
    });
    // And a scene can still differ from the rest of its project.
    const other = await openKit(
      tab,
      page(TITLE, "", `<style>:root { --bg: rgb(4, 4, 4); }</style>`),
      own,
    );
    expect(await colors(other)).toMatchObject({
      page: "rgb(4, 4, 4)",
      title: "rgb(200, 201, 202)",
    });
    expect(await problemsOf(other)).toEqual([]);
  });

  test("the background is as high as the picture, whatever is on the page", async ({
    page: tab,
  }) => {
    const scene = await openKit(tab, page(TITLE, ""));
    await scene.seek(0);
    expect(await scene.read(() => document.documentElement.offsetHeight / innerHeight)).toBe(1);
    // Ink is lighter at the top left.
    const { x, y } = (await tab.locator("iframe").first().boundingBox())!;
    const spot = (left: number, top: number) =>
      tab.screenshot({ clip: { x: x + left, y: y + top, width: 4, height: 4 } });
    expect(await spot(230, 4)).not.toEqual(await spot(1300, 800));
  });

  test("a scene over a video has no background", async ({ page: tab }) => {
    const scene = await openKit(tab, page(TITLE, "").replace("<html", `<html data-bg="none"`));
    expect((await colors(scene)).page).toBe("rgba(0, 0, 0, 0)");
  });
});

/** Titles of 4 to 24 characters, and some that are hard. */
const TITLES = [
  "量子纠缠",
  "停止内耗",
  "为什么天空是蓝色",
  "一杯咖啡的真实成本",
  "三分钟看懂量子计算机",
  "为什么我们总在深夜想吃东西？",
  "知之为知之，不知为不知，是知也。",
  "每天只睡四小时的人，后来都怎么样了？",
  "从零开始用 AI 做一条能火的短视频，只要十分钟",
  "如果地球突然停止自转，我们还能活多久？科学家这样说",
  "《三体》里的“黑暗森林”法则到底是什么？",
  "Why is the sky blue?",
];

for (const [shape, view] of Object.entries(SHAPES)) {
  test(`a title of any length fits, ${shape}`, async ({ page: tab }) => {
    const scene = await openKit(
      tab,
      page(
        `<div class="k-stage k-center"><h1 class="k-display"></h1><p class="k-body">一行说明文字</p></div>`,
        `window.look = (text) => {
          const h1 = document.querySelector("h1");
          h1.removeAttribute("data-k-text"); h1.removeAttribute("style"); h1.textContent = text;
          const size = fitText(h1);
          const { words } = splitText(h1);
          const rows = Map.groupBy(words, (word) => Math.round(word.getBoundingClientRect().top));
          const u = Math.min(innerWidth, innerHeight) / 1080;
          const box = h1.getBoundingClientRect();
          return {
            size,
            rows: [...rows.values()].map((row) => row.map((word) => word.textContent).join("")),
            wide: Math.max(...[...rows.values()].map((row) => row.at(-1).getBoundingClientRect().right - row[0].getBoundingClientRect().left)) / u,
            // A word on two lines is higher than one line.
            torn: words.filter((word) => word.getBoundingClientRect().height > size * u * 1.6).length,
            out: words.filter((word) => { const { left, right } = word.getBoundingClientRect(); return left < 0 || right > innerWidth; }).length,
            full: document.querySelector(".k-stage").scrollHeight > document.querySelector(".k-stage").clientHeight + 1,
          };
        };`,
      ),
      { view },
    );
    await scene.seek(0);
    const frame = await scene.frame();
    for (const title of TITLES) {
      const look = await frame.evaluate(
        (text) =>
          (
            window as unknown as {
              look(text: string): {
                size: number;
                rows: string[];
                wide: number;
                torn: number;
                out: number;
                full: boolean;
              };
            }
          ).look(text),
        title,
      );
      const said = `${title} → ${look.rows.join(" / ")} (${look.size}, ${Math.round(look.wide)})`;
      expect(look, said).toMatchObject({ torn: 0, out: 0, full: false });
      expect(look.rows.length, said).toBeLessThanOrEqual(shape === "tall" ? 3 : 2);
      expect(look.size, said).toBeGreaterThanOrEqual(shape === "wide" ? 100 : 64);
      for (const row of look.rows) {
        expect(row, said).not.toMatch(/^[，。！？：；、）》”…,.!?]/u);
        expect(row, said).not.toMatch(/[（《“]$/u);
        if (look.rows.length > 1) expect([...row].length, said).toBeGreaterThan(1);
      }
    }
    expect(await problemsOf(scene)).toEqual([]);
  });
}

test("lines that somebody wrote do not make a title small", async ({ page: tab }) => {
  for (const shape of ["wide", "square", "tall"] as const) {
    const scene = await openKit(
      tab,
      page(
        `<div class="k-stage"><h1 class="k-title"></h1></div>`,
        `window.sizes = ["第一步：收集\\n第二步：整理\\n第三步：输出", "第一步：收集<br>第二步：整理<br>第三步：输出", "\\n  为什么天空是蓝色\\n  ", "为什么天空是蓝色"].map((html) => {
          const h1 = document.querySelector("h1"); h1.removeAttribute("style"); h1.innerHTML = html;
          const size = fitText(h1); return [size, h1.offsetHeight]; });`,
      ),
      { view: SHAPES[shape] },
    );
    await scene.seek(0);
    const [breaks, tags, around, plain] = (await scene.read(
      () => (window as unknown as { sizes: [number, number][] }).sizes,
    )) as [[number, number], [number, number], [number, number], [number, number]];
    expect(breaks[0], shape).toBeGreaterThan(120);
    expect(tags, shape).toEqual(breaks);
    // The breaks around it are only how the file is written.
    expect(around, shape).toEqual(plain);
  }
});

test("a list of titles is one size, and all of them are taken apart", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      `<div class="k-split"><p class="line">短</p><p class="line">一行长得多的文字放在这里</p></div>`,
      `window.size = fitText(".line", { lines: 1 }); const { chars, words, lines } = splitText(".line", { mask: true });
       window.found = [chars.length, lines.length, words.length > 2, [...document.querySelectorAll(".line")].map((one) => getComputedStyle(one).fontSize)];`,
    ),
  );
  await scene.seek(0);
  const { size, found } = await scene.read(() => {
    const made = window as unknown as { size: number; found: unknown[] };
    return { size: made.size, found: made.found };
  });
  expect(size).toBeLessThan(100);
  expect(found).toEqual([13, 2, true, [`${size}px`, `${size}px`]]);
  expect(await problemsOf(scene)).toEqual([]);
});

test("a title does not get small for what it cannot help, and somebody says so", async ({
  page: tab,
}) => {
  const rows = '<p class="k-body">一条内容</p>'.repeat(14);
  const scene = await openKit(
    tab,
    page(
      `<div class="k-stage"><h1 class="k-display">本周热门话题</h1>${rows}</div>`,
      `window.size = fitText("h1");`,
    ),
  );
  await scene.seek(0);
  expect(await scene.read(() => (window as unknown as { size: number }).size)).toBe(180);
  const said = await problemsOf(scene);
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/\d+ u too high/);
});

test("a title is as large as it was when it is measured again while things are moving", async ({
  page: tab,
}) => {
  // What a frame writes has everything measured once more, and by then the letters are on their way.
  const sizes: string[] = [];
  for (const frame of ["", `aq.frame((s) => { document.querySelector("#n").textContent = s; });`]) {
    const scene = await openKit(
      tab,
      page(
        `<div class="k-stage"><h1 class="k-display">十个字的标题正好放得下</h1><p id="n">0</p><div class="k-card">一</div></div>`,
        `scene(() => { fitText("h1", { min: 50 }); const { chars } = splitText("h1");
          timeline().add(chars, { y: ["130%", 0], delay: stagger(0.05) }).add(".k-card", { y: [900, 0] }).add("h1", { x: [-80, 0] }); ${frame} });`,
      ),
    );
    for (const at of [0, 60]) {
      await scene.seek(at);
      sizes.push(await scene.read(() => getComputedStyle(document.querySelector("h1")!).fontSize));
    }
    expect(await problemsOf(scene)).toEqual([]);
  }
  expect(Number.parseFloat(sizes[0]!)).toBeGreaterThan(100);
  expect(new Set(sizes).size, sizes.join(" ")).toBe(1);
});

test("letters that are higher than their line do not make a stage too full", async ({
  page: tab,
}) => {
  const last = (style: string) =>
    page(
      `<div class="k-stage" style="justify-content:end"><h1 class="k-display">标题</h1><p style="font-size:240px;${style}">最后</p></div>`,
      `window.size = fitText("h1");`,
    );
  const sizeOf = (scene: TestScene) =>
    scene.read(() => (window as unknown as { size: number }).size);
  const tight = await openKit(tab, last("line-height:1"));
  await tight.seek(0);
  // This is only about something if they are.
  const over = () => {
    const stage = document.querySelector(".k-stage")!;
    return stage.scrollHeight - stage.clientHeight;
  };
  expect(await tight.read(over)).toBeGreaterThan(1);
  expect(await sizeOf(tight)).toBe(180);
  expect(await problemsOf(tight)).toEqual([]);

  // Text that runs out of a box that is too low for it is still too much.
  const low = await openKit(tab, last("line-height:1;height:100px"));
  await low.seek(0);
  const said = await problemsOf(low);
  expect(said).toHaveLength(1);
  expect(said[0]).toMatch(/1[34]\d u too high/);
});

test("running text breaks between words, and what is in it stays", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      `<p class="k-body" style="width:330px">浏览器会在<b id="b">任何两个字</b>之间断行，所以“天空”会被拆开。</p>
       <h2 class="k-title">第一行<br>第<em>二</em>行 A<b>B</b></h2>`,
      `const { chars, words, lines } = splitText("h2"); window.found = [chars.length, words.length, lines.map((line) => line.textContent), document.querySelector("h2").innerHTML.includes("<em>"), document.querySelector("h2").dataset.kText];`,
    ),
  );
  await scene.seek(0);
  const { rows, inside, found } = await scene.read(() => {
    const p = document.querySelector("p")!;
    const tops: string[] = [];
    let last = -1;
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode as Text;
      for (let at = 0; at < text.length; at += 1) {
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + 1);
        const { top } = range.getBoundingClientRect();
        if (Math.abs(top - last) > 5) tops.push("");
        last = top;
        tops.push(`${tops.pop()}${text.data[at]}`);
      }
    }
    return {
      rows: tops,
      inside: p.contains(document.querySelector("#b")),
      found: (window as unknown as { found: unknown[] }).found,
    };
  });
  expect(inside).toBe(true);
  expect(rows.length).toBeGreaterThan(2);
  for (const row of rows) expect(row, rows.join(" / ")).not.toMatch(/^[，。”]/u);
  for (const word of ["浏览器", "两个", "之间", "断行", "所以", "天空"]) {
    expect(
      rows.some((row) => row.includes(word)),
      `${word} in ${rows.join(" / ")}`,
    ).toBe(true);
  }
  expect(found.slice(2)).toEqual([["第一行", "第二行 AB"], true, "第一行第二行 AB"]);
});

test("mistakes are said in the words of the scene, and do not stop it", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      `<h1 id="title">标题</h1><p id="p">在</p>`,
      `splitText("title"); timeline().add(".nope", { opacity: [0, 1] }).add("#p", { opacity: [0, 1], duration: 800 }).add("#p", { x: 1, ease: "easeOut" });
       drawPath("#p"); particles("#p"); countUp("#n", { to: 3 }); camera(); window.done = true;`,
    ),
  );
  await scene.seek(1);
  expect(await scene.read(() => (window as unknown as { done?: boolean }).done)).toBe(true);
  const said = (await problemsOf(scene)).join("\n");
  for (const part of [
    "did you mean",
    "#title",
    ".nope",
    "0.8",
    "easeOut",
    "is not a line",
    "is not a <canvas>",
    "#n",
    ".k-world",
  ]) {
    expect(said).toContain(part);
  }
});

test("nothing in the kit runs by itself", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(
      `${TITLE}<canvas class="k-fill"></canvas>`,
      `timeline().add("h1", { x: [0, 100], loop: true }); sway("h1"); particles("canvas"); window.after = asked.length;`,
      `<script>window.asked = []; for (const name of ["requestAnimationFrame", "setInterval", "setTimeout"]) { const real = window[name]; window[name] = (...args) => { asked.push(name); return real(...args); }; }</script>`,
    ),
  );
  await looksOf(scene, [0, 20, 5]);
  expect(await scene.read(() => (window as unknown as { asked: string[] }).asked)).toEqual([]);
});

test("the kit is small, and has what its types say", async ({ page: tab }) => {
  const code = await kit();
  const size = gzipSync(code, { level: 9 }).length;
  console.log(`aq/kit: ${code.length} bytes, ${size} with gzip`);
  expect(size).toBeLessThan(60 * 1024);
  const types = readFileSync(new URL("../src/kit/kit.d.ts", import.meta.url), "utf8");
  const promised = [...types.matchAll(/^ {2}export (?:function|const) (\w+)/gm)].map(
    ([, name]) => name,
  );
  const scene = await openKit(tab, page("", `window.names = Object.keys(kit);`));
  await scene.seek(0);
  const names = await scene.read(() => (window as unknown as { names: string[] }).names);
  expect(names.toSorted()).toEqual([...new Set(promised)].toSorted());
});

test("arrows end at their boxes, also with something in between that every frame writes", async ({
  page: tab,
}) => {
  const scene = await openKit(
    tab,
    page(
      `<div class="k-stage"><div id="a" class="k-card">一</div><p id="now" class="k-body"></p><div id="b" class="k-card">二</div></div>`,
      `scene(() => { connect("#a", "#b", { duration: 0.5 }); aq.frame((s) => { now.textContent = s.toFixed(2); }); });`,
    ),
  );
  await scene.seek(30);
  const { from, to, start, end } = await scene.read(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const line = document.querySelector<SVGPathElement>(".k-link path")!;
    const matrix = line.getScreenCTM()!;
    const at = (long: number) => line.getPointAtLength(long).matrixTransform(matrix).y;
    return {
      from: box("#a").bottom,
      to: box("#b").top,
      start: at(0),
      end: at(line.getTotalLength()),
    };
  });
  // 14 u away from each, in a picture of 1080.
  expect(start - from).toBeCloseTo(14, 0);
  expect(to - end).toBeCloseTo(14, 0);
});
