import { expect, test } from "@playwright/test";
import { differences, openKit, pageAsText, problemsOf, shuffled } from "./support.ts";

/** A page that only has attributes, and one that does the same with calls. */
const KIT = `<script type="module">import "aq/kit";</script>`;
const page = (body: string, script = KIT) =>
  `<!doctype html><html data-theme="ink"><head></head><body>${body}${script}</body></html>`;
const code = (script: string) =>
  `<script type="module">import { scene, timeline, stagger, spring, springs, splitText, fitText, countUp, drawPath, followPath, sway } from "aq/kit";
   scene(() => { ${script} });</script>`;

const FRAMES = [0, 3, 8, 14, 24, 40, 75, 86];
const DURATION = 3;
const END = DURATION - 0.54;

const CARDS = `<div class="k-card" id="a">一</div><div class="k-card" id="b">二</div><div class="k-card" id="c">三</div>`;
const SVG = (drawn: string, ball: string) => `<svg viewBox="0 0 800 400" width="800">
  <path id="road" class="k-path" ${drawn} d="M50 100 C200 0 300 300 700 300" /><circle id="ball" ${ball} r="20" fill="red" /></svg>`;

/** The attributes, the same page without them, and the calls that do the same. */
const PAIRS: Readonly<Record<string, readonly [string, string, string]>> = {
  "each kind of entrance, one after the other": [
    ["rise", "fade", "left", "right", "pop", "wipe", "blur"]
      .map((kind) => `<p id="${kind}" data-in="${kind}">${kind}</p>`)
      .join(""),
    ["rise", "fade", "left", "right", "pop", "wipe", "blur"]
      .map((kind) => `<p id="${kind}">${kind}</p>`)
      .join(""),
    `const o = { opacity: [0, 1] };
     timeline().add("#rise", { y: [50, 0], ...o }, 0).add("#fade", o, 0.15).add("#left", { x: [-70, 0], ...o }, 0.3)
       .add("#right", { x: [70, 0], ...o }, 0.45).add("#pop", { scale: [0.6, 1], ...o, ease: springs.pop }, 0.6)
       .add("#wipe", { clipPath: ["inset(-50% 100% -50% 0%)", "inset(-50% -20% -50% -20%)"] }, 0.75)
       .add("#blur", { filter: ["blur(18px)", "blur(0px)"], ...o }, 0.9);`,
  ],
  "times, eases and ways out": [
    `<p id="a" data-in="rise" data-at="0.4" data-for="1.2" data-ease="outBack" data-out="left">一</p>
     <p id="b" style="opacity:0.6" data-in="fade" data-at="+300ms" data-out="fade">二</p><p id="c" data-in="pop" data-for="1" data-out="wipe">三</p>`,
    `<p id="a">一</p>
     <p id="b" style="opacity:0.6">二</p><p id="c">三</p>`,
    `const t = timeline(); t.add("#a", { y: [50, 0], opacity: [0, 1], duration: 1.2, ease: "outBack" }, 0.4)
       .add("#b", { opacity: [0, 0.6] }, 0.7).add("#c", { scale: [0.6, 1], opacity: [0, 1], ease: spring({ bounce: 0.35, duration: 1 }) }, 0.85);
     const out = { duration: 0.5, ease: "inCubic" };
     t.add("#a", { x: [0, -70], opacity: [1, 0], ...out }, ${END}).add("#b", { opacity: [0.6, 0], ...out }, ${END})
       .add("#c", { clipPath: ["inset(-50% -20% -50% -20%)", "inset(-50% 0% -50% 100%)"], ...out }, ${END});`,
  ],
  "text in pieces, and a list": [
    `<div class="k-stage"><h1 class="k-title" id="t" data-fit="70" data-in="rise" data-split="char">为什么天空是蓝色的？</h1>
     <p class="k-body" id="p" data-in="blur" data-split="word" data-stagger="0.03">因为光会散射。</p><div class="k-grid" id="g" data-in="pop" data-stagger="0.1">${CARDS}</div></div>`,
    `<div class="k-stage"><h1 class="k-title" id="t">为什么天空是蓝色的？</h1>
     <p class="k-body" id="p">因为光会散射。</p><div class="k-grid" id="g">${CARDS}</div></div>`,
    `fitText("#t", { max: 70 }); timeline().add(splitText("#t").chars, { y: ["0.7em", 0], opacity: [0, 1], delay: stagger(0.05) }, 0)
       .add(splitText("#p").words, { filter: ["blur(18px)", "blur(0px)"], opacity: [0, 1], delay: stagger(0.03) }, 0.15)
       .add("#g > *", { scale: [0.6, 1], opacity: [0, 1], ease: springs.pop, delay: stagger(0.1) }, 0.3);`,
  ],
  "lines, ways, numbers and what never stops": [
    `${SVG('data-draw data-for="0.9"', 'data-along="#road" data-at="0.2" data-for="1"')}
     <b id="n" class="k-num" data-count data-at="0.5">约 128,400 人</b><b id="y" class="k-num" data-count data-from="1900">1957</b><b id="z" data-count="4.2" data-for="0.5"></b>
     <i id="f" data-loop="float">浮</i><i id="u" data-loop="pulse">动</i><i id="s" data-loop="spin" data-period="4">转</i>`,
    `${SVG("", "")}
     <b id="n" class="k-num">约 128,400 人</b><b id="y" class="k-num">1957</b><b id="z"></b>
     <i id="f">浮</i><i id="u">动</i><i id="s">转</i>`,
    `drawPath("#road", { duration: 0.9 }); followPath("#ball", "#road", { at: 0.2, duration: 1 });
     countUp("#n", { to: 128400, at: 0.5, prefix: "约 ", suffix: " 人" }); countUp("#y", { from: 1900, to: 1957, at: 0.65, separator: "" });
     countUp("#z", { to: 4.2, at: 0.8, duration: 0.5 });
     sway("#f"); sway("#u", { scale: 0.04, period: 2.5 }); timeline({ ease: "linear", duration: 4 }).add("#s", { rotate: [0, 360], loop: true }, 0);`,
  ],
};

