import { randomBytes } from "node:crypto";
import {
  BRIDGE_PROTOCOL,
  bridgeFit,
  type BridgeClient,
  type BridgeResult,
} from "@animaquill/tools";
import type { RelayLink } from "./link.ts";
import { FOLDER_TOOLS, FolderReader, readManual } from "./reader.ts";
import type { Bound, CallAnswer, Mismatch, Target } from "./relay.ts";
import type { Found } from "./target.ts";

/**
 * One session of an AI tool through `animaquill mcp`: what it works on, and its calls, which run in
 * the editor in the browser that has that project open. The manual is answered here, at once; where
 * no editor has the project of a folder open, so are the tools that only read, from its files, and
 * the answer says so in its first line (reader.ts). Calls that come in while others wait count as one answer of the model, as an AI tool
 * sends the calls of one answer together: a change that failed holds back the changes after it there,
 * not those of the next. Which project the calls work on is said in the first result, and again where
 * it changes, and by `aq_project_status`.
 */

export const newId = (): string => randomBytes(6).toString("hex");

const failed = (text: string): BridgeResult => ({ text, isError: true });

const sameProject = (a: Bound | undefined, b: Bound | undefined) =>
  a !== undefined && b !== undefined && a.origin === b.origin && a.project.key === b.project.key;

/** Which project it is, as the line before a result says it. */
function projectLine(bound: Bound, target: Target): string {
  const where = target.kind === "folder" ? ` (the folder ${target.root} on this computer)` : "";
  return `project: ${JSON.stringify(bound.project.name)}${where}`;
}

/** What a session works on, in the middle of a sentence. */
const subjectOf = (target: Target): string =>
  target.kind === "folder"
    ? `the project in the folder ${target.root}`
    : target.bound
      ? `the project ${JSON.stringify(target.bound.project.name)} that this session worked on`
      : "any project";

/**
 * Where the project opens, and how the editor gets to hear AI tools there. A browser that has not
 * had the folder of the project yet asks for it, so that folder is said.
 */
const opensAt = (url: string | undefined, target?: Target): string =>
  url !== undefined && new URL(url).searchParams.has("open")
    ? `at ${url} (Chrome or Edge): the page asks whether to open the project, and one click there (打开并连接) opens and connects it${
        target?.kind === "folder" ? `, from the folder ${target.root} where it asks for one` : ""
      }, then 允许 where the browser asks about this computer`
    : `${url === undefined ? "in the AnimaQuill editor in Chrome or Edge" : `at ${url} (Chrome or Edge)`}${
        target?.kind === "folder"
          ? `, from the folder ${target.root} where the editor asks for one,`
          : ","
      } connected to the AI tools on this computer (帮助 › 连接电脑上的 AI 工具 › 连接 in the editor, then 允许 where the browser asks about this computer)`;

/** What the editor not having the project open says, for the target there is. */
function notOpen(target: Target, url: string | undefined): string {
  const subject = subjectOf(target);
  return `error editor-not-open: no AnimaQuill editor on this computer has ${subject} open and connected to AI tools on this computer, so nothing was done. The call runs once ${subject === "any project" ? "a project" : "it"} is open ${opensAt(url, target)}.${nowhere(target)}${readable(target)}`;
}

/** What waiting for an editor for two minutes came to. */
function notOpenInTime(target: Target, url: string | undefined): string {
  return `error editor-not-open: no AnimaQuill editor opened ${subjectOf(target)} in the two minutes since it was waited for, so nothing was done, and this session waits for an editor no more: a call runs once the user has it open ${opensAt(url, target)}, and fails at once until then.${nowhere(target)}${readable(target)}`;
}

