import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createProject, writeProject } from "@animaquill/schema";
import type { Page, Route } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicSays,
  closeSettings,
  isConnectionTest,
} from "./ai-support.ts";
import { chooseFolder, openAnyway } from "./scene-support.ts";
import { content, expect, tab } from "./support.ts";

/** A project with one of everything to ask AI about, and a pretend service that keeps what it gets. */

/** The id of the clip that is off the grid of frames, which is a problem of the project. */
const OFF_GRID = "clip_2";

export function askProject(): string {
  const created = createProject({ name: "就地叫 AI" });
  const project = {
    ...created,
    scenes: new Map([["title", { name: "片头字", entry: "index.html", runtime: 1 as const }]]),
    sounds: new Map([
      ["drum", { name: "鼓点", entry: "main.js", runtime: 1 as const, outputs: ["hit"] }],
    ]),
  };
  const files = writeProject(project as never);
  const path = "timelines/main/timeline.json";
  const timeline = JSON.parse(files.get(path) as string) as Record<string, unknown> & {
    tracks: { id: string; name?: string; clips: unknown[] }[];
  };
  timeline["sections"] = [
    { id: "part_a", name: "开头", duration: "10" },
    { id: "part_b", name: "结尾", duration: "20" },
  ];
  timeline["markers"] = [{ id: "beat", time: "7", name: "高潮" }];
  const names = ["城市", "海边", "山顶"];
  const first = timeline.tracks[0];
  if (!first) throw new Error("no track");
  first.name = "画面";
  first.clips = ["#e5484d", "#3366ff", "#30a46c"].map((color, at) => ({
    id: `clip_${at}`,
    start: at === 2 ? "8.01" : String(at * 4),
    duration: at === 2 ? "2" : "3",
    name: names[at],
    source: { kind: "color", color },
    ...(at === 0 && {
      properties: {
        opacity: {
          keys: [
            { time: "0", value: 0 },
            { time: "1", value: 1 },
          ],
        },
      },
    }),
  }));
  files.set(path, JSON.stringify(timeline));
  files.set("scenes/title/index.html", "<h1>片头</h1>\n<p>第二行</p>\n<p>第三行</p>\n");
  // Strings of a language the project does not have: another problem of it.
  files.set("locales/fr.json", `{ "strings": {} }\n`);
  files.set("sounds/drum/main.js", "export default () => {};\n");
  const root = join(mkdtempSync(join(tmpdir(), "animaquill-ask-")), "项目");
  for (const [name, text] of files) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

export const offGrid = OFF_GRID;

export interface Sent {
  readonly messages: readonly { readonly role: string; readonly content: unknown }[];
}

/** The words people sent last, as the model gets them, without what the editor adds of itself. */
export function words(sent: Sent | undefined): string {
  const last = sent?.messages.findLast(
    ({ role, content: parts }) =>
      role === "user" &&
      (typeof parts === "string" ||
        (parts as { type: string }[]).some(({ type }) => type === "text")),
  );
  const parts = last?.content;
  if (typeof parts === "string") return parts;
  return ((parts ?? []) as { type: string; text?: string }[])
    .flatMap(({ text }) => text ?? [])
    .join("\n");
}

export const answer = (route: Route, body: string) =>
  route.fulfill({
    status: 200,
    headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
    body,
  });

/** Answers every request with what `say` gives, and keeps what was sent. */
export async function pretend(
  page: Page,
  say: (sent: Sent, at: number) => string | Promise<string> = () => anthropicSays("改好了。"),
): Promise<Sent[]> {
  const sent: Sent[] = [];
  await page.route(ANTHROPIC, async (route) => {
    if (isConnectionTest(route)) return answer(route, anthropicSays("OK"));
    const body = route.request().postDataJSON() as Sent;
    sent.push(body);
    return answer(route, await say(body, sent.length));
  });
  return sent;
}

export async function openAskProject(page: Page, withModel = true): Promise<void> {
  await chooseFolder(page, askProject());
  await openAnyway(page);
  // What it says of the strings nobody uses.
  const report = page.getByRole("dialog", { name: "项目已导入" });
  await report.getByRole("button", { name: "关闭" }).click();
  await expect(tab(page, "preview")).toBeVisible();
  if (!withModel) return;
  await addAnthropic(page, "sk-ant-test-0123456789abcdefSECRET", "claude-test");
  await closeSettings(page);
}

export const askBox = (page: Page) => page.getByTestId("ask-box");
export const askInput = (page: Page) => askBox(page).getByRole("textbox");
export const askLine = (page: Page) => page.getByTestId("ask-line");
export const about = (page: Page) => askBox(page).getByTestId("ask-about");

export const stage = (page: Page) =>
  content(page, "timeline").getByRole("group", { name: "时间轴", exact: true });
export const clip = (page: Page, name: string) =>
  content(page, "timeline")
    .getByRole("listbox", { name: "时间轴片段", exact: true })
    .getByRole("option", { name: new RegExp(name) });

export async function middleOf(page: Page, name: string) {
  const box = await clip(page, name).boundingBox();
  if (!box) throw new Error(`no clip ${name}`);
  return { x: box.x + Math.min(40, box.width / 2), y: box.y + box.height / 2 };
}

/** Where a moment of the timeline is across the page, by two clips it is known where they are. */
export async function xAt(page: Page, seconds: number): Promise<number> {
  const [a, b] = [await clip(page, "城市").boundingBox(), await clip(page, "海边").boundingBox()];
  if (!a || !b) throw new Error("no clips");
  return a.x + ((b.x - a.x) / 4) * seconds;
}

/** Chooses an item of the menu a right click opened. */
export const choose = (page: Page, name: string) =>
  page.getByRole("menu").getByRole("menuitem", { name }).first().click();
