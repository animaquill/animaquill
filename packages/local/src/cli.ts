import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { LOCAL_PORT, localSites } from "@animaquill/web/sites";
import { openBrowser } from "./open-browser.ts";
import { NewerDatabase } from "@animaquill/server/database.ts";
import { PortInUse, startLocalServer } from "./server.ts";
import { BrokenFile, DataDirRefused, defaultDataDir } from "./backend/data-dir.ts";
import { adminRequest, LockHeld, readBackend } from "./backend/lock.ts";
import { DATABASE_VARIABLE, databaseFrom } from "./database-option.ts";
import { checkedOpening, type Opening } from "./backend/open-page.ts";
import {
  findPrograms,
  isAlive,
  LeftOverRunning,
  NoPostgres,
  PostgresFailed,
} from "./backend/postgres.ts";
import { NewerPostgres, OlderPostgres, startBackend } from "./backend/run.ts";
import { ListenRefused, listenProblems, type ListenOptions } from "./backend/listen.ts";
import { serverExport, serverImport } from "./backend/commands.ts";
import { startWorkerApart, WorkerRefused } from "./backend/worker.ts";
import { jsonLogger, runUntilStopped } from "@animaquill/server/worker.ts";
import { DataRefused } from "@animaquill/server/data/transfer.ts";
import { check, describe, guide } from "./mcp/commands.ts";
import { findProject } from "./mcp/find.ts";
import { animaquillHome } from "./mcp/home.ts";
import { IdentityRefused, loadIdentity } from "./mcp/identity.ts";
import { ElectedLink } from "./mcp/link.ts";
import { allowOrigin, allowedOrigins } from "./mcp/origins.ts";
import { listedTools, serveMcp } from "./mcp/server.ts";
import { McpSession } from "./mcp/session.ts";
import { isLoopback } from "./backend/run.ts";
import { readTaskToken, ServerRelayLink } from "./mcp/server-link.ts";
import { findTarget } from "./mcp/target.ts";
import { TOOLSET_VERSION, mcpListHash } from "@animaquill/tools";

/**
 * `npx animaquill`: the editor on this computer. Everything that needs no platform works, in Chrome
 * or Edge: project folders, editing, preview, export, scenes, and the browser agent with people's
 * own keys. There is nothing to sign in to and no cloud.
 */

