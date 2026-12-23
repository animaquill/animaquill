import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ChatEntry, ConversationSnapshot } from "@animaquill/agent";
import { stateToProject, type ProjectState } from "@animaquill/core";
import { createProject, writeProject } from "@animaquill/schema";
import type { Page, Route } from "@playwright/test";
import {
  errorsIn,
  isDone,
  issuesIn,
  momentsIn,
  type TaskResult,
} from "../../../scripts/ai-eval/report.ts";
import { messagesIn } from "../../../scripts/ai-eval/say.ts";
import {
  FRAMES,
  TASKS,
  formatOf,
  lengthOf,
  picturesOf,
  soundsOf,
  toNumber,
  type Check,
  type Heard,
  type Moment,
  type Task,
} from "../../../scripts/ai-eval/tasks.ts";
import { closeSettings, noAutoTitle, openSettingsPage, settingsOf } from "./ai-support.ts";
import { canCapture, chooseFolder, goTo, openAnyway } from "./scene-support.ts";
import { content, expect, showTab, test } from "./support.ts";

/**
 * The tasks of `scripts/ai-eval`, each through the whole assistant: from the words in the chat to
 * the picture. `pnpm ai-eval` runs it and makes the table; without what that puts in the
 * environment it is skipped. The service is a real one, or answers that were recorded.
 */

const OUT = process.env["AQ_EVAL_OUT"];
const BASE = process.env["AQ_EVAL_URL"] ?? "";
const KEY = process.env["AQ_EVAL_KEY"] ?? "";
const MODEL = process.env["AQ_EVAL_MODEL"] ?? "";
const PROTOCOL = process.env["AQ_EVAL_PROTOCOL"] ?? "openai";
const RECORDED = process.env["AQ_EVAL_RECORDED"] === "1";
const wanted = (process.env["AQ_EVAL_TASKS"] ?? "").split(",");
/** Messages of one's own instead of the tasks, and the project folder they are about. */
const SAY = process.env["AQ_EVAL_SAY"];
const FROM = process.env["AQ_EVAL_FROM"];
/** Tokens in all, what the service had in its cache left out: past it, the assistant is stopped. */
const MOST_TOKENS = Number(process.env["AQ_EVAL_TOKENS"] ?? Number.POSITIVE_INFINITY);
const WAITS = process.env["AQ_EVAL_WAITS"] === "1";

const EVAL = new URL("../../../scripts/ai-eval/", import.meta.url);
/** A task that takes longer ends there, as one that did not work. */
const TASK_MS = Number(process.env["AQ_EVAL_MINUTES"] ?? 45) * 60_000;
const SHOTS = 8;

test.skip(!OUT, "needs `pnpm ai-eval`");
test.skip(!canCapture, "needs a browser that draws scenes, see AQ_CHROME");
test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 1600, height: 960 },
  // The tests are long, and nothing the test itself clicks should take that long.
  actionTimeout: 60_000,
});
test.describe.configure({ mode: "parallel" });

const hide = (text: string) => (KEY.length > 6 ? text.split(KEY).join("<key>") : text);
const chat = (page: Page) => content(page, "chat");

interface Hooks {
  readonly aqState: () => ProjectState;
  readonly aqChat: () => ConversationSnapshot | undefined;
  readonly aqTool: (
    name: string,
    args: unknown,
  ) => Promise<
    | {
        readonly text: string;
        readonly isError: boolean;
        readonly data?: { readonly listen?: Listened };
        readonly pictures: readonly string[];
      }
    | undefined
  >;
}
/** What of `ListenData` is used here. */
interface Listened {
  readonly silent?: true;
  readonly silences?: readonly { readonly from: number; readonly to: number }[];
}
const stateOf = (page: Page) => page.evaluate(() => (window as unknown as Hooks).aqState());
const chatOf = (page: Page) => page.evaluate(() => (window as unknown as Hooks).aqChat());
const toolOn = (page: Page, name: string, args: unknown = {}) =>
  page.evaluate(([tool, given]) => (window as unknown as Hooks).aqTool(tool as string, given), [
    name,
    args,
  ] as const);

