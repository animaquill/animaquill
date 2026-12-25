import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { IN_GUIDE, IN_PAGES, type Shown } from "../../scene-kit/e2e/shown.ts";
import { TEMPLATES } from "../../scene-kit/src/templates.ts";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  isConnectionTest,
  openWork,
} from "./ai-support.ts";
import {
  GOOD_KIT,
  GOOD_PLAIN,
  GOOD_SKY,
  GOOD_SKY_PORTRAIT,
  GOOD_TRICKS,
  KIT_FILES,
  SKY_FILES,
  T,
  doc,
} from "./look-samples.ts";
import { canCapture, importFolder, projectFolder, type SceneClip } from "./scene-support.ts";
import { dirOf, sceneBothThemes } from "./shots-support.ts";
import { content, expect, showTab, test } from "./support.ts";

/**
 * What AI is told of the scenes it wrote: errors of the code and what is wrong with the picture,
 * from the frames themselves; nothing at all of scenes that look as they should; and the same
 * things in the list of problems and on the card of the turn.
 */

test.use({ withProject: false });
test.beforeEach(() => {
  test.skip(!canCapture, "a picture of a scene takes a browser that can capture one");
});

const KEY = "sk-ant-test-0123456789abcdefSECRET";
/** Where the pictures for people to check go. */
const SHOTS = "ai-eyes";
const chat = (page: Page) => content(page, "chat");

interface Step {
  readonly name: string;
  readonly input: Record<string, unknown>;
}

/** The words of the last results in a request, as the model gets them. */
function resultsIn(body: string): string {
  const { messages } = JSON.parse(body) as {
    messages: { role: string; content: string | { type: string; content?: unknown }[] }[];
  };
  const last = messages.at(-1)?.content;
  if (!Array.isArray(last)) return "";
  return last
    .filter(({ type }) => type === "tool_result")
    .map(({ content: parts }) =>
      Array.isArray(parts)
        ? parts.map((part) => (part as { text?: string }).text ?? "").join("\n")
        : String(parts),
    )
    .join("\n");
}

/** A model that makes one call after the other and then says it is done; the results, in order. */
async function talk(page: Page, steps: readonly Step[], timeout = 120_000): Promise<string[]> {
  const results: string[] = [];
  let at = 0;
  await page.unroute(ANTHROPIC);
  await page.route(ANTHROPIC, async (route) => {
    const headers = { "content-type": "text/event-stream", "access-control-allow-origin": "*" };
    if (isConnectionTest(route)) {
      await route.fulfill({ status: 200, headers, body: anthropicSays("OK") });
      return;
    }
    if (at > 0) results.push(resultsIn(route.request().postData() ?? "{}"));
    const step = steps[at];
    at += 1;
    await route.fulfill({
      status: 200,
      headers,
      body: step
        ? anthropicCalls([step]).replaceAll("toolu_", `toolu_${Date.now()}_${at}_`)
        : anthropicSays("做完了。"),
    });
  });
  const answers = await chat(page).getByTestId("chat-answer").count();
  const box = chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
  await box.fill("看看");
  await box.press("Enter");
  await expect(chat(page).getByTestId("chat-answer")).toHaveCount(answers + 1, { timeout });
  await expect(chat(page).getByTestId("chat-answer").last()).toHaveText("做完了。", { timeout });
  await expect.poll(() => results.length).toBe(steps.length);
  return results;
}

interface Film {
  /** What else their `scene.json` says. */
  readonly manifests?: Parameters<typeof projectFolder>[3];
  /** Where they are, one after the other without it. */
  readonly clips?: readonly SceneClip[];
  readonly scenes: Readonly<Record<string, string>>;
  readonly files?: Readonly<Record<string, string>>;
  /** How long each scene is on, in seconds. */
  readonly each?: number;
  readonly upright?: boolean;
}

/** Opens a film of scenes one after the other, with a model to talk to. */
async function open(
  page: Page,
  { scenes, files = {}, each = 5, upright, clips, manifests }: Film,
): Promise<void> {
  const names = Object.keys(scenes);
  const folder = projectFolder(
    Object.fromEntries(names.map((name) => [name, { "index.html": scenes[name] as string }])),
    clips ??
      names.map((scene, index) => ({
        scene,
        start: String(index * each),
        duration: String(each),
      })),
    upright ? { id: "portrait", name: "竖屏", width: 1080, height: 1920, fps: "30" } : undefined,
    manifests,
  );
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await importFolder(page, folder);
  await addAnthropic(page, KEY, "claude-test");
  await closeSettings(page);
  await showTab(page, "chat");
}

