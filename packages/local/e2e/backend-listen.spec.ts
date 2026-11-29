/**
 * `npx animaquill --listen` for a team, in Chrome and Firefox, against the fake GitHub of
 * `@animaquill/server` (src/test/fake-github-server.ts): it does not start without what keeps it
 * safe; those on its list sign in through GitHub, see every project and edit one together as it
 * happens, each with stars of their own; someone not on it is told who to ask and the name to give,
 * and gets in once whoever runs it adds them in "设置 › 服务器"; taken off again, they are out at
 * once. The GitHub App comes from the environment. Each browser has a backend of its own.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { Backend } from "./backend-support.ts";

test.describe.configure({ mode: "serial" });

const PORTS: Readonly<Record<string, { editor: number; github: number }>> = {
  "backend-chromium": { editor: 7664, github: 8466 },
  "backend-firefox": { editor: 7665, github: 8467 },
};

const FAKE = fileURLToPath(new URL("../../server/src/test/fake-github-server.ts", import.meta.url));

interface Person {
  readonly id: number;
  readonly login: string;
}
const ADA: Person = { id: 72_000_001, login: "ada" };
const BOB: Person = { id: 72_000_002, login: "bob" };
const CAROL: Person = { id: 72_000_003, login: "carol" };

let backend: Backend;
let fake: ChildProcess | undefined;
let github: string;
/** The App of the fake GitHub, as the environment gives it to a team's server. */
let app: Record<string, string>;

// oxlint-disable-next-line eslint/no-empty-pattern -- Playwright gives the fixtures first
test.beforeAll(async ({}, info) => {
  test.setTimeout(180_000);
  const ports = PORTS[info.project.name] ?? { editor: 7663, github: 8465 };
  github = `http://127.0.0.1:${ports.github}`;
  fake = spawn(process.execPath, [FAKE], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(ports.github),
      // GitHub comes back through 127.0.0.1, which leads to the editor's site (local/github.ts).
      CALLBACK_URL: `http://127.0.0.1:${ports.editor}/aq-github/callback`,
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
  for (const person of [ADA, BOB, CAROL])
    expect(
      (await fetch(`${github}/_fake/install?user=${person.id}.${person.login}`, { method: "POST" }))
        .ok,
    ).toBe(true);
  app = {
    AQ_GITHUB_URL: github,
    AQ_GITHUB_API_URL: `${github}/api`,
    AQ_GITHUB_POLL_SECONDS: "2",
    GITHUB_APP_ID: "1000001",
    GITHUB_APP_SLUG: "animaquill",
    GITHUB_CLIENT_ID: "Iv1.a1b2c3d4e5f60718",
    GITHUB_CLIENT_SECRET: "client-secret-value",
    GITHUB_APP_PRIVATE_KEY: await (await fetch(`${github}/_fake/key`)).text(),
  };
  const editor = `http://animaquill.localhost:${ports.editor}`;
  backend = new Backend(ports.editor, app, undefined, [
    "--listen",
    "0.0.0.0",
    "--allow-http",
    "--public-origin",
    editor,
    "--allow",
    "ada,bob",
  ]);
  await backend.remove();
  await backend.start();
});

test.afterAll(async () => {
  await backend?.remove();
  fake?.kill();
});

/** A browser of its own, signed in to GitHub as `person`. */
async function browserOf(browser: Browser, person: Person) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([
    { name: "fake_user", value: `${person.id}.${person.login}`, url: github },
  ]);
  // GitHub's pictures are of no network here.
  await context.route("https://avatars.githubusercontent.com/**", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(String(error)));
  return { context, page, problems };
}

/** What the page logged as errors, but what a network going away says. */
const real = (problems: readonly string[]) =>
  problems.filter(
    (each) =>
      !/WebSocket|Failed to load resource|ERR_CONNECTION_REFUSED|NetworkError|avatars/.test(each),
  );

