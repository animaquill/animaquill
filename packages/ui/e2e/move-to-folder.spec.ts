/**
 * Projects of the browser that move into a folder on the disk: from the start page, from the title
 * bar and from the file menu, what people see when it works and when it does not,
 * the copies of their files that stay in the browser until people let them go, a folder that
 * people do not choose after all or that is full, and a browser that cannot write folders at all. Chosen folders come from the private storage of the site, see
 * `folder-support.ts`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { dialog, footer, installChosen, privateText } from "./folder-support.ts";
import { cardMenu, cardMenuItems, projectCard, sidebar } from "./start-support.ts";
import { content, createProject, expect, resourcesIn, tab, test } from "./support.ts";

test.use({
  folders: true,
  withProject: false,
  launchOptions: { args: ["--enable-experimental-web-platform-features"] },
});

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const VIDEO = readFileSync(fileURLToPath(new URL("./fixtures/red.webm", import.meta.url)));
const NAME = "搬家的片子";
/** The folder it gets, in the one people choose. */
const PLACE = `选的/${NAME}`;

const keyOf = (page: Page) => new URL(page.url()).pathname.replace("/p/", "");

async function chooseFrom(page: Page, menu: string, item: string) {
  await page.locator("header").getByRole("button", { name: menu, exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: item, exact: true }).click();
}

/** A project of the browser with a video and a picture, which is open. */
async function projectOfTheBrowser(page: Page): Promise<string> {
  await installChosen(page);
  await page.reload();
  await createProject(page, NAME);
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入" }).click();
  await (
    await chooser
  ).setFiles([
    { name: "红色.webm", mimeType: "video/webm", buffer: VIDEO },
    { name: "封面.png", mimeType: "image/png", buffer: PNG },
  ]);
  await expect(resourcesIn(page, "assets")).toHaveCount(2);
  await expect(footer(page).getByText("已保存")).toBeVisible();
  return keyOf(page);
}

/** The files of a folder in the private storage of the site, by path. */
const privateFiles = (page: Page, root: string) =>
  page.evaluate(async (path) => {
    let folder = await navigator.storage.getDirectory();
    for (const part of path.split("/")) folder = await folder.getDirectoryHandle(part);
    const found: Record<string, number> = {};
    const walk = async (current: FileSystemDirectoryHandle, prefix: string) => {
      for await (const handle of current.values()) {
        if (handle.kind === "directory") await walk(handle, `${prefix}${handle.name}/`);
        else found[`${prefix}${handle.name}`] = (await handle.getFile()).size;
      }
    };
    await walk(folder, "");
    return found;
  }, root);

/** The files people brought into a project that the browser keeps, apart from what it made. */
const copiesOf = (page: Page, key: string) =>
  page.evaluate(
    (project) =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open("aq-offline-animaquill");
        request.addEventListener("error", () => reject(request.error));
        request.addEventListener("success", () => {
          const database = request.result;
          const media = database.transaction("media").objectStore("media");
          const keys = media.index("project").getAllKeys(project);
          keys.addEventListener("success", () => {
            database.close();
            const names = (keys.result as [string, string][]).map(([, name]) => name);
            resolve(names.filter((name) => name.startsWith("sha256-")).length);
          });
        });
      }),
    key,
  );

/** That the project is in the folder now, as people hear it. */
const moved = (page: Page) => page.getByText(`“${NAME}”已存到文件夹`);

const browserProjects = (page: Page) => projectCard(page, NAME);
/** The card of the project once it is a folder. */
const asFolder = (page: Page) => projectCard(page, NAME).and(page.locator('[data-kind="folder"]'));

