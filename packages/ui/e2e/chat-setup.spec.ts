import type { Page, Route } from "@playwright/test";
import { closeSettings, goToSettingsGroup, settingsOf } from "./ai-support.ts";
import { content, expect, showTab, test } from "./support.ts";

/**
 * Setting up AI in the chat, against pretend services of every way they are: with models it knows,
 * with none of them, with none at all, refusing a key with and without letting the page read it, no
 * money left, too many requests, slow, offline, a program on this computer. From nothing set up to
 * the first words sent without leaving the chat.
 */

const KEY = "sk-test-0123456789abcdefSECRET";

const chat = (page: Page) => content(page, "chat");
const box = (page: Page) => chat(page).getByRole("textbox", { name: /给 AI 发消息/ });
const setup = (page: Page) => chat(page).getByTestId("ai-setup");
const card = (page: Page, kind: string) =>
  setup(page).locator(`[data-testid="ai-setup-service"][data-kind="${kind}"]`);
const failed = (page: Page) => setup(page).locator("[data-reason]");

const CORS = { "access-control-allow-origin": "*" };

const sse = (events: readonly unknown[]) =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n";
const says = (text: string) =>
  sse([
    {
      id: "c",
      object: "chat.completion.chunk",
      choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }],
    },
    {
      id: "c",
      object: "chat.completion.chunk",
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    },
  ]);

/** A pretend service that talks OpenAI's way: what it lists, else what it answers instead. */
async function pretend(
  page: Page,
  origin: string,
  how: {
    readonly models?: readonly string[];
    readonly status?: number;
    readonly error?: string;
    /** It does not let the page read what it says. */
    readonly closed?: boolean;
    readonly waitMs?: number;
    /** It never answers. */
    readonly silent?: boolean;
    /** The site of a gateway, which shows its page for every address but those of the interface. */
    readonly siteBut?: string;
  },
) {
  const asked: string[] = [];
  await page.unroute(`${origin}/**`);
  await page.route(`${origin}/**`, async (route: Route) => {
    const list = route.request().method() === "GET";
    asked.push(list ? "list" : "say");
    const headers = CORS;
    if (how.silent) return;
    if (
      how.siteBut !== undefined &&
      !new URL(route.request().url()).pathname.startsWith(how.siteBut)
    )
      return route.fulfill({
        status: 200,
        headers: { ...headers, "content-type": "text/html" },
        body: "<!doctype html><title>Gateway</title>",
      });
    if (how.waitMs) await new Promise((resolve) => setTimeout(resolve, how.waitMs));
    // To the page, an answer it may not read is as no answer at all.
    if (how.closed) return route.abort("failed");
    if (how.status !== undefined)
      return route.fulfill({
        status: how.status,
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ error: { message: how.error ?? "" } }),
      });
    if (list)
      return route.fulfill({
        status: 200,
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ data: (how.models ?? []).map((id) => ({ id })) }),
      });
    return route.fulfill({
      status: 200,
      headers: { ...headers, "content-type": "text/event-stream" },
      body: says("好，我在。"),
    });
  });
  return asked;
}

const DEEPSEEK = "https://api.deepseek.com";
/** What DeepSeek is set up with, the one that sees pictures first, and one more. */
const DEEPSEEK_MODELS = ["deepseek-v4-pro", "deepseek-flash", "deepseek-vl", "deepseek-chat"];

/** Puts a key into the field with the focus, as people paste it. */
async function paste(page: Page, text: string) {
  await page.evaluate((value) => {
    const field = document.activeElement as HTMLInputElement;
    const data = new DataTransfer();
    data.setData("text/plain", value);
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
    document.execCommand("insertText", false, value);
  }, text);
}

/** What the browser says of the network: the computer of the tests may have none of its own. */
const online = (page: Page, on: boolean) =>
  page.evaluate(
    (value) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => value }),
    on,
  );

const kept = (page: Page) =>
  page.evaluate(() => localStorage.getItem("aq-offline-animaquill.ai") ?? "");

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await online(page, true);
  await showTab(page, "chat");
});

const quiet = (problems: string[]) =>
  problems.splice(
    0,
    problems.length,
    ...problems.filter((each) => !/Failed to load resource|CORS policy|ERR_/.test(each)),
  );