/** Signs in from the entry page, through GitHub and back. */
async function signIn(page: Page) {
  await page.goto(`${backend.editor}/`);
  await page.getByRole("button", { name: "用 GitHub 登录" }).click();
}

/** The start page of the online mode, signed in as `person`. */
async function signedIn(page: Page, person: Person) {
  await expect(page.locator("[data-cloud-list]").first()).toHaveAttribute(
    "data-cloud-list",
    "ready",
    { timeout: 30_000 },
  );
  await expect(
    page.locator("header").getByRole("button", { name: `账号：${person.login}` }),
  ).toBeVisible();
}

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

/**
 * Pictures of `target` in both themes, in Chrome alone, to look at. The entry page takes the theme
 * as it loads (`reload`).
 */
async function shoot(page: Page, info: TestInfo, name: string, target: Locator, reload = false) {
  if (info.project.name !== "backend-chromium") return;
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    if (reload) await page.reload();
    if (!reload) await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect(target).toBeVisible();
    await target.screenshot({ path: info.outputPath(`listen-${name}-${colorScheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: null });
}

async function renameTo(page: Page, name: string) {
  await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: "重命名项目", exact: true }).click();
  await page.getByRole("textbox", { name: "项目名称" }).fill(name);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
}

/** The API as the page asks it. */
const api = (page: Page, path: string) =>
  page.evaluate(async (address) => {
    const response = await fetch(address, { cache: "no-store" });
    return { status: response.status, body: (await response.json()) as any };
  }, path);

const projectCard = (page: Page, name: string) =>
  page
    .getByRole("main")
    .locator("li[data-project]")
    .filter({ has: page.getByText(name, { exact: true }) });

test("does not start without what keeps it safe, and says all that is missing at once", async () => {
  const dataDir = join(tmpdir(), `animaquill-e2e-listen-refused-${backend.port}`);
  const bare = await new Backend(backend.port + 100, {}, dataDir).run([
    "--no-open",
    "--port",
    String(backend.port + 100),
    "--data-dir",
    dataDir,
    "--listen",
    "0.0.0.0",
  ]);
  expect(bare.code).toBe(1);
  expect(bare.output).toContain("要用 --listen 给团队用，还缺这些，没有启动：");
  expect(bare.output).toContain("名单：用 --allow");
  expect(bare.output).toContain("对外网址：用 --public-origin");
  expect(bare.output).toContain("GitHub App：大家要用 GitHub 登录");
  expect(bare.output).not.toContain("已启动");
  // Plain HTTP only where people say so.
  const http = await new Backend(backend.port + 100, app, dataDir).run([
    "--no-open",
    "--port",
    String(backend.port + 100),
    "--data-dir",
    dataDir,
    "--listen",
    "0.0.0.0",
    "--allow",
    "ada",
    "--public-origin",
    `http://animaquill.localhost:${backend.port + 100}`,
  ]);
  expect(http.code).toBe(1);
  expect(http.output).toContain("用 http 要明确确认");
  expect(http.output).not.toContain("名单：");
  // And what is only for --listen, without it.
  const alone = await new Backend(backend.port + 100, {}, dataDir).run(["--allow", "ada"]);
  expect(alone.code).toBe(2);
  expect(alone.output).toContain("只和 --listen 一起用");
});

