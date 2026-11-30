/**
 * The page of a workroom of cloud AI and `animaquill mcp --task`, on the backend of `npx
 * animaquill` (design O6 of AnimaQuill Cloud, 4): with `AQ_TEST_AI=1` it runs nothing itself, and
 * leaves the grant of a workroom and the token of a task as files of its data folder; the test
 * plays the keeper (it opens `/ai` in a browser of its own and hands the page the grant in its own
 * frame, as the keeper does through DevTools) and the AI tool (an MCP client that starts
 * `animaquill mcp --task`). Reading, writing, looking and listening go through the backend to the
 * page; the change shows in the person's editor; neither secret is in an address, on a command
 * line, in the environment of a process or in the log; and closing the workroom ends both. Chrome
 * only: the page of a workroom runs in Chrome.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { expect, test, type Page } from "@playwright/test";
import { Backend } from "./backend-support.ts";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

test.describe.configure({ mode: "serial" });
test.skip(({ browserName }) => browserName !== "chromium", "the page of a workroom runs in Chrome");

let backend: Backend;

// oxlint-disable-next-line eslint/no-empty-pattern -- Playwright gives the fixtures first
test.beforeAll(async ({}, info) => {
  test.setTimeout(180_000);
  if (info.project.name !== "backend-chromium") return;
  backend = new Backend(7670, { AQ_TEST_AI: "1" });
  await backend.remove();
  await backend.start();
});

test.afterAll(async () => {
  await backend?.remove();
});

/** What the keeper finds on the page, see startAiPage of @animaquill/web. */
declare global {
  // oxlint-disable-next-line no-var -- the page's
  var aqAiPage: { grant(grant: string): boolean; ping(): boolean } | undefined;
}

const textOf = (result: unknown) =>
  (result as { content: { type: string; text?: string }[] }).content.findLast(
    ({ type }) => type === "text",
  )?.text ?? "";
const imagesOf = (result: unknown) =>
  (result as { content: { type: string }[] }).content.filter(({ type }) => type === "image");

/** A request of the person's editor to its backend, as the page sends it, with its key. */
const fromEditor = (page: Page, how: string, where: string, sent?: unknown) =>
  page.evaluate(
    async ({ method, path, body }) => {
      const key = localStorage.getItem("animaquill.local.binding") ?? "";
      const response = await fetch(path, {
        method,
        headers: {
          ...(body !== undefined && { "content-type": "application/json" }),
          "x-animaquill": "1",
          "x-animaquill-binding": key,
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return { status: response.status, json: text ? JSON.parse(text) : undefined };
    },
    { method: how, path: where, body: sent },
  );

/** Every place on this machine where a process shows what it was started with, as it can be read. */
const processesSay = () => {
  let all = "";
  for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name)))
    for (const what of ["cmdline", "environ"])
      try {
        all += readFileSync(`/proc/${pid}/${what}`, "latin1");
      } catch {
        // Gone, or not ours to read.
      }
  return all;
};

/** What the backend wrote in its log folder, and said. */
const logsSay = () => {
  let all = backend.output;
  const folder = join(backend.dataDir, "logs");
  try {
    for (const name of readdirSync(folder)) all += readFileSync(join(folder, name), "utf8");
  } catch {
    // No log folder.
  }
  return all;
};

