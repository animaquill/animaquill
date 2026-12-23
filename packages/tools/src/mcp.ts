import { systemPromptOf } from "./texts/index.ts";
import { listHash } from "./bridge.ts";
import type { JsonSchema, Tool } from "./types.ts";

/**
 * What the tools are through MCP: the same list as in the browser, in the same order and to the
 * byte, with what MCP adds to it, and the instructions of a server. MCP takes no model pack: what
 * other AI tools see is what AnimaQuill writes.
 */

/**
 * The first paragraph, which has to make sense alone: Codex holds only to the first 512 characters,
 * and Claude Code decides from it, with the names of the tools, whether to look for them. The calls
 * run in the AnimaQuill editor open in the browser, on the project open there: `npx animaquill mcp`.
 */
const INTRO =
  "AnimaQuill is a video and animation editor. These aq_ tools read and change the project open in the AnimaQuill editor in the browser on this computer, and run there: a change shows in the editor at once and can be taken back there as a whole. aq_project_status gives the project as it is. Timelines, clips and keyframes change through aq_edit, not by writing their JSON files; aq_check_run lists what is wrong with the project.";

/** What the editor on this computer has, after the rules. */
const HOST =
  "- The first result of a session names the project the calls work on. It is a folder on this computer: the files of scene and sound code are in it, and your own file tools can change them; the editor takes in what changes there.\n- While no editor has that folder open, the tools that only read answer from its files on the disk, and their first line says so and where it opens; changes, frames and sound need the editor, and a call that needs it opens it in the browser.\n- aq_render_frames needs the editor in front: in a background tab the browser draws nothing.\n- Replies show outside the editor: call objects by name, without aq:// links.";

/** The instructions of the server, as MCP gives them to the client. */
export const mcpInstructions = (): string =>
  `${INTRO}\n\n${systemPromptOf({ entry: "mcp", agents: true })}\n${HOST}`;

/** A tool as `tools/list` gives it. */
export interface McpTool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly annotations: Tool["annotations"];
  readonly _meta?: Readonly<Record<string, unknown>>;
}

/**
 * The tool that Claude Code loads at once even where it searches for the rest: where a task starts.
 * See https://code.claude.com/docs/en/mcp (tool search).
 */
const ALWAYS_LOAD = "aq_project_status";

/** The list of `tools/list`, from the toolset: the same tools, the same order, the same words. */
export const mcpToolsOf = (tools: readonly Tool[]): readonly McpTool[] =>
  tools.map(({ name, title, description, inputSchema, annotations }) => ({
    name,
    title,
    description,
    inputSchema,
    annotations,
    ...(name === ALWAYS_LOAD && { _meta: { "anthropic/alwaysLoad": true } }),
  }));

/**
 * What tells whether two places list the same tools: the hash of the list of `tools/list`, as
 * `animaquill mcp` and the editor compare them (`listHash`).
 */
export function mcpListHash(tools: readonly Tool[]): string {
  return listHash(mcpToolsOf(tools));
}