test("one click and a pasted key from nothing to the first words, what was written stays", async ({
  page,
}) => {
  const asked = await pretend(page, DEEPSEEK, { models: DEEPSEEK_MODELS });
  await box(page).fill("做一个 5 秒的片头");
  await expect(setup(page).getByTestId("ai-setup-service")).toHaveCount(3);
  // The one click: the card opens in its place, its field has the focus.
  await card(page, "deepseek").getByRole("button").first().click();
  await expect(card(page, "deepseek").getByTestId("ai-connect-key")).toBeFocused();
  await expect(card(page, "deepseek").getByTestId("ai-connect-get-key")).toHaveAttribute(
    "href",
    /^https:\/\//,
  );
  await expect(settingsOf(page)).toBeHidden();
  await paste(page, KEY);
  // Tried as it is pasted, set up as it works; back in the box, with what was there.
  await expect(setup(page)).toBeHidden();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveText("做一个 5 秒的片头");
  expect(asked).toEqual(["list"]);
  await page.keyboard.press("Enter");
  await expect(chat(page).getByText("好，我在。")).toBeVisible();
  expect(await kept(page)).not.toContain("SECRET");
});

test("sending before anything is set up says so, and goes there; the words stay", async ({
  page,
}) => {
  await box(page).fill("你好");
  await box(page).press("Enter");
  const hold = chat(page).getByTestId("chat-hold");
  await expect(hold).toHaveAttribute("data-why", "noService");
  await hold.getByRole("button").click();
  await expect(card(page, "deepseek").getByRole("button").first()).toBeFocused();
  await expect(settingsOf(page)).toBeHidden();
  await expect(box(page)).toHaveText("你好");
  // By the keyboard alone: into a card and out of it again.
  await page.keyboard.press("Enter");
  await expect(card(page, "deepseek").getByTestId("ai-connect-key")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card(page, "deepseek").getByRole("button").first()).toBeFocused();
  await expect(chat(page).getByTestId("ai-connect-key")).toHaveCount(0);
});

test("says why a key does not work, keeps nothing, and tries again", async ({ page, problems }) => {
  await card(page, "deepseek").getByRole("button").first().click();
  const key = card(page, "deepseek").getByTestId("ai-connect-key");
  const attempt = async (how: Parameters<typeof pretend>[2], reason: string, text: RegExp) => {
    await pretend(page, DEEPSEEK, how);
    await key.fill(KEY);
    await key.press("Enter");
    await expect(failed(page)).toHaveAttribute("data-reason", reason);
    await expect(failed(page)).toHaveText(text);
    await key.fill("");
    await expect(failed(page)).toHaveCount(0);
  };
  await attempt({ status: 401, error: "Authentication fails" }, "key", /key 不对/);
  await attempt({ status: 403, error: "Sorry, your balance is insufficient" }, "quota", /余额/);
  await attempt({ status: 402, error: "Insufficient Balance" }, "quota", /余额/);
  await attempt({ status: 429, error: "Too many requests" }, "rate", /./);
  await attempt({ closed: true, status: 401 }, "network", /^连不上 DeepSeek。/);
  await online(page, false);
  await attempt({ closed: true, status: 401 }, "offline", /^断网了。/);
  await online(page, true);
  // Nothing of all that was kept, also not once people go somewhere else.
  await card(page, "deepseek").getByRole("button").first().click();
  expect(await kept(page)).not.toContain("deepseek");
  expect(await kept(page)).not.toContain("SECRET");
  await expect(setup(page)).toBeVisible();
  quiet(problems);
});

test("a service abroad that hides why it refuses: out of reach, or the key", async ({
  page,
  problems,
}) => {
  await pretend(page, "https://api.openai.com", { closed: true, status: 401 });
  await setup(page).getByTestId("ai-setup-more").click();
  await card(page, "openai").getByRole("button").first().click();
  await card(page, "openai").getByTestId("ai-connect-key").fill(KEY);
  await page.keyboard.press("Enter");
  await expect(failed(page)).toHaveAttribute("data-reason", "unseen");
  await expect(failed(page)).toHaveText(/先确认能访问国外.*多半是 key 不对/);
  // What was pasted is still there to try again with.
  await expect(card(page, "openai").getByTestId("ai-connect-key")).toHaveValue(KEY);
  await pretend(page, "https://api.anthropic.com", { closed: true });
  await card(page, "anthropic").getByRole("button").first().click();
  await card(page, "anthropic").getByTestId("ai-connect-key").fill(KEY);
  await page.keyboard.press("Enter");
  await expect(failed(page)).toHaveText(/^连不上 Claude，先确认能访问国外。/);
  quiet(problems);
});