// Next to this file once built, and the same place from the sources.
const built = (path: string) => fileURLToPath(new URL(`../dist/${path}`, import.meta.url));
const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const HELP = `用法：animaquill [选项]
      animaquill open
      animaquill server export <文件夹>
      animaquill server import <文件夹> [--master-key <主密钥文件>]
      animaquill server worker
      animaquill <命令> [--project <项目文件夹>]

在这台电脑上启动 AnimaQuill 编辑器和它的后端，用 Chrome 或 Edge 打开显示的地址。
在线模式的项目、设置存在这台电脑的数据目录里，不用登录，只有这台电脑能访问；
离线模式的项目存在浏览器里或文件夹里。

命令（项目默认是当前文件夹，或者往上最近的有 animaquill.json 的文件夹）：
  open             在浏览器里打开已经在运行的 AnimaQuill（带一次性的登录）
  server export <文件夹>
                   把在线模式的数据（账号、设置和 key、对话和图片、项目清单和本机仓库）导出到一个文件夹，
                   正在运行时也可以（导出期间编辑器连不上，导完自动恢复）。主密钥 master.key 不在里面，要另存
  server import <文件夹>
                   把导出的数据导入到一个空的数据目录；--master-key 给原来的 master.key，存的 AI key 才打得开
  server worker    后台任务的进程，给用 --listen --worker-apart 启动的后端：同一个数据目录，
                   数据库用 AQ_DATABASE_URL（或 --database），编辑器的网址用 AQ_SITE_EDITOR
  mcp              给电脑上的 AI 工具（Claude Code、Codex 等）用的 MCP 服务器（stdio）：
                   工具在浏览器里打开的编辑器里执行，编辑器要开着这个项目、连着电脑上的 AI 工具。
                   --project 也可以是在线项目的地址；--allow-origin <网址> 让那个网站上的编辑器连接；
                   云端 AI 的任务用 --task <任务号> --server <网址>（令牌在 AQ_TASK_DIR 的 token 文件里）
  mcp allow-origin <网址>
                   记住一个网站（自己部署的；官方站点和 npx animaquill 的编辑器不用）上的编辑器，让它连接；已经开着的 AI 工具不用重启
  check [--json]   检查项目，有错误时退出码是 1
  describe         项目概要和时间轴
  guide [<主题>]   手册，比如 guide ops/clip.move；--query <词> 按关键词找

选项：
  --offline          只启动离线模式，不起后端和数据库
  --data-dir <目录>  数据目录，默认 ${defaultDataDir()}（也可以用环境变量 AQ_DATA_DIR）
  --database <网址>  用自己的 PostgreSQL，比如 postgres://用户@主机:5432/库名。带密码的网址
                     请用环境变量 AQ_DATABASE_URL 给：命令行里的密码同一台电脑的其他用户能看到
  --port <端口>      使用的端口，默认 ${LOCAL_PORT}。浏览器里的项目和设置跟着端口走，
                     换了端口就看不到原来端口下的项目，平时不要改。
  --no-open          不自动打开浏览器
  --listen <地址>    给一个团队用：在这个地址上监听（0.0.0.0 是所有网卡）。
                     大家用 GitHub 登录，只有名单里的人能进，能看能改所有项目；没有免登录。
                     要同时给出下面几项，缺一项不启动：
    --allow <用户名,…>     名单（GitHub 用户名，第一个是部署的人，只有他能在设置里加人、删人），
                           也可以用环境变量 AQ_ALLOW
    --public-origin <网址> 大家打开的网址（编辑器的网址），比如 https://animaquill.example.com，
                           也可以用环境变量 AQ_SITE_EDITOR。只在这台电脑上试用时可以是
                           http://animaquill.localhost:<端口>（要加 --allow-http）
                     对外网址不是这台电脑上的网址时，合成器和场景各要一个网址，用环境变量给出：
                       AQ_SITE_COMPOSITOR  比如 https://animaquill-sandbox.example.net
                       AQ_SITE_SCENE       名字里带 {n}，比如 https://scene-{n}.example.net（0 到 7）
                     最好用和编辑器不同的域名（项目里的代码在那里运行）。这些网址都指到这台电脑的
                     这个端口，https 由前面的反向代理负责（见开源仓库的 deploy/）。反向代理的地址
                     用环境变量 TRUSTED_PROXIES 给出，才认它转来的访问者地址
    --allow-http           确认用 http（没有加密，网络上的人能看到登录的 cookie 和项目内容）
                     GitHub App 用不带 --listen 时在“设置 › 服务器”里建好的，或者用环境变量
                     GITHUB_APP_ID、GITHUB_APP_SLUG、GITHUB_CLIENT_ID、GITHUB_CLIENT_SECRET、
                     GITHUB_APP_PRIVATE_KEY_FILE 给出；启动时会说回调地址要填什么
    --worker-apart         后台任务（存档、大文件）由另一个进程跑：animaquill server worker，
                           同一个数据目录和 --database（Docker 部署用）
    --log-stdout           日志写到标准输出，不写进数据目录（Docker 部署用）
  -v, --version      显示版本
  -h, --help         显示这段说明
`;

function portFrom(value: string | undefined): number {
  if (value === undefined) return LOCAL_PORT;
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65_535) {
    throw new Error(`--port 要是 1 到 65535 之间的数字，收到的是：${value}`);
  }
  return port;
}

const COMMANDS = new Set(["mcp", "check", "describe", "guide"]);