const NAMES = { empty: "新视频", video: "采访", sky: "天空" } as const;

/** The folder of the project a task starts from, with ids that recorded answers can name. */
function startFolder(start: Task["start"]): string {
  const files = writeProject(createProject({ name: NAMES[start] }));
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string) as {
    sections: { id: string; duration: string }[];
    tracks: { id: string; kind: string; clips: unknown[]; joins?: unknown[] }[];
  };
  for (const track of timeline.tracks) track.id = `track_${track.kind}`;
  const [section] = timeline.sections;
  if (section) section.id = "section_main";
  if (start === "sky") {
    if (section) section.duration = "15";
    const read = (name: string) => readFileSync(new URL(`start/${name}`, EVAL), "utf8");
    files.set("code/theme.css", read("theme.css"));
    const scenes = [
      { id: "intro", name: "片头", start: "0", duration: "3.5" },
      { id: "scatter", name: "散射原理", start: "3.5", duration: "7.5" },
      { id: "ending", name: "结论", start: "11", duration: "4" },
    ];
    for (const { id, name } of scenes) {
      files.set(
        `scenes/${id}/scene.json`,
        JSON.stringify({ name, entry: "index.html", runtime: 1 }),
      );
      files.set(`scenes/${id}/index.html`, read(`${id}.html`));
    }
    const video = timeline.tracks.find(({ kind }) => kind === "video");
    if (video)
      video.clips = scenes.map(({ id, name, ...place }) => ({
        id: `clip_${id}`,
        name,
        ...place,
        source: { kind: "scene", scene: id },
      }));
  }
  files.set(path, JSON.stringify(timeline));
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-eval-")), "项目");
  for (const [name, text] of files) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