/** The attributes themselves, and what tells the undone `style` of one page from the other. */
const plain = (look: string) => look.replaceAll(/;data-(?!k-)[\w-]+=[^;\n]*/g, "");

for (const [name, [attributes, without, script]] of Object.entries(PAIRS)) {
  test(`${name}: the same as with calls, in any order of frames`, async ({ page: tab }) => {
    const looks = async (html: string, frames: readonly number[]) => {
      const scene = await openKit(tab, html, { duration: DURATION });
      const found = new Map<number, string>();
      for (const at of [...frames, ...shuffled(frames)]) {
        await scene.seek(at);
        const look = plain(await scene.read(pageAsText));
        const before = found.get(at) ?? look;
        expect(differences(before, look), `frame ${at}, again`).toEqual([]);
        found.set(at, look);
      }
      expect(await problemsOf(scene)).toEqual([]);
      return found;
    };
    const calls = await looks(page(without, code(script)), FRAMES);
    const said = await looks(page(attributes), FRAMES);
    expect(new Set(calls.values()).size).toBeGreaterThan(5);
    for (const at of FRAMES) {
      // The attributes of an element can be the same in another order.
      const found = differences(calls.get(at), said.get(at)).filter((one) => !/: {2}→ $/.test(one));
      expect(found, `frame ${at}`).toEqual([]);
    }
  });
}

test("goes with code for the same elements, with params and with the length of the clip", async ({
  page: tab,
}) => {
  const html = page(
    `<div class="k-stage"><h1 class="k-title" id="t" data-param="title" data-in="rise" data-split="char"></h1><ul id="list" data-in="left" data-stagger="0.1" data-out="fade"></ul></div>`,
    code(
      `for (const one of aq.param("rows").split(",")) { const li = document.createElement("li"); li.textContent = one; list.append(li); }
       timeline().add("#list > *", { x: [0, 30, 0], duration: 0.4 }, 1.5);`,
    ),
  );
  const params = [
    { id: "title", name: "标题", type: "text", default: "天空" },
    { id: "rows", name: "行", type: "text", default: "一,二" },
  ] as const;
  const values = { "param.title": "大海", "param.rows": "甲,乙,丙" };
  const later = await openKit(tab, html, { params, duration: 3 });
  const looks = new Map<number, string>();
  const frames = [0, 10, 48, 70, 80, 100, 119];
  await later.seek(20);
  await later.call("channels", "layer", values);
  await later.call("duration", 4);
  for (const at of frames) {
    await later.seek(at);
    looks.set(at, await later.read(pageAsText));
  }
  expect(await later.read(() => document.querySelector("#t")!.textContent)).toBe("大海");
  expect(await problemsOf(later)).toEqual([]);
  // Just as if it had always been that.
  const fresh = await openKit(tab, html, { params, values, duration: 4 });
  for (const at of frames) {
    await fresh.seek(at);
    expect(differences(looks.get(at), await fresh.read(pageAsText)), `frame ${at}`).toEqual([]);
  }
  const opacity = await fresh.read(
    () => getComputedStyle(document.querySelector("#list")!).opacity,
  );
  expect(Number(opacity)).toBeLessThan(0.05);
});