/** The lines a result has of what is wrong, without the first frame, which is empty in some. */
function wrongIn(text: string): string[] {
  const lines = text.split("\n");
  const found: string[] = [];
  for (const [index, line] of lines.entries()) {
    if (!/^(code problems|picture issues)/.test(line) || line.includes(": none")) continue;
    for (const each of lines.slice(index + 1)) {
      if (!/^([EWC] |- t=|- and )/.test(each)) break;
      if (!each.startsWith("- t=0 the picture is one flat")) found.push(each);
    }
  }
  return found;
}

/** Some of a set of scenes: a check runs so many in its time. */
const part = (from: number, to: number) =>
  Object.fromEntries(Object.entries(GOOD_TRICKS).slice(from, to));

type Manifests = NonNullable<Film["manifests"]>;
type Params = Manifests[string]["params"];

/** Scenes as the manual shows them, with the params that go into their `scene.json`. */
const shown = (scenes: readonly Shown[]): Film => ({
  scenes: Object.fromEntries(scenes.map(({ html }, index) => [`shown${index + 1}`, html])),
  manifests: Object.fromEntries(
    scenes.map(({ params }, index) => [
      `shown${index + 1}`,
      { params: params.map((param) => ({ name: param.id, ...param })) as Params },
    ]),
  ),
});
const MANUAL = shown([...IN_GUIDE, ...IN_PAGES]);

const templateFile = (id: string, name: string) =>
  readFileSync(new URL(`../../scene-kit/templates/${id}/${name}`, import.meta.url), "utf8");
const READY: Film = {
  scenes: Object.fromEntries(TEMPLATES.map(({ id }) => [id, templateFile(id, "index.html")])),
  files: Object.fromEntries(
    TEMPLATES.flatMap(({ id, files }) =>
      files.map((name) => [`scenes/${id}/${name}`, templateFile(id, name)]),
    ),
  ),
  manifests: Object.fromEntries(
    TEMPLATES.map(({ id, manifest }) => [id, { params: manifest.params as unknown as Params }]),
  ),
};

const FILMS: Readonly<Record<string, Film>> = {
  plain: { scenes: GOOD_PLAIN },
  sky: { scenes: GOOD_SKY, files: SKY_FILES },
  "sky upright": { scenes: GOOD_SKY_PORTRAIT, files: SKY_FILES, upright: true },
  "tricks, 1": { scenes: part(0, 8) },
  "tricks, 2": { scenes: part(8, 16) },
  "tricks, 3": {
    scenes: part(16, 24),
    manifests: {
      still: { params: [{ id: "title", name: "标题", type: "text", default: "静态的标题" }] },
    },
  },
  kit: { scenes: GOOD_KIT, files: KIT_FILES },
  "the manual": MANUAL,
  "the manual upright": { ...MANUAL, upright: true },
  templates: READY,
  "templates upright": { ...READY, upright: true },
};

for (const [name, film] of Object.entries(FILMS)) {
  test(`nothing is said of scenes that look as they should: ${name}`, async ({ page }) => {
    test.setTimeout(300_000);
    await open(page, film);
    const count = Object.keys(film.scenes).length;
    const length = count * (film.each ?? 5);
    const times = (from: number, step: number) =>
      Array.from({ length: 8 }, (_, index) =>
        String(Math.round((from + index * step) * 1000) / 1000),
      );
    const steps: Step[] = [
      // Letters on their way in, a little after each scene starts, and the end of each.
      ...Array.from({ length: count }, (_, index) => ({
        name: "aq_render_frames",
        input: { times: [...times(index * 5, 0.37).slice(0, 7), String(index * 5 + 4.9)] },
      })),
      {
        name: "aq_render_frames",
        input: { range: { from: "0", to: String(length) }, count: Math.min(24, count * 4) },
      },
      { name: "aq_check_run", input: { run: "all", checks: ["problems"] } },
    ];
    const results = await talk(page, steps, 240_000);
    const wrong = results.slice(0, -1).flatMap(wrongIn);
    expect(wrong).toEqual([]);
    const check = results.at(-1) as string;
    expect(check).toContain(`ran ${count} scenes at ${count * 3} moments`);
    // The timeline of the sample is longer than its scenes, which is what it says; nothing else.
    const listed = check.split("\n").filter((line) => /^[EWC] /.test(line));
    expect(listed.filter((line) => !/^W tail-empty|^C picture-empty/.test(line))).toEqual([]);
  });
}