/** `animaquill <command>`: the tools on a project folder, without the editor. */
async function runCommand(name: string, argv: readonly string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        project: { type: "string" },
        task: { type: "string" },
        server: { type: "string" },
        "allow-origin": { type: "string", multiple: true },
        json: { type: "boolean" },
        query: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: name === "guide" || name === "mcp",
      strict: true,
    });
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(HELP);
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
      console.error(HELP);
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
  if (values.task !== undefined) return runTask(values.task, values.server);
  const home = animaquillHome();
  let identity;
  try {
    identity = await loadIdentity(home);
  } catch (error) {
    if (!(error instanceof IdentityRefused)) throw error;
    console.error(error.message);
    return 1;
  }
  const allowed = await allowedOrigins(home, values["allow-origin"] ?? []);
  const link = new ElectedLink({
    identity,
    allowed,
    // An editor opens in the browser for a call that finds none (design 5.5 of AnimaQuill Cloud).
    home,
    toolset: TOOLSET_VERSION,
    list: mcpListHash(listedTools()),
    ...portsFromEnvironment(),
    log: (text) => console.error(text),
  });
  void link.start().catch((error: unknown) => console.error(error));
  const session = new McpSession({
    link,
    find: (id) => findTarget(values.project, id),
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

/**
 * `animaquill mcp --task <任务> [--server <网址>]`: the MCP server of a task of cloud AI, which the
 * tool of the task starts on the server. Its calls go to the backend (`--server`, or
 * `AQ_BACKEND_URL`), which runs them in the editor of the task's workroom; the token of the task
 * is in the file `token` of the folder `AQ_TASK_DIR`, never on the command line.
 */
async function runTask(task: string, server: string | undefined): Promise<number> {
  const folder = process.env["AQ_TASK_DIR"];
  const backend = server ?? process.env["AQ_BACKEND_URL"];
  if (!folder || !backend || !/^[A-Za-z0-9-]{1,100}$/.test(task)) {
    console.error(
      "mcp --task 要有任务号、后端的网址（--server 或环境变量 AQ_BACKEND_URL）和任务的文件夹（环境变量 AQ_TASK_DIR，令牌在里面的 token 文件里）。",
    );
    return 2;
  }
  let link: ServerRelayLink;
  try {
    link = new ServerRelayLink({
      server: backend,
      task,
      token: await readTaskToken(folder),
      toolset: TOOLSET_VERSION,
      list: mcpListHash(listedTools()),
      log: (text) => console.error(text),
    });
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  link.start();
  const origin = new URL(backend).origin;
  const session = new McpSession({
    link,
    find: async () => ({
      kind: "target",
      target: { kind: "link", origin, project: "" },
      cleanup: async () => {},
    }),
  });
  const handle = serveMcp({ session, version, place: "server" });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void Promise.allSettled([handle.close(), link.close()]).then(() => process.exit(0));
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

/** `--listen` without what it needs: everything that is missing, at once. */
function sayListenRefused(missing: readonly string[]): void {
  console.error("要用 --listen 给团队用，还缺这些，没有启动：");
  for (const line of missing) console.error(`  - ${line}`);
}

/** What the backend could not start for, as people are told, with the way out. */
function sayRefused(error: unknown, logFile: string | undefined, offerOffline = true): void {
  const offline = "先用离线模式（项目存在浏览器里或文件夹里）：npx animaquill --offline";
  if (error instanceof DataDirRefused) {
    const mode =
      error.mode === undefined ? "" : `（权限 ${error.mode.toString(8).padStart(4, "0")}）`;
    const why = {
      owner: `不归当前用户${mode}`,
      writable: `别的用户能改${mode}`,
      link: "是一个链接",
      notFolder: "不是文件夹",
      name: '的路径里有 " 或 %（Windows 上数据库的启动程序读不对）',
    }[error.reason];
    console.error(`数据目录 ${error.path} ${why}，为了安全不启动。`);
    if (error.reason === "writable") console.error(`运行 chmod 700 "${error.path}" 后再试。`);
    if (error.reason === "owner" || error.reason === "link")
      console.error("用 --data-dir 换一个只有你能用的文件夹，或者改回来后再试。");
  } else if (error instanceof LockHeld && error.host !== undefined) {
    console.error(
      `这个数据目录正被另一台电脑或另一个容器（${error.host}）上的 AnimaQuill 用着（进程 ${error.pid}），为了不同时写坏数据，没有启动。` +
        "在 Docker 里要对正在运行的服务执行命令，用 docker compose exec，不要用 docker compose run（它会另起一个容器）；" +
        "确实没有在运行的话，等 1 分钟后再试（锁 1 分钟没更新就算留下来的）。",
    );
  } else if (error instanceof LockHeld) {
    console.error(
      `AnimaQuill 好像已经在运行（进程 ${error.pid}），但 10 秒没有回应。关掉它（或者结束进程 ${error.pid}）后再试。`,
    );
  } else if (error instanceof PortInUse) {
    console.error(
      `端口 ${error.port} 已经被别的程序占用：先关掉那个程序再试。换端口（--port）会看不到原来端口下浏览器里的项目。`,
    );
  } else if (error instanceof NewerDatabase) {
    console.error(
      `这个数据目录被更新版本的 AnimaQuill 用过，这个版本（${version}）打不开它。请运行 npx animaquill@latest。`,
    );
    return;
  } else if (error instanceof BrokenFile) {
    console.error(
      error.what === "masterKey"
        ? `主密钥 ${error.path} 是空的或不完整（可能上次写到一半时断电了），AnimaQuill 没有动它。` +
            `有另存的主密钥就把它放回这个位置再启动；没有的话，把这个文件挪走再启动，会生成新的，之前存的 AI key 要在设置里重新填。`
        : `数据库的密码文件 ${error.path} 是空的，AnimaQuill 没有动它。从备份放回它再启动；没有备份时，只能用 server export 之前的备份导入到新的数据目录。`,
    );
    return;
  } else if (error instanceof NewerPostgres) {
    console.error(
      `这个数据目录的数据库是 PostgreSQL ${error.major} 的，被更新版本的 AnimaQuill 用过，这个版本（${version}）打不开它。请运行 npx animaquill@latest。`,
    );
    return;
  } else if (error instanceof OlderPostgres) {
    console.error(
      `这个数据目录的数据库是 PostgreSQL ${error.major} 的，这个版本没法直接升级它。先用能升级它的版本启动一次（它会升级），或者把数据目录里的 pg${error.major} 文件夹挪走再启动（会是一个空的在线模式）。`,
    );
  } else if (error instanceof LeftOverRunning) {
    console.error(
      `数据目录里记着一个数据库进程（进程 ${error.pid}），它还活着，但是没有回应：可能正在恢复，或者被暂停了，或者 pg18.password 被改过，也可能这个进程号已经是别的程序的了。` +
        `先确认进程 ${error.pid} 是不是数据库（Windows 在任务管理器里看，macOS 和 Linux 用 ps -p ${error.pid}）。` +
        `是的话，等一会儿再试，确定它不再需要时再结束它；不是的话，删掉数据目录里的 pg18/postmaster.pid 后再试，不要结束它。`,
    );
  } else if (error instanceof PostgresFailed && error.missingLibrary) {
    console.error(
      "数据库启动不了：这台电脑缺少 Microsoft Visual C++ 运行库。装上以后再试：https://aka.ms/vs/17/release/vc_redist.x64.exe",
    );
  } else if (error instanceof PostgresFailed) {
    console.error(`数据库没能启动。${logFile ? `详细原因在 ${logFile}。` : ""}`);
    console.error(error.message);
  } else {
    console.error(`后端没能启动：${(error as Error)?.message ?? String(error)}`);
  }
  if (offerOffline) console.error(offline);
}

/** Why there is no backend here at all, so that only the offline mode starts: undefined if there is. */
/**
 * GitHub, for the App people make in "设置 › 服务器", where the environment says other than
 * github.com: `AQ_GITHUB_URL` and `AQ_GITHUB_API_URL` (a GitHub of a company, or of tests);
 * `AQ_GITHUB_BACK=editor` has GitHub come back to the editor's site itself in place of 127.0.0.1
 * (see local/github.ts of `@animaquill/server`); `AQ_GITHUB_POLL_SECONDS`, how often the branches of
 * open projects are asked about (60 unless said).
 */
function githubFromEnvironment() {
  const env = process.env;
  const seconds = Number(env["AQ_GITHUB_POLL_SECONDS"]);
  return {
    ...(env["AQ_GITHUB_URL"] && { webUrl: env["AQ_GITHUB_URL"] }),
    ...(env["AQ_GITHUB_API_URL"] && { apiUrl: env["AQ_GITHUB_API_URL"] }),
    ...(env["AQ_GITHUB_BACK"] === "editor" && { back: "editor" as const }),
    ...(Number.isFinite(seconds) && seconds >= 1 && { pollMs: seconds * 1000 }),
  };
}

async function noBackendHere(database: string | undefined): Promise<string | undefined> {
  if (process.platform !== "win32" && process.getuid?.() === 0 && database === undefined)
    return "现在是 root 用户：只启动离线模式（项目存在浏览器里或文件夹里）。要用在线模式，请换普通用户运行，或者用 --database 接自己的 PostgreSQL，或者用 Docker 部署。";
  if (database !== undefined) return undefined;
  try {
    await findPrograms();
    return undefined;
  } catch (error) {
    if (!(error instanceof NoPostgres)) throw error;
    const where = `${process.platform}-${process.arch}`;
    return error.reason === "links"
      ? `随包的数据库用不了（${error.message}）：只启动离线模式。要用在线模式，用 --database 接自己的 PostgreSQL。`
      : `这台电脑（${where}${error.reason === "musl" ? "，musl" : ""}）没有随包的数据库：只启动离线模式。要用在线模式，用 --database 接自己的 PostgreSQL。`;
  }
}

/** `npx animaquill --offline`, and where there can be no backend: the editor alone, as before. */
async function startOffline(port: number, open: boolean): Promise<number> {
  let server;
  try {
    server = await startLocalServer({
      site: built("site"),
      scenePage: readFileSync(built("scene.html"), "utf8"),
      port,
    });
  } catch (error) {
    if (error instanceof PortInUse) {
      console.error(
        `端口 ${port} 已经被占用：可能 AnimaQuill 已经在运行，直接打开 ${localSites(port).editor}/ 即可。` +
          `\n如果是别的程序占用了它，先关掉那个程序。换端口（--port）会看不到原来端口下浏览器里的项目。`,
      );
      return 1;
    }
    throw error;
  }
  const address = `${server.sites.editor}/`;
  console.log(`AnimaQuill ${version} 已启动（离线模式）：${address}`);
  console.log("请用 Chrome 或 Edge 打开。只有这台电脑能访问。按 Ctrl+C 停止。");
  if (open) void openBrowser(address);
  const stop = () => {
    void server.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  process.once("SIGHUP", stop);
  return -1;
}

/**
 * Opens what signs in, by its page in the data folder (the token in no command line, see
 * open-page.ts), or says the address where no browser opened or none is to be.
 */
async function openOrSay(opening: Opening, open: boolean, opened?: string): Promise<void> {
  // A team's server: nothing signs in from here, people come through GitHub.
  if (!opening.url.includes("#aq-token=")) {
    if (!(open && (await openBrowser(opening.url))))
      console.log(`用这个网址打开，用 GitHub 登录：${opening.url}`);
    return;
  }
  if (open && opening.page !== undefined && (await openBrowser(opening.page))) {
    console.log(opened ?? "浏览器没有打开时，运行 npx animaquill open。");
    return;
  }
  console.log(`用这个网址打开（10 分钟内有效，只能用一次）：${opening.url}`);
}

const NOT_RUNNING = "AnimaQuill 没有在运行（或者是离线模式）：先运行 npx animaquill。";
const WRONG_ANSWER =
  "在 AnimaQuill 的端口上回答的不像是 AnimaQuill，什么都没有打开。先关掉那个程序，再运行 npx animaquill。";

/** `animaquill open`: the editor of the backend that runs, signed in, in the browser. */
async function openRunning(argv: readonly string[]): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: { "data-dir": { type: "string" }, "no-open": { type: "boolean" } },
      strict: true,
    }));
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  const dir = dataDirFrom(values["data-dir"]);
  const backend = await readBackend(dir);
  // A backend.json of a process that is gone says nothing: its port may be anyone's now.
  if (!backend || !Number.isInteger(backend.pid) || !isAlive(backend.pid)) {
    console.error(NOT_RUNNING);
    return 1;
  }
  const answer = await adminRequest(backend, "POST", "open");
  if (answer === "refused" || answer.status !== 200) {
    console.error(NOT_RUNNING);
    return 1;
  }
  const opening = await checkedOpening(backend, answer.body, dir);
  if (!opening) {
    console.error(WRONG_ANSWER);
    return 1;
  }
  await openOrSay(opening, values["no-open"] !== true, "已在浏览器里打开。");
  return 0;
}

/** `animaquill server export|import <folder>`. */
async function serverCommand(argv: readonly string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        "data-dir": { type: "string" },
        database: { type: "string" },
        "master-key": { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
      strict: true,
    });
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  const [what, dir] = positionals;
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  if (what === "worker" && positionals.length === 1 && values["master-key"] === undefined)
    return workerApart(values["data-dir"], values.database);
  if ((what !== "export" && what !== "import") || dir === undefined || positionals.length !== 2) {
    console.error(HELP);
    return 2;
  }
  if (what === "export" && values["master-key"] !== undefined) {
    console.error("--master-key 只用于 server import。");
    return 2;
  }
  const { database, warning } = databaseFrom(values.database);
  if (warning) console.error(warning);
  if (process.platform !== "win32" && process.getuid?.() === 0 && database === undefined) {
    console.error(
      "随包的数据库不能用 root 运行：请换普通用户，或者用 --database 接自己的 PostgreSQL。",
    );
    return 1;
  }
  const options = {
    dataDir: dataDirFrom(values["data-dir"]),
    dir,
    version,
    database,
    masterKey: values["master-key"],
    say: (line: string) => console.log(line),
  };
  try {
    return what === "export" ? await serverExport(options) : await serverImport(options);
  } catch (error) {
    if (error instanceof DataRefused) {
      console.error(`没${what === "export" ? "导出" : "导入"}：${error.message}`);
      return 1;
    }
    const known = [
      DataDirRefused,
      LockHeld,
      LeftOverRunning,
      PostgresFailed,
      NewerDatabase,
      BrokenFile,
    ];
    if (known.some((kind) => error instanceof kind)) sayRefused(error, undefined, false);
    else console.error(`没做完：${(error as Error)?.message ?? String(error)}`);
    return 1;
  }
}