test("a task's tool calls the tools in the page of its workroom, through the backend, with nothing of its secrets anywhere", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  // The person makes a project online.
  await page.goto(await backend.addressToOpen());
  await expect(page.locator("[data-cloud-list]").first()).toHaveAttribute(
    "data-cloud-list",
    "ready",
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "新建项目" }).first().click();
  const making = page.locator("dialog[data-create-phase]");
  await making.getByRole("textbox", { name: "项目名称" }).fill("云端试跑");
  await making.getByRole("button", { name: /^新建$/ }).click();
  const done = making.getByRole("button", { name: "完成" });
  await expect(done.or(page.locator("footer [data-cloud-level]"))).toBeVisible({ timeout: 60_000 });
  if (await done.isVisible()) await done.click();
  await expect(page).toHaveTitle("云端试跑 - AnimaQuill", { timeout: 30_000 });
  await expect(page.locator("footer [data-cloud-level]")).toHaveText("已同步", { timeout: 30_000 });
  const project = decodeURIComponent(new URL(page.url()).pathname.split("/").at(-1) ?? "");

  // A task on it, as the person: the executor of the tests leaves the grant and the token.
  const started = await fromEditor(page, "POST", "/api/ai/tasks", {
    project,
    tool: "probe",
    kind: "probe",
  });
  expect(started.status, JSON.stringify(started.json)).toBe(201);
  const room: string = started.json.workroom.id;
  const task: string = started.json.task.id;
  const roomDir = join(backend.dataDir, "ai", "workrooms", room);
  const taskDir = join(roomDir, "tasks", task);
  await expect
    .poll(() => statSync(join(taskDir, "token"), { throwIfNoEntry: false })?.size ?? 0)
    .toBeGreaterThan(0);
  expect(statSync(roomDir).mode & 0o777).toBe(0o700);
  expect(statSync(join(roomDir, "grant")).mode & 0o777).toBe(0o600);
  expect(statSync(join(taskDir, "token")).mode & 0o777).toBe(0o600);
  const grant = readFileSync(join(roomDir, "grant"), "utf8");
  const token = readFileSync(join(taskDir, "token"), "utf8");
  expect(grant).toMatch(/^aqw_/);
  expect(token).toMatch(/^aqt_/);

  // The keeper: a browser of its own, /ai with nothing in its address, the grant in its frame.
  const keeper = await browser.newContext();
  const ai = await keeper.newPage();
  const problems: string[] = [];
  ai.on("pageerror", (error) => problems.push(String(error)));
  // Everything the page asks of the backend, which is only what the grant is for.
  const asked = new Set<string>();
  ai.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === backend.editor && url.pathname.startsWith("/api/"))
      asked.add(
        url.pathname
          .replace(
            /^\/api\/projects\/[^/]+\/lfs\/objects\/.+$/,
            "/api/projects/:id/lfs/objects/:oid",
          )
          .replace(/^\/api\/projects\/[^/]+\/lfs\/lookup$/, "/api/projects/:id/lfs/lookup"),
      );
  });
  ai.on("websocket", (socket) => {
    const url = new URL(socket.url());
    if (url.host === new URL(backend.editor).host) asked.add(url.pathname);
  });
  const said: string[] = [];
  ai.on("console", (message) => said.push(`${message.type()}: ${message.text()}`));
  await ai.goto(`${backend.editor}/ai`);
  await ai.waitForFunction(() => typeof globalThis.aqAiPage?.grant === "function");
  expect(await ai.evaluate((given) => globalThis.aqAiPage?.grant(given), grant)).toBe(true);
  // Once only.
  expect(await ai.evaluate((given) => globalThis.aqAiPage?.grant(given), grant)).toBe(false);
  const status = ai.locator("[data-ai-page]");
  await expect(status, said.join("\n")).toHaveAttribute("data-ai-document", "online", {
    timeout: 90_000,
  });
  await expect(status).toContainText(task);

  // The tool: `animaquill mcp --task`, its token in its folder only.
  const tool = new Client({ name: "probe", version: "1.0.0" });
  await tool.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [CLI, "mcp", "--task", task, "--server", backend.editor],
      env: { ...(process.env as Record<string, string>), AQ_TASK_DIR: taskDir },
      stderr: "ignore",
    }),
  );
  // The same tools, to the byte, as `animaquill mcp` on people's computers.
  const home = mkdtempSync(join(tmpdir(), "animaquill-home-"));
  const local = new Client({ name: "local", version: "1.0.0" });
  await local.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [CLI, "mcp"],
      cwd: home,
      env: {
        ...(process.env as Record<string, string>),
        ANIMAQUILL_HOME: home,
        ANIMAQUILL_RELAY_PORTS: "48900:4",
        ANIMAQUILL_TEST: "1",
      },
      stderr: "ignore",
    }),
  );
  const listed = await tool.listTools();
  expect(listed.tools).toEqual((await local.listTools()).tools);
  await local.close();
  expect(tool.getInstructions()).toContain("runs on the server");

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await tool.callTool({ name, arguments: args }, { timeout: 120_000 });
    expect(result.isError, `${name}: ${textOf(result)}`).toBeFalsy();
    return result;
  };
  // Reading.
  const read = await call("aq_project_status", {});
  expect(textOf(read)).toContain(`project: "云端试跑" (online, ${backend.editor}/p/${project})`);
  await call("aq_timeline_read", { timeline: "main" });
  // Writing: the person's editor has it at once.
  await call("aq_file_write", { path: "code/cloud.js", text: "export const cloud = 1;\n" });
  const file = await call("aq_file_read", { path: "code/cloud.js" });
  expect(textOf(file)).toContain("export const cloud = 1;");
  await call("aq_edit", { operations: [{ op: "project.rename", name: "云端改的" }] });
  await expect(page).toHaveTitle("云端改的 - AnimaQuill", { timeout: 30_000 });
  // Looking and listening, which only an editor can.
  const frames = await tool.callTool(
    { name: "aq_render_frames", arguments: { timeline: "main", times: ["0"] } },
    { timeout: 120_000 },
  );
  expect(textOf(frames)).not.toMatch(/not-available|editor-hidden|editor-restarting|too-large/);
  expect(imagesOf(frames).length, textOf(frames)).toBeGreaterThan(0);
  const heard = await tool.callTool(
    { name: "aq_audio_analyze", arguments: { timeline: "main", range: { from: "0", to: "1" } } },
    { timeout: 120_000 },
  );
  expect(textOf(heard)).not.toMatch(/not-available|editor-restarting/);
  await expect(status).toContainText("aq_audio_analyze");

  // Nowhere: not in the address of the page, its storage, a command line, an environment, a log.
  expect(ai.url()).toBe(`${backend.editor}/ai`);
  const stored = await ai.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]),
  );
  expect(stored).not.toContain(grant);
  const shown = processesSay();
  expect(shown).not.toContain(grant);
  expect(shown).not.toContain(token);
  const logged = logsSay();
  expect(logged).not.toContain(grant);
  expect(logged).not.toContain(token);
  expect(problems).toEqual([]);
  const allowed = [
    "/api/ai/page/me",
    "/api/sync",
    "/api/ai/page",
    "/api/projects/:id/lfs/lookup",
    "/api/projects/:id/lfs/objects/:oid",
  ];
  expect([...asked].filter((path) => !allowed.includes(path))).toEqual([]);
  expect(asked).toContain("/api/ai/page/me");
  expect(asked).toContain("/api/sync");
  expect(asked).toContain("/api/ai/page");

  // The person closes the workroom: the page and the tool are done with, for good.
  const closed = await fromEditor(page, "DELETE", `/api/ai/workrooms/${room}`);
  expect(closed.status).toBe(204);
  await expect(status).toHaveAttribute("data-ai-page", "ended", { timeout: 30_000 });
  const after = await tool.callTool(
    { name: "aq_project_status", arguments: {} },
    { timeout: 60_000 },
  );
  expect(after.isError).toBe(true);
  expect(textOf(after)).toMatch(/error (task-ended|workroom-closed)/);
  await tool.close();
  await keeper.close();
});