const BAD = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#123;color:#fff;font:80px sans-serif">
<h1 style="position:absolute;left:60px;top:300px;margin:0;width:700px">重叠的标题重叠的标题</h1>
<p style="position:absolute;left:60px;top:360px;margin:0">压在上面的说明文字</p>
<p style="position:absolute;left:60px;top:1080px;font-size:14px;color:#234">看不清的小字</p>
<div style="position:absolute;left:60px;top:1200px;width:400px;overflow:hidden;white-space:nowrap">这一行字比它的框长出很多</div>
<p style="position:absolute;right:0;top:1500px;margin:0">贴着右边</p>
<script type="module">import {x} from "../../code/nope.js";x()</script></body></html>`;
const THROWS = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#123}</style></head><body>
<canvas id="c" width="1080" height="1920"></canvas>
<script>
const g=document.getElementById("c").getContext("2d");
aq.frame((t)=>{
  g.fillStyle="#fff";
  g.fillRect(200,300,400,400);
  drawEye(g,t);
});
</script></body></html>`;

/** The browser says what the code of these scenes throws, which is what they are for. */
function expected(problems: string[]) {
  const others = problems.filter((text) => !/drawEye|nope\.js|Failed to load resource/.test(text));
  problems.splice(0, problems.length, ...others);
}

