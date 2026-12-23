/**
 * The AI tools on this computer, as people meet them in the editor with a project folder: the guide
 * and its ways in, and the settings. What AI tools do through `animaquill mcp`, which runs their
 * calls in the editor, is in packages/local/e2e/mcp.spec.ts.
 */
import type { Page } from "@playwright/test";
import { openSettingsPage, settingsOf } from "./ai-support.ts";
import { openDropped, projectOnDisk } from "./folder-support.ts";
import { content, expect, test } from "./support.ts";

/** Pictures of what people see, kept with the results of the test. */
const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });

const guide = (page: Page) => page.getByTestId("local-ai-guide");

test.use({
  folders: true,
  withProject: false,
  launchOptions: { args: ["--enable-experimental-web-platform-features"] },
});

test.describe("with a project folder", () => {
  test("the guide gives one thing to copy, folds the rest away, and says what it finds", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width: 1440, height: 900 });
    const disk = projectOnDisk();
    await openDropped(page, disk);
    await page.getByRole("button", { name: "帮助" }).click();
    await page.getByRole("menu").getByRole("menuitem", { name: "连接电脑上的 AI 工具" }).click();
    const shown = guide(page);
    // Claude Code first: one sentence to send it, and the commands behind it folded away.
    const panel = shown.getByTestId("local-ai-panel");
    await expect(panel).toContainText("把这句话发给 Claude Code");
    await panel.getByRole("button", { name: "复制", exact: true }).click();
    await expect(panel.getByRole("button", { name: "已复制" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "claude mcp add --scope user animaquill -- npx -y animaquill@latest mcp",
    );
    await shot(page, "guide-claude-code");
    const byHand = shown.getByTestId("local-ai-by-hand");
    await expect(byHand.getByText("node -v")).toBeHidden();
    await byHand.locator("summary").click();
    const install = "claude plugin install animaquill@animaquill";
    await byHand.getByRole("button", { name: `复制 ${install}` }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(install);
    await shown.getByRole("tab", { name: "Codex" }).click();
    await expect(panel).toContainText("codex mcp add animaquill -- npx -y animaquill@latest mcp");
    await shot(page, "guide-codex");
    await shown.getByRole("tab", { name: "其他" }).click();
    await expect(panel.getByTestId("local-ai-add-cursor")).toHaveAttribute("href", /^cursor:/);
    await expect(panel.getByTestId("local-ai-add-vscode")).toHaveAttribute("href", /^vscode:/);
    // What is copied for the desktop app is whole: there is nothing to fill in.
    await shown.getByRole("tab", { name: "Claude 桌面版" }).click();
    await panel.getByRole("button", { name: "复制", exact: true }).click();
    expect(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))).toEqual({
      mcpServers: { animaquill: { command: "npx", args: ["-y", "animaquill@latest", "mcp"] } },
    });
    // The tool picked last comes first next time.
    await shown.getByRole("tab", { name: "Codex" }).click();
    await shown.getByRole("button", { name: "关闭" }).last().click();
    await expect(shown).toBeHidden();

    // From the settings, where the tools that wrote are listed too.
    await openSettingsPage(page, "电脑上的 AI 工具");
    await settingsOf(page).getByTestId("local-ai-wizard").click();
    await expect(settingsOf(page)).toBeHidden();
    await expect(shown.getByRole("tab", { name: "Codex" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(shown.getByTestId("local-ai-lamp-project")).toContainText("还没开始改");
    // Connecting, where no AI tool runs: it says so, and keeps looking. That it connects to one is
    // in packages/local/e2e/mcp.spec.ts, with `animaquill mcp` itself.
    await page.evaluate(() => localStorage.setItem("animaquill.mcp.ports", "47390:2"));
    await shown.getByTestId("local-ai-connect-button").click();
    // Why, as far as the browser tells: none runs, or (the test browser, which asks nobody) it does
    // not let the page at this computer, with where to change that.
    await expect(shown).toContainText(/没找到它|浏览器没让这个页面访问你的电脑/);
    await shot(page, "guide-folder");
    // AGENTS.md: the project has one, which opens in the code tab.
    await shown.getByTestId("local-ai-more").locator("summary").click();
    await shown.getByTestId("local-ai-agents").getByRole("button", { name: "打开" }).click();
    await expect(shown).toBeHidden();
    await expect(content(page, "code")).toContainText("给 AI 的说明", { timeout: 10_000 });
    {
      // Narrow, the menus are in one.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.locator("header").getByRole("button", { name: "菜单" }).click();
      await page
        .getByRole("menu", { name: "菜单" })
        .getByRole("menuitem", { name: "帮助" })
        .click();
      await page
        .getByRole("menu", { name: "帮助" })
        .getByRole("menuitem", { name: "连接电脑上的 AI 工具" })
        .click();
      await shot(page, "guide-390");
    }
  });
});