test.describe("a project of the browser", () => {
  test("moves from the start page into the folder people choose, and opens as that folder", async ({
    page,
  }) => {
    const key = await projectOfTheBrowser(page);
    await chooseFrom(page, "文件", "关闭项目");
    await expect(sidebar(page)).toBeVisible();
    await cardMenu(page, NAME, "存到文件夹…");

    // Said, with nothing to answer: the copies in the browser can go right there, or later.
    await expect(moved(page)).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    // It is a project folder now, listed as one, and no project of the browser any more.
    await expect(page.locator('main li[data-kind="browser"]')).toHaveCount(0);
    await expect(asFolder(page)).toBeVisible();
    const files = await privateFiles(page, PLACE);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["animaquill.json", "assets.json", "timelines/main/timeline.json"]),
    );
    expect(Object.values(files)).toEqual(expect.arrayContaining([VIDEO.length, PNG.length]));
    expect(Object.keys(files)).not.toContain("导出未完成.txt");
    expect(await copiesOf(page, key)).toBe(2);

    await asFolder(page).getByRole("link").click();
    await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 10_000 });
    expect(keyOf(page)).toBe(key);
    await tab(page, "assets").click();
    await expect(resourcesIn(page, "assets")).toHaveCount(2);
    await tab(page, "problems").click();
    await expect(content(page, "problems")).not.toContainText("素材文件");
  });

  test("moves with the button of the title bar, or stays where people think better of it", async ({
    page,
  }) => {
    const key = await projectOfTheBrowser(page);
    const keep = page.getByTestId("keep-status");
    // Choosing no folder, one the browser may not write, and a full disk: nothing changes.
    await page.evaluate(() => void (window.chosenFolder = ""));
    await keep.click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(keep).toBeVisible();
    await page.evaluate(() => {
      window.chosenFolder = "选的";
      const { createWritable } = FileSystemFileHandle.prototype;
      Object.assign(window, { aqCreateWritable: createWritable });
      FileSystemFileHandle.prototype.createWritable = async function full(this, options) {
        const writable = await createWritable.call(this, options);
        if (this.name !== "assets.json") return writable;
        await writable.abort();
        return new WritableStream({
          write: () => Promise.reject(new DOMException("The disk is full", "QuotaExceededError")),
        }) as FileSystemWritableFileStream;
      };
    });
    await keep.click();
    const said = dialog(page);
    await expect(said.getByRole("heading", { name: `“${NAME}”没有存到文件夹` })).toBeVisible();
    await expect(said).toContainText("项目还在浏览器里，没有改动");
    await said.getByRole("button", { name: "关闭" }).click();
    await expect(keep).toBeVisible();
    expect(await copiesOf(page, key)).toBe(2);
    // And once there is room, it goes.
    await page.evaluate(() => {
      const { aqCreateWritable } = window as unknown as {
        aqCreateWritable: FileSystemFileHandle["createWritable"];
      };
      FileSystemFileHandle.prototype.createWritable = aqCreateWritable;
    });
    await keep.click();
    await expect(moved(page)).toBeVisible();
    await expect(keep).toHaveCount(0);
    expect(keyOf(page)).toBe(key);
    expect(Object.values(await privateFiles(page, PLACE))).toContain(VIDEO.length);
    await page.getByRole("button", { name: /^释放浏览器里的副本/ }).click();
    await expect(page.getByText(/^释放了 /)).toBeVisible();
    expect(await copiesOf(page, key)).toBe(0);
  });

  test("moves from the file menu while it is open, and goes on as that folder", async ({
    page,
    devPage,
  }) => {
    test.skip(!devPage, "only the development page has window.aqExecute");
    const key = await projectOfTheBrowser(page);
    await chooseFrom(page, "文件", "存到文件夹…");
    await expect(moved(page)).toBeVisible();
    await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 10_000 });
    expect(keyOf(page)).toBe(key);
    // What changes from now on goes into the folder.
    await page.evaluate(() =>
      (window as unknown as { aqExecute: (call: unknown) => unknown }).aqExecute({
        type: "project.rename",
        params: { name: "搬家以后" },
      }),
    );
    await expect
      .poll(
        async () => JSON.parse((await privateText(page, `${PLACE}/animaquill.json`)) ?? "{}").name,
      )
      .toBe("搬家以后");
    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    // A folder is where a project goes already: its menu does not have this.
    await expect(page.getByRole("menuitem", { name: "存到文件夹…" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // After a reload it is the folder too.
    await page.reload();
    await expect(footer(page).getByText("搬家以后")).toBeVisible();
    await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 10_000 });
  });

  test("stays in the browser where the folder is not what was written, and the folder stays", async ({
    page,
  }) => {
    const key = await projectOfTheBrowser(page);
    // The folder gives back something else than what was written, as a disk can.
    await page.evaluate(() => {
      const { arrayBuffer } = Blob.prototype;
      File.prototype.arrayBuffer = async function changed(this: File) {
        const buffer = await arrayBuffer.call(this);
        if (this.name !== "assets.json") return buffer;
        const text = new TextDecoder().decode(buffer).replace("红色", "绿色");
        return new TextEncoder().encode(text).buffer;
      };
    });
    await chooseFrom(page, "文件", "存到文件夹…");
    const said = dialog(page);
    await expect(said.getByRole("heading", { name: `“${NAME}”没有存到文件夹` })).toBeVisible();
    await expect(said).toContainText("项目还在浏览器里，没有改动");
    await expect(said).toContainText("assets.json：内容和写进去的不一样");
    await said.getByRole("button", { name: "留着看看" }).click();

    // The project goes on in the browser, as it was.
    expect(keyOf(page)).toBe(key);
    expect(await copiesOf(page, key)).toBe(2);
    expect(Object.keys(await privateFiles(page, PLACE))).toContain("导出未完成.txt");
    await chooseFrom(page, "文件", "关闭项目");
    await expect(sidebar(page)).toBeVisible();
    expect(await cardMenuItems(page, NAME)).toContain("存到文件夹…");
  });

  test("moves while another window has it open, which goes on with the folder", async ({
    page,
    context,
    devPage,
  }) => {
    test.skip(!devPage, "only the development page has window.aqExecute");
    const key = await projectOfTheBrowser(page);
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(footer(other).getByText(NAME)).toBeVisible();

    await chooseFrom(page, "文件", "存到文件夹…");
    await expect(dialog(page)).toContainText(`另外还有 1 个窗口开着“${NAME}”`);
    await dialog(page).getByRole("button", { name: "一起切换" }).click();
    await expect(moved(page)).toBeVisible();

    // The other window hears of it, and goes on as the folder: one of them writes it.
    await expect(other.getByText(`“${NAME}”在另一个窗口里存到了文件夹“${NAME}”`)).toBeVisible();
    await expect(footer(other).getByText("另一个窗口在写这个文件夹")).toBeVisible({
      timeout: 10_000,
    });
    await other.evaluate(() =>
      (window as unknown as { aqExecute: (call: unknown) => unknown }).aqExecute({
        type: "project.rename",
        params: { name: "另一个窗口改的" },
      }),
    );
    await expect
      .poll(
        async () => JSON.parse((await privateText(page, `${PLACE}/animaquill.json`)) ?? "{}").name,
      )
      .toBe("另一个窗口改的");
    expect(keyOf(other)).toBe(key);
  });

  test("lets go of the copies of its files in the browser once people say so", async ({ page }) => {
    const key = await projectOfTheBrowser(page);
    await chooseFrom(page, "文件", "存到文件夹…");
    await expect(moved(page)).toBeVisible();
    await chooseFrom(page, "文件", "关闭项目");
    await cardMenu(page, NAME, "释放浏览器里的副本…");
    await expect(dialog(page)).toContainText("文件夹里的素材文件不受影响");
    await dialog(page)
      .getByRole("button", { name: /^释放 / })
      .click();
    await expect(page.getByText(/^释放了 /)).toBeVisible();
    expect(await cardMenuItems(page, NAME)).not.toContain("释放浏览器里的副本…");
    expect(await copiesOf(page, key)).toBe(0);
    // The project has its files from the folder.
    await asFolder(page).getByRole("link").click();
    await expect(footer(page).getByText("已保存")).toBeVisible({ timeout: 10_000 });
    await tab(page, "problems").click();
    await expect(content(page, "problems")).not.toContainText("素材文件");
  });
});

