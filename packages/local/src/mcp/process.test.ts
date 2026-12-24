/**
 * The commands of `animaquill` as they run, each in a process of its own: what AI tools start, and
 * the relay between them and the page. What needs no process is in mcp.test.ts.
 *
 * The processes run the command line built once into a folder of its own, as people get it: from the
 * sources, Node takes seconds to start each of them. The tests run at the same time, since most of
 * them wait: a call waits for an editor for 20 seconds.
 */
import { execFile } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { mcpInstructions, mcpToolsOf } from "@animaquill/tools";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { build } from "vite";
import { WebSocket } from "ws";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { OFFICIAL_EDITOR } from "./origins.ts";
import { listedTools } from "./server.ts";
import { FakePage, cleanUp, sampleFolder, storeOf, tempFolder } from "./test-support.ts";

// As many as leave the first ones, which wait longest, a computer that is not busy starting others.
vi.setConfig({ maxConcurrency: 6 });

const PACKAGE = fileURLToPath(new URL("../../", import.meta.url));

let built = "";
let cli = "";

beforeAll(async () => {
  built = mkdtempSync(join(tmpdir(), "animaquill-cli-"));
  // It reads its version from next to `dist`.
  copyFileSync(join(PACKAGE, "package.json"), join(built, "package.json"));
  await build({
    configFile: false,
    root: PACKAGE,
    logLevel: "error",
    build: {
      ssr: true,
      outDir: join(built, "dist"),
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rolldownOptions: {
        input: { cli: "src/bin.ts" },
        output: { entryFileNames: "[name].js", chunkFileNames: "[name]-[hash].js" },
      },
    },
    ssr: { noExternal: true },
  });
  cli = join(built, "dist", "cli.js");
}, 120_000);

afterAll(() => {
  cleanUp();
  rmSync(built, { recursive: true, force: true });
});

const read = (folder: string, path: string) => readFileSync(join(folder, path), "utf8");

/** Runs the command line to its end. */
const runCli = (...args: string[]) =>
  new Promise<{ status: number; stdout: string; stderr: string }>((resolve) => {
    execFile(process.execPath, [cli, ...args], { encoding: "utf8" }, (error, stdout, stderr) => {
      resolve({ status: typeof error?.code === "number" ? error.code : 0, stdout, stderr });
    });
  });

/** The server as AI tools start it: `animaquill mcp` in a process of its own, on stdio. */
async function connect(
  cwd: string,
  env: Record<string, string>,
  args: readonly string[] = [],
  legacy = false,
  name = "test-client",
) {
  const client = new Client(
    { name, version: "1.0.0" },
    { versionNegotiation: { mode: legacy ? "legacy" : { pin: "2026-07-28" } } },
  );
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "mcp", ...args],
    cwd,
    // Nothing opens in a browser here.
    env: {
      ...(process.env as Record<string, string>),
      ANIMAQUILL_TEST: "1",
      ANIMAQUILL_OPEN: "true",
      ...env,
    },
    stderr: "pipe",
  });
  await client.connect(transport);
  return client;
}

const textOf = (result: unknown) =>
  ((result as { content: { text: string }[] }).content.at(-1)?.text ?? "") as string;

/**
 * A range of ports of its own for each test, which nothing else here uses. Below 32768: from there
 * on Linux gives ports to whatever connects somewhere, and one of those may be taken for a moment.
 */
let nextPorts = 21_600 + (process.pid % 40) * 10;
const portsOfTest = () => {
  nextPorts += 10;
  return { first: nextPorts, count: 3 };
};

const ORIGIN = "https://editor.test";

/** A home whose `mcp.json` lets the editor of the tests in, as `mcp allow-origin` keeps it. */
function allowing(home: string): string {
  writeFileSync(join(home, "mcp.json"), JSON.stringify({ allowOrigins: [ORIGIN] }));
  return home;
}

/** Waits for something to be true, or gives what it was. */
async function waitFor<T>(attempt: () => Promise<T | false>, ms = 60_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const got = await attempt();
    if (got !== false) return got;
    if (Date.now() > until) throw new Error("waited in vain");
    await new Promise((done) => setTimeout(done, 100));
  }
}

