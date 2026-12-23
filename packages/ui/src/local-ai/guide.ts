import type { BridgeSnapshot } from "./bridge/bridge.ts";
import { knownTool, type ToolClient } from "./tools.ts";

/**
 * What the guide to the AI tools on this computer gives people to copy, and the links that add the
 * local MCP to a tool in one click, and what people do next, from how the connection is getting on
 * (`guideStep`). Each command as the tool's own documentation has it, checked 2026-11-15:
 *
 * - Claude Code: plugins from a marketplace, and `claude mcp add` (code.claude.com/docs/en/
 *   plugin-marketplaces, /mcp). Its documentation says nothing of `cmd /c` on Windows any more.
 * - Codex: `codex mcp add <name> -- <command>` (learn.chatgpt.com/docs/extend/mcp). It waits 10
 *   seconds for a server to start, which a first `npx` may not make.
 * - Cursor: `cursor://anysphere.cursor-deeplink/mcp/install?name=…&config=<base64 of the server>`
 *   (cursor.com/docs/mcp/install-links), and `mcpServers` in `~/.cursor/mcp.json`.
 * - VS Code: `vscode:mcp/install?<the server as JSON, URL-encoded>` with its `name`
 *   (code.visualstudio.com/api/extension-guides/ai/mcp), and `code --add-mcp '<JSON>'`.
 * - Claude's desktop app: `mcpServers` in `claude_desktop_config.json`, where the documentation
 *   has the same `npx` on Windows (modelcontextprotocol.io/docs/develop/connect-local-servers).
 */

export type GuideTool = "claudeCode" | "codex" | "claudeDesktop" | "other";
export const GUIDE_TOOLS: readonly GuideTool[] = ["claudeCode", "codex", "claudeDesktop", "other"];
export const isGuideTool = (value: unknown): value is GuideTool =>
  GUIDE_TOOLS.includes(value as GuideTool);

/** Which of them an AI tool that connected is. */
export function guideToolOf(client: ToolClient | undefined): GuideTool {
  const known = knownTool(client);
  return isGuideTool(known) ? known : "other";
}

/** What the MCP is called in each tool, and how it starts. */
export const SERVER_NAME = "animaquill";
export const SERVER_COMMAND = "npx";
export const SERVER_ARGS: readonly string[] = ["-y", "animaquill@latest", "mcp"];
const SERVER_LINE = `${SERVER_COMMAND} ${SERVER_ARGS.join(" ")}`;

export const NODE_DOWNLOAD = "https://nodejs.org/";

export const COMMANDS = {
  nodeVersion: "node -v",
  marketplace: "claude plugin marketplace add animaquill/animaquill",
  plugin: "claude plugin install animaquill@animaquill",
  claudeServer: `claude mcp add --scope user ${SERVER_NAME} -- ${SERVER_LINE}`,
  claude: "claude",
  /** Downloads it before Codex starts it, which waits 10 seconds for that and no longer. */
  fetch: `${SERVER_COMMAND} -y animaquill@latest --version`,
  codexServer: `codex mcp add ${SERVER_NAME} -- ${SERVER_LINE}`,
  codex: "codex",
  other: SERVER_LINE,
  /** Also right for people who run it with `npx`: what it fetches next is the current one too. */
  update: "npm install -g animaquill@latest",
  local: "npx -y animaquill@latest",
  check: "npx animaquill check",
  describe: "npx animaquill describe",
  guide: "npx animaquill guide",
} as const;

const server = () => ({ command: SERVER_COMMAND, args: [...SERVER_ARGS] });

/** A link that adds the MCP to Cursor: the server itself, without its name, in base64. */
export function cursorLink(): string {
  const config = btoa(JSON.stringify(server()));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(config)}`;
}

const vscodeServer = () => ({ name: SERVER_NAME, type: "stdio", ...server() });

/** A link that adds the MCP to VS Code: the server with its name, as URL-encoded JSON. */
export const vscodeLink = (): string =>
  `vscode:mcp/install?${encodeURIComponent(JSON.stringify(vscodeServer()))}`;

/**
 * VS Code's command line, for the shells that keep single quotes as they are. The command prompt of
 * Windows does not: there the link does it.
 */
export const vscodeCommand = (): string => `code --add-mcp '${JSON.stringify(vscodeServer())}'`;

/** Lets the AI tools on this computer connect to the editor of a site, once for every time after. */
export const allowOriginCommand = (origin: string): string =>
  `${SERVER_LINE} allow-origin ${origin}`;

/**
 * What goes into the configuration of Claude's desktop app. It names no folder: the app starts in
 * none, so it works on whatever project the editor has open in front, and there is nothing in it for
 * people to fill in.
 */
export const desktopConfig = (): string => `{
  "mcpServers": {
    "${SERVER_NAME}": { "command": "${SERVER_COMMAND}", "args": ${JSON.stringify(SERVER_ARGS).replaceAll(",", ", ")} }
  }
}`;

/** What goes into `~/.cursor/mcp.json`, which is of the same shape. */
export const cursorJson = desktopConfig;

export type GuideSystem = "windows" | "mac" | "linux";

/** Where Claude's desktop app keeps its configuration. */
export const DESKTOP_CONFIG: Readonly<Record<GuideSystem, string>> = {
  windows: "%APPDATA%\\Claude\\claude_desktop_config.json",
  mac: "~/Library/Application Support/Claude/claude_desktop_config.json",
  linux: "~/.config/Claude/claude_desktop_config.json",
};

/** The system of this computer, from what the browser says about it. */
export function systemOf(platform: string): GuideSystem {
  const name = platform.toLowerCase();
  if (name.includes("win")) return "windows";
  if (name.includes("mac") || name.includes("iphone") || name.includes("ipad")) return "mac";
  return "linux";
}

/** What the browser says the system is. */
export function systemHere(): GuideSystem {
  const data = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  return systemOf(data?.platform || navigator.platform || navigator.userAgent);
}

/**
 * What the guide shows in its middle, which is always the one thing that comes next:
 *
 * - `browser`: this browser does not get to AI tools on this computer.
 * - `install`: what sets the AI tool up; `start`: it was connected before, and only has to run.
 * - `denied`, `not-allowed`, `several`, `refused`: why it cannot connect, as `BridgeStatus` has it.
 * - `tools-old`, `editor-old`, `local-old`: which side is of an old version: the AI tool's, the page
 *   of a website, which only has to be loaded again, or the page of a running `npx animaquill`.
 * - `try`: connected, so there is a sentence to say to it.
 */
export type GuideStep =
  | "browser"
  | "install"
  | "start"
  | "denied"
  | "not-allowed"
  | "several"
  | "refused"
  | "tools-old"
  | "editor-old"
  | "local-old"
  | "try";

export function guideStep(now: {
  readonly canConnect: boolean;
  readonly link: Pick<BridgeSnapshot, "status" | "outdated">;
  /** An AI tool was connected here before. */
  readonly known: boolean;
  /** The page is of `npx animaquill` on this computer. */
  readonly local: boolean;
}): GuideStep {
  if (!now.canConnect) return "browser";
  const { status, outdated } = now.link;
  switch (status) {
    case "connected":
      return "try";
    case "denied":
    case "not-allowed":
    case "several":
    case "refused":
      return status;
    case "outdated":
      if (outdated?.side !== "editor") return "tools-old";
      return now.local ? "local-old" : "editor-old";
    default:
      return now.known ? "start" : "install";
  }
}
