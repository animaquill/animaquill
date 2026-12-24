/**
 * The storage of the browser is full: what people do goes on in the editor, they hear that it is
 * not kept, and all of it is kept once there is room again.
 */
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { content, devPageOnly, expect, tab, test, waitSaved } from "./support.ts";

const CLIP = fileURLToPath(new URL("fixtures/clip.mp4", import.meta.url));

test.use({ onDisk: true });

devPageOnly("window.aqExecute");

/** Whether every write to what the browser keeps fails, as it does on a full disk. */
const full = (page: Page, value: boolean) =>
  page.evaluate((now) => {
    Object.assign(window, { storageIsFull: now });
  }, value);

async function importClip(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  await content(page, "assets").getByRole("button", { name: "导入", exact: true }).click();
  await (await chooser).setFiles(CLIP);
}

test("what does not fit is said, and kept once there is room", async ({ page, problems }) => {
  await waitSaved(page);
  await page.addInitScript(() => {
    const no = () => {
      if ((window as never as { storageIsFull?: boolean }).storageIsFull)
        throw new DOMException("Full", "QuotaExceededError");
    };
    for (const name of ["put", "add"] as const) {
      // oxlint-disable-next-line typescript/unbound-method -- called on what it was called on
      const real = IDBObjectStore.prototype[name];
      IDBObjectStore.prototype[name] = function (...args) {
        no();
        return real.apply(this, args);
      };
    }
    const { createWritable } = FileSystemFileHandle.prototype;
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      no();
      return createWritable.apply(this, args);
    };
  });
  await page.reload();
  await expect(tab(page, "preview")).toBeVisible();

  await full(page, true);
  await importClip(page);
  await expect(page.getByText(/没能存下来，可能是浏览器的存储空间不够/)).toBeVisible();
  await page.evaluate(() =>
    (window as never as { aqExecute(call: unknown): unknown }).aqExecute({
      type: "project.rename",
      params: { name: "满了也在" },
    }),
  );
  await expect(page.getByText(/改动无法保存到这个浏览器/)).toBeVisible();

  await full(page, false);
  await waitSaved(page);
  await importClip(page);
  await expect(content(page, "assets").getByRole("option", { name: /clip/ })).toBeVisible();
  await waitSaved(page);
  await page.reload();
  await expect(tab(page, "preview")).toBeVisible();
  await expect(page.locator("footer")).toContainText("满了也在");
  await expect(content(page, "assets").getByRole("option", { name: /clip/ })).toBeVisible();
  problems.length = 0;
});