describe.concurrent("animaquill mcp", { timeout: 120_000 }, () => {
  it("serves the tools of the browser to clients of 2026 and of 2025, and reads the folder without an editor", async () => {
    const root = sampleFolder();
    const ports = portsOfTest();
    const env = {
      ANIMAQUILL_HOME: tempFolder(),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
    };
    for (const legacy of [false, true]) {
      const client = await connect(join(root, "scenes"), env, [], legacy);
      expect(client.getNegotiatedProtocolVersion()).toBe(legacy ? "2025-11-25" : "2026-07-28");
      const { tools } = await client.listTools();
      expect(tools.map(({ name }) => name)).toEqual(
        mcpToolsOf(listedTools()).map(({ name }) => name),
      );
      expect(client.getInstructions()).toBe(mcpInstructions());
      const said = async (name: string, args: Record<string, unknown> = {}) => {
        const result = await client.callTool({ name, arguments: args });
        return { isError: result.isError === true, text: textOf(result) };
      };
      // The first line of what the files say: that no editor is open, and where it opens.
      const { id, name } = JSON.parse(read(root, "animaquill.json")) as Record<string, string>;
      const url = `${OFFICIAL_EDITOR}/?${new URLSearchParams({ open: id ?? "", name: name ?? "" })}`;
      for (const [tool, args, holds] of [
        ["aq_project_status", {}, /main .*tracks=/],
        ["aq_timeline_read", { timeline: "main" }, /clip_/],
        ["aq_object_read", { ids: ["track_video"], timeline: "main" }, /track_video/],
        ["aq_search", { query: "title" }, /title/],
        ["aq_file_read", { path: "scenes/title/index.html" }, /<!doctype html>/i],
        ["aq_check_run", {}, /errors/],
      ] as const) {
        const { isError, text } = await said(tool, args);
        expect(isError, `${tool}: ${text}`).toBe(false);
        const [first = "", ...rest] = text.split("\n");
        expect(first).toMatch(/^from the files on the disk: the AnimaQuill editor does not have/);
        expect(first).toContain(root);
        expect(first).toContain(url);
        expect(rest.join("\n"), tool).toMatch(holds);
        expect(text).not.toMatch(/^rev /m);
      }
      const manual = await said("aq_guide", { topic: "ops/clip.move" });
      expect(manual.isError).toBe(false);
      expect(manual.text).toMatch(/^topic ops\/clip\.move\n# clip\.move/);
      await client.close();
    }
  });

  it("runs the calls of two AI tools in the page that has the project, through one relay", async () => {
    const root = sampleFolder();
    const ports = portsOfTest();
    const home = tempFolder();
    const env = { ANIMAQUILL_HOME: home, ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}` };
    allowing(home);
    const first = await connect(root, env, [], false, "claude-code");
    const second = await connect(tempFolder(), env, ["--project", root], false, "codex");
    // The first one listens; the page finds it there.
    await first.listTools();
    const store = await storeOf(root);
    const manifest = store.getState().manifest;
    // On each port of the range, as pages look on each: on a busy computer the second one can give up
    // on the first and listen on a port of its own.
    const pages = new Map<number, FakePage>();
    const lookOnPorts = async () => {
      for (let port = ports.first; port < ports.first + ports.count; port += 1) {
        if (pages.has(port)) continue;
        const next = new FakePage({
          port,
          origin: ORIGIN,
          store,
          folder: root,
          project: { key: "folder-1", id: manifest.id, name: manifest.name },
        });
        await next.connect().then(
          () => pages.set(port, next),
          () => {},
        );
      }
    };
    const call = async (client: Client, name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, textOf(result)).toBeFalsy();
      return textOf(result);
    };
    // The page says what it has open a moment after it connects, later on a busy computer.
    for (const client of [first, second]) {
      await waitFor(async () => {
        await lookOnPorts();
        const result = await client.callTool({ name: "aq_project_status", arguments: {} });
        return textOf(result).startsWith("project: ");
      }, 50_000);
    }
    const status = await call(first, "aq_project_status", {});
    expect(status).toMatch(new RegExp(`^project: "${manifest.name}" \\(the folder `));
    expect(await call(second, "aq_timeline_read", { timeline: "main" })).toMatch(/clip_/);
    await call(second, "aq_edit", {
      operations: [
        {
          op: "clip.add",
          timeline: "main",
          track: "track_video",
          id: "clip_headline",
          start: "31",
          duration: "4",
          source: { kind: "scene", scene: "title" },
        },
      ],
    });
    // In the page, as that session.
    const clip = store.getState().timelines.main?.clips.clip_headline;
    expect(clip?.source).toMatchObject({ kind: "scene", scene: "title" });
    // The AI tool has its own plan mode: a plan goes in its reply, and nothing here holds changes.
    expect(
      await call(first, "aq_propose", { kind: "plan", title: "片头", steps: [{ text: "淡入" }] }),
    ).toMatch(/no plan card/);
    // The relay goes: the other one takes over, and the page connects to it.
    await first.close();
    for (const page of pages.values()) page.close();
    // On whichever port of the range it got, as pages look on each.
    const again = await waitFor(async () => {
      for (let port = ports.first; port < ports.first + ports.count; port += 1) {
        const next = new FakePage({
          port,
          origin: ORIGIN,
          store,
          folder: root,
          project: { key: "folder-1", id: manifest.id, name: manifest.name },
        });
        const connected = await next.connect().then(
          () => true,
          () => false,
        );
        if (connected) return next;
      }
      return false;
    });
    expect(await call(second, "aq_timeline_read", { timeline: "main" })).toMatch(/clip_headline/);
    await second.close();
    again.close();
    store.destroy();
    // What told the page which folder it is goes with the sessions.
    expect(existsSync(join(root, ".animaquill/mcp"))).toBe(true);
    expect(readdirSync(join(root, ".animaquill/mcp"))).toEqual([]);
  });

  it("finds no project in a copy of the folder, which has the same id", async () => {
    const root = sampleFolder();
    const copy = sampleFolder();
    const ports = portsOfTest();
    const env = {
      ANIMAQUILL_HOME: allowing(tempFolder()),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
    };
    const client = await connect(copy, env);
    await client.listTools();
    const store = await storeOf(root);
    const manifest = store.getState().manifest;
    const page = new FakePage({
      port: ports.first,
      origin: ORIGIN,
      store,
      folder: root,
      project: { key: "folder-1", id: manifest.id, name: manifest.name },
    });
    await waitFor(() =>
      page.connect().then(
        () => true,
        () => false,
      ),
    );
    // The page of the other folder shows that AI tools wait for this one; nothing runs there.
    const result = await client.callTool({
      name: "aq_file_write",
      arguments: { path: "code/a.js", text: "export {};\n" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^error editor-opening: .*wait for the project/);
    expect(store.getState().files["code/a.js"]).toBeUndefined();
    // What only reads is of this folder, not of the page's.
    const status = await client.callTool({ name: "aq_project_status", arguments: {} });
    expect(textOf(status)).toContain(`what the folder ${copy} holds now`);
    await client.close();
    page.close();
    store.destroy();
  });

  it("keeps out pages of other origins", async () => {
    const root = sampleFolder();
    const ports = portsOfTest();
    const env = {
      ANIMAQUILL_HOME: allowing(tempFolder()),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
    };
    const client = await connect(root, env);
    await client.listTools();
    const store = await storeOf(root);
    const page = new FakePage({
      port: ports.first,
      origin: "https://elsewhere.test",
      store,
      project: { key: "p", id: "x", name: "x" },
    });
    await waitFor(() =>
      page.connect().then(
        () => "in",
        (error: Error) => (/403|Unexpected server response/.test(error.message) ? "out" : false),
      ),
    ).then((how) => expect(how).toBe("out"));
    await client.close();
    store.destroy();
  });

  it("opens the editor for a change, says where and what it waits for, and reads meanwhile", async () => {
    const root = sampleFolder();
    const ports = portsOfTest();
    const opened = join(tempFolder(), "opened");
    const opener = join(tempFolder(), "open.sh");
    writeFileSync(opener, `#!/bin/sh\necho "$1" >> '${opened}'\n`, { mode: 0o755 });
    const client = await connect(root, {
      ANIMAQUILL_HOME: tempFolder(),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
      ANIMAQUILL_OPEN: opener,
    });
    const progress: string[] = [];
    const started = Date.now();
    const result = await client.callTool(
      { name: "aq_file_write", arguments: { path: "code/a.js", text: "export {};\n" } },
      { onprogress: ({ message }) => progress.push(message ?? "") },
    );
    // Well under the shortest time AI tools give a call.
    expect(Date.now() - started).toBeLessThan(27_000);
    expect(result.isError).toBe(true);
    const url = readFileSync(opened, "utf8").trim();
    expect(url).toMatch(/^https:\/\/app\.animaquill\.com\/\?open=/);
    expect(textOf(result)).toMatch(/^error editor-opening: .*is being opened in the browser/);
    expect(textOf(result)).toContain(url);
    expect(progress.join("\n")).toMatch(/looking for .*\n.*opening the AnimaQuill editor on /);
    const before = Date.now();
    const status = await client.callTool({ name: "aq_project_status", arguments: {} });
    expect(status.isError).toBeFalsy();
    expect(Date.now() - before).toBeLessThan(5_000);
    // A file that changes is read again, and one that cannot be read is said with its place.
    const path = "timelines/highlight/timeline.json";
    const broken = JSON.parse(read(root, path));
    broken.tracks[0].clips[0].start = 3;
    writeFileSync(join(root, path), JSON.stringify(broken));
    const place = `${path} at tracks.0.clips.0.start: `;
    const again = textOf(await client.callTool({ name: "aq_project_status", arguments: {} }));
    expect(again).toContain(place);
    const checked = textOf(await client.callTool({ name: "aq_check_run", arguments: {} }));
    expect(checked).toContain(place);
    await client.close();
  });

  it("opens the editor for an AI tool that starts in no project, and says where it looked", async () => {
    const empty = tempFolder();
    const ports = portsOfTest();
    const opened = join(tempFolder(), "opened");
    const opener = join(tempFolder(), "open.sh");
    writeFileSync(opener, `#!/bin/sh\necho "$1" >> '${opened}'\n`, { mode: 0o755 });
    const client = await connect(empty, {
      ANIMAQUILL_HOME: tempFolder(),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
      ANIMAQUILL_OPEN: opener,
      CLAUDE_PROJECT_DIR: "",
    });
    const result = await client.callTool({ name: "aq_project_status", arguments: {} });
    expect(result.isError).toBe(true);
    const said = textOf(result);
    expect(said).toMatch(/^error editor-opening: .*is being opened in the browser/);
    expect(said).toContain(`at ${OFFICIAL_EDITOR}/ (Chrome or Edge)`);
    expect(said).toContain("帮助 › 连接电脑上的 AI 工具 › 连接");
    expect(said).toContain(`There is no animaquill.json in ${empty}, nor in any folder above`);
    expect(said).toMatch(/starts the AI tool in it, or gives the MCP server --project/);
    expect(readFileSync(opened, "utf8")).toBe(`${OFFICIAL_EDITOR}/\n`);
    await client.close();
  });

  it("gives the user the address, the folder and what to click where no browser opens", async () => {
    const root = sampleFolder();
    const ports = portsOfTest();
    const client = await connect(root, {
      ANIMAQUILL_HOME: tempFolder(),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
      ANIMAQUILL_OPEN: "/nonexistent/open",
    });
    const result = await client.callTool({
      name: "aq_file_write",
      arguments: { path: "code/a.js", text: "export {};\n" },
    });
    const said = textOf(result);
    expect(said).toMatch(/^error editor-opening: the browser could not be opened on this computer/);
    expect(said).not.toMatch(/being opened/);
    expect(said).toMatch(
      /Tell the user to have it open at https:\/\/app\.animaquill\.com\/\?open=/,
    );
    expect(said).toContain(`from the folder ${root} where it asks for one`);
    expect(said).toContain("one click there (打开并连接) opens and connects it");
    await client.close();
  });

  it("says where animaquill.json is broken, and goes on once it is put right", async () => {
    const root = sampleFolder();
    const ports = portsOfTest();
    const manifest = read(root, "animaquill.json");
    const path = join(root, "animaquill.json");
    writeFileSync(path, manifest.replace("{", "{,"));
    const client = await connect(root, {
      ANIMAQUILL_HOME: tempFolder(),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
    });
    const checkRun = async () => {
      const result = await client.callTool({ name: "aq_check_run", arguments: {} });
      return { isError: result.isError === true, text: textOf(result) };
    };
    const broken = await checkRun();
    expect(broken.isError).toBe(true);
    expect(broken.text).toMatch(
      /^error no-project: .*nothing has to be started again\.\nE invalid-json animaquill\.json: is no valid JSON: .*\(line 1 column 2\)/,
    );
    const { id: _id, ...rest } = JSON.parse(manifest);
    writeFileSync(path, JSON.stringify(rest));
    expect((await checkRun()).text).toContain(
      "E invalid-document animaquill.json at id: has to be",
    );
    writeFileSync(path, manifest);
    const right = await checkRun();
    expect(right.isError, right.text).toBe(false);
    expect(right.text).toMatch(/errors/);
    await client.close();
  });

  it("says which side is the older one where the versions do not fit", async () => {
    const root = sampleFolder();
    const ports = portsOfTest();
    const client = await connect(root, {
      ANIMAQUILL_HOME: allowing(tempFolder()),
      ANIMAQUILL_RELAY_PORTS: `${ports.first}:${ports.count}`,
    });
    await client.listTools();
    const change = async () =>
      textOf(
        await client.callTool({
          name: "aq_file_write",
          arguments: { path: "code/a.js", text: "export {};\n" },
        }),
      );
    for (const [protocol, version, holds] of [
      [99, "9.1.0", /9\.1\.0, bridge 99.*this MCP server is the older one.*animaquill@latest/],
      [1, "0.9.0", /0\.9\.0, bridge 1\).*the editor is the older one.*[Rr]eloading its page/],
    ] as const) {
      const address = `ws://127.0.0.1:${ports.first}/page?nonce=${"n".repeat(20)}&protocol=${protocol}&version=${version}`;
      await waitFor(
        () =>
          new Promise<boolean>((done) => {
            const ws = new WebSocket(address, { headers: { origin: ORIGIN } });
            ws.once("message", () => done(true));
            ws.once("error", () => done(false));
          }),
      );
      const said = await change();
      expect(said).toMatch(/^error version-mismatch: /);
      expect(said).toMatch(holds);
      expect(said).toMatch(/The project opens at https:.*\?open=/);
      const status = await client.callTool({ name: "aq_project_status", arguments: {} });
      expect(status.isError).toBeFalsy();
      expect(textOf(status).split("\n")[0]).toMatch(holds);
    }
    await client.close();
  });

  it("says what to do where --project names no project", async () => {
    const env = { ANIMAQUILL_HOME: tempFolder(), ANIMAQUILL_RELAY_PORTS: "21590:2" };
    const client = await connect(tempFolder(), env, ["--project", tempFolder()]);
    const result = await client.callTool({ name: "aq_project_status", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/no-project.*--project/s);
    await client.close();
  });
});

describe.concurrent("the command line", { timeout: 60_000 }, () => {
  it("answers a command that is not there in one line", async () => {
    const run = async (...args: string[]) => {
      const { status, stderr } = await runCli(...args);
      return { status, said: stderr.trim() };
    };
    expect(await run("chekc")).toEqual({
      status: 2,
      said: "没有 chekc 这个命令，运行 animaquill --help 看有哪些",
    });
    expect((await run("serve")).said).toBe("没有 serve 这个命令，运行 animaquill --help 看有哪些");
    expect((await run("check", "--jsn")).said).toBe(
      "animaquill check 没有 --jsn 这个选项，运行 animaquill --help 看用法",
    );
    // It is a command of its own now, which every AI tool that runs goes by.
    expect(await run("mcp", "--allow-origin", "https://a.test")).toEqual({
      status: 2,
      said: "animaquill mcp 没有 --allow-origin 这个选项，运行 animaquill --help 看用法",
    });
  });

  it("still starts with --offline, which scripts of before 1.0 have", async () => {
    const started = await runCli("--offline", "--no-open", "--version");
    expect({ status: started.status, stderr: started.stderr }).toEqual({ status: 0, stderr: "" });
    expect((await runCli("--help")).stdout).not.toContain("--offline");
  });
});