/** `animaquill server worker`: the worker of a backend started with `--worker-apart`. */
async function workerApart(
  dataDir: string | undefined,
  option: string | undefined,
): Promise<number> {
  const { database, warning } = databaseFrom(option);
  if (warning) console.error(warning);
  const editor = process.env["AQ_SITE_EDITOR"];
  if (database === undefined || !editor) {
    console.error(
      "server worker 要用后端的数据库和编辑器的网址：用环境变量 AQ_DATABASE_URL 和 AQ_SITE_EDITOR 给出（和 API 的一样）。",
    );
    return 2;
  }
  let worker;
  try {
    worker = await startWorkerApart({
      dataDir: dataDirFrom(dataDir),
      database,
      version,
      editor: editor.replace(/\/$/, ""),
      env: process.env,
      github: githubFromEnvironment(),
    });
  } catch (error) {
    if (error instanceof WorkerRefused) console.error(error.message);
    else if (error instanceof DataDirRefused) sayRefused(error, undefined, false);
    else console.error(`worker 没能启动：${(error as Error)?.message ?? String(error)}`);
    return 1;
  }
  const started = worker;
  runUntilStopped(jsonLogger("worker"), () => started.stop());
  return -1;
}

const dataDirFrom = (given: string | undefined): string =>
  resolve(given ?? (process.env["AQ_DATA_DIR"] || defaultDataDir()));

