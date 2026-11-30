/**
 * `npx animaquill` with its backend, saving to GitHub, against
 * the fake GitHub of `@animaquill/server` (src/test/fake-github-server.ts), in Chrome and Firefox:
 * "设置 › 服务器" makes a GitHub App by its manifest, which comes back through 127.0.0.1 to the
 * editor's site; its credentials go into the data folder for this user alone, and the API starts
 * again with them while the page waits; then installing it, and connecting the account, which
 * the person of this machine stays; a new project is saved to GitHub; and a commit someone pushes
 * there is found by asking, as no webhook reaches this computer. A project made before connecting
 * stays in a repository here, and moving it to GitHub connects first and comes back to that. Then
 * each step gone back on: the account disconnected and connected again, the App deleted on GitHub
 * and found again, the server on another port than the App has on GitHub, another App in place of
 * this one (its files kept), and an App the server cannot start with.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { showTab } from "../../ui/e2e/support.ts";
import { Backend, notRoot } from "./backend-support.ts";

test.describe.configure({ mode: "serial" });

/** `moved`: the same data folder on another port, see the test of that. */
const PORTS: Readonly<Record<string, { editor: number; github: number; moved: number }>> = {
  "backend-chromium": { editor: 7654, github: 8464, moved: 7662 },
  "backend-firefox": { editor: 7653, github: 8463, moved: 7661 },
};

const FAKE = fileURLToPath(new URL("../../server/src/test/fake-github-server.ts", import.meta.url));

let backend: Backend;
let fake: ChildProcess | undefined;
let github: string;