test("tells what is wrong with a scene, from its code and from its picture", async ({
  page,
  problems,
}) => {
  test.setTimeout(240_000);
  await open(page, { scenes: { bad: BAD, throws: THROWS }, upright: true });
  const [bad = "", throws = "", check = "", again = ""] = await talk(page, [
    { name: "aq_render_frames", input: { times: ["2"] } },
    { name: "aq_render_frames", input: { times: ["7"] } },
    { name: "aq_check_run", input: { run: "all" } },
    { name: "aq_check_run", input: {} },
  ]);
  // A file the project does not have, two lines on each other, letters of 14 in the color of the
  // background, a line longer than its box, and one at the very edge.
  expect(bad).toMatch(/^E scene-\w+ .*nope\.js/m);
  expect(bad).toMatch(/^- t=2 text "重叠的标题.*lie on each other: \d+%/m);
  expect(bad).toMatch(/^- t=2 text "看不清的小字".* is 14 units high/m);
  expect(bad).toMatch(/^- t=2 text "看不清的小字".* has contrast 1\.\d/m);
  expect(bad).toMatch(/^- t=2 text "这一行字.* is cut off by .*\d+% of it does not show/m);
  expect(bad).toMatch(/^- t=2 text "贴着右边".* ends 0 units from the right edge/m);
  // A name nobody defined: which, and where; the picture comes all the same.
  expect(throws).toMatch(/^E scene-error .*scenes\/throws\/index\.html:8.*drawEye is not defined/m);
  expect(throws).toContain("picture issues: none");
  expect(check).toMatch(/ran 2 scenes at 6 moments/);
  expect(check).toMatch(/drawEye is not defined/);
  expect(check).toMatch(/text-overlap/);
  expect(check).toMatch(/tail-empty .*content ends at 10 and the timeline is 30 long: 20 s/);
  expect(again).toContain("no changed code to run");
  expect(again).toMatch(/text-overlap/);
  // People see the same in the list of problems, and the card does not call it fine.
  await showTab(page, "problems");
  const list = content(page, "problems");
  await expect(list.getByText(/文字“重叠的标题.*叠在一起/)).toBeVisible();
  await expect(list.getByText(/drawEye is not defined/)).toBeVisible();
  await expect(
    list.getByText(/内容到 10 秒就结束了，时间轴长 30 秒，后面 20 秒是空的/),
  ).toBeVisible();
  mkdirSync(dirOf(SHOTS), { recursive: true });
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.screenshot({ path: `${dirOf(SHOTS)}/${theme}-problems.png` });
  }
  expected(problems);
});

test("writes it wrong, sees it, mends it, and the check then finds nothing", async ({
  page,
  problems,
}) => {
  test.setTimeout(240_000);
  await open(page, { scenes: { eye: "<p>还没有</p>" }, each: 30, upright: true });
  const path = "scenes/eye/index.html";
  const wrong = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#123;color:#fff">
<h1 style="position:absolute;left:100px;top:500px;font-size:120px;margin:0">眼睛</h1>
<canvas id="c" width="1080" height="1920"></canvas>
<script>
const g=document.getElementById("c").getContext("2d");
aq.frame((t)=>{ g.clearRect(0,0,1080,1920); drawEye(g,t); });
</script></body></html>`;
  const read = { name: "aq_file_read", input: { path } };
  const [, wrote = "", saw = ""] = await talk(page, [
    read,
    { name: "aq_file_write", input: { path, text: wrong } },
    { name: "aq_render_frames", input: { times: ["3"] } },
  ]);
  expect(wrote).toContain("syntax: ok");
  expect(saw).toMatch(/^E scene-error .*index\.html:6.*drawEye is not defined/m);
  const cards = chat(page).getByTestId("chat-card-problems");
  await expect(cards.last()).toContainText("看画面时发现 1 个问题");
  await expect(cards.last()).not.toHaveAttribute("data-good", "true");
  await sceneBothThemes(page, "card-found", SHOTS, async () => {
    await openWork(chat(page));
    await cards.last().scrollIntoViewIfNeeded();
  });
  const [mended = "", check = ""] = await talk(page, [
    {
      name: "aq_file_edit",
      input: {
        path,
        edits: [
          {
            old_text: "aq.frame(",
            new_text:
              "const drawEye=(g,t)=>{g.fillStyle='#fff';g.beginPath();g.arc(540+t*4,1000,120,0,7);g.fill();};\naq.frame(",
          },
        ],
      },
    },
    { name: "aq_check_run", input: {} },
  ]);
  expect(mended).toContain("syntax: ok");
  expect(check).toMatch(/0 errors, 0 warnings; ran 1 scene at 3 moments; format ok/);
  expect(check).not.toContain("drawEye");
  await expect(cards.last()).toContainText("检查：没有问题");
  await expect(cards.last()).toHaveAttribute("data-good", "true");
  await showTab(page, "problems");
  await expect(content(page, "problems").getByText(/drawEye/)).toHaveCount(0);
  await showTab(page, "chat");
  await sceneBothThemes(page, "card-fine", SHOTS, async () => {
    await cards.last().scrollIntoViewIfNeeded();
  });
  // Changed and not run again: nobody knows.
  await talk(page, [
    {
      name: "aq_file_edit",
      input: { path, edits: [{ old_text: "'#fff'", new_text: "'#eee'" }] },
    },
  ]);
  await expect(cards.last()).toContainText("改过的代码还没运行");
  expected(problems);
});

test("movement is one picture with where things are at each frame, and long overviews are several", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const moving = `<!doctype html><html><body style="margin:0;background:#123">
<div id="box" style="position:absolute;left:0;top:400px;width:200px;height:200px;background:#fc5;animation:go 2s linear both"><i id="in" style="position:absolute;left:20px;top:20px;width:40px;height:40px;background:#000"></i></div>
<style>@keyframes go{to{transform:translateX(1200px)}}</style></body></html>`;
  await open(page, { scenes: { moving }, each: 30 });
  const [motion = "", still = "", overview = ""] = await talk(page, [
    { name: "aq_render_frames", input: { motion: { from: "0.5", to: "0.8" } } },
    { name: "aq_render_frames", input: { motion: { from: "10", to: "11" } } },
    { name: "aq_render_frames", input: { range: { from: "0", to: "30" }, count: 24 } },
  ]);
  // 1200 units in 2 seconds is 20 a frame at 30 frames a second; what is in the box goes with it.
  const x = /box[^\n]*: x ([-\d ]+);/.exec(motion)?.[1]?.split(" ").map(Number) ?? [];
  expect(x.length).toBeGreaterThan(5);
  for (const [index, at] of x.slice(1).entries())
    expect(Math.abs(at - (x[index] as number) - 20)).toBeLessThanOrEqual(1);
  expect(motion).not.toMatch(/^- i#in/m);
  expect(still).toContain("nothing moves: every frame here is the same picture");
  expect(overview).toMatch(/2 pictures/);
  const rows = chat(page).getByTestId("chat-tool");
  await openWork(chat(page));
  await expect(rows.last().getByTestId("chat-look-picture")).toHaveCount(2);
  await sceneBothThemes(page, "motion", SHOTS, async () => {
    await rows.first().scrollIntoViewIfNeeded();
  });
});

test("tells of text that never shows: outside of the picture, and behind a canvas", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const covered = doc(
    `<div style="position:absolute;inset:0;background:#302010"></div><h1 style="position:absolute;left:200px;top:400px;margin:0;font-size:96px;z-index:10">被画布盖住的标题</h1><canvas id="c" width="1920" height="1080" style="position:absolute;left:0;top:0"></canvas><script>const g=document.getElementById("c").getContext("2d");aq.frame(()=>{const s=g.createLinearGradient(0,0,0,1080);s.addColorStop(0,"#203050");s.addColorStop(1,"#101828");g.fillStyle=s;g.fillRect(0,0,1920,1080);});</script>`,
  );
  const outside = doc(
    `<h1 style="position:absolute;left:2100px;top:400px;font-size:96px">整个在画外的标题</h1><p style="position:absolute;left:200px;top:200px;font-size:60px">小标题</p>`,
  );
  await open(page, { scenes: { covered, outside } });
  const [first = "", second = "", check = ""] = await talk(page, [
    { name: "aq_render_frames", input: { times: ["2"] } },
    { name: "aq_render_frames", input: { times: ["7"] } },
    { name: "aq_check_run", input: { run: "all" } },
  ]);
  // The scene says of its canvas that it covers something, and the picture says what.
  expect(wrongIn(first)).toContainEqual(
    expect.stringMatching(/^- t=2 text "被画布盖住的标题".* a canvas lies over it/),
  );
  for (const line of wrongIn(first)) expect(line).toContain("canvas");
  expect(wrongIn(second)).toEqual([
    expect.stringMatching(/^- t=7 text "整个在画外的标题".* past the right edge of the picture/),
  ]);
  expect(check).toMatch(/^W text-behind-canvas clip0/m);
  expect(check).toMatch(/^W text-outside clip1/m);
  expect(check).not.toContain("nothing-moves");
  await showTab(page, "problems");
  const list = content(page, "problems");
  await expect(list.getByText(/“被画布盖住的标题”被 canvas 盖住了/)).toBeVisible();
  await expect(list.getByText(/“整个在画外的标题”从头到尾都在画面右边外面/)).toBeVisible();
  mkdirSync(dirOf(SHOTS), { recursive: true });
  await page.screenshot({ path: `${dirOf(SHOTS)}/never-shows.png` });
});

test("judges a title by what is behind it, and forgets what was wrong once that is mended", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const base = (color: string) => doc("", `body{background:${color}}`);
  const title = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:transparent;font-family:sans-serif"><h2 style="position:absolute;left:200px;top:400px;font-size:80px;color:#14213d">深色的标题文字</h2></body></html>`;
  await open(page, {
    scenes: { base: base("#101828"), title },
    clips: [
      { scene: "base", start: "0", duration: "5" },
      { scene: "title", start: "0", duration: "5", above: true },
    ],
  });
  const path = "scenes/base/index.html";
  const [dark = "", known = "", , , mended = "", check = "", all = ""] = await talk(page, [
    { name: "aq_render_frames", input: { times: ["2"] } },
    { name: "aq_check_run", input: { run: "none" } },
    { name: "aq_file_read", input: { path } },
    { name: "aq_file_write", input: { path, text: base("#f4f1ea") } },
    { name: "aq_render_frames", input: { times: ["2"] } },
    { name: "aq_check_run", input: {} },
    { name: "aq_check_run", input: { run: "all" } },
  ]);
  expect(dark).toMatch(/^- t=2 text "深色的标题文字".* has contrast 1\.\d/m);
  expect(known).toContain("text-contrast");
  expect(mended).toContain("picture issues: none");
  expect(check).not.toContain("text-contrast");
  // By itself the title is on black, which says nothing of how it is on the light picture.
  expect(all).toContain("ran 2 scenes");
  expect(all).not.toContain("text-contrast");
});

test("the card calls nothing fine that did not run", async ({ page, problems }) => {
  test.setTimeout(240_000);
  const fine = doc(T("正常"));
  await open(page, { scenes: { a: fine, b: fine } });
  const write = (id: string, html: string): Step[] => [
    { name: "aq_file_read", input: { path: `scenes/${id}/index.html` } },
    { name: "aq_file_write", input: { path: `scenes/${id}/index.html`, text: html } },
  ];
  const card = chat(page).getByTestId("chat-card-problems").last();
  const broken = `${T("改过的乙")}<script>drawEye()</script>`;
  // Two scenes changed, and the frame has only one of them.
  await talk(page, [
    ...write("a", doc(T("改过的甲"))),
    ...write("b", doc(broken)),
    { name: "aq_render_frames", input: { times: ["2"] } },
  ]);
  await expect(card).toContainText("改过的代码还没运行");
  await expect(card).not.toHaveAttribute("data-good", "true");
  await sceneBothThemes(page, "card-not-run", SHOTS, async () => {
    await card.scrollIntoViewIfNeeded();
  });
  // Problems known without running anything, or the format alone, are not the whole of it.
  for (const input of [{ run: "none" }, { checks: ["format"] }]) {
    await talk(page, [
      ...write("b", doc(`${broken}<!-- ${JSON.stringify(input).length} -->`)),
      { name: "aq_check_run", input },
    ]);
    await expect(card).toContainText("改过的代码还没运行");
    await expect(card).not.toHaveAttribute("data-good", "true");
  }
  expected(problems);
});

test("a scene that hangs is told by name, and those next to it are not blamed", async ({
  page,
  problems,
}) => {
  test.setTimeout(300_000);
  const hangs = doc(`${T("死循环")}<script>aq.frame((t)=>{ if(t>1) while(true){} });</script>`);
  await open(page, {
    scenes: { fine: doc(T("正常场景")), other: doc(T("另一个正常场景")), hangs },
  });
  const check = { name: "aq_check_run", input: { run: "all" } };
  // The first may have no time left for all of it. A page has eight places to run scenes in: the
  // code that hung takes no more of them however often it is asked about.
  const said = await talk(page, [check, check, check, check, check, check], 240_000);
  for (const text of said) {
    expect(text).not.toMatch(/not run: scene (fine|other): it stopped:/);
    expect(text).not.toContain("scenes hung so often");
  }
  const all = said.join("\n");
  expect(all).toMatch(/not run: scene hangs: it stopped: .*a loop that never ends/);
  expect(all).toMatch(/^E scene-stopped scene hangs .*scenes\/hangs\/index\.html.*never ends/m);
  // Put right, it runs in the same page.
  const [, , last = ""] = await talk(
    page,
    [
      { name: "aq_file_read", input: { path: "scenes/hangs/index.html" } },
      { name: "aq_file_write", input: { path: "scenes/hangs/index.html", text: doc(T("改好了")) } },
      check,
    ],
    120_000,
  );
  expect(last).toContain("ran 3 scenes");
  expect(last).not.toContain("not run:");
  problems.splice(0);
});

test("a scene that hangs is told in the time of a check, also where scenes take seconds to load", async ({
  page,
  problems,
}) => {
  test.setTimeout(180_000);
  // On a slow computer long enough that five times as long would be more than a check has left.
  const load = "let sum=0; for(let i=0;i<1e9;i+=1) sum+=Math.sqrt(i); window.sum=sum;";
  const hangs = doc(
    `${T("死循环")}<script>(()=>{${load}})(); aq.frame((t)=>{ if(t>1) while(true){} });</script>`,
  );
  await open(page, { scenes: { hangs } });
  const [said = ""] = await talk(page, [{ name: "aq_check_run", input: { run: "all" } }], 120_000);
  expect(said).toMatch(/not run: scene hangs: it stopped: .*a loop that never ends/);
  problems.splice(0);
});
