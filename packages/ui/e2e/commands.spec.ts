import type { Page } from "@playwright/test";
import { content, expect, layoutMenu, tab, test } from "./support.ts";

const KEYS_SETTING = "animaquill.keybindings";

const palette = (page: Page) => page.getByRole("dialog", { name: "命令面板" });
const input = (page: Page) => page.getByRole("combobox", { name: "命令面板" });
const options = (page: Page) => page.getByRole("option");
const active = (page: Page) => page.locator('[role="option"][aria-selected="true"]');
const row = (page: Page, id: string) => page.locator(`[data-action="${id}"]`);

async function openPalette(page: Page) {
  await page.keyboard.press("Control+Shift+KeyP");
  await expect(input(page)).toBeFocused();
}

async function runCommand(page: Page, text: string) {
  await openPalette(page);
  await input(page).fill(text);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

/** The group of keys in the settings. */
const keys = (page: Page) => page.getByTestId("settings-keys");

async function openShortcuts(page: Page) {
  await runCommand(page, "设置：快捷键");
  await expect(keys(page)).toBeVisible();
}

/** Back to the editor, where the keys work. */
async function closeShortcuts(page: Page) {
  await page.getByTestId("settings").getByRole("button", { name: "关闭设置" }).click();
  await expect(keys(page)).toBeHidden();
}

async function startRecording(page: Page, id: string) {
  await row(page, id)
    .getByRole("button", { name: /^添加快捷键/ })
    .click();
  await expect(row(page, id).getByText("按下组合键，Esc 取消")).toBeVisible();
}

test.describe("command palette", () => {
  test("opens with both shortcuts and closes with Esc", async ({ page }) => {
    await page.keyboard.press("Control+Shift+KeyP");
    await expect(input(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(palette(page)).toHaveCount(0);
    await page.keyboard.press("F1");
    await expect(input(page)).toBeFocused();
  });

  test("the same shortcut closes it again", async ({ page }) => {
    await openPalette(page);
    await page.keyboard.press("Control+Shift+KeyP");
    await expect(palette(page)).toHaveCount(0);
  });

  test("takes the shortcut away from the browser", async ({ page }) => {
    const prevented = await page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          window.addEventListener("keydown", (event) => {
            setTimeout(() => resolve(event.defaultPrevented), 0);
          });
          window.dispatchEvent(
            new KeyboardEvent("keydown", {
              code: "KeyP",
              ctrlKey: true,
              shiftKey: true,
              cancelable: true,
            }),
          );
        }),
    );
    expect(prevented).toBe(true);
  });

  test("gives the focus back when it closes", async ({ page }) => {
    const trigger = page.getByRole("button", { name: "视图" });
    await trigger.focus();
    await openPalette(page);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  });

  test("opens from the button in the title bar", async ({ page }) => {
    await page.locator("header").getByRole("button", { name: "命令面板" }).click();
    await expect(input(page)).toBeFocused();
  });

  test("opens from the view menu", async ({ page }) => {
    await page.getByRole("button", { name: "视图" }).click();
    await page.getByRole("menu").getByRole("menuitem", { name: "命令面板" }).click();
    await expect(palette(page)).toBeVisible();
    await expect(input(page)).toBeFocused();
  });

  test("closes the view menu when it opens", async ({ page }) => {
    await page.getByRole("button", { name: "视图" }).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Control+Shift+KeyP");
    await expect(input(page)).toBeFocused();
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  test("closes when clicking outside", async ({ page }) => {
    await openPalette(page);
    await page.mouse.click(700, 700);
    await expect(palette(page)).toHaveCount(0);
  });

  test("finds a command and runs it with Enter", async ({ page }) => {
    await openPalette(page);
    // Only "打开选项卡：关键帧": "关键帧" alone also finds 关键帧：自动关键帧.
    await input(page).fill("打开关键帧");
    await expect(options(page)).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(palette(page)).toHaveCount(0);
    await expect(content(page, "keyframes")).toBeVisible();
  });

  test("highlights what matched", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("时间");
    await expect(active(page).locator("mark")).toHaveText("时间");
  });

  test("finds characters that are not next to each other", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("选时轴");
    await expect(active(page)).toContainText("打开选项卡：时间轴");
  });

  test("finds commands by their English name", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("keyframes");
    await expect(active(page)).toContainText("关键帧");
  });

  test("says so when nothing matches, and Enter then does nothing", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("没有这个命令");
    await expect(page.getByText("没有匹配的命令")).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(palette(page)).toBeVisible();
  });

  test("moves through the list with the arrow keys and wraps around", async ({ page }) => {
    await openPalette(page);
    const first = await active(page).textContent();
    await page.keyboard.press("ArrowDown");
    await expect(active(page)).not.toHaveText(first ?? "");
    await page.keyboard.press("ArrowUp");
    await expect(active(page)).toHaveText(first ?? "");
    await page.keyboard.press("ArrowUp");
    await expect(active(page)).toBeInViewport();
    await expect(options(page).last()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await expect(active(page)).toHaveText(first ?? "");
  });

  test("runs a command with the mouse", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("切换布局");
    await options(page).filter({ hasText: "动画" }).click();
    await expect(layoutMenu(page, "动画")).toBeVisible();
  });

  test("shows the shortcut of a command", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("切换布局：音频");
    await expect(active(page).locator("kbd")).toHaveText("Alt+Shift+4");
  });

  test("leaves Enter and Esc to the input method during composition", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("时间");
    for (const key of ["Enter", "Escape"]) {
      await input(page).evaluate((element, name) => {
        element.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: name,
            code: name,
            bubbles: true,
            isComposing: true,
          }),
        );
      }, key);
    }
    await expect(palette(page)).toBeVisible();
    await expect(content(page, "keyframes")).toBeHidden();
  });

  test("lists what was used recently first, also after a reload", async ({ page }) => {
    await runCommand(page, "关键帧");
    await runCommand(page, "切换布局：音频");
    await page.reload();
    await expect(tab(page, "timeline")).toBeVisible();
    await openPalette(page);
    await expect(palette(page).getByText("最近使用")).toBeVisible();
    await expect(palette(page).getByText("其他命令")).toBeVisible();
    await expect(options(page).nth(0)).toContainText("音频");
    await expect(options(page).nth(1)).toContainText("关键帧");
  });

  test("starts with what people do most, and has the pages of settings only for a search", async ({
    page,
  }) => {
    await openPalette(page);
    await expect(palette(page).getByText("常用", { exact: true })).toBeVisible();
    await expect(options(page).nth(0)).toContainText("导入素材");
    await expect(options(page).filter({ hasText: "导出…" })).toBeInViewport();
    await expect(options(page).filter({ hasText: /项目属性：|设置：/ })).toHaveCount(0);
    await palette(page).screenshot({ path: test.info().outputPath("palette.png") });
    await input(page).fill("项目属性");
    await expect(options(page).filter({ hasText: "项目属性：封面" })).toBeVisible();
    await input(page).fill("快捷键");
    await expect(options(page).filter({ hasText: "设置：快捷键" })).toBeVisible();
    // The list of shortcuts goes by the same.
    await page.keyboard.press("Enter");
    await expect(keys(page)).toBeVisible();
    await expect(row(page, "settings.open")).toBeVisible();
    await expect(row(page, "settings.open.chat")).toHaveCount(0);
    await keys(page).getByRole("searchbox").fill("AI 聊天");
    await expect(row(page, "settings.open.chat")).toBeVisible();
  });

  test("does not offer itself", async ({ page }) => {
    await openPalette(page);
    await input(page).fill("命令面板");
    await expect(options(page)).toHaveCount(0);
  });
});

