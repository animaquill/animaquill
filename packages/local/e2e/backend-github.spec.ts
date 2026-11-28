/**
 * `npx animaquill` with its backend, saving to GitHub (design O4 of AnimaQuill Cloud, 4), against
 * the fake GitHub of `@animaquill/server` (src/test/fake-github-server.ts), in Chrome and Firefox:
 * "设置 › 服务器" makes a GitHub App by its manifest, which comes back through 127.0.0.1 to the
 * editor's site; its credentials go into the data folder for this user alone, and the API starts
 * again with them while the page waits; then installing it, and connecting the account, which
 * the person of this machine stays; a new project is saved to GitHub; and a commit someone pushes
 * there is found by asking, as no webhook reaches this computer.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { Backend } from "./backend-support.ts";

test.describe.configure({ mode: "serial" });

const PORTS: Readonly<Record<string, { editor: number; github: number }>> = {
  "backend-chromium": { editor: 7654, github: 8464 },
  "backend-firefox": { editor: 7653, github: 8463 },
};

const FAKE = fileURLToPath(new URL("../../server/src/test/fake-github-server.ts", import.meta.url));

let backend: Backend;
let fake: ChildProcess | undefined;
let github: string;

// oxlint-disable-next-line eslint/no-empty-pattern -- Playwright gives the fixtures first
test.beforeAll(async ({}, info) => {
  test.setTimeout(180_000);
  const ports = PORTS[info.project.name] ?? { editor: 7652, github: 8462 };
  github = `http://127.0.0.1:${ports.github}`;
  fake = spawn(process.execPath, [FAKE], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PORT: String(ports.github) },
  });
  let said = "";
  fake.stdout?.on("data", (part: Buffer) => (said += part.toString()));
  const until = Date.now() + 30_000;
  while (!said.includes("fake GitHub on")) {
    if (fake.exitCode !== null || Date.now() > until)
      throw new Error(`the fake GitHub did not start: ${said}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  backend = new Backend(ports.editor, {
    AQ_GITHUB_URL: github,
    AQ_GITHUB_API_URL: `${github}/api`,
    AQ_GITHUB_POLL_SECONDS: "2",
  });
  await backend.remove();
  await backend.start();
});

test.afterAll(async () => {
  await backend?.remove();
  fake?.kill();
});

/** What the page logged as errors, which fail the test. */
const watch = (page: Page) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(String(error)));
  return problems;
};

/** The API, as the page asks it: with its key of binding. */
const api = (page: Page, path: string) =>
  page.evaluate(async (address) => {
    const binding = localStorage.getItem("animaquill.local.binding") ?? "";
    const response = await fetch(address, {
      cache: "no-store",
      headers: { "x-animaquill-binding": binding },
    });
    return (await response.json()) as any;
  }, path);

/** "设置 › 服务器": opened by hand, or by itself, as a page that comes back from GitHub opens it. */
const openServerSettings = async (page: Page, byItself = false) => {
  const settings = page.getByTestId("settings");
  if (byItself) await expect(settings).toBeVisible({ timeout: 30_000 });
  else await page.locator("header").getByRole("button", { name: "设置", exact: true }).click();
  await settings
    .getByRole("navigation", { name: "设置分组" })
    .getByRole("button", { name: "服务器", exact: true })
    .click();
  return settings;
};