async function openStart(page: Page, start: Task["start"]) {
  await chooseFolder(page, startFolder(start));
  // Only a project with code in it asks first.
  if (start === "sky") await openAnyway(page);
  await expect
    .poll(async () => (await stateOf(page))?.manifest.name, { timeout: 60_000 })
    .toBe(NAMES[start]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  if (start !== "video") return;
  await showTab(page, "assets");
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入" }).click();
  // Twelve seconds: three questions, each on the picture with its answer, four seconds each.
  const buffer = readFileSync(new URL("fixtures/interview.mp4", import.meta.url));
  await (await chooser).setFiles([{ name: "采访.mp4", mimeType: "video/mp4", buffer }]);
  await expect.poll(async () => Object.keys((await stateOf(page)).assets ?? {}).length).toBe(1);
}

interface Said {
  readonly text?: string;
  readonly calls?: readonly { readonly name: string; readonly args: unknown }[];
  readonly cutOff?: true;
}

/** An answer as the Chat Completions of OpenAI stream it. */
function streamed(said: Said, turn: number): string {
  const chunk = (delta: unknown, finish: string | null = null, usage?: unknown) =>
    `data: ${JSON.stringify({
      id: `answer${turn}`,
      object: "chat.completion.chunk",
      created: 1,
      model: MODEL,
      choices: [{ index: 0, delta, finish_reason: finish }],
      ...(usage !== undefined && { usage }),
    })}\n\n`;
  const calls = said.calls ?? [];
  const finish = said.cutOff ? "length" : calls.length > 0 ? "tool_calls" : "stop";
  return [
    chunk({ role: "assistant", content: said.text ?? "" }),
    ...calls.map(({ name, args }, index) =>
      chunk({
        tool_calls: [
          {
            index,
            id: `call_${turn}_${index}`,
            type: "function",
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      }),
    ),
    chunk({}, finish, { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }),
    "data: [DONE]\n\n",
  ].join("");
}

/** Stands between the page and the service: many refuse a browser, and recorded answers have none. */
async function serve(page: Page, task: Pick<Task, "id">) {
  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "*",
  };
  const answers = RECORDED
    ? (JSON.parse(readFileSync(new URL(`recorded/${task.id}.json`, EVAL), "utf8")) as Said[])
    : [];
  let turn = 0;
  await page.route(`${new URL(BASE).origin}/**`, async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (RECORDED) {
      if (request.method() === "GET")
        return route.fulfill({
          status: 200,
          headers: { ...cors, "content-type": "application/json" },
          body: JSON.stringify({ object: "list", data: [{ id: MODEL, object: "model" }] }),
        });
      const said = answers[turn++] ?? { text: "（录好的回答用完了）" };
      const [asset] = Object.keys((await stateOf(page)).assets ?? {});
      return route.fulfill({
        status: 200,
        headers: { ...cors, "content-type": "text/event-stream" },
        body: streamed(
          JSON.parse(JSON.stringify(said).replaceAll("{{asset}}", asset ?? "")) as Said,
          turn,
        ),
      });
    }
    try {
      const sent = request.postDataBuffer();
      const answer = await fetch(request.url(), {
        method: request.method(),
        headers: request.headers(),
        ...(sent && { body: new Uint8Array(sent) }),
      });
      const body = Buffer.from(await answer.arrayBuffer());
      if (answer.status >= 400)
        console.log(hide(`${task.id}: ${answer.status} ${body.toString().slice(0, 300)}`));
      await route.fulfill({
        status: answer.status,
        headers: { ...cors, "content-type": answer.headers.get("content-type") ?? "" },
        body,
      });
    } catch (error) {
      console.log(hide(`${task.id}: ${String(error)}`));
      await route.abort("failed").catch(() => undefined);
    }
  });
}

/** Adds the service the way people do, with the one model. */
async function addService(page: Page) {
  await openSettingsPage(page, "AI 模型");
  const settings = settingsOf(page);
  const picker = page.getByTestId("ai-add");
  await expect(settings.getByTestId("ai-models")).toBeVisible();
  if (!(await picker.isVisible())) await settings.getByTestId("ai-add-service").click();
  await picker.locator(`[data-testid="ai-kind"][data-kind="${PROTOCOL}-compatible"]`).click();
  const service = settings.getByTestId("ai-service");
  const address = service.getByTestId("ai-base-url").locator("input");
  await address.fill(BASE);
  await address.press("Enter");
  await service.getByTestId("ai-key").fill(KEY);
  await service.getByTestId("ai-key").press("Enter");
  await service.getByTestId("ai-fetch-models").click();
  const fetched = service.getByTestId("ai-fetch");
  const row = fetched.locator(`[data-testid="ai-fetch-row"][data-model="${MODEL}"]`);
  await expect(row, `the service lists ${MODEL}`).toBeVisible({ timeout: 60_000 });
  await row.click();
  await fetched.getByTestId("ai-fetch-add").click();
  await expect(settings.getByRole("button", { name: "默认模型" })).toBeVisible();
  await noAutoTitle(page);
  await closeSettings(page);
}

/** Pictures of the finished work, evenly spread, in one file. */
async function contactSheet(page: Page, path: string) {
  const length = lengthOf(await stateOf(page));
  await showTab(page, "preview");
  const shots: { readonly at: string; readonly data: string }[] = [];
  for (let n = 0; n < SHOTS; n += 1) {
    const at = (((n + 0.5) * length) / SHOTS).toFixed(2);
    await goTo(page, at);
    await page.waitForTimeout(1200);
    const data = await content(page, "preview").screenshot();
    shots.push({ at, data: data.toString("base64") });
  }
  await sheetOf(
    page,
    path,
    shots.map(({ at, data }) => ({ at, url: `data:image/png;base64,${data}` })),
    4,
  );
}

/** Pictures next to each other, each with its moment over it. */
async function sheetOf(
  page: Page,
  path: string,
  shots: readonly { readonly at: string; readonly url: string }[],
  columns: number,
) {
  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: 1600, height: 100 });
  await sheet.setContent(
    `<body style="margin:0;padding:12px;background:#111;color:#ddd;font:20px sans-serif;display:grid;grid-template-columns:repeat(${columns},1fr);gap:12px">${shots
      .map(({ at, url }) => `<div>${at} s<img style="width:100%;display:block" src="${url}"></div>`)
      .join("")}</body>`,
  );
  await sheet.screenshot({ path, fullPage: true });
  await sheet.close();
}

