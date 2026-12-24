import { expect, test, type Page } from "@playwright/test";
import { needsDevPage } from "./support.ts";

/*
 * The parts every panel is made of (`src/parts`), on the page that shows them all
 * (`dev/parts.tsx`): what the pointer, the keyboard and a screen reader find in each.
 */

const steps = (page: Page) => page.getByTestId("numbers");

test.skip(
  ({ baseURL }) => baseURL !== undefined && !baseURL.startsWith("http://localhost"),
  needsDevPage("a page with the parts"),
);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/parts.html");
});

test("a row of choices is one stop of Tab, and the arrows choose in it", async ({ page }) => {
  const row = page.getByRole("radiogroup", { name: "铺法" });
  await row.getByRole("radio", { name: "铺满" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(row.getByRole("radio", { name: "完整" })).toBeChecked();
  await expect(row.getByRole("radio", { name: "完整" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row.getByRole("radio", { name: "拉伸" })).not.toBeFocused();

  await page.getByRole("tab", { name: "时间轴" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "混音" })).toHaveAttribute("aria-selected", "true");
});

test("a number is typed, summed up, stepped and dragged, one step to undo each", async ({
  page,
}) => {
  const x = page.getByRole("spinbutton", { name: "横向" });
  await x.click();
  await page.keyboard.type("1920/2");
  await page.keyboard.press("Enter");
  await expect(x).toHaveValue("960");
  await expect(steps(page)).toContainText("改了 1 步");

  // What is no number says so, and changes nothing.
  await x.click();
  await page.keyboard.type("很多");
  await expect(x).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Enter");
  await expect(x).toHaveValue("960");
  await expect(steps(page)).toContainText("改了 1 步");

  // An arrow that is held only shows until it comes up.
  const size = page.getByRole("spinbutton", { name: "大小" });
  await size.focus();
  await page.keyboard.down("ArrowUp");
  await page.keyboard.down("ArrowUp");
  await expect(steps(page)).toHaveText("正在 102.00，改了 1 步");
  await page.keyboard.up("ArrowUp");
  await expect(steps(page)).toHaveText("正在 无，改了 2 步");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Enter");
  await expect(size).toHaveValue("92%");

  const box = (await x.boundingBox())!;
  const drag = async () => {
    await page.mouse.move(box.x + 20, box.y + 8);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 8, { steps: 4 });
  };
  await drag();
  await page.mouse.up();
  await expect(x).toHaveValue("1000");
  await expect(steps(page)).toContainText("改了 4 步");
  await drag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(x).toHaveValue("1000");
  await expect(steps(page)).toContainText("改了 4 步");

  // Its name is a handle as well.
  const name = page.getByText("X", { exact: true });
  await name.hover();
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + 8, { steps: 4 });
  await page.mouse.up();
  await expect(x).not.toHaveValue("1000");
  await expect(steps(page)).toContainText("改了 5 步");
});

test("a slider beside a number is for the pointer only", async ({ page }) => {
  const size = page.getByRole("spinbutton", { name: "大小" });
  await expect(size).toBeVisible();
  await expect(page.getByLabel("大小")).toHaveCount(2);
  await expect(page.getByRole("slider", { name: "大小" })).toHaveCount(0);
});

test("a slider shows as it goes, and writes once", async ({ page }) => {
  const pan = page.getByRole("slider", { name: "声像" });
  const box = (await pan.boundingBox())!;
  const middle = box.x + box.width / 2;
  const at = box.y + box.height / 2;
  await page.mouse.move(middle, at);
  await page.mouse.down();
  await page.mouse.move(middle + 40, at, { steps: 4 });
  await expect(steps(page)).not.toContainText("正在 无");
  await expect(steps(page)).toContainText("改了 0 步");
  await page.mouse.up();
  await expect(steps(page)).toHaveText("正在 无，改了 1 步");
  const set = Number(await pan.inputValue());
  expect(set).toBeGreaterThan(0);

  // Escape takes a drag back.
  await page.mouse.down();
  await page.mouse.move(box.x + 10, at, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.move(box.x + 20, at);
  await page.mouse.up();
  await expect(steps(page)).toHaveText("正在 无，改了 1 步");
  expect(Number(await pan.inputValue())).toBeCloseTo(set, 3);

  // A double click goes back to where it is by default, in one step.
  await page.mouse.dblclick(box.x + 30, at);
  await expect(pan).toHaveValue("0");
  await expect(steps(page)).toHaveText("正在 无，改了 2 步");

  // A key that is held is one step too.
  await pan.focus();
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowRight");
  await expect(steps(page)).toContainText("改了 2 步");
  await page.keyboard.up("ArrowRight");
  await expect(steps(page)).toHaveText("正在 无，改了 3 步");
});

test("a list drops down for the keyboard too, and says what is chosen", async ({ page }) => {
  const list = page.getByRole("combobox", { name: "混合模式" });
  await list.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(list).toHaveValue("screen");
  await list.selectOption("normal");
  await expect(list).toHaveValue("normal");
});

test("a dialog keeps the keyboard inside and hands it back", async ({ page }) => {
  const opener = page.getByRole("button", { name: "对话框" });
  await opener.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "删掉“潮水听谁的”？" });
  await expect(dialog.getByRole("button", { name: "留着" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("a group folds up, and with Alt every group", async ({ page }) => {
  const move = page.getByRole("button", { name: "变换" });
  await expect(move).toHaveAttribute("aria-expanded", "true");
  await move.click();
  await expect(move).toHaveAttribute("aria-expanded", "false");
  await move.click({ modifiers: ["Alt"] });
  await expect(page.getByRole("button", { name: "效果 2" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
});

test("an icon says its name to the pointer and to the keyboard", async ({ page }) => {
  await page.getByRole("button", { name: "对话框" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "切开" })).toBeFocused();
  await expect(page.getByRole("tooltip")).toContainText("切开");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("nothing runs where people asked for less motion", async ({ page }) => {
  const wave = page.locator("[data-state=working] svg path").first();
  const before = await wave.getAttribute("d");
  await page.waitForTimeout(300);
  expect(await wave.getAttribute("d")).toBe(before);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(() => wave.getAttribute("d")).not.toBe(before);
});
