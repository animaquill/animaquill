import { scoped } from "@animaquill/host";
import { Check, Copy, ExternalLink, X } from "lucide-react";
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSession, useWorkbench } from "../app/context.ts";
import { plainOf } from "../chat/refs.ts";
import { Button, IconButton, type ButtonKind } from "../parts/Button.tsx";
import { Tabs } from "../parts/Tabs.tsx";
import { DialogFrame, useNarrow } from "../settings/shell.tsx";
import settings from "../settings/Settings.module.css";
import { toolName } from "../workbench/tool-activity.ts";
import { hasInstructions } from "./AgentsGroup.tsx";
import { Copyable, useCopy } from "./Copyable.tsx";
import {
  COMMANDS,
  DESKTOP_CONFIG,
  GUIDE_TOOLS,
  NODE_DOWNLOAD,
  allowOriginCommand,
  cursorJson,
  cursorLink,
  desktopConfig,
  guideStep,
  guideToolOf,
  isGuideTool,
  systemHere,
  vscodeCommand,
  vscodeLink,
  type GuideTool,
} from "./guide.ts";
import { canConnectHere, useToolActivity } from "./LocalAiSettings.tsx";
import styles from "./LocalAi.module.css";

/** Edge says the same as Chrome in other words. */
const isEdge = () => typeof navigator !== "undefined" && /\bEdg\//.test(navigator.userAgent);

/** The editor of `npx animaquill`, which every `animaquill mcp` lets connect without being told. */
const isLocalEditor = (origin: string) => {
  try {
    return new URL(origin).hostname === "animaquill.localhost";
  } catch {
    return false;
  }
};
/** Where this browser keeps the tool people picked last: what they use, not a setting. */
const TOOL_KEY = "animaquill.localAi.tool";

function rememberedTool(): GuideTool {
  try {
    const kept = localStorage.getItem(scoped(TOOL_KEY));
    return isGuideTool(kept) ? kept : "claudeCode";
  } catch {
    return "claudeCode";
  }
}

function rememberTool(tool: GuideTool): void {
  try {
    localStorage.setItem(scoped(TOOL_KEY), tool);
  } catch {
    // Not kept: it starts with the first one next time.
  }
}

/** The guide, while the window has it open. */
export function LocalAiGuideHost() {
  const { localAiGuide } = useWorkbench();
  const shown = useSyncExternalStore(localAiGuide.subscribe, localAiGuide.getSnapshot);
  return shown ? <LocalAiGuide /> : null;
}