test("whoever runs it signs in through GitHub, and sees the list and that it is plain HTTP", async ({
  browser,
}, info) => {
  const ada = await browserOf(browser, ADA);
  try {
    expect(backend.output).toContain("注意：用的是 http");
    // Nothing signs in without GitHub: no way in from the terminal.
    await ada.page.goto(`${backend.editor}/`);
    await expect(ada.page.getByTestId("entry-terminal")).toHaveCount(0);
    await signIn(ada.page);
    await signedIn(ada.page, ADA);
    const settings = await serverSettings(ada.page);
    await expect(settings.getByTestId("server-http")).toContainText("用的是 http，没有加密");
    const people = settings.getByTestId("server-person");
    await expect(people).toHaveCount(2);
    await expect(people.nth(0)).toContainText("ada");
    await expect(people.nth(0)).toContainText("部署的人");
    await expect(people.nth(0)).toContainText("启动时给的");
    await expect(people.nth(1)).toContainText("bob");
    await expect(people.nth(1)).toContainText("还没登录过");
    // Those given as it started cannot be taken off here.
    await expect(settings.getByRole("button", { name: /移出名单/ })).toHaveCount(0);
    await expect(settings.getByTestId("server-data-dir")).toHaveText(backend.dataDir);
    await shoot(ada.page, info, "settings", settings);
    expect(real(ada.problems)).toEqual([]);
  } finally {
    await ada.context.close();
  }
});

test("two on the list edit one project at the same time; each has stars of their own", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const ada = await browserOf(browser, ADA);
  const bob = await browserOf(browser, BOB);
  try {
    await signIn(ada.page);
    await signedIn(ada.page, ADA);
    // Bob is on the start page as Ada makes the project: it comes to his list at once.
    await signIn(bob.page);
    await signedIn(bob.page, BOB);
    await expect(projectCard(bob.page, "团队的片子")).toHaveCount(0);
    await ada.page.getByRole("button", { name: "新建项目" }).first().click();
    const making = ada.page.locator("dialog[data-create-phase]");
    await making.getByRole("textbox", { name: "项目名称" }).fill("团队的片子");
    await making.getByRole("textbox", { name: "仓库名" }).fill("team-film");
    await making.getByRole("button", { name: "新建", exact: true }).click();
    await expect(making).toHaveAttribute("data-create-phase", "done", { timeout: 60_000 });
    await making.getByRole("button", { name: "完成" }).click();
    await expect(ada.page).toHaveTitle("团队的片子 - AnimaQuill", { timeout: 30_000 });
    await expect(ada.page.locator("footer [data-cloud-level]")).toHaveText("已同步", {
      timeout: 30_000,
    });

    // Bob sees Ada's project without asking again, and opens it.
    await expect(projectCard(bob.page, "团队的片子")).toHaveCount(1, { timeout: 15_000 });
    await projectCard(bob.page, "团队的片子").locator("a, button").first().click();
    await expect(bob.page).toHaveTitle("团队的片子 - AnimaQuill", { timeout: 30_000 });
    await expect(bob.page.locator("footer [data-cloud-level]")).toHaveText("已同步", {
      timeout: 30_000,
    });

    // As they happen, both ways.
    await renameTo(ada.page, "第一个名字");
    await expect(bob.page).toHaveTitle("第一个名字 - AnimaQuill", { timeout: 30_000 });
    await renameTo(bob.page, "第二个名字");
    await expect(ada.page).toHaveTitle("第二个名字 - AnimaQuill", { timeout: 30_000 });

    // Stars are each person's own.
    const { body: list } = await api(ada.page, "/api/projects");
    const id = (list.projects as { id: string; name: string }[]).find(
      (each) => each.name === "第二个名字",
    )!.id;
    const changed = await ada.page.evaluate(
      async ({ project, account }) => {
        const response = await fetch("/api/organizer", {
          method: "POST",
          headers: { "content-type": "application/json", "x-animaquill": "1" },
          body: JSON.stringify({
            account,
            groups: [],
            now: Date.now(),
            marks: [{ project, star: { starred: true, at: Date.now() } }],
          }),
        });
        return response.status;
      },
      {
        project: id,
        account: (await api(ada.page, "/api/auth/session")).body.user.id as string,
      },
    );
    expect(changed).toBe(200);
    const starredOf = async (page: Page) =>
      (
        (await api(page, "/api/organizer")).body.marks as {
          project: string;
          star?: { starred: boolean };
        }[]
      )
        .filter((each) => each.star?.starred)
        .map((each) => each.project);
    expect(await starredOf(ada.page)).toEqual([id]);
    expect(await starredOf(bob.page)).toEqual([]);
    expect(real(ada.problems)).toEqual([]);
    expect(real(bob.problems)).toEqual([]);
  } finally {
    await ada.context.close();
    await bob.context.close();
  }
});