test("none of the models it starts with: people tick theirs in the same place", async ({
  page,
}) => {
  await pretend(page, DEEPSEEK, { models: ["ds-a", "ds-b", "other"] });
  await card(page, "deepseek").getByRole("button").first().click();
  await paste(page, KEY);
  const choose = card(page, "deepseek").getByTestId("ai-choose");
  await expect(choose.getByTestId("ai-choose-query")).toBeFocused();
  await expect(choose.getByTestId("ai-choose-model")).toHaveCount(3);
  await page.keyboard.type("ds-");
  await expect(choose.getByTestId("ai-choose-model")).toHaveCount(2);
  await choose.getByTestId("ai-choose-model").first().click();
  await choose.getByTestId("ai-choose-use").click();
  await expect(setup(page)).toBeHidden();
  await expect(chat(page).getByTestId("chat-model-name")).toHaveText("ds-a");
  await expect(box(page)).toBeFocused();
});

test("a server of one's own that lists nothing: its model by name", async ({ page }) => {
  await pretend(page, "https://gw.example", { models: [] });
  await setup(page).getByTestId("ai-setup-more").click();
  await card(page, "openai-compatible").getByRole("button").first().click();
  const own = card(page, "openai-compatible");
  await expect(own.getByTestId("ai-connect-address")).toBeFocused();
  await own.getByTestId("ai-connect-address").fill("https://gw.example/v1");
  // A key is not needed everywhere.
  await own.getByTestId("ai-connect-go").click();
  await expect(own.getByTestId("ai-choose-query")).toBeFocused();
  await page.keyboard.type("my-model");
  await page.keyboard.press("Enter");
  await expect(setup(page)).toBeHidden();
  await expect(chat(page).getByTestId("chat-model-name")).toHaveText("my-model");
});

test("a gateway: its address as people paste it, and the key stays whatever goes wrong", async ({
  page,
  problems,
}) => {
  const origin = "https://relay.example";
  await pretend(page, origin, { siteBut: "/nowhere" });
  await setup(page).getByTestId("ai-setup-more").click();
  const own = card(page, "openai-compatible");
  await own.getByRole("button").first().click();
  const address = own.getByTestId("ai-connect-address");
  const key = own.getByTestId("ai-connect-key");
  await address.fill("relay");
  await own.getByTestId("ai-connect-go").click();
  await expect(own.getByText("地址要像 https://api.example.com/v1")).toBeVisible();
  // Without what goes in front, the key tried as it is pasted.
  await address.fill("relay.example");
  await key.focus();
  await paste(page, KEY);
  await expect(failed(page)).toHaveAttribute("data-reason", "notApi");
  await expect(failed(page)).toContainText("一般以 /v1 结尾");
  await expect(address).toHaveValue(origin);
  await expect(key).toHaveValue(KEY);

  // The site is there, the interface is under /v1: found without people having to know.
  await pretend(page, origin, { siteBut: "/v1", models: ["m-1", "m-2"] });
  await own.getByTestId("ai-connect-go").click();
  await expect(own.getByTestId("ai-choose-model")).toHaveCount(2);
  await own.getByRole("button", { name: "返回" }).click();
  await expect(key).toHaveValue(KEY);
  // Never in the HTML of the page.
  expect(await page.content()).not.toContain("SECRET");

  // It lists nothing: the address stays in sight, and can be put right there.
  await pretend(page, origin, { models: [] });
  await own.getByTestId("ai-connect-go").click();
  await own.getByTestId("ai-choose-query").fill("m-2");
  await expect(own.getByTestId("ai-connect-address")).toHaveValue(origin);
  await pretend(page, origin, { status: 401, error: "bad key" });
  await own.getByTestId("ai-choose-use").click();
  await expect(failed(page)).toHaveAttribute("data-reason", "key");
  await expect(key).toHaveValue(KEY);
  await pretend(page, "https://other.example", { models: [] });
  await address.fill("other.example");
  await own.getByTestId("ai-connect-go").click();
  // What was named before is there again.
  await expect(own.getByTestId("ai-choose-query")).toHaveValue("m-2");
  await own.getByTestId("ai-choose-query").fill("");
  await pretend(page, "https://third.example", { models: ["m-3"] });
  await own.getByTestId("ai-connect-address").fill("https://third.example/v1");
  await own.getByTestId("ai-choose-use").click();
  await own.getByTestId("ai-choose-model").click();
  await own.getByTestId("ai-choose-use").click();
  await expect(setup(page)).toBeHidden();
  await expect(chat(page).getByTestId("chat-model-name")).toHaveText("m-3");
  quiet(problems);
});