/** What comes next, to copy: the one large thing of the guide. */
function Say(props: {
  readonly text: string;
  readonly kind: ButtonKind;
  readonly onCopied?: () => void;
}) {
  const { t } = useTranslation();
  const { said, copy } = useCopy(props.text);
  return (
    <div className={styles.say} data-testid="local-ai-say">
      <p data-code={props.text.includes("\n") ? "" : undefined}>{props.text}</p>
      <Button
        kind={props.kind}
        icon={said === "copied" ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        onClick={async () => {
          if (await copy()) props.onCopied?.();
        }}
      >
        {t(`localAi.guide.${said ?? "copy"}`)}
      </Button>
    </div>
  );
}

function More(props: {
  readonly summary: string;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  return (
    <details className={styles.more} data-testid={props.testId}>
      <summary>{props.summary}</summary>
      <div>{props.children}</div>
    </details>
  );
}

/** What everything here runs on, which people without a terminal most likely do not have yet. */
function NeedsNode() {
  const { t } = useTranslation();
  return (
    <>
      {t("localAi.guide.node")}{" "}
      <a className={settings.link} href={NODE_DOWNLOAD} target="_blank" rel="noreferrer">
        {t("localAi.guide.nodeDownload")}
        <ExternalLink size={11} aria-hidden />
      </a>
    </>
  );
}

/** How one of the three is: there, looked for or in the way, or not there yet. */
type LampState = "on" | "busy" | "trouble" | "off";

function Lamp(props: {
  readonly id: string;
  readonly state: LampState;
  readonly name: string;
  readonly now: string;
  readonly children?: ReactNode;
}) {
  return (
    <li className={styles.lamp} data-state={props.state} data-testid={`local-ai-lamp-${props.id}`}>
      <span className={styles.dot} aria-hidden />
      <span className={styles.lampWords} role="status">
        <strong>{props.name}</strong>
        <span>{props.now}</span>
      </span>
      {props.children}
    </li>
  );
}

/**
 * Let an AI tool on this computer change what the editor has open, on one page: which tool, the one
 * thing that comes next to copy or press (`guideStep`), and at the bottom whether the tool runs, the
 * editor is connected, and the project is being worked on, as it is right now. What few people need
 * is folded away.
 */
function LocalAiGuide() {
  const workbench = useWorkbench();
  const { localAiGuide, bridge, chat } = workbench;
  const { t } = useTranslation();
  const narrow = useNarrow();
  const { store } = useSession();
  const activity = useToolActivity();
  const link = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot);
  const presence = useSyncExternalStore(
    workbench.toolPresence.subscribe,
    workbench.toolPresence.getSnapshot,
  );
  const [tool, setTool] = useState<GuideTool>(rememberedTool);
  // One that went away is the one to start again: its tab comes up, until people pick another.
  const gone = presence.state === "gone" ? guideToolOf(presence.client) : undefined;
  const [followed, setFollowed] = useState<GuideTool>();
  if (gone !== followed) {
    setFollowed(gone);
    if (gone) setTool(gone);
  }
  const goneShown = presence.state === "gone" && gone === tool;
  /** What sets a tool up was copied: what comes next is connecting. */
  const [copied, setCopied] = useState(false);
  /** People connected a tool before, and want what sets up another one. */
  const [another, setAnother] = useState(false);
  const panel = useId();
  // What people wrote and did not send yet is what they want done: with this tool, then.
  const { projectKey } = chat;
  const talk = useSyncExternalStore(chat.subscribe, chat.getSnapshot);
  const readDraft = () =>
    projectKey === undefined || talk.id === undefined ? "" : chat.drafts.read(projectKey, talk.id);
  const written = plainOf(useSyncExternalStore(chat.drafts.subscribe, readDraft)).trim();
  // Re-rendered with the project: AGENTS.md can be added from here.
  const state = useSyncExternalStore(
    store?.subscribe ?? noSubscription,
    store?.getState ?? nothing,
  );

  const origin = typeof location === "undefined" ? "" : location.origin;
  const canConnect = canConnectHere();
  const step = guideStep({
    canConnect,
    link,
    known: bridge.known && !another,
    local: isLocalEditor(origin),
  });
  const name = goneShown
    ? toolName(t, presence.client)
    : tool === "other"
      ? t("localAi.tools.unknown")
      : t(`localAi.tools.${tool}`);
  const said = { tool: name, interpolation: { escapeValue: false } };
  const close = () => localAiGuide.set(false);
  const pick = (next: GuideTool) => {
    setTool(next);
    rememberTool(next);
    setCopied(false);
  };

  const here = activity.connections;
  const working = here.length > 0;
  const looking = link.status === "connecting" || link.status === "no-relay";
  // One button stands out: what sets it up until that was copied, then connecting.
  const connectNext = link.status === "off" && (copied || step === "start");
  const again = (
    <Button kind="primary" onClick={() => workbench.connectTools()}>
      {t("localAi.guide.again")}
    </Button>
  );

  const middle = (() => {
    switch (step) {
      case "browser":
        return {
          title: t("localAi.guide.browserTitle"),
          body: <Say text={location.href} kind="primary" />,
        };
      case "try":
        return {
          title: t(
            written !== ""
              ? "localAi.guide.sayIt"
              : working
                ? "localAi.guide.workTitle"
                : "localAi.guide.tryTitle",
          ),
          body: (
            <Say
              text={
                written === ""
                  ? t("localAi.guide.trySay")
                  : t("localAi.guide.sayWritten", {
                      words: written,
                      interpolation: { escapeValue: false },
                    })
              }
              kind={working && written === "" ? "secondary" : "primary"}
            />
          ),
          note: link.mismatch
            ? t(
                link.mismatch === "editor"
                  ? "localAi.guide.mismatchEditor"
                  : "localAi.guide.mismatchTools",
              )
            : t("localAi.guide.allow"),
        };
      case "denied":
        return {
          title: t("localAi.guide.deniedTitle"),
          body: (
            <div className={styles.plain}>
              <p>{t(isEdge() ? "localAi.guide.deniedEdge" : "localAi.guide.deniedChrome")}</p>
              {again}
            </div>
          ),
        };
      case "refused":
      case "several":
        return {
          title: t(`localAi.guide.${step}Title`),
          body: (
            <div className={styles.plain}>
              <p>{t(`localAi.guide.${step}`)}</p>
              {again}
            </div>
          ),
        };
      case "not-allowed":
        return {
          title: t("localAi.guide.notAllowedTitle"),
          body: <Say text={allowOriginCommand(origin)} kind="primary" />,
          note: t("localAi.guide.notAllowed"),
        };
      case "tools-old":
        return {
          title: t("localAi.guide.toolsOldTitle"),
          body: <Say text={COMMANDS.update} kind="primary" />,
          note: t("localAi.guide.toolsOld"),
        };
      case "local-old":
        return {
          title: t("localAi.guide.editorOldTitle"),
          body: <Say text={COMMANDS.local} kind="primary" />,
          note: t("localAi.guide.localOld"),
        };
      case "editor-old":
        return {
          title: t("localAi.guide.editorOldTitle"),
          body: (
            <div className={styles.plain}>
              <p>{t("localAi.guide.editorOld")}</p>
              <Button kind="primary" onClick={() => location.reload()}>
                {t("localAi.guide.reload")}
              </Button>
            </div>
          ),
        };
      case "start": {
        const command = tool === "claudeCode" || tool === "codex" ? COMMANDS[startOf[tool]] : "";
        return {
          title: t(goneShown ? "localAi.guide.goneTitle" : "localAi.guide.startTitle", said),
          body:
            command === "" ? (
              <div className={styles.plain}>
                <p>{t("localAi.guide.startNote")}</p>
              </div>
            ) : (
              <Say text={command} kind={looking ? "primary" : "secondary"} />
            ),
          note: command === "" ? undefined : t("localAi.guide.startNote"),
          more: (
            <span className={styles.another}>
              <Button kind="bare" size="small" onClick={() => setAnother(true)}>
                {t("localAi.guide.another", said)}
              </Button>
            </span>
          ),
        };
      }
      case "install":
        return installing();
    }
  })();

  function installing() {
    const kind = link.status === "off" && !copied ? "primary" : "secondary";
    const onCopied = () => setCopied(true);
    if (tool === "claudeDesktop")
      return {
        title: t("localAi.guide.desktopTitle"),
        body: <Say text={desktopConfig()} kind={kind} onCopied={onCopied} />,
        note: (
          <>
            {t("localAi.guide.desktopNote", {
              file: DESKTOP_CONFIG[systemHere()],
              interpolation: { escapeValue: false },
            })}
            <NeedsNode />
          </>
        ),
      };
    if (tool === "other")
      return {
        title: t("localAi.guide.otherTitle"),
        body: <Say text={COMMANDS.other} kind={kind} onCopied={onCopied} />,
        note: (
          <>
            <span className={styles.adds}>
              {t("localAi.guide.otherNote")}
              <a className={styles.add} href={cursorLink()} data-testid="local-ai-add-cursor">
                Cursor
              </a>
              <a className={styles.add} href={vscodeLink()} data-testid="local-ai-add-vscode">
                VS Code
              </a>
            </span>
            <div className={styles.needs}>
              <NeedsNode />
            </div>
          </>
        ),
      };
    const command =
      tool === "codex"
        ? t("localAi.guide.commandsThen", {
            first: COMMANDS.fetch,
            second: COMMANDS.codexServer,
            interpolation: { escapeValue: false },
          })
        : COMMANDS.claudeServer;
    return {
      title: t("localAi.guide.sayTitle", said),
      body: (
        <Say
          text={t("localAi.guide.say", {
            command,
            tool: name,
            interpolation: { escapeValue: false },
          })}
          kind={kind}
          onCopied={onCopied}
        />
      ),
      note: undefined,
    };
  }

  const running = [...new Set(link.sessions.map(({ client }) => toolName(t, client)))];
  const relay = !["off", "connecting", "no-relay", "denied"].includes(link.status);
  const toolsOld = step === "tools-old";
  const project = state?.manifest.name;

  return (
    <DialogFrame
      label={t("localAi.guide.title")}
      testId="local-ai-guide"
      narrow={narrow}
      onClose={close}
      kind="guide"
    >
      <div className={styles.box}>
        <header className={settings.head}>
          <h2 className={settings.title}>{t("localAi.guide.title")}</h2>
          <span className={styles.push}>
            <IconButton label={t("localAi.guide.close")} onClick={close}>
              <X size={16} aria-hidden />
            </IconButton>
          </span>
        </header>
        <div className={styles.page}>
          <Tabs
            label={t("localAi.guide.toolsLabel")}
            value={tool}
            tabs={GUIDE_TOOLS.map((id) => ({ id, label: t(`localAi.tools.${id}`) }))}
            onChange={pick}
            panelOf={() => panel}
          />
          <div
            id={panel}
            role="tabpanel"
            aria-label={name}
            className={styles.middle}
            data-step={step}
            data-testid="local-ai-panel"
          >
            <h3>{middle.title}</h3>
            {middle.body}
            {middle.note && <div className={styles.note}>{middle.note}</div>}
            {"more" in middle && middle.more}
          </div>
          <div className={styles.folds}>
            {link.status === "no-relay" && (
              <More summary={t("localAi.guide.stillNot")} testId="local-ai-still-not">
                <ul className={styles.reasons}>
                  <li>
                    {t(
                      tool === "claudeCode"
                        ? "localAi.guide.why.claudeCode"
                        : tool === "codex"
                          ? "localAi.guide.why.codex"
                          : "localAi.guide.why.other",
                    )}
                  </li>
                  <li>{t("localAi.guide.why.network")}</li>
                  <li>{t("localAi.guide.why.wsl")}</li>
                  <li>{t("localAi.guide.why.ports")}</li>
                </ul>
              </More>
            )}
            <More summary={t("localAi.guide.byHand")} testId="local-ai-by-hand">
              <span className={styles.line}>
                <NeedsNode />
              </span>
              <Copyable text={COMMANDS.nodeVersion} />
              {tool === "claudeCode" && (
                <>
                  <span className={styles.line}>{t("localAi.guide.addServer", said)}</span>
                  <Copyable text={COMMANDS.claudeServer} />
                  <span className={styles.line}>{t("localAi.guide.asPlugin")}</span>
                  <Copyable text={COMMANDS.marketplace} />
                  <Copyable text={COMMANDS.plugin} />
                </>
              )}
              {tool === "codex" && (
                <>
                  <span className={styles.line}>{t("localAi.guide.addServer", said)}</span>
                  <Copyable text={COMMANDS.fetch} />
                  <Copyable text={COMMANDS.codexServer} />
                </>
              )}
              {tool === "other" && (
                <>
                  <span className={styles.line}>{t("localAi.guide.cursorFile")}</span>
                  <Copyable text={cursorJson()} label="mcp.json" />
                  {systemHere() !== "windows" && (
                    <>
                      <span className={styles.line}>VS Code</span>
                      <Copyable text={vscodeCommand()} label="code --add-mcp" />
                    </>
                  )}
                </>
              )}
              {tool !== "claudeDesktop" && (
                <span className={styles.note}>{t("localAi.guide.where")}</span>
              )}
            </More>
            <More summary={t("localAi.guide.more")} testId="local-ai-more">
              <span className={styles.line}>{t("localAi.guide.cli")}</span>
              <Copyable text={COMMANDS.check} />
              <Copyable text={COMMANDS.describe} />
              <Copyable text={COMMANDS.guide} />
              {state && (
                <span className={styles.line} data-testid="local-ai-agents">
                  {t("localAi.guide.agents")}
                  {hasInstructions(state.files) ? (
                    <Button size="small" onClick={() => workbench.openInstructions()}>
                      {t("localAi.guide.open")}
                    </Button>
                  ) : (
                    <Button size="small" onClick={() => workbench.addInstructions()}>
                      {t("localAi.guide.addAgents")}
                    </Button>
                  )}
                </span>
              )}
            </More>
          </div>
        </div>
        {canConnect && (
          <footer className={styles.foot}>
            <ol className={styles.lamps} aria-label={t("localAi.guide.now")}>
              <Lamp
                id="tool"
                state={
                  toolsOld
                    ? "trouble"
                    : relay
                      ? "on"
                      : link.status === "connecting"
                        ? "busy"
                        : "off"
                }
                name={running.length > 0 ? running.join("、") : name}
                now={t(
                  toolsOld
                    ? "localAi.guide.lamp.old"
                    : relay
                      ? "localAi.guide.lamp.runs"
                      : link.status === "connecting"
                        ? "localAi.guide.lamp.looking"
                        : link.status === "no-relay"
                          ? "localAi.guide.lamp.notRunning"
                          : "localAi.guide.lamp.unknown",
                )}
              />
              <Lamp
                id="editor"
                state={
                  link.status === "connected"
                    ? "on"
                    : link.asking && looking
                      ? "trouble"
                      : looking
                        ? "busy"
                        : link.status === "off"
                          ? "off"
                          : "trouble"
                }
                name={t("localAi.guide.lamp.editor")}
                now={t(
                  link.status === "connected"
                    ? "localAi.guide.lamp.connected"
                    : link.asking && looking
                      ? "localAi.guide.lamp.allow"
                      : looking
                        ? "localAi.guide.lamp.waits"
                        : link.status === "denied"
                          ? "localAi.guide.lamp.denied"
                          : link.status === "outdated" && !toolsOld
                            ? "localAi.guide.lamp.pageOld"
                            : "localAi.guide.lamp.notConnected",
                )}
              >
                {link.status === "off" && (
                  <Button
                    kind={connectNext ? "primary" : "secondary"}
                    size="small"
                    data-testid="local-ai-connect-button"
                    onClick={() => workbench.connectTools()}
                  >
                    {t("localAi.guide.connect")}
                  </Button>
                )}
                {link.status === "connected" && (
                  <Button kind="bare" size="small" onClick={() => workbench.disconnectTools()}>
                    {t("localAi.guide.disconnect")}
                  </Button>
                )}
              </Lamp>
              <Lamp
                id="project"
                state={working ? "on" : "off"}
                name={project === undefined ? t("localAi.guide.lamp.project") : `「${project}」`}
                now={
                  working
                    ? t(
                        presence.state === "working" && presence.doing === "change"
                          ? "localAi.guide.lamp.changing"
                          : "localAi.guide.lamp.ready",
                        {
                          tool: [...new Set(here.map(({ client }) => toolName(t, client)))].join(
                            "、",
                          ),
                          interpolation: { escapeValue: false },
                        },
                      )
                    : t(
                        project === undefined
                          ? "localAi.guide.lamp.noProject"
                          : "localAi.guide.lamp.notYet",
                      )
                }
              />
            </ol>
            {working && (
              <Button kind={written === "" ? "primary" : "secondary"} onClick={close}>
                {t("localAi.guide.done")}
              </Button>
            )}
          </footer>
        )}
      </div>
    </DialogFrame>
  );
}

/** What starts a tool that is a command. */
const startOf = { claudeCode: "claude", codex: "codex" } as const;
const noSubscription = () => () => {};
const nothing = () => undefined;
