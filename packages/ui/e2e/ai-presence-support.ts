import { createSign, generateKeyPairSync } from "node:crypto";
import type { Page, Route, WebSocketRoute } from "@playwright/test";
import {
  ANTHROPIC,
  addAnthropic,
  anthropicCalls,
  anthropicSays,
  closeSettings,
  noAutoTitle,
} from "./ai-support.ts";
import { importFolder, openForScenes, projectFolder } from "./scene-support.ts";
import { content, showTab } from "./support.ts";
import { execute } from "./undo-support.ts";

/**
 * What the tests of where AI is in the project share: a project with a scene and clips on several
 * tracks, a pretend model that stops where the test wants to look, and a pretend relay that sends
 * the calls of an AI tool on this computer.
 */

const SCENE = `<!doctype html><style>
  body { margin: 0; background: #1d2b4f; color: #fff; font: 700 150px sans-serif }
  #title { position: absolute; left: 240px; top: 300px }
  #line { position: absolute; left: 240px; top: 520px; font-size: 64px; font-weight: 400 }
</style><div id="title">海边的一天</div><div id="line">第一集</div>`;

const color = (id: string, name: string, track: string, start: string, fill: string) => ({
  type: "clip.add",
  params: {
    timeline: "main",
    track,
    id,
    name,
    start,
    duration: "8",
    source: { kind: "color", color: fill },
    properties: { "transform.width": 520, "transform.height": 260, "transform.y": 330 },
  },
});

/** Opens a project with a title (a scene), pictures over it and one far away, at 1:20. */
export async function openPlaces(page: Page): Promise<void> {
  await openForScenes(page);
  await importFolder(
    page,
    projectFolder({ opening: { "index.html": SCENE } }, [{ id: "title", duration: "12" }]),
  );
  const calls = [
    { type: "track.add", params: { timeline: "main", id: "over", kind: "video", name: "画面" } },
    color("logo", "Logo", "over", "0", "#e07a3f"),
    color("photo", "照片", "over", "9", "#3a7d5d"),
    color("end", "片尾", "over", "80", "#7a4fa3"),
  ];
  for (const call of calls) {
    if (!(await execute(page, call))) throw new Error(`no ${call.type}`);
  }
}

type Calls = Parameters<typeof anthropicCalls>[0];
/** One answer of the pretend model: calls of tools, or words; "hold" waits until let go. */
export type Answer = Calls | string | "hold";

export const look = (...ids: string[]): Calls => [{ name: "aq_object_read", input: { ids } }];
export const change = (clip: string, properties: Readonly<Record<string, unknown>>): Calls => [
  {
    name: "aq_edit",
    input: {
      summary: "改一下",
      operations: [
        {
          op: "property.edit",
          timeline: "main",
          edits: Object.entries(properties).map(([path, value]) => ({
            owner: { clip },
            path,
            op: "set",
            value,
          })),
        },
      ],
    },
  },
];

/** Reads all of the timeline, which AI has to before it changes anything, and is about nothing. */
export const read: Calls = [{ name: "aq_timeline_read", input: { timeline: "main" } }];

/**
 * A pretend model that answers each conversation from its own script, by the words its first
 * message starts with ("A：", "B："). An answer "hold" waits until `go` of that one lets it.
 */