test("someone not on the list is told who to ask and the name to give; added, they get in; taken off, they are out at once", async ({
  browser,
}, info) => {
  test.setTimeout(180_000);
  const carol = await browserOf(browser, CAROL);
  const ada = await browserOf(browser, ADA);
  try {
    await signIn(carol.page);
    const waiting = carol.page.getByTestId("entry-waiting");
    await expect(waiting).toBeVisible({ timeout: 30_000 });
    await expect(waiting).toContainText("你还不在这台服务器的名单里");
    await expect(waiting).toContainText("把下面的 GitHub 用户名发给 ada");
    await expect(carol.page.getByTestId("entry-waiting-login")).toHaveText("carol");
    // A reload says it again: the server knows who waits.
    await carol.page.reload();
    await expect(carol.page.getByTestId("entry-waiting-login")).toHaveText("carol");
    await shoot(carol.page, info, "waiting", carol.page.getByTestId("entry"), true);
    // Not yet.
    await waiting.getByRole("button", { name: "再试一次" }).click();
    await expect(carol.page.getByTestId("entry-waiting-not-yet")).toHaveText(
      "名单里还没有你。加好以后再试一次。",
    );

    // Ada adds her by the name she was given.
    await signIn(ada.page);
    await signedIn(ada.page, ADA);
    const settings = await serverSettings(ada.page);
    await settings.getByTestId("server-person-login").fill("@Carol");
    await settings.getByTestId("server-person-add").click();
    await expect(settings.getByTestId("server-person")).toHaveCount(3);
    await expect(settings.getByTestId("server-person").nth(2)).toContainText("Carol");
    await expect(settings.getByTestId("server-person").nth(2)).toContainText("还没登录过");

    // Carol tries again, and is in, where she set out for.
    await waiting.getByRole("button", { name: "再试一次" }).click();
    await signedIn(carol.page, CAROL);
    // She sees the list, and who changes it, and nothing else of the server.
    const hers = await serverSettings(carol.page);
    await expect(hers.getByTestId("server-person")).toHaveCount(3);
    await expect(hers).toContainText("只有部署的人 ada 能加人、删人。");
    await expect(hers.getByTestId("server-data-dir")).toHaveCount(0);
    await expect(hers.getByTestId("server-person-login")).toHaveCount(0);
    await shoot(carol.page, info, "member", hers);
    await carol.page.keyboard.press("Escape");
    await projectCard(carol.page, "第二个名字").locator("a, button").first().click();
    await expect(carol.page.locator("footer [data-cloud-level]")).toHaveText("已同步", {
      timeout: 30_000,
    });

    // Ada takes her off: her session ends at once, the project too.
    await settings
      .getByTestId("server-person")
      .nth(2)
      .getByRole("button", { name: /^把 carol 移出名单$/i })
      .click();
    await ada.page.getByRole("dialog").getByRole("button", { name: "移出", exact: true }).click();
    await expect(settings.getByTestId("server-person")).toHaveCount(2);
    expect((await api(carol.page, "/api/auth/session")).body).toEqual({ status: "signedOut" });
    await expect(carol.page.locator("footer [data-cloud-level]")).not.toHaveText("已同步", {
      timeout: 30_000,
    });
    // Signing in again: she waits, as before.
    await signIn(carol.page);
    await expect(carol.page.getByTestId("entry-waiting-login")).toHaveText("carol", {
      timeout: 30_000,
    });
    expect(real(ada.problems)).toEqual([]);
  } finally {
    await carol.context.close();
    await ada.context.close();
  }
});