test("a gateway on the local network, by its number or its name", async ({ page, problems }) => {
  // What the policy of the page does not let through never gets as far as this.
  await pretend(page, "http://192.168.1.5:3000", { siteBut: "/v1", models: ["m-1"] });
  await pretend(page, "http://nas:3000", { siteBut: "/v1", models: ["m-2"] });
  await setup(page).getByTestId("ai-setup-more").click();
  const own = card(page, "openai-compatible");
  await own.getByRole("button").first().click();
  await own.getByTestId("ai-connect-address").fill("192.168.1.5:3000/v1");
  await own.getByTestId("ai-connect-go").click();
  await expect(own.getByTestId("ai-choose-model")).toHaveText(/m-1/);
  await own.getByRole("button", { name: "返回" }).click();
  await expect(own.getByTestId("ai-connect-address")).toHaveValue("http://192.168.1.5:3000/v1");
  await own.getByTestId("ai-connect-address").fill("nas:3000/v1");
  await own.getByTestId("ai-connect-go").click();
  await own.getByTestId("ai-choose-model").click();
  await own.getByTestId("ai-choose-use").click();
  await expect(setup(page)).toBeHidden();
  await expect(chat(page).getByTestId("chat-model-name")).toHaveText("m-2");
  quiet(problems);
});

test("a service that never answers: people stop it, or it gives up, and the key stays", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await pretend(page, DEEPSEEK, { silent: true });
  await card(page, "deepseek").getByRole("button").first().click();
  await paste(page, KEY);
  const key = card(page, "deepseek").getByTestId("ai-connect-key");
  await card(page, "deepseek").getByTestId("ai-connect-cancel").click();
  await expect(card(page, "deepseek").getByRole("status")).toHaveCount(0);
  await expect(key).toBeFocused();
  await expect(key).toHaveValue(KEY);
  await card(page, "deepseek").getByTestId("ai-connect-go").click();
  await expect(card(page, "deepseek").getByRole("status")).toBeVisible();
  await expect(failed(page)).toHaveAttribute("data-reason", "network", { timeout: 30_000 });
  await expect(key).toHaveValue(KEY);
});

test("a program on this computer: connected at once, a command where it lets no page in", async ({
  page,
  problems,
  devPage,
}) => {
  await pretend(page, "http://localhost:11434", { closed: true, models: ["qwen3-vl:8b"] });
  await setup(page).getByTestId("ai-setup-more").click();
  await card(page, "ollama").getByRole("button").first().click();
  // The browser asks people before a page of the web gets to this computer, and the card says so.
  if (!devPage) await card(page, "ollama").getByTestId("ai-connect-go").click();
  await expect(failed(page)).toHaveAttribute("data-reason", "local");
  await expect(card(page, "ollama")).toContainText("OLLAMA_ORIGINS");
  await expect(card(page, "ollama")).toContainText(new URL(page.url()).origin);
  await pretend(page, "http://localhost:11434", { models: ["qwen3-vl:8b", "gemma4:12b"] });
  await card(page, "ollama").getByTestId("ai-connect-go").click();
  await expect(setup(page)).toBeHidden();
  await expect(chat(page).getByTestId("chat-model-name")).toHaveText("gemma4:12b");
  quiet(problems);
});

test("services no page can talk to are a group of their own, with the command that can", async ({
  page,
}) => {
  await setup(page).getByTestId("ai-setup-more").click();
  const away = setup(page).getByRole("region", { name: "要在电脑上运行 AnimaQuill" });
  await away.locator('[data-kind="minimax"]').getByRole("button").first().click();
  await expect(away).toContainText("npx animaquill");
  await expect(away.getByRole("link", { name: "Node.js" })).toHaveAttribute(
    "href",
    /^https:\/\/nodejs\.org\//,
  );
  await expect(away.getByRole("button", { name: "复制" })).toBeVisible();
  await expect(away.getByTestId("ai-connect-key")).toHaveCount(0);
});

test("leaving while it is tried keeps nothing", async ({ page }) => {
  await pretend(page, DEEPSEEK, { models: DEEPSEEK_MODELS, waitMs: 1500 });
  await card(page, "deepseek").getByRole("button").first().click();
  await paste(page, KEY);
  await expect(card(page, "deepseek").getByRole("status")).toBeVisible();
  await card(page, "anthropic").getByRole("button").first().click();
  await expect(card(page, "deepseek").getByTestId("ai-connect")).toHaveCount(0);
  await page.waitForTimeout(2000);
  await expect(setup(page)).toBeVisible();
  expect(await kept(page)).not.toContain("deepseek");
});

