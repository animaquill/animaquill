/**
 * `npx animaquill --listen` on sites a team gives it (`--public-origin` and `AQ_SITE_*`), not those
 * of this computer, in Chrome, against the fake GitHub of `@animaquill/server`: the page takes its
 * sites from the server, GitHub comes back to the editor's site, a project opens with its
 * compositor on the site given for it; and where the compositor and the scenes are on the editor's
 * domain, it says so as it starts and in "设置 › 服务器", with the callback URL the App needs, for
 * whoever runs it. Plain HTTP on names of tests under `.test`, which Chrome is told lead here and
 * count as secure, as HTTPS would.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { Backend } from "./backend-support.ts";

test.describe.configure({ mode: "serial" });

const PORT = 7668;
const GITHUB_PORT = 8470;
const EDITOR = `http://editor.aqteam.test:${PORT}`;
const COMPOSITOR = `http://sandbox.aqteam.test:${PORT}`;
const SCENE = `http://scene-{n}.aqteam.test:${PORT}`;
const ORIGINS = [
  EDITOR,
  COMPOSITOR,
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => SCENE.replace("{n}", String(n))),
];

const FAKE = fileURLToPath(new URL("../../server/src/test/fake-github-server.ts", import.meta.url));
const ADA = { id: 72_000_001, login: "ada" };

test.use({
  launchOptions: {
    ignoreDefaultArgs: ["--hide-scrollbars"],
    args: [
      "--site-per-process",
      "--enable-experimental-web-platform-features",
      "--host-resolver-rules=MAP *.aqteam.test 127.0.0.1",
      `--unsafely-treat-insecure-origin-as-secure=${ORIGINS.join(",")}`,
    ],
    ...(process.env["AQ_CHROME"] && { executablePath: process.env["AQ_CHROME"] }),
  },
});

let backend: Backend;
let fake: ChildProcess | undefined;
const github = `http://127.0.0.1:${GITHUB_PORT}`;

// Chrome alone is told where the names lead.
test.skip(({ browserName }) => browserName !== "chromium");

test.beforeAll(async () => {
  test.setTimeout(240_000);
  fake = spawn(process.execPath, [FAKE], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(GITHUB_PORT),
      // GitHub comes back to the editor's site itself, as to any site of its own.
      CALLBACK_URL: `${EDITOR}/api/auth/github/callback`,
    },
  });
  let said = "";
  fake.stdout?.on("data", (part: Buffer) => (said += part.toString()));
  const until = Date.now() + 30_000;
  while (!said.includes("fake GitHub on")) {
    if (fake.exitCode !== null || Date.now() > until)
      throw new Error(`the fake GitHub did not start: ${said}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  expect(
    (await fetch(`${github}/_fake/install?user=${ADA.id}.${ADA.login}`, { method: "POST" })).ok,
  ).toBe(true);
  backend = new Backend(
    PORT,
    {
      AQ_GITHUB_URL: github,
      AQ_GITHUB_API_URL: `${github}/api`,
      AQ_GITHUB_POLL_SECONDS: "2",
      GITHUB_APP_ID: "1000001",
      GITHUB_APP_SLUG: "animaquill",
      GITHUB_CLIENT_ID: "Iv1.a1b2c3d4e5f60718",
      GITHUB_CLIENT_SECRET: "client-secret-value",
      GITHUB_APP_PRIVATE_KEY: await (await fetch(`${github}/_fake/key`)).text(),
      AQ_SITE_COMPOSITOR: COMPOSITOR,
      AQ_SITE_SCENE: SCENE,
    },
    undefined,
    ["--listen", "127.0.0.1", "--allow-http", "--public-origin", EDITOR, "--allow", "ada"],
  );
  await backend.remove();
  await backend.start();
});

test.afterAll(async () => {
  await backend?.remove();
  fake?.kill();
});

/** "设置 › 服务器". */
async function serverSettings(page: Page) {
  await page.locator("header").getByRole("button", { name: "设置", exact: true }).click();
  const settings = page.getByTestId("settings");
  await settings
    .getByRole("navigation", { name: "设置分组" })
    .getByRole("button", { name: "服务器", exact: true })
    .click();
  return settings;
}

test("on sites of its own: signed in through GitHub, the compositor on its site, and what to look out for said", async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  expect(backend.output).toContain(`已启动：${EDITOR}/`);
  expect(backend.output).toContain("和编辑器在同一个域名 aqteam.test 下");
  expect(backend.output).toContain(
    `GitHub App 的回调地址（Callback URL）要有这一个，否则用 GitHub 登录回不来：${EDITOR}/api/auth/github/callback`,
  );
  // Only by the names it was given: this computer's own lead nowhere.
  expect((await backend.call("GET", "/", {}, `animaquill.localhost:${PORT}`)).status).toBe(421);
  expect((await backend.call("GET", "/", {}, `localhost:${PORT}`)).status).toBe(421);

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "fake_user", value: `${ADA.id}.${ADA.login}`, url: github }]);
  await context.route("https://avatars.githubusercontent.com/**", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  const page = await context.newPage();
  try {
    await page.goto(`${EDITOR}/`);
    await page.getByRole("button", { name: "用 GitHub 登录" }).click();
    await expect(page.locator("[data-cloud-list]").first()).toHaveAttribute(
      "data-cloud-list",
      "ready",
      { timeout: 30_000 },
    );
    await expect(page.locator("header").getByRole("button", { name: "账号：ada" })).toBeVisible();

    const settings = await serverSettings(page);
    await expect(settings.getByTestId("server-http")).toContainText("用的是 http");
    await expect(settings.getByTestId("server-same-site")).toHaveText(
      /合成器或场景和编辑器在同一个域名 aqteam\.test 下：场景里的项目代码能给编辑器写 cookie/,
    );
    await expect(settings.getByTestId("server-callback")).toHaveText(
      `${EDITOR}/api/auth/github/callback`,
    );
    if (info.project.name === "backend-chromium")
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme });
        await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
        await settings.screenshot({ path: info.outputPath(`sites-settings-${colorScheme}.png`) });
      }
    await page.emulateMedia({ colorScheme: null });
    await page.keyboard.press("Escape");

    // A project of the team, open: its preview is the compositor on the site given for it.
    await page.getByRole("button", { name: "新建项目" }).first().click();
    const making = page.locator("dialog[data-create-phase]");
    await making.getByRole("textbox", { name: "项目名称" }).fill("站点的片子");
    await making.getByRole("textbox", { name: "仓库名" }).fill("sites-film");
    await making.getByRole("button", { name: "新建", exact: true }).click();
    await expect(making).toHaveAttribute("data-create-phase", "done", { timeout: 60_000 });
    await making.getByRole("button", { name: "完成" }).click();
    await expect(page).toHaveTitle("站点的片子 - AnimaQuill", { timeout: 30_000 });
    await expect(page.locator("footer [data-cloud-level]")).toHaveText("已同步", {
      timeout: 30_000,
    });
    await expect
      .poll(() => page.frames().map((frame) => frame.url()), { timeout: 30_000 })
      .toContain(`${COMPOSITOR}/compositor.html`);
  } finally {
    await context.close();
  }
});