test("from the settings: the App made, installed and the account connected; projects go to GitHub, and what others push there is found", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const problems = watch(page);
  await page.goto(await backend.addressToOpen());
  await expect(page.locator("[data-cloud-list]").first()).toHaveAttribute(
    "data-cloud-list",
    "ready",
    { timeout: 30_000 },
  );
  const settings = await openServerSettings(page);
  const steps = settings.getByTestId("github-steps");
  await expect(steps.locator('[data-step="app"]')).toHaveAttribute("data-state", "current");
  await expect(steps.locator('[data-step="install"]')).toHaveAttribute("data-state", "later");
  const shots = async (name: string) => {
    if (info.project.name !== "backend-chromium") return;
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
      await settings.screenshot({ path: info.outputPath(`github-${name}-${colorScheme}.png`) });
    }
    await page.emulateMedia({ colorScheme: null });
  };
  await shots("start");
  // An organization's name that is none, said at once.
  await steps.getByRole("button", { name: "建在组织下" }).click();
  const org = steps.getByRole("textbox", { name: "组织名" });
  await org.fill("no such/name");
  await expect(org).toHaveAttribute("aria-invalid", "true");
  await expect(steps.getByTestId("github-make-app")).toBeDisabled();
  await org.press("Escape");

  // Making it, on GitHub: back here through 127.0.0.1, and the API starts again with it.
  await steps.getByTestId("github-make-app").click();
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const back = await openServerSettings(page, true);
  const done = back.getByTestId("github-steps");
  await expect(done.getByTestId("github-app-done")).toContainText("animaquill", {
    timeout: 60_000,
  });
  await expect(done.locator('[data-step="install"]')).toHaveAttribute("data-state", "current");
  for (const file of ["github-app.json", "github-app.pem"])
    expect(statSync(join(backend.dataDir, file)).mode & 0o777, file).toBe(0o600);
  expect(backend.output).toContain("已接上 GitHub App animaquill");
  await shots("install");

  // Installing: GitHub comes back to the setup URL, and the server asks it where it is.
  await done.getByTestId("github-install").click();
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const installed = (await openServerSettings(page, true)).getByTestId("github-steps");
  await expect(installed.getByTestId("github-install-done")).toContainText("装在 octo", {
    timeout: 30_000,
  });
  await expect(installed.locator('[data-step="connect"]')).toHaveAttribute("data-state", "current");

  // Connecting the account: the person of this machine, with the account of GitHub.
  await installed.getByTestId("github-connect").click();
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const connected = (await openServerSettings(page, true)).getByTestId("github-steps");
  await expect(connected.getByTestId("github-connect-done")).toHaveText("已连接 octo", {
    timeout: 30_000,
  });
  for (const step of ["app", "install", "connect"])
    await expect(connected.locator(`[data-step="${step}"]`)).toHaveAttribute("data-state", "done");
  // Still the person of this machine: the rest of the server's settings are theirs.
  await expect(page.getByTestId("settings").getByTestId("server-data-dir")).toHaveText(
    backend.dataDir,
  );
  await shots("done");
  await page.keyboard.press("Escape");

  // A new project is saved to GitHub: into a new repository of the account.
  await page.getByRole("button", { name: "新建项目" }).first().click();
  const making = page.locator("dialog[data-create-phase]");
  await making.getByRole("textbox", { name: "项目名称" }).fill("存到 GitHub 的片子");
  await making.getByRole("textbox", { name: "仓库名" }).fill("my-film");
  await making.getByRole("button", { name: "新建", exact: true }).click();
  await expect(making).toHaveAttribute("data-create-phase", "done", { timeout: 60_000 });
  await making.getByRole("button", { name: "完成" }).click();
  const listed = await api(page, "/api/projects");
  const id = listed.projects[0].id as string;
  const status = await api(page, `/api/projects/${id}/repository`);
  expect(status.repository).toMatchObject({ place: "github" });
  const repo = status.repository.id as number;
  const files = (await (await fetch(`${github}/_fake/files?repo=${repo}`)).json()) as Record<
    string,
    string
  >;
  expect(Object.keys(files)).toContain("animaquill.json");

  // Someone pushes to it on GitHub: no webhook, the server finds it by asking.
  const timeline = files["timelines/main/timeline.json"]!;
  const pushed = await fetch(`${github}/_fake/commit?user=70000999.friend&repo=${repo}`, {
    method: "POST",
    body: JSON.stringify({
      "timelines/main/timeline.json": timeline.replace("{", '{\n  "edited": "on GitHub",'),
    }),
  });
  expect(pushed.status).toBe(200);
  await expect
    .poll(async () => (await api(page, `/api/projects/${id}/repository`)).reason, {
      timeout: 60_000,
    })
    .toBe("diverged");
  expect(
    problems.filter(
      (each) =>
        !/WebSocket|Failed to load resource|ERR_CONNECTION_REFUSED|NetworkError|503/.test(each),
    ),
  ).toEqual([]);
});

test("the way back on 127.0.0.1 only sends on; a state of another browser or used once is refused", async ({
  page,
}) => {
  const hop = await backend.call(
    "GET",
    "/aq-github/manifest?code=abc&state=nope",
    {},
    `127.0.0.1:${backend.port}`,
  );
  expect(hop.status).toBe(303);
  // ...which leads to nothing made: the state is not this browser's.
  await page.goto(await backend.addressToOpen());
  await expect(page.locator("[data-cloud-list]").first()).toHaveAttribute(
    "data-cloud-list",
    "ready",
    { timeout: 30_000 },
  );
  await page.goto(
    `http://127.0.0.1:${backend.port}/aq-github/manifest?code=abc&state=${"x".repeat(43)}`,
  );
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const settings = await openServerSettings(page, true);
  // There is an App already (the test before): the step stays done, nothing new was made.
  await expect(settings.getByTestId("github-app-done")).toBeVisible();
  expect(
    (await backend.call("GET", "/api/auth/session", {}, `127.0.0.1:${backend.port}`)).status,
  ).toBe(421);
});