test.describe("a browser that cannot write folders", () => {
  test.beforeEach(async ({ page }) => {
    // What Firefox and Safari do not have, as far as the editor goes. They can write the private
    // folder of the site, so handles there can write.
    await page.addInitScript(() => {
      Object.assign(window, {
        showDirectoryPicker: undefined,
        showOpenFilePicker: undefined,
        showSaveFilePicker: undefined,
        FileSystemObserver: undefined,
      });
      Object.assign(DataTransferItem.prototype, { getAsFileSystemHandle: undefined });
    });
    await page.reload();
  });

  test("makes projects in the browser, and says how to get one out of it", async ({ page }) => {
    await expect(page.getByRole("button", { name: /^打开文件夹/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "导入项目文件夹" })).toBeVisible();
    // Nothing to choose: there is one place.
    await page.getByRole("button", { name: "空白项目" }).click();
    await expect(dialog(page).getByRole("radio")).toHaveCount(0);
    await dialog(page).getByRole("textbox", { name: "项目名称" }).fill(NAME);
    await dialog(page).getByRole("button", { name: "新建", exact: true }).click();
    await expect(tab(page, "preview")).toBeVisible();

    const keep = page.getByTestId("keep-status");
    await expect(keep).toHaveAccessibleName("只在浏览器里，下载一份");
    await keep.hover();
    await expect(page.getByText("用 Chrome 或 Edge 可以存到文件夹")).toBeVisible();
    const download = page.waitForEvent("download");
    await keep.click();
    expect((await download).suggestedFilename()).toBe(`${NAME}.zip`);
    await expect(dialog(page).getByText(`打包成了“${NAME}.zip”`)).toBeVisible();
    await dialog(page).getByRole("button", { name: "关闭" }).click();

    await page.locator("header").getByRole("button", { name: "文件", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "存到文件夹…" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await chooseFrom(page, "文件", "关闭项目");
    await expect(browserProjects(page)).toHaveCount(1);
    expect(await cardMenuItems(page, NAME)).not.toContain("存到文件夹…");
  });
});
