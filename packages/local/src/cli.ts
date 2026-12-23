import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { LOCAL_PORT, localSites } from "@animaquill/web/sites";
import { openBrowser } from "./open-browser.ts";
import { proxyFrom } from "./ai-relay/proxy.ts";
import { PortInUse, startLocalServer } from "./server.ts";
import { misused } from "./arguments.ts";
import { OFFICIAL_EDITOR } from "./mcp/origins.ts";
import { fontsFolder } from "./fonts-folder.ts";
import { oldProjects } from "./old-projects.ts";

/**
 * `npx animaquill`: the editor on this computer, in Chrome or Edge: project folders, editing,
 * preview, export, scenes, and the browser agent with people's own keys. There is nothing to sign
 * in to, and nothing is kept here: projects are in folders or in the browser. And the commands for
 * AI tools and scripts: `mcp`, `check`, `describe`, `guide` (run-command.ts), whose code is large
 * and only loaded for them.
 */

// Next to this file once built, and the same place from the sources.
const built = (path: string) => fileURLToPath(new URL(`../dist/${path}`, import.meta.url));
const { version } = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const HELP = `用法：animaquill [选项]
      animaquill <命令> [--project <项目文件夹>]

在这台电脑上启动 AnimaQuill 编辑器，用 Chrome 或 Edge 打开显示的地址。只有这台电脑能访问。
项目存在你选的文件夹里。

命令（项目默认是当前文件夹，或者往上最近的有 animaquill.json 的文件夹）：
  mcp              给电脑上的 AI 工具（Claude Code、Codex 等）用的 MCP 服务器（stdio）。
                   修改和看画面在浏览器里打开的编辑器里执行；编辑器没开时，看项目和查手册
                   直接读文件夹，要修改时自动打开编辑器。
                   --editor <网址> 自动打开哪个网站的编辑器，默认 ${OFFICIAL_EDITOR}
                   （npx animaquill 正开着就用它的）；也可以用环境变量 ANIMAQUILL_EDITOR
  mcp allow-origin <网址>
                   让自己部署的网站上的编辑器也能连接（官网和 npx animaquill 的不用加），
                   已经开着的 AI 工具不用重启
  check [--json]   检查项目，有错误时退出码是 1
  describe         项目概要和时间轴
  guide [<主题>]   手册，比如 guide ops/clip.move；--query <词> 按关键词找

选项：
  --port <端口>    使用的端口，默认 ${LOCAL_PORT}。浏览器里的项目和设置跟着端口走，
                   换了端口就看不到原来端口下的项目，平时不要改。
  --no-open        不自动打开浏览器
  -v, --version    显示版本
  -h, --help       显示这段说明

有些 AI 服务不允许网页直接连接（比如智谱、MiniMax、NVIDIA），编辑器里的 AI 助手经这个程序
连它们：只转发，不保存 key 和内容。上网要经代理的话，设好环境变量 HTTPS_PROXY 再启动，比如
HTTPS_PROXY=http://127.0.0.1:7890；不走代理的域名写进 NO_PROXY。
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

/** `npx animaquill`: serves the editor on this computer until it is stopped. */
async function startEditor(port: number, open: boolean): Promise<number> {
  let proxy;
  try {
    proxy = proxyFrom(process.env);
  } catch (error) {
    // The editor works without: only the services it cannot reach straight go this way.
    console.error((error as Error).message);
  }
  let server;
  try {
    server = await startLocalServer({
      site: built("site"),
      fonts: fontsFolder(built("fonts")),
      scenePage: readFileSync(built("scene.html"), "utf8"),
      port,
      relay: { proxy, env: process.env },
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
  console.log(`AnimaQuill ${version} 已启动：${address}`);
  console.log("请用 Chrome 或 Edge 打开。只有这台电脑能访问。按 Ctrl+C 停止。");
  // The browser keeps what is in it by the address, and the port is part of that.
  if (port !== LOCAL_PORT) {
    console.log(
      `这次用的是端口 ${port}：在平时的端口 ${LOCAL_PORT} 下存在浏览器里的项目和设置，这里看不到；存在文件夹里的项目照常打开。`,
    );
  }
  const old = oldProjects();
  if (old) {
    console.log(
      `这台电脑上还有 0.3 版存的项目（${old}），这一版不读它们。要拿出来：先停掉这个，运行 npx animaquill@0.3.161，` +
        `打开项目，用“保存到文件夹…”存好，再用这一版打开那个文件夹。都拿出来以后，删掉 ${old} 就不再提示。`,
    );
  }
  if (open) void openBrowser(address);
  const stop = () => {
    void server.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  // Windows says this as its console window is closed.
  process.once("SIGHUP", stop);
  return -1;
}

async function main(argv: readonly string[]): Promise<number> {
  const [first, ...rest] = argv;
  if (first !== undefined && COMMANDS.has(first)) {
    const { runCommand } = await import("./run-command.ts");
    return runCommand(first, rest, { version, help: HELP });
  }
  if (first !== undefined && !first.startsWith("-")) {
    console.error(`没有 ${first} 这个命令，运行 animaquill --help 看有哪些`);
    return 2;
  }
  let options;
  try {
    ({ values: options } = parseArgs({
      args: [...argv],
      options: {
        port: { type: "string" },
        "no-open": { type: "boolean" },
        // Scripts and shortcuts of before 1.0 have it. It changes nothing.
        offline: { type: "boolean" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
      strict: true,
    }));
  } catch (error) {
    console.error(misused(error as NodeJS.ErrnoException, "animaquill"));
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
  return startEditor(port, !options["no-open"]);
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
