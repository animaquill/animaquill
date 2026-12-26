/**
 * The editor on this computer, as `npx animaquill` serves it: every site on a name of its own under
 * `localhost`, each with the headers it has when deployed. What is checked here is what the server
 * and the sites change. How each feature works is for the tests of the editor, which run on its
 * development page: see packages/ui/e2e.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { dialog, drop, footer } from "../../ui/e2e/folder-support.ts";
import {
  canCapture,
  importFolder,
  distance,
  colorAt,
  projectFolder,
  sceneFrames,
} from "../../ui/e2e/scene-support.ts";
import { anthropicSays } from "../../ui/e2e/ai-support.ts";
import { openCommand } from "../src/open-browser.ts";
import {
  content,
  expect,
  findCompositor,
  resourcesIn,
  showTab,
  tab,
  test,
} from "../../ui/e2e/support.ts";

const RED = fileURLToPath(new URL("../../ui/e2e/fixtures/red.webm", import.meta.url));

test.use({ devPage: false, folders: true, withProject: false });

/** The sites of this server, from the editor's address, as the page works them out itself. */
const sitesOf = (page: Page) => {
  const { port } = new URL(page.url());
  return {
    editor: `http://animaquill.localhost:${port}`,
    compositor: `http://animaquill-sandbox.localhost:${port}`,
    scene: (index: number) => `http://animaquill-scene-${index}.localhost:${port}`,
  };
};

/** A new project in an empty folder on the disk, dropped in the way people do. */
async function newProjectOnDisk(page: Page): Promise<string> {
  const disk = join(mkdtempSync(join(tmpdir(), "animaquill-local-")), "片子");
  mkdirSync(disk);
  await drop(page, disk);
  await dialog(page).getByRole("button", { name: "在这里新建项目" }).click();
  await dialog(page).getByRole("textbox").fill("片子");
  await dialog(page).getByRole("button", { name: "创建" }).click();
  await expect(tab(page, "preview")).toBeVisible();
  await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 10_000 });
  return disk;
}

/** The colour in the middle of the preview. */
async function middle(page: Page): Promise<readonly number[]> {
  const frame = await findCompositor(page);
  if (!frame) return [];
  return frame
    .evaluate(() => {
      const canvas = document.querySelector("canvas");
      const data = canvas
        ?.getContext("2d")
        ?.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
      return data ? [...data] : [];
    })
    .catch(() => []);
}

const isRed = ([red = 0, green = 255, blue = 255]: readonly number[]) =>
  red > 200 && green < 60 && blue < 60;

/** The colour in the middle of a picture, read the way the page reads pictures. */
const middleOf = (page: Page, png: Buffer) =>
  page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(bitmap.width / 2, bitmap.height / 2, 1, 1);
    return { width: bitmap.width, height: bitmap.height, color: [...data] };
  }, png.toString("base64"));

/**
 * What the server answers without the page, as the site of this name. Browsers know where
 * `*.localhost` is by themselves; the system under Node.js may not, as in CI.
 */
const answerAt = (page: Page, path: string, site = "animaquill", headers = {}) => {
  const { port } = new URL(page.url());
  return page.request.get(`http://127.0.0.1:${port}${path}`, {
    headers: { ...headers, host: `${site}.localhost:${port}` },
  });
};

