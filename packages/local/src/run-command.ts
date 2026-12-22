import { parseArgs } from "node:util";
import { TOOLSET_VERSION, mcpListHash } from "@animaquill/tools";
import { misused } from "./arguments.ts";
import { check, describe, guide } from "./mcp/commands.ts";
import { findProject } from "./mcp/find.ts";
import { animaquillHome } from "./mcp/home.ts";
import { IdentityRefused, loadIdentity } from "./mcp/identity.ts";
import { ElectedLink } from "./mcp/link.ts";
import { allowOrigin, allowedOrigins, originOf } from "./mcp/origins.ts";
import { listedTools, serveMcp } from "./mcp/server.ts";
import { McpSession } from "./mcp/session.ts";
import { findTarget } from "./mcp/target.ts";

/** `animaquill <command>`: the tools on a project folder, without the editor. */
export async function runCommand(
  name: string,
  argv: readonly string[],
  { version, help }: { readonly version: string; readonly help: string },
): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        project: { type: "string" },
        editor: { type: "string" },
        json: { type: "boolean" },
        query: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: name === "guide" || name === "mcp",
      strict: true,
    });
  } catch (error) {
    console.error(misused(error as NodeJS.ErrnoException, `animaquill ${name}`));
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(help);
    return 0;
  }
  const output = {
    out: (text: string) => console.log(text),
    err: (text: string) => console.error(text),
  };
  if (name === "guide") return guide(positionals[0], values.query, output);
  if (name === "mcp" && positionals.length > 0) {
    const [what, address] = positionals;
    if (what !== "allow-origin" || address === undefined || positionals.length !== 2) {
      console.error(
        `没有 mcp ${positionals.join(" ")} 这个用法。要让一个网站的编辑器连接：animaquill mcp allow-origin <网址>`,
      );
      return 2;
    }
    try {
      const origin = await allowOrigin(animaquillHome(), address);
      console.log(
        `电脑上的 AI 工具现在也连接 ${origin} 上的编辑器，已经开着的不用重启：回到编辑器再点一次“连接”。`,
      );
      return 0;
    } catch (error) {
      console.error((error as Error).message);
      return 2;
    }
  }
  if (name === "check")
    return check(await findProject(values.project), values.json === true, output);
  if (name === "describe") return describe(await findProject(values.project), output);

  // mcp: stdout is the protocol from here on, and what is said to people goes to stderr.
  console.log = console.error;
  const home = animaquillHome();
  let identity;
  try {
    identity = await loadIdentity(home);
  } catch (error) {
    if (!(error instanceof IdentityRefused)) throw error;
    console.error(error.message);
    return 1;
  }
  const allowed = await allowedOrigins(home);
  const editor = values.editor ?? process.env["ANIMAQUILL_EDITOR"];
  if (editor && !allowed.has(originOf(editor))) {
    console.error(
      `${editor} 上的编辑器还不能连接，不会自动打开它；先运行：animaquill mcp allow-origin ${editor}`,
    );
  }
  const link = new ElectedLink({
    identity,
    allowed,
    // An editor opens in the browser for a call that finds none.
    home,
    toolset: TOOLSET_VERSION,
    list: mcpListHash(listedTools()),
    version,
    ...(editor && { editor }),
    ...portsFromEnvironment(),
    log: (text) => console.error(text),
  });
  void link.start().catch((error: unknown) => console.error(error));
  const session = new McpSession({
    link,
    find: (id) => findTarget(values.project, id),
    version,
  });
  const handle = serveMcp({ session, version });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    session.close();
    void session
      .open()
      .then((found) => (found.kind === "target" ? found.cleanup() : undefined))
      .catch(() => {})
      .then(() => Promise.allSettled([handle.close(), link.close()]))
      .then(() => process.exit(0));
  };
  process.stdin.once("end", stop);
  process.stdin.once("close", stop);
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  return -1;
}

/** The ports of the relay, where `ANIMAQUILL_RELAY_PORTS` (`<first>:<count>`) moves them: for tests. */
function portsFromEnvironment(): { ports?: { first: number; count: number } } {
  const given = /^(\d+):(\d+)$/.exec(process.env["ANIMAQUILL_RELAY_PORTS"] ?? "");
  return given ? { ports: { first: Number(given[1]), count: Number(given[2]) } } : {};
}