async function main(argv: readonly string[]): Promise<number> {
  const [first, ...rest] = argv;
  if (first !== undefined && COMMANDS.has(first)) return runCommand(first, rest);
  if (first === "open") return openRunning(rest);
  if (first === "server") return serverCommand(rest);
  let options;
  try {
    ({ values: options } = parseArgs({
      args: [...argv],
      options: {
        port: { type: "string" },
        "no-open": { type: "boolean" },
        offline: { type: "boolean" },
        "data-dir": { type: "string" },
        database: { type: "string" },
        listen: { type: "string" },
        "public-origin": { type: "string" },
        "allow-http": { type: "boolean" },
        allow: { type: "string", multiple: true },
        "worker-apart": { type: "boolean" },
        "log-stdout": { type: "boolean" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
      strict: true,
    }));
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${HELP}`);
    return 2;
  }
  if (options.help) {
    console.log(HELP);
    return 0;
  }
  if (options.version) {
    console.log(version);
    return 0;
  }
  let port: number;
  try {
    port = portFrom(options.port);
  } catch (error) {
    console.error((error as Error).message);
    return 2;
  }
  const open = !options["no-open"];
  const forTeam =
    options["public-origin"] !== undefined ||
    options["allow-http"] === true ||
    options.allow !== undefined;
  if (options.listen === undefined && forTeam) {
    console.error("--allow、--public-origin、--allow-http 只和 --listen 一起用。");
    return 2;
  }
  const databaseGiven = options.database !== undefined || Boolean(process.env[DATABASE_VARIABLE]);
  if (options["worker-apart"] && (options.listen === undefined || !databaseGiven)) {
    console.error(
      "--worker-apart 只和 --listen 一起用，数据库要用 --database（或 AQ_DATABASE_URL）给出：后台任务的进程要连同一个数据库。",
    );
    return 2;
  }
  if (options.offline && options.listen !== undefined) {
    console.error("--listen 要用在线模式，不能和 --offline 一起用。");
    return 2;
  }
  if (options.offline) return startOffline(port, open);
  const { database, warning } = databaseFrom(options.database);
  if (warning) console.error(warning);
  const why = await noBackendHere(database);
  if (why) {
    console.log(why);
    if (options.listen !== undefined) {
      console.error("--listen 要用在线模式，没有启动。");
      return 1;
    }
    return startOffline(port, open);
  }
  const dataDir = dataDirFrom(options["data-dir"]);
  let listen: ListenOptions | undefined;
  if (options.listen !== undefined) {
    const checked = await listenProblems(
      {
        address: options.listen,
        publicOrigin: options["public-origin"],
        allowHttp: options["allow-http"] === true,
        allow: options.allow ?? [],
      },
      { env: process.env, port, dataDir },
    );
    if ("problems" in checked) {
      sayListenRefused(checked.problems);
      return 1;
    }
    listen = checked.options;
  }
  if (process.env["AQ_TEST_AI"] === "1" && listen && !isLoopback(listen.address)) {
    console.error(
      "AQ_TEST_AI=1 只给这台电脑上的浏览器测试用（云端 AI 的令牌会留在数据目录里），不能和对外监听的 --listen 一起用，没有启动。",
    );
    return 2;
  }

  console.log(`AnimaQuill ${version}`);
  let backend;
  try {
    backend = await startBackend({
      dataDir,
      listen,
      port,
      version,
      site: built("site"),
      scenePage: readFileSync(built("scene.html"), "utf8"),
      database,
      say: (line) => console.log(line),
      github: githubFromEnvironment(),
      workerApart: options["worker-apart"] === true,
      logToStdout: options["log-stdout"] === true,
    });
  } catch (error) {
    if (error instanceof ListenRefused) sayListenRefused(error.missing);
    else sayRefused(error, undefined);
    return 1;
  }
  if (backend.kind === "running") {
    if (!backend.opening) {
      console.error(WRONG_ANSWER);
      return 1;
    }
    console.log(`AnimaQuill 已经在运行：${backend.editor}/`);
    await openOrSay(backend.opening, open, "已在浏览器里打开。");
    return 0;
  }

  console.log(`已启动：${backend.server.sites.editor}/`);
  if (listen) {
    console.log(
      `在 ${listen.address} 上监听，名单里的人用 GitHub 登录（${listen.allow.length} 个人，部署的人是 ${listen.allow[0]}）。按 Ctrl+C 停止。`,
    );
    if (listen.http)
      console.log(
        "注意：用的是 http，网络上的其他人能看到登录用的 cookie 和项目内容。只在可信的网络里这样用。",
      );
    if (listen.sameSite)
      console.log(
        `注意：${listen.sameSite.origins.join("、")} 和编辑器在同一个域名 ${listen.sameSite.site} 下。场景里的项目代码能给编辑器写 cookie，浏览器也把它发往编辑器的请求当成同一个站点的。建议给合成器和场景换一个和编辑器不同的域名。`,
      );
    if (backend.callback)
      console.log(
        `GitHub App 的回调地址（Callback URL）要有这一个，否则用 GitHub 登录回不来：${backend.callback}`,
      );
  } else console.log("请用 Chrome 或 Edge 打开。只有这台电脑能访问。按 Ctrl+C 停止。");
  await openOrSay(await backend.addressToOpen(), open);

  // The data folder taken by another start: this one stopped writing, and ends.
  void backend.lost.then((words) => {
    console.error(words);
    process.exit(1);
  });

  let signals = 0;
  const stop = () => {
    signals += 1;
    if (signals > 1) {
      console.log("立刻停止。");
      void backend.stopNow().finally(() => process.exit(1));
      return;
    }
    console.log("正在停止…");
    void backend.stop().then(
      () => {
        console.log("已停止。");
        process.exit(0);
      },
      () => process.exit(1),
    );
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // Windows says this as its console window is closed, and ends the process a few seconds later.
  process.on("SIGHUP", stop);
  return -1;
}

main(process.argv.slice(2)).then(
  (code) => {
    if (code >= 0) process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