/** Sets up DeepSeek in the chat, then takes its key away in the settings. */
async function withoutKey(page: Page) {
  await pretend(page, DEEPSEEK, { models: DEEPSEEK_MODELS });
  await card(page, "deepseek").getByRole("button").first().click();
  await paste(page, KEY);
  await expect(setup(page)).toBeHidden();
  await page.keyboard.press("Control+Comma");
  await goToSettingsGroup(page, "AI 模型");
  await settingsOf(page).getByTestId("ai-key").fill("");
  await settingsOf(page).getByTestId("ai-key").press("Enter");
  await expect(settingsOf(page).getByTestId("ai-service-dot")).toHaveAttribute(
    "data-state",
    "noKey",
  );
  await closeSettings(page);
}

test("a service that lost its key asks for it in the chat, sending says so too", async ({
  page,
}) => {
  await withoutKey(page);
  const missing = chat(page).getByTestId("chat-missing");
  await expect(missing).toContainText("DeepSeek 还没有填 key");
  await box(page).fill("你好");
  await box(page).press("Enter");
  const hold = chat(page).getByTestId("chat-hold");
  await expect(hold).toHaveAttribute("data-why", "noKey");
  await hold.getByRole("button", { name: "去填" }).click();
  await expect(missing.getByTestId("ai-connect-key")).toBeFocused();
  await paste(page, KEY);
  await expect(missing).toBeHidden();
  await expect(hold).toBeHidden();
  await expect(box(page)).toBeFocused();
  await expect(box(page)).toHaveText("你好");
});

test("a service that lost its key: another AI in its place", async ({ page }) => {
  await withoutKey(page);
  await pretend(page, "https://api.siliconflow.cn", { models: ["sf-1"] });
  await chat(page).getByTestId("chat-missing-other").click();
  await setup(page).getByTestId("ai-setup-more").click();
  await card(page, "siliconflow").getByRole("button").first().click();
  await paste(page, KEY);
  await card(page, "siliconflow").getByTestId("ai-choose-model").click();
  await card(page, "siliconflow").getByTestId("ai-choose-use").click();
  // It is what people talk to now, though the other one is still there.
  await expect(setup(page)).toBeHidden();
  await expect(chat(page).getByTestId("chat-missing")).toBeHidden();
  await expect(chat(page).getByTestId("chat-model-name")).toHaveText("sf-1");
  await expect(box(page)).toBeFocused();
});

test("a service only looked at in the settings does not stay", async ({ page }) => {
  await page.keyboard.press("Control+Comma");
  await goToSettingsGroup(page, "AI 模型");
  await settingsOf(page).locator('[data-testid="ai-kind"][data-kind="openai"]').click();
  // Here too the key is what it opens at.
  await expect(settingsOf(page).getByTestId("ai-key")).toBeFocused();
  await closeSettings(page);
  await expect(setup(page).getByTestId("ai-setup-service")).toHaveCount(3);
  await expect.poll(() => kept(page)).not.toContain("openai");

  // With a key typed it does, also where the settings close right after.
  await pretend(page, DEEPSEEK, { models: DEEPSEEK_MODELS });
  await page.keyboard.press("Control+Comma");
  await settingsOf(page).locator('[data-testid="ai-kind"][data-kind="deepseek"]').click();
  await expect(settingsOf(page).getByTestId("ai-key")).toBeFocused();
  await page.keyboard.type(KEY);
  // The first Esc takes what was typed, the second closes.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(settingsOf(page)).toBeHidden();
  await expect(setup(page)).toBeHidden();
  await expect(chat(page).getByTestId("chat-suggestions")).toBeVisible();
});

test("a model that cannot see: one that can in one click", async ({ page }) => {
  await pretend(page, DEEPSEEK, { models: DEEPSEEK_MODELS });
  await card(page, "deepseek").getByRole("button").first().click();
  await paste(page, KEY);
  await expect(setup(page)).toBeHidden();
  const model = chat(page).getByTestId("chat-model-name");
  const sees = await model.textContent();
  await page.keyboard.press("Control+Comma");
  await goToSettingsGroup(page, "AI 模型");
  const list = settingsOf(page).getByTestId("ai-model-list");
  await list.getByRole("switch", { checked: true }).first().click();
  await closeSettings(page);
  await expect(chat(page).getByTestId("chat-blind")).toBeVisible();
  await expect(model).not.toHaveText(sees ?? "");
  await chat(page).getByTestId("chat-blind").getByRole("button").click();
  await expect(chat(page).getByTestId("chat-blind")).toBeHidden();
  await expect(model).toHaveText(sees ?? "");
  await expect(box(page)).toBeFocused();
});