test.describe("the editor on this computer", () => {
  test("opens on a site of its own, with everything a page needs for folders", async ({ page }) => {
    const response = await answerAt(page, "/");
    expect(response.headers()["content-security-policy"]).toContain(
      `frame-src ${sitesOf(page).compositor};`,
    );
    expect(await page.evaluate(() => location.hostname)).toBe("animaquill.localhost");
    const can = await page.evaluate(() => ({
      secure: isSecureContext,
      folders: typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker,
      workers: typeof Worker,
      offscreen: typeof OffscreenCanvas,
      encoder: typeof VideoEncoder,
    }));
    expect(can).toEqual({
      secure: true,
      folders: "function",
      workers: "function",
      offscreen: "function",
      encoder: "function",
    });
    await expect(page.getByRole("button", { name: "新建项目", exact: true })).toBeVisible();
  });

  test("keeps a file dropped on it before the editor is there from taking the page away", async ({
    page,
  }) => {
    // The editor's code takes a while to come, and what the page shows meanwhile says it starts.
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    await page.route(/\/assets\/.*\.js$/, async (route) => {
      await arrived;
      await route.continue();
    });
    await page.goto("/", { waitUntil: "commit" });
    await expect(page.getByText("正在启动 AnimaQuill")).toBeVisible();
    // A browser opens what is dropped where nothing takes it, instead of the page. The drops a test
    // can make never do that, so this asks the page whether it takes them, as a browser does.
    const taken = await page.evaluate(() =>
      ["dragover", "drop"].map((type) => {
        const data = new DataTransfer();
        data.items.add(new File(["x"], "片子.mp4", { type: "video/mp4" }));
        const event = new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true });
        return !document.body.dispatchEvent(event);
      }),
    );
    expect(taken).toEqual([true, true]);
    // A folder dropped meanwhile is not lost: it opens once the editor is there.
    const disk = join(mkdtempSync(join(tmpdir(), "animaquill-local-")), "早到的");
    mkdirSync(disk);
    await drop(page, disk, undefined, { early: true });
    arrive();
    await expect(dialog(page)).toContainText("“早到的”是空的");
    await dialog(page).getByRole("button", { name: "取消" }).click();
    // Once it is there, what is dropped is the editor's: a folder opens as a project.
    await newProjectOnDisk(page);
  });

  test("has a relay of AI services for its own page only", async ({ page }) => {
    await page.goto("/");
    // What tells the page that the server it came from has one: the static site says nothing.
    await expect(page.locator('meta[name="animaquill-ai-relay"]')).toHaveCount(1);
    const path = "/ai-relay/https/api.moonshot.cn/v1/models";
    const ask = (site: string) => answerAt(page, path, site, { "x-animaquill-relay": "1" });
    // No service is asked: these do not come from the editor's page, and the relay says so.
    const own = await ask("animaquill");
    expect(own.status()).toBe(403);
    expect(await own.text()).toContain("aq-relay:forbidden");
    // The sites of scenes and of the compositor have no relay at all.
    for (const site of ["animaquill-scene-0", "animaquill-sandbox"]) {
      expect(await (await ask(site)).text(), site).not.toContain("aq-relay");
    }
  });

  test("is where localhost leads", async ({ page }) => {
    const { port } = new URL(page.url());
    await page.goto(`http://localhost:${port}/`);
    expect(page.url()).toBe(`http://animaquill.localhost:${port}/`);
    await expect(page.getByRole("button", { name: "新建项目", exact: true })).toBeVisible();
  });

  test("opens in the browser people use, the address one argument and no shell", () => {
    const address = "http://animaquill.localhost:7651/?open=a&b=c";
    // Windows: what a link double-clicked does, not `start`, which a command prompt reads.
    expect(openCommand(address, "win32", undefined)).toEqual({
      command: "rundll32.exe",
      args: ["url.dll,FileProtocolHandler", address],
    });
    expect(openCommand(address, "darwin", undefined)).toEqual({ command: "open", args: [address] });
    expect(openCommand(address, "linux", undefined)).toEqual({
      command: "xdg-open",
      args: [address],
    });
  });

  test("can be installed as an app", async ({ page }) => {
    const manifest = await answerAt(page, "/manifest.webmanifest");
    expect(manifest.ok()).toBe(true);
    expect((await manifest.json()).name).toBe("AnimaQuill");
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    expect(scope).toBe(`${sitesOf(page).editor}/`);
  });

  test("keeps a project in a folder, with its assets, shows it, and exports a frame of it", async ({
    page,
  }) => {
    // That browser takes nothing dropped from a test. Scenes are what it is for, see below.
    test.skip(canCapture, "the browser that can capture takes no folders dropped on it");
    const disk = await newProjectOnDisk(page);
    await showTab(page, "assets");
    const box = await content(page, "assets").boundingBox();
    if (!box) throw new Error("The assets panel has no box");
    await drop(page, RED, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await expect(resourcesIn(page, "assets")).toHaveCount(1);
    // The asset is in the folder, as a copy of what was dropped.
    await expect
      .poll(() =>
        existsSync(join(disk, "assets"))
          ? readdirSync(join(disk, "assets")).map((name) =>
              readFileSync(join(disk, "assets", name)).equals(readFileSync(RED)),
            )
          : [],
      )
      .toEqual([true]);
    await resourcesIn(page, "assets").first().dblclick();
    await expect.poll(async () => isRed(await middle(page)), { timeout: 15_000 }).toBe(true);
    // The preview is the compositor, on its own site, in a sandbox.
    const compositor = (await findCompositor(page)) as Frame;
    expect(compositor.url()).toBe(`${sitesOf(page).compositor}/compositor.html`);
    expect(await compositor.evaluate(() => self.origin)).toBe("null");

    // It goes into the folder of the project, with the other exports.
    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await page
      .getByRole("menu")
      .getByRole("menuitem", { name: "导出当前画面（PNG）", exact: true })
      .click();
    await expect(page.getByRole("status").getByText(/exports\//)).toBeVisible({ timeout: 30_000 });
    const [still, ...more] = readdirSync(join(disk, "exports"));
    expect(more).toEqual([]);
    expect(still).toMatch(/\.png$/);
    const frame = await middleOf(page, readFileSync(join(disk, "exports", still as string)));
    expect({ width: frame.width, height: frame.height }).toEqual({ width: 1920, height: 1080 });
    expect(isRed(frame.color)).toBe(true);
  });

  test.describe("with scenes", () => {
    test.use({ folders: false });

    test("runs scenes on sites of their own, where they get to nothing of the editor", async ({
      page,
      problems,
    }) => {
      await page.evaluate(() => localStorage.setItem("animaquill.secret", "editor"));
      const wantsOut = `<!doctype html><body style="margin: 0; background: rgb(255, 0, 0)"><script type="module">
        const out = {};
        const attempt = async (name, run) => {
          try { out[name] = await run(); } catch (error) { out[name] = "blocked: " + error.name; }
        };
        await attempt("fetch", () => fetch(location.ancestorOrigins[location.ancestorOrigins.length - 1]).then(({ status }) => "reached " + status));
        await attempt("storage", () => localStorage.getItem("animaquill.secret"));
        await attempt("indexedDB", () => indexedDB.open("a").readyState);
        await attempt("parent", () => parent.document.title);
        await attempt("top", () => top.location.href);
        window.answers = out;
      </script>`;
      await importFolder(page, projectFolder({ a: { "index.html": wantsOut } }, [{}]));

      const sites = sitesOf(page);
      const scenes = Array.from({ length: 8 }, (_, index) => `${sites.scene(index)}/scene.html`);
      await expect.poll(() => sceneFrames(page).length).toBe(1);
      const [frame] = sceneFrames(page) as [Frame];
      expect(scenes).toContain(frame.url());
      expect(await frame.evaluate(() => self.origin)).toBe("null");
      await expect
        .poll(() => frame.evaluate(() => (window as unknown as { answers?: object }).answers))
        .toBeDefined();
      const answers = await frame.evaluate(
        () => (window as unknown as { answers: Record<string, string> }).answers,
      );
      for (const [name, answer] of Object.entries(answers)) {
        expect(String(answer), name).toMatch(/^blocked: /);
      }
      // It was the policy of the scene that stopped it, and the editor says so.
      expect(problems.join()).toContain("Content Security Policy");
      await expect(page.getByText(`沙箱挡住了对 ${sites.editor}/ 的访问`)).toBeVisible();
      if (canCapture) {
        await expect
          .poll(async () => distance(await colorAt(page, 100, 100), [255, 0, 0, 255]))
          .toBeLessThan(8);
      }
      problems.splice(0);
    });
  });

  test.describe("with a project kept in the browser", () => {
    test.use({ folders: false, withProject: true });

    test("has nothing to sign in to, and keeps reports here", async ({ page }) => {
      await expect(tab(page, "preview")).toBeVisible();
      await expect(page.getByRole("button", { name: /登录|账号/ })).toHaveCount(0);
      await expect(page.locator("header").getByText(/登录/)).toHaveCount(0);
      await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
      await expect(
        page.getByRole("menu").getByRole("menuitem", { name: /导出/ }).first(),
      ).toBeVisible();
      await expect(page.getByRole("menu").getByRole("menuitem", { name: /云端/ })).toHaveCount(0);
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: "帮助" }).click();
      await page.getByRole("menuitem", { name: "运行情况" }).click();
      const panel = content(page, "performance");
      await panel.getByRole("button", { name: "开始记录" }).click();
      await panel.getByRole("button", { name: "结束记录" }).click();
      await expect(panel.getByRole("button", { name: "存成文件" })).toBeVisible();
      await expect(panel.getByRole("button", { name: /发送/ })).toHaveCount(0);
    });

    test("talks to the AI services people set up, on the local network too, and shows nothing else from outside", async ({
      page,
      problems,
    }) => {
      // The services answer here in their place: the test of the connection says OK. What the
      // policy stops never gets this far.
      const services =
        /^https:\/\/api\.anthropic\.com\/|^http:\/\/(?:localhost:11434|192\.168\.1\.5:3000|nas:3000)\//;
      await page.route(services, (route) =>
        route.request().method() === "POST"
          ? route.fulfill({
              status: 200,
              headers: {
                "content-type": "text/event-stream",
                "access-control-allow-origin": "*",
              },
              body: anthropicSays("OK"),
            })
          : route.fulfill({
              status: 200,
              body: "ok",
              headers: { "Access-Control-Allow-Origin": "*" },
            }),
      );
      await page.locator("header").getByRole("button", { name: "设置", exact: true }).click();
      const settings = page.getByTestId("settings");
      // Nothing of a platform here: no account, no cloud sync, and nothing to find of them.
      const groups = settings.getByRole("navigation", { name: "设置分组" }).getByRole("button");
      await expect(groups).toHaveText([
        "常规",
        "编辑",
        "预览和播放",
        "导出",
        "快捷键",
        "AI 模型",
        "AI 聊天",
        "电脑上的 AI 工具",
        "存储和数据",
        "关于",
      ]);
      const search = settings.getByRole("searchbox", { name: "搜索设置" });
      await search.fill("额度");
      await expect(settings.getByTestId("settings-result")).toHaveCount(0);
      await search.fill("");

      // A service from the picker, as people add one, straight from the browser.
      await settings.getByRole("button", { name: "AI 模型", exact: true }).click();
      const picker = settings.getByTestId("ai-add");
      await picker.locator('[data-testid="ai-kind"][data-kind="anthropic"]').click();
      const service = settings.getByTestId("ai-service");
      await service.getByTestId("ai-key").fill("sk-ant-test-local");
      await service.getByTestId("ai-key").press("Enter");
      await expect(service.getByTestId("ai-key")).toHaveValue(/ocal$/);
      // Tested by itself, as soon as the key is there.
      await expect(service.getByTestId("ai-test")).toHaveAttribute("data-state", "ok");
      // The browser reaches it by itself: there is no other way to choose.
      await expect(service.getByRole("button", { name: /转发/ })).toHaveCount(0);
      await page.screenshot({ path: test.info().outputPath("local.png") });
      await settings.getByRole("button", { name: "存储和数据", exact: true }).click();
      const keys = settings.getByTestId("ai-keys-where");
      await expect(keys).toHaveText("AI 服务的 key：1 个");
      await expect(keys).toHaveAttribute("data-where", "animaquill-keys");
      await page.screenshot({ path: test.info().outputPath("local-storage.png") });
      await settings.getByRole("button", { name: "关闭设置" }).click();
      await showTab(page, "chat");
      await expect(
        content(page, "chat").getByRole("textbox", { name: /给 AI 发消息/ }),
      ).toBeVisible();

      const reach = (url: string) =>
        page.evaluate(
          (address) =>
            fetch(address).then(
              (response) => response.text(),
              (error: Error) => `blocked: ${error.name}`,
            ),
          url,
        );
      expect(await reach("https://api.anthropic.com/v1/models")).toBe("ok");
      expect(await reach("http://localhost:11434/api/tags")).toBe("ok");
      // Neither has https, and the browser does not ask people, as it does on the web.
      expect(await reach("http://192.168.1.5:3000/v1/models")).toBe("ok");
      expect(await reach("http://nas:3000/v1/models")).toBe("ok");
      expect(problems).toEqual([]);
      const shown = await page.evaluate(async () => {
        const picture = new Image();
        picture.src = "https://pictures.example/a.png";
        return picture.decode().then(
          () => true,
          () => false,
        );
      });
      expect(shown).toBe(false);
      expect(problems.join()).toContain("Content Security Policy");
      problems.splice(0);
    });
  });
});