/** What a call that waited for an editor says: what was opened, and what is left for the user. */
function stillOpening(
  { name, how, still, url }: Extract<CallAnswer, { kind: "opening" }>,
  target: Target,
): string {
  const project = name === "" ? "" : ` on the project ${JSON.stringify(name)}`;
  const said =
    how === "asked"
      ? `the AnimaQuill editor shows the user that AI tools wait for the project ${JSON.stringify(name)} to be opened, and it was not open in the time a call waits`
      : still === "failed"
        ? `the browser could not be opened on this computer, and the user has to open the AnimaQuill editor${project}`
        : still === "before"
          ? `the AnimaQuill editor was opened in the browser${project} before, not by this call, and has not connected yet`
          : `the AnimaQuill editor is being opened in the browser${project}, and did not connect in the time a call waits`;
  return `error editor-opening: ${said}, so nothing was done. Tell the user to have ${name === "" ? "a project" : "it"} open ${opensAt(url, target)}; the same call again runs after that.${nowhere(target)}${readable(target)}`;
}

/** Where no project was found, for a session that takes the one in front instead. */
const nowhere = (target: Target): string =>
  target.kind === "front" && !target.bound && target.looked
    ? ` There is no animaquill.json in ${target.looked.join(" or ")}, nor in any folder above, so this session works on whichever project is open in the editor. To work on a certain project folder, the user starts the AI tool in it, or gives the MCP server --project <folder of the project>.`
    : "";

/** What still works without an editor, for a project in a folder. */
const readable = (target: Target): string =>
  target.kind === "folder"
    ? " Without it aq_guide answers, and the tools that read the project answer from its files on the disk."
    : "";

/** An editor that speaks another version: which of the two is the older one, and what updates it. */
function mismatched({ origin, ...editor }: Mismatch, version: string | undefined): string {
  const said = (theirs: string | undefined, protocol: number) =>
    `${theirs === undefined ? "" : `${theirs}, `}bridge ${protocol}`;
  const head = `the AnimaQuill editor in the browser (${origin}, ${said(editor.version, editor.protocol)}) and this MCP server (animaquill ${said(version, BRIDGE_PROTOCOL)}) are of versions that do not work together`;
  if (bridgeFit(editor) === "newer") {
    return `${head}: this MCP server is the older one. The current one comes with the command "npx -y animaquill@latest mcp", or with "npm install -g animaquill@latest" where it is installed, and runs once the AI tool was started again.`;
  }
  return `${head}: the editor is the older one. ${
    origin.startsWith("http://animaquill.localhost")
      ? 'It is of the "npx animaquill" that runs on this computer: "npx -y animaquill@latest" starts the current one, after the running one was stopped.'
      : "Reloading its page in the browser gets the current one."
  }`;
}

export interface McpSessionOptions {
  readonly link: RelayLink;
  /** Finds what the session works on: once, and again for each call while it finds nothing. */
  readonly find: (session: string) => Promise<Found>;
  /** The version of `animaquill`, for where an editor does not fit it. */
  readonly version?: string;
  readonly now?: () => number;
}

export class McpSession {
  readonly session = newId();
  readonly #options: McpSessionOptions;
  readonly #since: number;
  #found: Promise<Found> | undefined;
  #client: BridgeClient | undefined;
  #target: Target | undefined;
  #told: Bound | undefined;
  #calls = 0;
  #pending = 0;
  #answers = 0;
  #reader: FolderReader | undefined;

  constructor(options: McpSessionOptions) {
    this.#options = options;
    this.#since = (options.now ?? Date.now)();
  }