// oxlint-disable-next-line eslint/no-empty-pattern -- Playwright gives the fixtures first
test.beforeAll(async ({}, info) => {
  test.setTimeout(180_000);
  const ports = PORTS[info.project.name] ?? { editor: 7652, github: 8462, moved: 7660 };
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

/**
 * Pictures of the settings (or of `target`) in both themes, in Chrome alone, to look at: and as
 * narrow as `widths`, light.
 */
const shoot = async (
  page: Page,
  info: TestInfo,
  name: string,
  target: Locator = page.getByTestId("settings"),
  widths: readonly number[] = [],
) => {
  if (info.project.name !== "backend-chromium") return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await target.screenshot({ path: info.outputPath(`github-${name}-${colorScheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: "light" });
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await target.screenshot({ path: info.outputPath(`github-${name}-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: null });
};

/** Signed in, on the editor, with "设置 › 服务器" open. */
const openSignedIn = async (page: Page) => {
  await page.goto(await backend.addressToOpen());
  await expect(page.locator("[data-cloud-list]").first()).toHaveAttribute(
    "data-cloud-list",
    "ready",
    { timeout: 30_000 },
  );
  return openServerSettings(page);
};

test("from the settings: the App made, installed and the account connected; projects go to GitHub, and what others push there is found", async ({
  page,
}, info) => {
  test.setTimeout(540_000);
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
  const shots = (name: string, widths: readonly number[] = []) =>
    shoot(page, info, name, settings, widths);
  await expect(steps.locator('[data-step="app"]')).toContainText("只属于你");
  await shots("start");
  // An organization's name that is none, said at once, and where.
  await steps.getByRole("button", { name: "建在组织下" }).click();
  const org = steps.getByRole("textbox", { name: "组织名" });
  await expect(org).toHaveAttribute("placeholder", "组织名（个人账号留空）");
  await org.fill("no such/name");
  await expect(org).toHaveAttribute("aria-invalid", "true");
  await expect(org).toHaveAccessibleDescription(/只能有字母、数字和连字符/);
  await expect(steps.getByTestId("github-make-app")).toBeDisabled();
  await shots("organization", [760, 520]);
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
  await expect(done.locator('[data-step="app"]')).toContainText("（已完成）");
  await shots("install", [760, 520]);

  // Installing: GitHub comes back to the setup URL, and the server asks it where it is.
  await done.getByTestId("github-install").click();
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const installed = (await openServerSettings(page, true)).getByTestId("github-steps");
  await expect(installed.getByTestId("github-install-done")).toContainText("装在 octo", {
    timeout: 30_000,
  });
  await expect(installed.locator('[data-step="connect"]')).toHaveAttribute("data-state", "current");
  await page.keyboard.press("Escape");

  // Not connected yet: a new project is saved here, and moving it to GitHub connects first, and
  // comes back to the dialog of the move.
  await page.getByRole("button", { name: "新建项目" }).first().click();
  const makingHere = page.locator("dialog[data-create-phase]");
  await makingHere.getByRole("textbox", { name: "项目名称" }).fill("先存在本机的片子");
  await makingHere.getByRole("button", { name: "新建", exact: true }).click();
  await expect(makingHere).toHaveAttribute("data-create-phase", "done", { timeout: 60_000 });
  await makingHere.getByRole("button", { name: "完成" }).click();
  const repositoryStatus = page.locator('footer [data-save-status="github"]');
  await expect(repositoryStatus).toContainText("本机仓库", { timeout: 60_000 });
  await expect(repositoryStatus).toContainText("已同步", { timeout: 90_000 });
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "项目属性…", exact: true }).click();
  const properties = page.getByTestId("project-properties");
  await properties
    .getByRole("navigation", { name: "项目属性的分组" })
    .getByRole("button", { name: "存放和同步" })
    .click();
  await properties.getByRole("button", { name: "搬到 GitHub…" }).click();
  const connectFirst = page.getByRole("dialog", { name: "搬到 GitHub" });
  await expect(connectFirst).toContainText("要先连接你的 GitHub 账号");
  await connectFirst.getByRole("button", { name: "连接 GitHub 账号" }).click();
  // Back from GitHub: the dialog of the move, as people left it, counted.
  const move = page.getByRole("dialog", { name: "搬到 GitHub" });
  await expect(move).toHaveAttribute("data-move-stage", "ready", { timeout: 60_000 });
  await expect(move.locator('[data-move-fact="history"]')).toHaveText(/^\d+ 次存档$/);
  if (info.project.name === "backend-chromium")
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await move.screenshot({ path: info.outputPath(`move-after-connect-${colorScheme}.png`) });
    }
  await page.emulateMedia({ colorScheme: null });
  await move.getByRole("textbox", { name: "仓库名" }).fill("moved-here");
  await move.getByRole("button", { name: /^搬到 GitHub/ }).click();
  await expect(page.getByText("「先存在本机的片子」已搬到 GitHub：octo/moved-here")).toBeVisible({
    timeout: 180_000,
  });
  await expect(repositoryStatus).toContainText("GitHub 仓库", { timeout: 60_000 });

  // Connected: the person of this machine, with the account of GitHub.
  const connected = (await openServerSettings(page)).getByTestId("github-steps");
  await expect(connected.getByTestId("github-connect-done")).toContainText("已连接 octo", {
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
  // Back to the start page, from the project moved a moment ago.
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menuitem", { name: "关闭项目", exact: true }).click();

  // A new project is saved to GitHub: into a new repository of the account.
  await page.getByRole("button", { name: "新建项目" }).first().click();
  const making = page.locator("dialog[data-create-phase]");
  await making.getByRole("textbox", { name: "项目名称" }).fill("存到 GitHub 的片子");
  await making.getByRole("textbox", { name: "仓库名" }).fill("my-film");
  await making.getByRole("button", { name: "新建", exact: true }).click();
  await expect(making).toHaveAttribute("data-create-phase", "done", { timeout: 60_000 });
  await making.getByRole("button", { name: "完成" }).click();
  const listed = await api(page, "/api/projects");
  const id = (listed.projects as { id: string; name: string }[]).find(
    (each) => each.name === "存到 GitHub 的片子",
  )!.id;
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
    // Asked every 2 s; the merge that follows runs in the worker, which a loaded machine (the
    // whole run in four workers) may keep waiting for a while.
    .poll(async () => (await api(page, `/api/projects/${id}/repository`)).reason, {
      timeout: 180_000,
      intervals: [1000],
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

test("the account disconnected, and connected again", async ({ page }, info) => {
  const settings = await openSignedIn(page);
  const steps = settings.getByTestId("github-steps");
  await expect(steps.getByTestId("github-connect-done")).toContainText("已连接 octo");
  await steps.getByTestId("github-disconnect").click();
  const sure = page.getByRole("dialog", { name: "断开 GitHub 账号 octo？" });
  await expect(sure).toContainText("已经存到 GitHub 的项目不受影响");
  await shoot(page, info, "disconnect", page.locator("body"));
  await sure.getByRole("button", { name: "断开" }).click();
  await expect(steps.locator('[data-step="connect"]')).toHaveAttribute("data-state", "current");
  await expect(steps.locator('[data-step="install"]')).toHaveAttribute("data-state", "done");
  // The rest of the server's settings stay this person's.
  await expect(settings.getByTestId("server-data-dir")).toHaveText(backend.dataDir);

  await steps.getByTestId("github-connect").click();
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const again = (await openServerSettings(page, true)).getByTestId("github-steps");
  await expect(again.getByTestId("github-connect-done")).toHaveText(/已连接 octo/, {
    timeout: 30_000,
  });
});

/** A change the page asks of the API (POST), with what the page sends with it. */
const change = (page: Page, address: string) =>
  page.evaluate(async (to) => {
    const binding = localStorage.getItem("animaquill.local.binding") ?? "";
    const response = await fetch(to, {
      method: "POST",
      headers: {
        "x-animaquill-binding": binding,
        "x-animaquill": "1",
        "content-type": "application/json",
      },
      body: "{}",
    });
    return response.status;
  }, address);

const closeSettings = (page: Page) =>
  page.getByTestId("settings").getByRole("button", { name: "关闭设置" }).click();

/** A card of the start page, by the name of its project. */
const card = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("li[data-project]")
    .filter({ has: page.getByText(name, { exact: true }) });

const toStart = async (page: Page) => {
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menuitem", { name: "关闭项目", exact: true }).click();
  await expect(page)
    .not.toHaveURL(/\/p\//, { timeout: 30_000 })
    .catch(async (error: unknown) => {
      await page.screenshot({ path: test.info().outputPath("to-start.png") });
      throw error;
    });
  await expect(page.getByRole("button", { name: "新建项目" }).first()).toBeVisible();
};

/** A new project, saved where new ones are saved now; the editor stays on it. */
const makeProject = async (page: Page, name: string): Promise<string> => {
  await page.getByRole("button", { name: "新建项目" }).first().click();
  const making = page.locator("dialog[data-create-phase]");
  await making.getByRole("textbox", { name: "项目名称" }).fill(name);
  await making
    .getByRole("button", { name: "新建", exact: true })
    .click({ timeout: 20_000 })
    .catch(async (error: unknown) => {
      await page.screenshot({ path: test.info().outputPath("make-project.png") });
      throw error;
    });
  await expect(making).toHaveAttribute("data-create-phase", "done", { timeout: 180_000 });
  await making.getByRole("button", { name: "完成" }).click();
  const status = page.locator('footer [data-save-status="github"]');
  await expect(status).toContainText("已同步", { timeout: 90_000 });
  const listed = (await api(page, "/api/projects")).projects as { id: string; name: string }[];
  return listed.find((each) => each.name === name)!.id;
};

test("the projects still saved here go to GitHub all at once from the settings, one at a time, each on its card; a copy of before goes; one whose project is gone is listed last", async ({
  page,
}, info) => {
  test.setTimeout(900_000);
  page.setDefaultTimeout(90_000);
  const problems = watch(page);
  /** Pictures as narrow as 760, in both themes. */
  const narrow = async (name: string, target: Locator) => {
    await page.setViewportSize({ width: 760, height: 900 });
    await shoot(page, info, name, target, [520]);
    await page.setViewportSize({ width: 1440, height: 900 });
  };
  const faults = (query: string) =>
    fetch(`${github}/_fake/faults?${query}`, { method: "POST" }).then((answer) => {
      expect(answer.ok).toBe(true);
    });
  // Not connected for a moment: new projects are saved here, as before connecting.
  const settings = await openSignedIn(page);
  const steps = settings.getByTestId("github-steps");
  await steps.getByTestId("github-disconnect").click();
  await page
    .getByRole("dialog", { name: "断开 GitHub 账号 octo？" })
    .getByRole("button", { name: "断开" })
    .click();
  await expect(steps.locator('[data-step="connect"]')).toHaveAttribute("data-state", "current");
  // Without loading the page again: where new projects go follows the account at once.
  await closeSettings(page);
  const names = ["批量一", "批量二", "批量三", "批量四"];
  const ids: string[] = [];
  for (const name of names) {
    ids.push(await makeProject(page, name));
    if (name === "批量二") {
      // A picture, into the large file storage of the repository here.
      const bytes = Buffer.concat([
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
          "base64",
        ),
        Buffer.alloc(40_000, 7),
      ]);
      await showTab(page, "assets");
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "导入" }).click();
      await (await chooser).setFiles({ name: "封面.png", mimeType: "image/png", buffer: bytes });
      const oid = createHash("sha256").update(bytes).digest("hex");
      const object = join(
        backend.dataDir,
        "repos",
        `${ids.at(-1)}.git`,
        "lfs",
        "objects",
        oid.slice(0, 2),
        oid.slice(2, 4),
        oid,
      );
      await expect.poll(() => existsSync(object), { timeout: 180_000 }).toBe(true);
      // ...and the page knows it went: closing does not ask about an upload on its way.
      await expect(page.locator('footer [data-save-status="github"]')).not.toHaveAttribute(
        "data-uploads",
        /./,
        { timeout: 180_000 },
      );
    }
    await toStart(page);
  }
  // Someone pushed a workflow of GitHub Actions into one of them, which GitHub would not take.
  const user = notRoot();
  const asOwner = {
    ...(user && { uid: user.uid, gid: user.gid, env: { ...process.env, HOME: user.home } }),
  };
  const clone = join(backend.dataDir, "..", `workflow-${info.project.name}`);
  rmSync(clone, { recursive: true, force: true });
  const run = (cwd: string, ...args: string[]) => {
    const done = spawnSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
      { cwd, encoding: "utf8", ...asOwner },
    );
    expect(done.status, done.stderr).toBe(0);
  };
  run(
    join(backend.dataDir, ".."),
    "clone",
    "-q",
    join(backend.dataDir, "repos", `${ids[2]}.git`),
    clone,
  );
  mkdirSync(join(clone, ".github", "workflows"), { recursive: true });
  writeFileSync(join(clone, ".github", "workflows", "ci.yml"), "on: push\n");
  run(clone, "add", "-A");
  run(clone, "commit", "-q", "-m", "ci");
  run(clone, "push", "-q", "origin", "main");

  // Connected again: the settings say how many are still here, with the way to move them all.
  const again = await openServerSettings(page);
  await again.getByTestId("github-steps").getByTestId("github-connect").click();
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const connected = await openServerSettings(page, true);
  const row = connected.locator('[data-setting="server.moveHere"]');
  await expect(row).toContainText("还有 4 个项目存在本机仓库里", { timeout: 30_000 });
  await narrow("move-here-row", row);
  // GitHub's large file storage is full: the one with the picture stops, the rest go on.
  await faults("lfsQuota=1");
  await row.getByRole("button", { name: "搬到 GitHub…" }).click();
  const dialog = page.getByRole("dialog", { name: "把本机仓库里的项目搬到 GitHub" });
  await expect(dialog.locator("[data-move-many-row]")).toHaveCount(4, { timeout: 30_000 });
  for (const id of ids)
    await expect(dialog.locator(`[data-move-many-row="${id}"]`)).toHaveAttribute(
      "data-counting",
      "counted",
      { timeout: 60_000 },
    );
  const blocked = dialog.locator(`[data-move-many-row="${ids[2]}"]`);
  await expect(blocked).toHaveAttribute("data-blocked", "true");
  await expect(blocked).toContainText(".github/workflows/ci.yml");
  await expect(blocked.getByRole("checkbox")).toBeDisabled();
  await expect(blocked.getByRole("checkbox")).not.toBeChecked();
  for (const id of [ids[0], ids[1], ids[3]])
    await expect(
      dialog.locator(`[data-move-many-row="${id}"]`).getByRole("checkbox"),
    ).toBeChecked();
  const firstName = dialog.getByRole("textbox", { name: "「批量一」的仓库名" });
  await expect(firstName).toHaveValue("pi-liang-yi");
  await expect(dialog.locator("[data-move-many-total]")).toContainText("共 3 个项目，大文件");
  await expect(dialog).toContainText("以 GitHub 为准");
  const start = dialog.locator("[data-move-many-start]");
  await expect(start).toHaveText(/^搬 3 个项目（/);
  await expect(start).toBeDisabled();
  await dialog.getByRole("checkbox", { name: /我知道：放进去以后不能单独删掉/ }).check();
  await expect(start).toBeEnabled();
  // Enter takes the name, and starts nothing: only the button does.
  await firstName.press("Enter");
  await expect(firstName).not.toBeFocused();
  await expect(dialog).toBeVisible();
  expect((await api(page, `/api/projects/${ids[0]}/repository/move`)).phase).not.toBe("pushing");
  await narrow("move-many-dialog", dialog);
  await start.click();
  await expect(dialog).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByText("3 个项目开始搬到 GitHub")).toBeVisible();

  // One after another: two done, the one with the picture stopped, said where the moves are.
  const place = async (id: string) =>
    (await api(page, `/api/projects/${id}/repository`)).repository?.place;
  await expect.poll(() => place(ids[0]!), { timeout: 180_000 }).toBe("github");
  await expect.poll(() => place(ids[3]!), { timeout: 180_000 }).toBe("github");
  const reopened = page.getByTestId("settings");
  const stopped = reopened.getByTestId("server-move-stopped");
  await expect(stopped).toContainText("「批量二」搬到 GitHub 停下了：GitHub 的大文件额度满了", {
    timeout: 180_000,
  });
  // Nothing else on its way any more, as the row says once it asked again.
  await expect(reopened.getByTestId("server-moves-going")).toHaveCount(0, { timeout: 30_000 });
  expect(await place(ids[1]!)).toBe("local");
  expect(await place(ids[2]!)).toBe("local");
  await expect(reopened.locator('[data-setting="server.moveHere"]')).toContainText(
    "还有 1 个项目存在本机仓库里",
  );
  await narrow("move-here-stopped", reopened.locator('[data-setting="server.moveHere"]'));
  await closeSettings(page);
  // ...and on its card, with the bar along the foot of the cover.
  const stoppedCard = card(page, "批量二");
  await expect(stoppedCard).toContainText("搬到 GitHub 停下了", { timeout: 30_000 });
  await expect(stoppedCard.locator('[data-move-state="stopped"]')).toBeVisible();
  await narrow("card-stopped", stoppedCard);
  // Room again, slowly: how far, on the card.
  await faults("lfsQuota=0&lfsDelayMs=20000");
  expect(await change(page, `/api/projects/${ids[1]}/repository/move/resume`)).toBe(200);
  // Gone on elsewhere (here by hand): a page opened now sees it so at once.
  await page.reload();
  await expect(stoppedCard).toContainText(/正在搬到 GitHub \d+%/, { timeout: 60_000 });
  await expect(stoppedCard.locator('[data-move-state="going"]')).toBeVisible();
  await narrow("card-going", stoppedCard);
  if (info.project.name === "backend-chromium") {
    await page.setViewportSize({ width: 760, height: 900 });
    await stoppedCard.scrollIntoViewIfNeeded();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({ path: info.outputPath(`start-moving-760-${colorScheme}.png`) });
    }
    await page.emulateMedia({ colorScheme: null });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await faults("lfsDelayMs=0");
  await expect.poll(() => place(ids[1]!), { timeout: 240_000 }).toBe("github");
  await expect(stoppedCard).not.toContainText("搬到 GitHub", { timeout: 60_000 });

  // The copy of before of one of them: shown, checked, taken away.
  await card(page, "批量一").locator("a, button").first().click();
  await expect(page.locator('footer [data-save-status="github"]')).toContainText("GitHub 仓库", {
    timeout: 60_000,
  });
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "项目属性…", exact: true }).click();
  const properties = page.getByTestId("project-properties");
  await properties
    .getByRole("navigation", { name: "项目属性的分组" })
    .getByRole("button", { name: "存放和同步" })
    .click();
  await expect(properties).toContainText("还在服务器上留着一份");
  await properties.getByRole("button", { name: "删掉…" }).click();
  const removing = page.getByRole("dialog", { name: "删掉搬之前的本机仓库？" });
  await expect(removing).toHaveAttribute("data-copy-stage", "ready", { timeout: 60_000 });
  await expect(removing).toContainText(`repos/${ids[0]}.git`);
  await expect(removing).toContainText("项目已经全部在 GitHub 上的 octo/pi-liang-yi 里了");
  await expect(removing).toContainText("删了不能恢复");
  await narrow("remove-copy", removing);
  await removing.getByRole("button", { name: /^删掉（/ }).click();
  await expect(page.getByText(/^已删掉搬之前的本机仓库，腾出 /)).toBeVisible({ timeout: 60_000 });
  expect(existsSync(join(backend.dataDir, "repos", `${ids[0]}.git`))).toBe(false);
  await expect(properties).not.toContainText("还在服务器上留着一份", { timeout: 30_000 });
  // The keyboard is back in the properties, where the row that opened the dialog was: Escape
  // closes them.
  await expect(properties.locator(":focus")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(properties).toBeHidden();
  await toStart(page);

  // A project deleted once it moved: its copy of before is listed to restore, last, said moved.
  await card(page, "批量四").getByRole("button", { name: "“批量四”的更多操作" }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "删除项目…", exact: true }).click();
  await page
    .getByRole("dialog", { name: "删除在线项目“批量四”？" })
    .getByRole("button", { name: "删除在线项目" })
    .click();
  // Where its last change is not on GitHub yet, it is asked about that too: deleted all the same
  // (this browser may keep its own copy then, which is not the server's any more).
  const anyway = page.getByRole("button", { name: /^仍然删除/ });
  const listed = async () =>
    ((await api(page, "/api/projects")).projects as { id: string }[]).some(
      (each) => each.id === ids[3],
    );
  await expect(async () => {
    if (await anyway.isVisible()) await anyway.click();
    expect(await listed()).toBe(false);
  }).toPass({ timeout: 90_000 });
  await page.locator('[data-new="openRepository"]').click();
  const opening = page.getByRole("dialog", { name: "从仓库打开" });
  const source = opening.getByRole("radiogroup", { name: "仓库在哪" });
  await source.getByRole("radio", { name: "本机仓库" }).click();
  const options = opening.getByRole("option");
  await expect(options.last()).toContainText("批量四", { timeout: 30_000 });
  await expect(options.last().locator("[data-moved-to]")).toHaveText(
    "已搬到 GitHub：octo/pi-liang-si",
  );
  await narrow("restore-moved", opening);
  await page.keyboard.press("Escape");
  expect(
    problems.filter(
      (each) =>
        !/WebSocket|Failed to load resource|ERR_CONNECTION_REFUSED|NetworkError|503|409/.test(each),
    ),
  ).toEqual([]);
});