const sum = (numbers: readonly number[]) => numbers.reduce((total, each) => total + each, 0);

const MOST_TIMES = 8;
/** Small enough to compare pixel by pixel, large enough that a small thing on it is seen. */
const THUMB = 160;

/** Pictures as small ones, their pixels. */
const thumbsOf = (page: Page, pictures: readonly string[]) =>
  page.evaluate(
    ([urls, side]) =>
      Promise.all(
        urls.map(async (url) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const scale = side / Math.max(image.naturalWidth, image.naturalHeight);
          const width = Math.round(image.naturalWidth * scale);
          const height = Math.round(image.naturalHeight * scale);
          const context = new OffscreenCanvas(width, height).getContext("2d");
          if (!context) throw new Error("no canvas");
          context.imageSmoothingQuality = "high";
          context.drawImage(image, 0, 0, width, height);
          return { width, height, pixels: [...context.getImageData(0, 0, width, height).data] };
        }),
      ),
    [pictures, THUMB] as const,
  );

/** The project as it is now at these moments; nothing where one of them does not render. */
async function lookAt(
  page: Page,
  times: readonly string[],
  version: string | undefined,
): Promise<readonly Moment[] | undefined> {
  const state = await stateOf(page);
  const all: Moment[] = [];
  for (let from = 0; from < times.length; from += MOST_TIMES) {
    const some = times.slice(from, from + MOST_TIMES);
    const looked = await toolOn(page, "aq_render_frames", {
      times: some,
      size: "small",
      ...(version !== undefined && { version }),
    });
    if (!looked || looked.isError) {
      console.log(`not rendered: ${looked?.text.slice(0, 300) ?? "no tool"}`);
      return undefined;
    }
    const pictures = await thumbsOf(page, looked.pictures);
    all.push(
      ...momentsIn(looked.text, some, state).map((moment, index) => ({
        ...moment,
        ...(pictures[index] && { picture: pictures[index] }),
      })),
    );
  }
  return all;
}

/** Evenly over the whole length, the first frame first. */
const evenly = (length: number, count: number) =>
  Array.from({ length: count }, (_, n) => ((n * length) / count).toFixed(3));

/** The first scene when all of it is there, before it goes. */
async function titleOf(page: Page): Promise<Moment | undefined> {
  const [first] = picturesOf(await stateOf(page));
  if (!first) return undefined;
  const at = toNumber(first.start) + toNumber(first.duration) * 0.75;
  return (await lookAt(page, [at.toFixed(3)], undefined))?.[0];
}

/** What is heard: the whole mix, and each clip with a sound alone. */
async function hear(page: Page): Promise<Heard | undefined> {
  const mix = await toolOn(page, "aq_audio_analyze");
  if (!mix) return undefined;
  const audible: string[] = [];
  for (const { id } of soundsOf(await stateOf(page))) {
    const alone = await toolOn(page, "aq_audio_analyze", { clip: id });
    if (alone?.isError === false && alone.data?.listen?.silent !== true) audible.push(id);
  }
  const whole = lengthOf(await stateOf(page));
  // Without a mix nobody hears anything.
  const silent = mix.isError || mix.data?.listen?.silent === true;
  const silences = mix.data?.listen?.silences ?? [];
  return { audible, silence: silent ? whole : sum(silences.map(({ from, to }) => to - from)) };
}