test.describe("shortcuts", () => {
  test("switch layouts and open panels", async ({ page }) => {
    await page.keyboard.press("Alt+Shift+Digit3");
    await expect(layoutMenu(page, "动画")).toBeVisible();
    await page.keyboard.press("Alt+Shift+Digit2");
    await expect(layoutMenu(page, "剪辑")).toBeVisible();
    await page.keyboard.press("Control+Shift+KeyE");
    await expect(content(page, "files")).toBeVisible();
    await page.keyboard.press("Control+Shift+KeyM");
    await expect(content(page, "problems")).toBeVisible();
  });

  test("appear in the layout menu", async ({ page }) => {
    await layoutMenu(page, "剪辑").click();
    const item = page.getByRole("menu").getByRole("menuitemradio", { name: "动画" });
    await expect(item).toContainText("Alt+Shift+3");
    await expect(item).toHaveAttribute("aria-keyshortcuts", "Alt+Shift+3");
  });

  test("a key can be added and works at once", async ({ page }) => {
    await openShortcuts(page);
    await startRecording(page, "layout.switch.animate");
    await page.keyboard.press("KeyH");
    await expect(
      row(page, "layout.switch.animate").locator("kbd", { hasText: /^H$/ }),
    ).toBeVisible();
    await closeShortcuts(page);
    await page.keyboard.press("KeyH");
    await expect(layoutMenu(page, "动画")).toBeVisible();
  });

  test("a changed key shows in the menu and the palette", async ({ page }) => {
    await openShortcuts(page);
    await startRecording(page, "layout.reset");
    await page.keyboard.press("Control+Alt+KeyR");
    await closeShortcuts(page);
    await layoutMenu(page, "剪辑").click();
    await expect(
      page.getByRole("menu").getByRole("menuitem", { name: "恢复这个布局的默认样子" }),
    ).toContainText("Ctrl+Alt+R");
  });

  test("a plain key does not fire while typing, a shortcut with modifiers does", async ({
    page,
  }) => {
    await openShortcuts(page);
    await startRecording(page, "layout.switch.animate");
    await page.keyboard.press("KeyH");
    await closeShortcuts(page);
    await openPalette(page);
    await page.keyboard.type("h");
    await expect(input(page)).toHaveValue("h");
    await expect(layoutMenu(page, "剪辑")).toBeVisible();
    await page.keyboard.press("Alt+Shift+Digit4");
    await expect(layoutMenu(page, "音频")).toBeVisible();
  });

  test("a panel has its keys as soon as the keyboard is back in it", async ({ page }) => {
    const snapping = content(page, "timeline").getByRole("button", { name: "吸附", exact: true });
    await expect(snapping).toHaveAttribute("aria-pressed", "true");
    // There and back in one go: too short to be noted, as on a page that is busy.
    await page.evaluate(() => {
      for (const type of ["timeline", "preview", "timeline"])
        document.querySelector<HTMLElement>(`[data-panel="${type}"]`)?.focus();
    });
    await page.keyboard.press("s");
    await expect(snapping).toHaveAttribute("aria-pressed", "false");
  });

  test("recording catches keys before anything else does", async ({ page }) => {
    await openShortcuts(page);
    await startRecording(page, "view.open.timeline");
    await page.keyboard.press("F1");
    await expect(palette(page)).toHaveCount(0);
    await expect(
      row(page, "view.open.timeline").getByText("F1 已被“命令面板”使用。"),
    ).toBeVisible();
  });

  test("modifiers alone do not end recording", async ({ page }) => {
    await openShortcuts(page);
    await startRecording(page, "view.open.timeline");
    await page.keyboard.down("Control");
    await page.keyboard.down("Shift");
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
    await expect(row(page, "view.open.timeline").getByText("按下组合键，Esc 取消")).toBeVisible();
  });

  test("Esc cancels recording and the focus goes back to the button", async ({ page }) => {
    await openShortcuts(page);
    const id = "view.open.timeline";
    await startRecording(page, id);
    await page.keyboard.press("Escape");
    await expect(row(page, id).getByText("按下组合键，Esc 取消")).toHaveCount(0);
    // Only the recording: the settings around it stay open.
    await expect(keys(page)).toBeVisible();
    await expect(row(page, id).getByRole("button", { name: /^添加快捷键/ })).toBeFocused();
    await expect(row(page, id).getByText("未设置")).toBeVisible();
  });

  test("clicking elsewhere cancels recording", async ({ page }) => {
    await openShortcuts(page);
    await startRecording(page, "view.open.timeline");
    await page.getByLabel("搜索命令或快捷键").click();
    await expect(page.getByText("按下组合键，Esc 取消")).toHaveCount(0);
  });

  test("a key in use has to be confirmed, and can be left where it is", async ({ page }) => {
    await openShortcuts(page);
    const id = "layout.switch.animate";
    await startRecording(page, id);
    await page.keyboard.press("Alt+Shift+Digit1");
    const warning = row(page, id).getByText("Alt+Shift+1 已被“切换布局：创作”使用。");
    await expect(warning).toBeVisible();
    await row(page, id).getByRole("button", { name: "取消" }).click();
    await expect(warning).toHaveCount(0);
    await expect(row(page, "layout.switch.create").locator("kbd")).toHaveText("Alt+Shift+1");
  });

  test("a key in use moves over when confirmed", async ({ page }) => {
    await openShortcuts(page);
    const id = "layout.switch.animate";
    await startRecording(page, id);
    await page.keyboard.press("Alt+Shift+Digit1");
    await row(page, id).getByRole("button", { name: "改用到这里" }).click();
    await expect(row(page, "layout.switch.create").getByText("未设置")).toBeVisible();
    await closeShortcuts(page);
    await page.keyboard.press("Alt+Shift+Digit1");
    await expect(layoutMenu(page, "动画")).toBeVisible();
  });

  test("Enter confirms moving a key", async ({ page }) => {
    await openShortcuts(page);
    const id = "layout.switch.animate";
    await startRecording(page, id);
    await page.keyboard.press("Alt+Shift+Digit1");
    await expect(row(page, id).getByRole("button", { name: "改用到这里" })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(row(page, "layout.switch.create").getByText("未设置")).toBeVisible();
  });

  test("the keys of keyboard navigation are refused", async ({ page }) => {
    await openShortcuts(page);
    const id = "view.open.timeline";
    await startRecording(page, id);
    await page.keyboard.press("Tab");
    await expect(row(page, id).getByText("Tab 要留给键盘导航，不能用作快捷键。")).toBeVisible();
    await page.keyboard.press("KeyH");
    await expect(row(page, id).locator("kbd", { hasText: /^H$/ })).toBeVisible();
  });

  test("a key can be removed and the default restored", async ({ page }) => {
    await openShortcuts(page);
    const id = "layout.switch.edit";
    await row(page, id).getByRole("button", { name: "删除快捷键 Alt+Shift+2" }).click();
    await expect(row(page, id).getByText("未设置")).toBeVisible();
    await row(page, id).getByRole("button", { name: "恢复默认" }).click();
    await expect(row(page, id).locator("kbd")).toHaveText("Alt+Shift+2");
    await expect(row(page, id).getByRole("button", { name: "恢复默认" })).toHaveCount(0);
  });

  test("everything can be reset at once", async ({ page }) => {
    await openShortcuts(page);
    const resetAll = page.getByRole("button", { name: "全部恢复默认" });
    await expect(resetAll).toBeDisabled();
    await row(page, "layout.switch.create")
      .getByRole("button", { name: /^删除快捷键/ })
      .click();
    await startRecording(page, "view.open.timeline");
    await page.keyboard.press("KeyH");
    await resetAll.click();
    await expect(row(page, "layout.switch.create").locator("kbd")).toHaveText("Alt+Shift+1");
    await expect(row(page, "view.open.timeline").getByText("未设置")).toBeVisible();
    await expect(resetAll).toBeDisabled();
  });

  test("changes survive a reload", async ({ page }) => {
    await openShortcuts(page);
    await startRecording(page, "layout.switch.audio");
    await page.keyboard.press("KeyH");
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), KEYS_SETTING))
      .toContain("layout.switch.audio");
    await page.reload();
    await expect(tab(page, "preview")).toBeVisible();
    await page.keyboard.press("KeyH");
    await expect(layoutMenu(page, "音频")).toBeVisible();
  });

  test("broken settings fall back to the defaults and say so", async ({ page }) => {
    await page.evaluate((key) => localStorage.setItem(key, "{not json"), KEYS_SETTING);
    await page.reload();
    await expect(tab(page, "preview")).toBeVisible();
    await expect(page.getByText("快捷键设置无法读取，已恢复默认。")).toBeVisible();
    await page.keyboard.press("Alt+Shift+Digit3");
    await expect(layoutMenu(page, "动画")).toBeVisible();
  });

  test("the list can be searched by name and by key", async ({ page }) => {
    await openShortcuts(page);
    const search = page.getByLabel("搜索命令或快捷键");
    await search.fill("alt+shift+3");
    await expect(keys(page).locator("[data-action]")).toHaveCount(1);
    await expect(row(page, "layout.switch.animate")).toBeVisible();
    await search.fill("打开选项卡：时间轴");
    await expect(keys(page).locator("[data-action]")).toHaveCount(1);
    await search.fill("没有这个");
    await expect(keys(page).getByText("没有匹配的命令")).toBeVisible();
  });

  test("the search box of the list keeps plain keys for itself", async ({ page }) => {
    await openShortcuts(page);
    await startRecording(page, "layout.switch.animate");
    await page.keyboard.press("KeyH");
    const search = page.getByLabel("搜索命令或快捷键");
    await search.click();
    await page.keyboard.type("h");
    await expect(search).toHaveValue("h");
    await expect(layoutMenu(page, "剪辑")).toBeVisible();
  });
});