test("the App deleted on GitHub: said at the first step, and found again", async ({
  page,
}, info) => {
  expect((await fetch(`${github}/_fake/app?deleted=1`, { method: "POST" })).status).toBe(204);
  // Asked about as the settings are read, at most as often as branches are (2 s here).
  const settings = await openSignedIn(page);
  await expect(async () => {
    await page.keyboard.press("Escape");
    await openServerSettings(page);
    await expect(settings.getByTestId("github-missing")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  const steps = settings.getByTestId("github-steps");
  await expect(steps.locator('[data-step="app"]')).toHaveAttribute("data-state", "current");
  await expect(steps.getByTestId("github-missing")).toHaveAttribute("role", "alert");
  await expect(steps.getByTestId("github-replace")).toBeVisible();
  await shoot(page, info, "missing");
  expect((await fetch(`${github}/_fake/app?deleted=0`, { method: "POST" })).status).toBe(204);
  await steps.getByTestId("github-recheck").click();
  await expect(steps.getByTestId("github-app-done")).toBeVisible({ timeout: 30_000 });
  await expect(steps.locator('[data-step="connect"]')).toHaveAttribute("data-state", "done");
});

test("a clock off GitHub's: made up for and said; where GitHub does not take the App even so, the clock is what is said", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const onFake = (path: string) => fetch(`${github}/_fake/${path}`, { method: "POST" });
  expect((await onFake("clock?ahead=600")).status).toBe(204);
  const settings = await openSignedIn(page);
  // Asked again as the settings are read, at most as often as branches are (2 s here).
  await expect(async () => {
    await page.keyboard.press("Escape");
    await openServerSettings(page);
    await expect(settings.getByTestId("github-clock")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60_000 });
  const steps = settings.getByTestId("github-steps");
  // The server signs by GitHub's clock for now: every step stays done.
  for (const step of ["app", "install", "connect"])
    await expect(steps.locator(`[data-step="${step}"]`)).toHaveAttribute("data-state", "done");
  await expect(settings.getByTestId("github-clock")).toContainText("差了约 10 分钟");
  await shoot(page, info, "clock");

  // And deleted as well: the clock is what is said, not that the App is gone.
  expect((await onFake("app?deleted=1")).status).toBe(204);
  await settings.getByTestId("github-clock-recheck").click();
  const off = steps.getByTestId("github-clock");
  await expect(off).toHaveAttribute("role", "alert", { timeout: 30_000 });
  await expect(off).toContainText("把电脑时间调准后点重新检查");
  await expect(steps.getByTestId("github-missing")).toHaveCount(0);
  await expect(steps.getByTestId("github-replace")).toHaveCount(0);
  await shoot(page, info, "clock-off");

  expect((await onFake("app?deleted=0")).status).toBe(204);
  expect((await onFake("clock?ahead=0")).status).toBe(204);
  await steps.getByTestId("github-recheck").click();
  await expect(steps.getByTestId("github-app-done")).toBeVisible({ timeout: 30_000 });
  await expect(settings.getByTestId("github-clock")).toHaveCount(0);
});

test("on another port than the App has on GitHub: said, with the addresses to give it there", async ({
  page,
}, info) => {
  const before = backend;
  const at = (port: number) => `http://127.0.0.1:${port}/aq-github/callback`;
  await before.stop();
  const port = (PORTS[info.project.name] ?? { moved: 7660 }).moved;
  backend = new Backend(port, before.env, before.dataDir);
  await backend.start();
  const settings = await openSignedIn(page);
  const steps = settings.getByTestId("github-steps");
  for (const step of ["app", "install", "connect"])
    await expect(steps.locator(`[data-step="${step}"]`)).toHaveAttribute("data-state", "done");
  const moved = settings.getByTestId("github-moved");
  await expect(moved).toContainText(`127.0.0.1:${before.port}`);
  await expect(moved).toContainText(`127.0.0.1:${port}`);
  // To GitHub, in a tab of its own: the addresses to give the App there, here.
  const [tab] = await Promise.all([
    page.waitForEvent("popup"),
    moved.getByRole("link", { name: "去 GitHub 改地址" }).click(),
  ]);
  await tab.close();
  const addresses = moved.getByTestId("github-addresses");
  await expect(addresses.getByText(at(port))).toHaveCount(2);
  await expect(addresses.getByRole("button", { name: "复制 Callback URL" })).toBeVisible();
  await shoot(page, info, "moved", settings, [760, 520]);
  // Changed on GitHub: so it is here too, from now on, also after a start again.
  expect(
    (
      await fetch(`${github}/_fake/callback?url=${encodeURIComponent(at(port))}`, {
        method: "POST",
      })
    ).status,
  ).toBe(204);
  await addresses.getByTestId("github-address-changed").click();
  await expect(moved).toHaveCount(0);
  const kept = JSON.parse(readFileSync(join(backend.dataDir, "github-app.json"), "utf8")) as {
    callbackUrl: string;
  };
  expect(kept.callbackUrl).toBe(at(port));
});

test("another App in place of this one: its files kept, the account let go, back to the first step", async ({
  page,
}, info) => {
  const settings = await openSignedIn(page);
  const steps = settings.getByTestId("github-steps");
  await steps.getByTestId("github-replace").click();
  const sure = page.getByRole("dialog", { name: "换一个 GitHub App？" });
  await expect(sure).toContainText("要把新 App 装到那些仓库所在的账号上");
  await shoot(page, info, "replace", page.locator("body"));
  await sure.getByRole("button", { name: "换一个 App" }).click();
  await expect(steps.getByTestId("github-make-app")).toBeVisible({ timeout: 60_000 });
  await expect(steps.locator('[data-step="install"]')).toHaveAttribute("data-state", "later");
  await expect(steps.locator('[data-step="connect"]')).toHaveAttribute("data-state", "later");
  expect(existsSync(join(backend.dataDir, "github-app.json"))).toBe(false);
  const kept = readdirSync(backend.dataDir).filter((name) => name.startsWith("github-app.old-"));
  expect(kept).toHaveLength(1);
  expect(statSync(join(backend.dataDir, kept[0]!)).mode & 0o777).toBe(0o700);
  for (const file of ["github-app.json", "github-app.pem"])
    expect(statSync(join(backend.dataDir, kept[0]!, file)).mode & 0o777, file).toBe(0o600);
  expect(backend.output).toContain("GitHub App 已撤下");

  // A new one made. The fake GitHub makes the same App again, which it has installed already, as
  // GitHub then says: the account is what is left to connect, as it was let go.
  await steps.getByTestId("github-make-app").click();
  await expect(page).toHaveURL(`${backend.editor}/`, { timeout: 30_000 });
  const made = (await openServerSettings(page, true)).getByTestId("github-steps");
  await expect(made.getByTestId("github-app-done")).toBeVisible({ timeout: 60_000 });
  await expect(made.locator('[data-step="connect"]')).toHaveAttribute("data-state", "current", {
    timeout: 30_000,
  });
});

test("an App the server cannot start with: said, with the command to start again, and another App", async ({
  page,
}, info) => {
  // Its key gone from the data folder.
  await backend.stop();
  renameSync(join(backend.dataDir, "github-app.pem"), join(backend.dataDir, "key-elsewhere"));
  await backend.start();
  const settings = await openSignedIn(page);
  const steps = settings.getByTestId("github-steps");
  await expect(steps.getByTestId("github-restart-failed")).toBeVisible();
  await expect(steps.getByText("npx animaquill", { exact: true })).toBeVisible();
  await expect(steps.getByRole("button", { name: "复制命令" })).toBeVisible();
  await shoot(page, info, "failed", settings, [520]);
  await steps.getByTestId("github-recheck").click();
  await expect(steps.getByTestId("github-restart-failed")).toBeVisible();
  await steps.getByTestId("github-replace").click();
  await page
    .getByRole("dialog", { name: "换一个 GitHub App？" })
    .getByRole("button", { name: "换一个 App" })
    .click();
  await expect(steps.getByTestId("github-make-app")).toBeVisible({ timeout: 60_000 });
  const kept = readdirSync(backend.dataDir).filter((name) => name.startsWith("github-app.old-"));
  expect(kept).toHaveLength(2);
});