/** What the tools say of the finished work, asked by the test and not by the model. */
async function checked(page: Page, version: string | undefined): Promise<readonly Check[]> {
  const run = await toolOn(page, "aq_check_run");
  const errors = errorsIn(run?.text ?? "");
  const length = lengthOf(await stateOf(page));
  const between = Array.from({ length: 6 }, (_, n) => (((n + 0.5) * length) / 6).toFixed(2));
  const looked = await toolOn(page, "aq_render_frames", {
    times: ["0", ...between],
    ...(version !== undefined && { version }),
  });
  const issues = looked?.isError ? [looked.text.slice(0, 200)] : issuesIn(looked?.text ?? "");
  const said = (lines: readonly string[]) => `${lines.length} 条：${lines.slice(0, 3).join("；")}`;
  return [
    {
      name: "检查没有错误",
      ok: run?.isError === false && errors.length === 0,
      ...(errors.length > 0 && { found: said(errors) }),
    },
    {
      name: "画面检查没有问题",
      ok: issues === undefined || issues.length === 0,
      ...(issues && issues.length > 0 && { found: said(issues) }),
      ...(issues === undefined && { unmeasured: true as const }),
    },
  ];
}

/** Says something to the assistant and waits for the end of what it does about it. */
async function ask(page: Page, words: string) {
  await showTab(page, "chat");
  const box = chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
  const before = (await chatOf(page))?.entries.length ?? 0;
  const began = Date.now();
  await box.fill(words);
  await box.press("Enter");
  await expect
    .poll(
      async () => {
        const now = await chatOf(page);
        const { input, cached, output } = spentOn(now?.entries ?? []);
        if (now?.running && input - cached + output > MOST_TOKENS)
          await chat(page).getByRole("button", { name: "停止" }).click();
        return now && now.entries.length > before && !now.running && now.last?.end;
      },
      { timeout: TASK_MS, intervals: [1000] },
    )
    .toBeTruthy()
    .catch(() => undefined);
  return {
    seconds: Math.round((Date.now() - began) / 1000),
    conversation: await chatOf(page),
  };
}

/** What a conversation came to: answers, calls of tools, tokens. */
function spentOn(entries: readonly ChatEntry[]) {
  const answers = entries.flatMap((entry) => (entry.role === "assistant" ? [entry] : []));
  const results = entries.flatMap((entry) => (entry.role === "tool" ? [entry] : []));
  const used = answers.flatMap(({ usage }) => (usage ? [usage] : []));
  return {
    rounds: answers.length,
    calls: results.length,
    failed: results.filter(({ ok }) => !ok).length,
    input: sum(used.map(({ input, cacheRead, cacheWrite }) => input + cacheRead + cacheWrite)),
    cached: sum(used.map(({ cacheRead }) => cacheRead)),
    output: sum(used.map(({ output }) => output)),
  };
}

/** The project as it is now, as a folder that opens in the editor. */
async function keepProject(page: Page, folder: string) {
  const state = await stateOf(page);
  const files = new Map([
    ...Object.entries(state.files),
    ...writeProject(stateToProject(state).project),
  ]);
  rmSync(folder, { recursive: true, force: true });
  for (const [path, text] of files) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
}

/** The film as the export renders it: a frame about every two seconds, and all of them on sheets. */
async function keepFrames(page: Page, folder: string) {
  const state = await stateOf(page);
  const length = lengthOf(state);
  const wide = (state.manifest.formats[0]?.width ?? 16) > (state.manifest.formats[0]?.height ?? 9);
  const count = Math.min(48, Math.max(8, Math.round(length / 1.5)));
  const times = Array.from({ length: count }, (_, n) => (((n + 0.5) * length) / count).toFixed(2));
  mkdirSync(folder, { recursive: true });
  const shots: { readonly at: string; readonly url: string }[] = [];
  for (let from = 0; from < times.length; from += MOST_TIMES) {
    const some = times.slice(from, from + MOST_TIMES);
    const looked = await toolOn(page, "aq_render_frames", { times: some, size: "large" });
    if (!looked || looked.isError) console.log(`not rendered: ${looked?.text.slice(0, 300)}`);
    shots.push(...(looked?.pictures ?? []).map((url, index) => ({ at: some[index] ?? "", url })));
  }
  for (const { at, url } of shots) {
    const type = /^data:image\/(\w+)/.exec(url)?.[1] ?? "png";
    writeFileSync(join(folder, `${at}.${type}`), Buffer.from(url.split(",")[1] ?? "", "base64"));
  }
  const [columns, each] = wide ? [3, 9] : [5, 10];
  for (let from = 0; from < shots.length; from += each) {
    const some = shots.slice(from, from + each);
    await sheetOf(page, join(folder, `sheet-${from / each + 1}.png`), some, columns);
  }
}

