import "../theme/tokens.css";
import type { Host } from "@animaquill/host";
import { createI18n } from "../i18n/i18n.ts";
import { builtinPanels } from "../panels/builtin.tsx";
import { layouts } from "../workbench/layouts.ts";
import { Workbench } from "../workbench/workbench.ts";
import { AiPageSession, type AiPageSnapshot } from "./session.ts";

/**
 * Starts the page of a workroom of cloud AI: the same editor as people's (`Workbench`, the same
 * compositor, scenes, sound, looking and listening, so that what AI sees is what people export),
 * without its panels, the timeline or any of the account: nothing on it is for people. What shows
 * is how it goes, for the people who look after the server (`showStatus`).
 */

export interface AiPageOptions {
  /** The narrow host of the page: syncing and files of its project, with the grant. */
  readonly host: Host;
  readonly grant: string;
  readonly version: string;
  readonly compositorUrl: string;
  readonly sceneOrigins: readonly string[];
}

export async function startAiWorkbench(options: AiPageOptions): Promise<AiPageSession> {
  const i18n = await createI18n();
  const workbench = new Workbench({
    host: options.host,
    t: i18n.t,
    version: options.version,
    platform: "other",
    panels: builtinPanels,
    layouts,
    compositorUrl: options.compositorUrl,
    sceneOrigins: options.sceneOrigins,
  });
  await workbench.load();
  const session = new AiPageSession({
    workbench,
    grant: options.grant,
    version: options.version,
  });
  session.start();
  return session;
}

/** How the page goes, in words for whoever looks at it: plain, nothing to press. */
export function showStatus(element: HTMLElement, session: AiPageSession): void {
  const render = (now: AiPageSnapshot) => {
    const lines = [
      `AnimaQuill 云端 AI 的编辑器`,
      `连接：${now.channel}`,
      `工作间：${now.workroom ?? "—"}`,
      `项目：${now.project ?? "—"}（${now.document}）`,
      `任务：${now.tasks.map((task) => `${task.task} ${task.tool}`).join("，") || "—"}`,
      `最近的调用：`,
      ...now.calls
        .toReversed()
        .map(
          (call) =>
            `  ${new Date(call.at).toISOString()} ${call.tool} ${call.ok ? "成功" : "出错"} ${call.ms} ms`,
        ),
    ];
    element.textContent = lines.join("\n");
  };
  element.setAttribute("data-ai-page", "");
  element.style.whiteSpace = "pre";
  element.style.fontFamily = "monospace";
  render(session.getSnapshot());
  session.subscribe(() => {
    const now = session.getSnapshot();
    element.dataset["aiPage"] = now.channel;
    element.dataset["aiDocument"] = now.document;
    render(now);
  });
}