test("what somebody set in the editor stays, and a transform of the page does too", async ({
  page: tab,
}) => {
  const scene = await openKit(
    tab,
    page(
      `<style>#m { position: absolute; left: 50%; top: 50%; width: 200px; height: 100px; transform: translate(-50%, -50%); }</style>
       <p id="a" data-in="fade" data-at="0.5">一</p><div id="m" data-in="rise"></div>
       <div style="position:absolute;left:400px;top:0;width:50px;height:50px;transform:translateX(-50%)" id="i" data-in="pop"></div>`,
    ),
    { values: { "element.a.opacity": 0.4 } },
  );
  await scene.seek(3);
  expect(await scene.read(() => getComputedStyle(document.querySelector("#a")!).opacity)).toBe(
    "0.4",
  );
  await scene.seek(60);
  const at = await scene.read(() =>
    ["#m", "#i"].map((id) => {
      const { x, y } = document.querySelector(id)!.getBoundingClientRect();
      return [Math.round(x), Math.abs(Math.round(y))];
    }),
  );
  expect(at).toEqual([
    [860, 490],
    [375, 0],
  ]);
  expect(await problemsOf(scene)).toEqual([]);
});

test("the ball hops when it gets to the end of its way, and lies still", async ({ page: tab }) => {
  const scene = await openKit(
    tab,
    page(SVG("data-draw", 'data-along="#road" data-at="0" data-for="1" data-settle="90"')),
  );
  const heights: number[] = [];
  for (const at of [30, 34, 36, 48, 75, 89]) {
    await scene.seek(at);
    heights.push(
      await scene.read(() => {
        const { y, height } = document.querySelector("#ball")!.getBoundingClientRect();
        return Math.round(y + height / 2);
      }),
    );
  }
  const [arrived = 0, ...after] = heights;
  expect(Math.min(...after)).toBeLessThan(arrived - 60);
  expect(after.at(-1)).toBe(arrived);
  expect(await problemsOf(scene)).toEqual([]);
});

test("a value that is not one is told with those there are", async ({ page: tab }) => {
  const cases: readonly (readonly [string, string])[] = [
    [
      `<p id="x" data-in="slide">字</p>`,
      `<p id="x"> data-in="slide": it takes rise, fade, left, right, pop, wipe, blur`,
    ],
    [
      `<p data-in="rise" data-split="letters">字</p>`,
      `data-split="letters": it takes char, word, line`,
    ],
    [`<p data-in="rise" data-at="soon">字</p>`, `data-at="soon": it takes seconds`],
    [`<p data-in="rise" data-for="600">字</p>`, `for 600 ms write 0.6`],
    [`<p data-in="rise" data-ease="bouncy-out">字</p>`, `there is no ease "bouncy-out"`],
    [`<p data-in="rise" data-delay="1">字</p>`, `data-delay does nothing; write data-at`],
    [`<p data-split="char">字</p><p data-in="fade"></p>`, `data-split goes with data-in`],
    [
      `<p data-in="rise" data-stagger="0.1">字</p>`,
      `for its text add data-split="char", "word" or "line"`,
    ],
    [`<p data-loop="shake">字</p>`, `data-loop="shake": it takes float, pulse, spin`],
    [`<p data-count>字</p>`, `data-count: there is no number in its text`],
    [
      `<p data-param="titel">字</p>`,
      `data-param="titel": it takes the id of a param of scene.json`,
    ],
    [`<i data-along="#rode">字</i>`, `data-along="#rode": it takes the path it follows`],
    [`<p data-draw>字</p>`, `data-draw: there is no line of SVG in it`],
  ];
  for (const [body, said] of cases) {
    const scene = await openKit(tab, page(body));
    await scene.seek(0);
    const problems = (await scene.problems()).map((problem) => JSON.stringify(problem));
    expect(problems.join("\n").replaceAll('\\"', '"'), body).toContain(said);
  }
});