test.describe("messages of one's own", () => {
  test.skip(!SAY, "needs `pnpm ai-eval --say`");
  test("say", async ({ page }) => {
    const out = OUT as string;
    const said = () => messagesIn(readFileSync(SAY as string, "utf8"), WAITS);
    test.setTimeout(0);
    await serve(page, { id: "say" });
    if (FROM) {
      const copy = join(mkdtempSync(join(tmpdir(), "animaquill-eval-")), "项目");
      cpSync(FROM, copy, { recursive: true });
      await chooseFolder(page, copy);
      await openAnyway(page);
      await expect.poll(async () => (await stateOf(page))?.manifest.name).toBeTruthy();
    } else await openStart(page, "empty");
    await addService(page);
    for (let turn = 1; ; turn += 1) {
      let words = said().messages[turn - 1];
      const waits = () => WAITS && words === undefined && !said().over;
      while (waits()) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        words = said().messages[turn - 1];
      }
      if (words === undefined) break;
      const { seconds, conversation } = await ask(page, words);
      const entries = conversation?.entries ?? [];
      const name = `say-${turn}`;
      writeFileSync(join(out, "say-chat.json"), hide(JSON.stringify(entries, null, 1)));
      await keepProject(page, join(out, name, "project"));
      await keepFrames(page, join(out, name));
      const run = await toolOn(page, "aq_check_run");
      const heard = await toolOn(page, "aq_audio_analyze");
      const spent = { end: conversation?.last?.end, seconds, ...spentOn(entries) };
      const failure = conversation?.last?.failure?.message;
      const report = [JSON.stringify(spent), failure ?? "", run?.text ?? "", heard?.text ?? ""];
      // Last: whoever waits for it finds the rest there.
      writeFileSync(join(out, name, "report.txt"), hide(report.join("\n\n")));
      console.log(hide(`${name}: ${report[0]} ${failure ?? ""}`));
    }
  });
});

for (const task of TASKS.filter(({ id }) => wanted.includes(id))) {
  test(`${task.id}: ${task.title}`, async ({ page }) => {
    test.setTimeout(TASK_MS + 10 * 60_000);
    const out = OUT as string;
    await serve(page, task);
    await openStart(page, task.start);
    await addService(page);
    const before = await stateOf(page);
    const titleBefore = task.compares && (await titleOf(page));
    const { seconds, conversation } = await ask(page, task.words);
    const entries: readonly ChatEntry[] = conversation?.entries ?? [];
    writeFileSync(join(out, `${task.id}-chat.json`), hide(JSON.stringify(entries, null, 1)));

    const after = await stateOf(page);
    const end = conversation?.last?.end;
    const format = formatOf(task, after);
    const seen = await lookAt(page, evenly(lengthOf(after), task.frames ?? FRAMES), format);
    const titleAfter = task.compares && (await titleOf(page));
    const heard = task.listens && (await hear(page));
    const checks: Check[] = [
      {
        name: "正常结束",
        ok: end === "done",
        ...(end !== "done" && {
          found: hide(`${end ?? "没有结束"} ${conversation?.last?.failure?.message ?? ""}`.trim()),
        }),
      },
      ...task.checks({
        before,
        after,
        ...(seen && { seen }),
        ...(titleBefore && titleAfter && { title: { before: titleBefore, after: titleAfter } }),
        ...(heard && { heard }),
      }),
      ...(await checked(page, format)),
    ];
    const picture = `${task.id}.png`;
    await contactSheet(page, join(out, picture));

    const result: TaskResult = {
      task: task.id,
      title: task.title,
      model: MODEL,
      ok: checks.every(({ ok }) => ok),
      checks,
      ...spentOn(entries),
      seconds,
      picture,
    };
    writeFileSync(join(out, `${task.id}.json`), hide(JSON.stringify(result, null, 1)));
    if (!isDone(result)) console.log(`${task.id}: not done, see its checks`);
  });
}