  /**
   * Finds the project, once, in the background: the first call waits for it. Where there is none, or
   * its manifest cannot be read, the next call looks again, as that may have been put right.
   */
  open(): Promise<Found> {
    this.#found ??= this.#options.find(this.session).then((found) => {
      if (found.kind === "target") {
        this.#target = found.target;
        this.#tell();
      } else {
        this.#found = undefined;
      }
      return found;
    });
    return this.#found;
  }

  /** The AI tool said who it is, as MCP has it (`clientInfo`). */
  named(client: BridgeClient | undefined): void {
    if (!client || (client.name === this.#client?.name && client.version === this.#client?.version))
      return;
    this.#client = client;
    this.#tell();
  }

  get client(): BridgeClient | undefined {
    return this.#client;
  }

  #tell(): void {
    const target = this.#target;
    if (!target) return;
    this.#options.link.session({
      session: this.session,
      ...(this.#client && { client: this.#client }),
      target,
      since: this.#since,
    });
  }

  /**
   * Runs a call. `progress` hears what it waits for, for the notifications of progress where the
   * client asked for them.
   */
  call(
    name: string,
    args: unknown,
    signal?: AbortSignal,
    progress?: (message: string) => void,
  ): Promise<BridgeResult> {
    if (this.#pending === 0) this.#answers += 1;
    this.#pending += 1;
    const answer = String(this.#answers);
    return this.#run(name, args, answer, signal, progress).finally(() => {
      this.#pending -= 1;
    });
  }

  async #run(
    name: string,
    args: unknown,
    answer: string,
    signal: AbortSignal | undefined,
    progress: ((message: string) => void) | undefined,
  ): Promise<BridgeResult> {
    if (name === "aq_guide") return readManual(args);
    const found = await this.open();
    if (found.kind === "none") return failed(found.reason);
    const target = this.#target ?? found.target;
    this.#calls += 1;
    const reads = target.kind === "folder" && FOLDER_TOOLS.has(name);
    const result = await this.#options.link.call(
      {
        call: `${this.session}-${this.#calls}`,
        session: this.session,
        answer,
        tool: name,
        args,
        ...(reads && { reads }),
      },
      signal,
      { ...(progress && { progress }) },
    );
    if (reads && (result.kind === "no-page" || result.kind === "needs-permission")) {
      return this.#fromFolder(target.root, name, args, result);
    }
    if (result.kind === "no-page") {
      const { mismatch, url } = result;
      if (mismatch) {
        return failed(
          `error version-mismatch: ${mismatched(mismatch, this.#options.version)} Nothing was done.${url === undefined ? "" : ` The project opens at ${url}.`}`,
        );
      }
      return failed(result.gaveUp ? notOpenInTime(target, url) : notOpen(target, url));
    }
    if (result.kind === "opening") return failed(stillOpening(result, target));
    if (result.kind === "needs-permission") {
      return failed(
        `error editor-needs-permission: the AnimaQuill editor has the project ${JSON.stringify(result.name)} open, and the browser does not let it at its folder yet, so nothing was done. The call runs once the user allows it: in the editor, 重新允许 in the status bar, or 允许 on the notice there.`,
      );
    }
    if (result.kind === "gone") {
      return failed(
        "error editor-closed: the editor that ran the call went away before it answered, so whether it was done is not known; aq_project_status tells how the project is now.",
      );
    }
    const { bound } = result;
    const changed = !sameProject(this.#told, bound);
    if (changed) {
      this.#told = bound;
      // Whatever was in front is the project of this session from now on.
      if (target.kind === "front") {
        this.#target = { kind: "front", bound };
        this.#tell();
      }
    }
    if (!changed && name !== "aq_project_status") return result.result;
    return { ...result.result, text: `${projectLine(bound, target)}\n${result.result.text}` };
  }

  /** Answers a tool that only reads from the files of the folder, and says that in its first line. */
  async #fromFolder(
    root: string,
    name: string,
    args: unknown,
    why: Extract<CallAnswer, { kind: "no-page" | "needs-permission" }>,
  ): Promise<BridgeResult> {
    this.#reader ??= new FolderReader(root);
    const result = await this.#reader.call(name, args);
    // Whichever editor opens the project later says which one it is.
    this.#told = undefined;
    const how =
      why.kind === "needs-permission"
        ? "the AnimaQuill editor has this project open and the browser does not let it at the folder yet"
        : why.mismatch
          ? mismatched(why.mismatch, this.#options.version).replace(/\.$/, "")
          : "the AnimaQuill editor does not have this project open";
    const next =
      why.kind === "needs-permission"
        ? "changes, frames and sound work once the user allows it there (重新允许 in the status bar)"
        : `changes, frames and sound need it open ${opensAt(why.url)}`;
    return {
      ...result,
      text: `from the files on the disk: ${how}; what follows is what the folder ${root} holds now; ${next}.\n${result.text}`,
    };
  }

  close(): void {
    this.#reader?.close();
    this.#options.link.end(this.session);
  }
}