export async function pretend(page: Page, scripts: Readonly<Record<string, readonly Answer[]>>) {
  const at: Record<string, number> = {};
  const held: Record<string, () => void> = {};
  await page.route(ANTHROPIC, async (route: Route) => {
    const asked = route.request().postDataJSON() as {
      max_tokens?: number;
      tools?: unknown;
      messages?: { role: string; content: unknown }[];
    };
    if (asked.max_tokens === 16) return route.fallback();
    const fulfil = (body: string) =>
      route
        .fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
          body,
        })
        // People stopped it while it waited.
        .catch(() => {});
    if (asked.tools === undefined) return fulfil(anthropicSays("标题"));
    const first = JSON.stringify(asked.messages?.find((each) => each.role === "user")?.content);
    const who = Object.keys(scripts).find((key) => first.includes(`${key}：`)) ?? "";
    const next = () => {
      const index = at[who] ?? 0;
      at[who] = index + 1;
      return scripts[who]?.[index];
    };
    let answer = next();
    if (answer === "hold") {
      await new Promise<void>((resolve) => {
        held[who] = resolve;
      });
      answer = next();
    }
    const round = at[who] ?? 0;
    return fulfil(
      answer === undefined || typeof answer === "string"
        ? anthropicSays(answer ?? "好了。")
        : anthropicCalls(answer).replaceAll("toolu_", `toolu_${who}${round}_`),
    );
  });
  await addAnthropic(page, "sk-ant-test-0123456789abcdef", "claude-test");
  await noAutoTitle(page);
  await closeSettings(page);
  await showTab(page, "chat");
  return {
    go: async (who: string) => {
      while (!held[who]) await page.waitForTimeout(20);
      const let_go = held[who];
      delete held[who];
      let_go();
    },
  };
}

export async function send(page: Page, text: string): Promise<void> {
  const box = content(page, "chat").getByRole("textbox", { name: /给 AI 发消息/ });
  await box.fill(text);
  await box.press("Enter");
}

/** The clip of a name on the timeline, as the list for screen readers has it. */
export const clip = (page: Page, name: string) =>
  content(page, "timeline").getByRole("option", { name: new RegExp(`^${name}`) });

const PORT = 47_300;

/**
 * A pretend relay of AI tools on this computer: the page connects to it once people allow it, and
 * it sends the calls of one session of Claude Code.
 */
export async function pretendRelay(page: Page) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const key = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  let socket: WebSocketRoute | undefined;
  let project: { key: string } | undefined;
  let window: string | undefined;
  let serves = () => {};
  const serving = new Promise<void>((resolve) => {
    serves = resolve;
  });
  let calls = 0;
  const answers = new Map<string, (result: { text: string; isError: boolean }) => void>();
  await page.routeWebSocket(new RegExp(`^ws://127\\.0\\.0\\.1:${PORT}/page`), (ws) => {
    socket = ws;
    ws.onMessage((raw) => {
      const message = JSON.parse(String(raw)) as {
        t: string;
        serving?: boolean;
        project?: { key: string };
        page?: string;
        call?: string;
        result?: { text: string; isError: boolean };
      };
      if (message.t === "page") {
        project = message.serving ? message.project : undefined;
        window = message.page;
      }
      if (project) serves();
      if (message.t === "result" && message.result) {
        answers.get(message.call ?? "")?.(message.result);
      }
    });
    const nonce = new URL(ws.url()).searchParams.get("nonce") ?? "";
    const { origin } = new URL(page.url());
    const signature = createSign("SHA256")
      .update(`animaquill-relay\n2\n${nonce}\n${origin}\n${PORT}`)
      .sign({ key: privateKey, dsaEncoding: "ieee-p1363" })
      .toString("base64");
    ws.send(JSON.stringify({ t: "hello", protocol: 2, toolset: "", list: "", key, signature }));
  });
  const say = (message: object) => socket?.send(JSON.stringify(message));
  const sessions = (list: readonly object[]) => say({ t: "sessions", sessions: list });
  const client = { name: "claude-code", version: "2.0" };
  return {
    /** Once the page takes calls for its project. */
    ready: async () => {
      await serving;
      sessions([{ session: "s1", client, page: window, since: Date.now() }]);
    },
    call: (tool: string, args: unknown) => {
      const call = `c${++calls}`;
      const answered = new Promise<{ text: string; isError: boolean }>((resolve) =>
        answers.set(call, resolve),
      );
      say({ t: "call", call, session: "s1", client, answer: call, tool, args, project });
      return answered;
    },
    leave: () => sessions([]),
  };
}
