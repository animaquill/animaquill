import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { diskWriter } from "@animaquill/core/disk-folder";
import { DEFAULT_TEXTS } from "@animaquill/tools";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import {
  CallerState,
  createToolset,
  mcpInstructions,
  mcpToolsOf,
  type ToolHost,
} from "@animaquill/tools";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { check, describe as describeProject, guide } from "./commands.ts";
import { findProject } from "./find.ts";
import { listedTools } from "./server.ts";
import { findTarget } from "./target.ts";
import { FakePage, cleanUp, sampleFolder, storeOf, tempFolder } from "./test-support.ts";

afterEach(cleanUp);

const CLI = fileURLToPath(new URL("../cli.ts", import.meta.url));

const read = (folder: string, path: string) => readFileSync(join(folder, path), "utf8");

describe("finding the project", () => {
  it("is the folder the server starts in, or the nearest one above with animaquill.json", async () => {
    const root = sampleFolder();
    expect(await findProject(undefined, root, "")).toEqual({ kind: "folder", root });
    const inside = join(root, "scenes", "title");
    expect(await findProject(undefined, inside, "")).toEqual({ kind: "folder", root });
  });

  it("is the folder that --project names, or the folder of the animaquill.json it names", async () => {
    const root = sampleFolder();
    const elsewhere = tempFolder();
    expect(await findProject(root, elsewhere)).toEqual({ kind: "folder", root });
    expect(await findProject(join(root, "animaquill.json"), elsewhere)).toEqual({
      kind: "folder",
      root,
    });
  });

  it("is found from the folder the AI tool works in, where the server starts elsewhere", async () => {
    const root = sampleFolder();
    const inside = join(root, "scenes");
    expect(await findProject(undefined, tempFolder(), inside)).toEqual({ kind: "folder", root });
  });

  it("says what to do where there is none", async () => {
    const empty = tempFolder();
    const none = await findProject(undefined, empty, "");
    expect(none.kind).toBe("none");
    expect(none.kind === "none" && none.reason).toMatch(/^error no-project: .*--project/s);
    const given = await findProject(empty, tempFolder());
    expect(given.kind === "none" && given.reason).toMatch(/has no animaquill\.json/);
  });

  it("is a folder of a project, or else the project in front", async () => {
    const root = sampleFolder();
    const found = await findTarget(undefined, "s1", root, "");
    expect(found.kind === "target" && found.target).toMatchObject({ kind: "folder", root });
    if (found.kind === "target" && found.target.kind === "folder") {
      const probe = JSON.parse(read(root, found.target.probe.path));
      expect(probe.nonce).toBe(found.target.probe.nonce);
      await found.cleanup();
      expect(existsSync(join(root, found.target.probe.path))).toBe(false);
    }
    // An address is no folder.
    expect((await findTarget("https://editor.test/p/abc", "s1")).kind).toBe("none");
    expect(await findTarget(undefined, "s1", tempFolder(), "")).toMatchObject({
      target: { kind: "front" },
    });
  });

  it("writes no probe through a link", async () => {
    const root = sampleFolder();
    const outside = tempFolder();
    symlinkSync(outside, join(root, ".animaquill"));
    const found = await findTarget(undefined, "s1", root, "");
    expect(found.kind).toBe("none");
    expect(readdirSync(outside)).toEqual([]);
  });
});

describe("the tools through MCP", () => {
  const browserTools = () => {
    const host: ToolHost = {
      store: () => undefined,
      origin: () => "ai:t",
      problems: () => {
        throw new Error("not asked");
      },
    };
    return createToolset(host, new CallerState());
  };

  it("are the tools of the browser, in the same order and to the byte", () => {
    const listed = mcpToolsOf(listedTools());
    const browser = browserTools();
    expect(listed.map(({ _meta, ...tool }) => tool)).toEqual(
      browser.map(({ name, title, description, inputSchema, annotations }) => ({
        name,
        title,
        description,
        inputSchema,
        annotations,
      })),
    );
    expect(listed.length).toBe(18);
  });

  it("load aq_project_status at once, and mark what changes something as not destructive", async () => {
    const listed = mcpToolsOf(browserTools());
    expect(listed.filter(({ _meta }) => _meta).map(({ name }) => name)).toEqual([
      "aq_project_status",
    ]);
    const writes = listed.filter(({ annotations }) => !annotations.readOnlyHint);
    // An export leaves the project alone and makes a new file, which clients ask people about too.
    expect(writes.map(({ name }) => name)).toEqual([
      "aq_edit",
      "aq_file_edit",
      "aq_file_write",
      "aq_export",
    ]);
    for (const { annotations } of writes) {
      expect(annotations).toMatchObject({ destructiveHint: false, idempotentHint: false });
    }
    for (const { annotations } of listed) expect(annotations.openWorldHint).toBe(false);
    await expect(JSON.stringify(listed, null, 2)).toMatchFileSnapshot(
      "__snapshots__/mcp-tools.json",
    );
  });

  it("come with instructions whose first paragraph says it all, in 512 characters", () => {
    const instructions = mcpInstructions();
    const first = instructions.split("\n\n")[0] ?? "";
    expect(first.length).toBeLessThanOrEqual(512);
    expect(first).toMatch(/aq_project_status/);
    expect(first).toMatch(/aq_edit/);
    expect(instructions.length).toBeLessThanOrEqual(4000);
    expect(instructions).toMatch(/AnimaQuill editor/);
  });
});

describe("writing a folder", () => {
  it("never leaves it, nor follows a link", async () => {
    const root = tempFolder();
    const outside = tempFolder();
    const writer = await diskWriter(root);
    for (const path of ["../x.js", "/tmp/x.js", "a/../../x.js", "C:/x.js", "a\\..\\x.js", "a:b"]) {
      await expect(writer.write(path, "x"), path).rejects.toThrow(/no path inside/);
    }
    mkdirSync(join(root, "code"));
    symlinkSync(outside, join(root, "code", "linked"));
    await expect(writer.write("code/linked/x.js", "x")).rejects.toThrow(/no folder/);
    symlinkSync(join(outside, "target.js"), join(root, "code", "file.js"));
    await expect(writer.write("code/file.js", "x")).rejects.toThrow(/a link/);
    await expect(writer.remove("code/file.js")).rejects.toThrow(/a link/);
    expect(readdirSync(outside)).toEqual([]);
  });
});

describe("the command line", () => {
  const capture = () => {
    const out: string[] = [];
    const err: string[] = [];
    return {
      out,
      err,
      output: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) },
    };
  };

  it("checks a project: 0 without errors, 1 with them, 2 without a project", async () => {
    const root = sampleFolder();
    const fine = capture();
    expect(await check({ kind: "folder", root }, true, fine.output)).toBe(0);
    expect(JSON.parse(fine.out.join("\n"))).toMatchObject({ errors: 0 });
    writeFileSync(join(root, "timelines/highlight/timeline.json"), "{ 坏了");
    const broken = capture();
    expect(await check({ kind: "folder", root }, false, broken.output)).toBe(1);
    expect(broken.out.join("\n")).toMatch(
      /^E invalid-json timelines\/highlight\/timeline\.json: is no valid JSON: /m,
    );
    const none = capture();
    expect(
      await check({ kind: "none", reason: "error no-project: none" }, false, none.output),
    ).toBe(2);
  });

  it("says where in a file something is wrong, and describes no timeline it could not read", async () => {
    const root = sampleFolder();
    const path = "timelines/main/timeline.json";
    const timeline = JSON.parse(read(root, path));
    timeline.tracks[0].clips[1].start = 12;
    timeline.tracks[0].clips[1].properties = { opacity: { keyframes: [] } };
    writeFileSync(join(root, path), JSON.stringify(timeline));
    const text = capture();
    expect(await check({ kind: "folder", root }, false, text.output)).toBe(1);
    expect(text.out.join("\n")).toContain(`E invalid-document ${path} at tracks.0.clips.1.start: `);
    const json = capture();
    expect(await check({ kind: "folder", root }, true, json.output)).toBe(1);
    expect(JSON.parse(json.out.join("\n")).problems).toContainEqual({
      severity: "error",
      code: "invalid-document",
      file: path,
      path: "tracks.0.clips.1.start",
      message: expect.stringMatching(/\S/),
    });
    // Nothing a person or a script reads there is in Chinese.
    expect([...text.out, ...json.out].join("\n").replaceAll(/"[^"]*"/g, "")).not.toMatch(
      /\p{sc=Han}/u,
    );
    const said = capture();
    expect(await describeProject({ kind: "folder", root }, said.output)).toBe(1);
    expect(said.err[0]).toMatch(/could not be read/);
    expect(said.err[1]).toContain(`${path} at tracks.0.clips.1.start: `);
    expect(said.out.join("\n")).not.toMatch(/^(?:timeline )?main /m);
    expect(said.out.join("\n")).toContain("highlight");
    // A manifest that cannot be used is said the same way.
    const manifest = JSON.parse(read(root, "animaquill.json"));
    writeFileSync(join(root, "animaquill.json"), JSON.stringify({ ...manifest, fps: 30 }));
    const none = capture();
    expect(await check({ kind: "folder", root }, false, none.output)).toBe(2);
    expect(none.err.join("\n")).toMatch(/E invalid-document animaquill\.json at fps: /);
  });

  it("answers a command that is not there in one line", () => {
    const bin = fileURLToPath(new URL("../bin.ts", import.meta.url));
    const run = (...args: string[]) => {
      const { status, stderr } = spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
      return { status, said: stderr.trim() };
    };
    expect(run("chekc")).toEqual({
      status: 2,
      said: "没有 chekc 这个命令，运行 animaquill --help 看有哪些",
    });
    expect(run("serve").said).toBe("没有 serve 这个命令，运行 animaquill --help 看有哪些");
    expect(run("check", "--jsn").said).toBe(
      "animaquill check 没有 --jsn 这个选项，运行 animaquill --help 看用法",
    );
    // It is a command of its own now, which every AI tool that runs goes by.
    expect(run("mcp", "--allow-origin", "https://a.test")).toEqual({
      status: 2,
      said: "animaquill mcp 没有 --allow-origin 这个选项，运行 animaquill --help 看用法",
    });
  });

  it("still starts with --offline, which scripts of before 1.0 have", () => {
    const bin = fileURLToPath(new URL("../bin.ts", import.meta.url));
    const run = (...args: string[]) =>
      spawnSync(process.execPath, [bin, ...args], { encoding: "utf8" });
    const started = run("--offline", "--no-open", "--version");
    expect({ status: started.status, stderr: started.stderr }).toEqual({ status: 0, stderr: "" });
    expect(run("--help").stdout).not.toContain("--offline");
  });

  it("describes a project, and reads the manual without one", async () => {
    const root = sampleFolder();
    const said = capture();
    expect(await describeProject({ kind: "folder", root }, said.output)).toBe(0);
    expect(said.out.join("\n")).toContain("原子是什么");
    const manual = capture();
    expect(await guide("ops/clip.move", undefined, manual.output)).toBe(0);
    expect(manual.out.join("\n")).toMatch(/^# clip\.move/m);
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
    args: [CLI, "mcp", ...args],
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

/** A range of ports of its own for each test, which nothing else here uses. */
let nextPorts = 47_600 + (process.pid % 40) * 10;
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

describe("animaquill mcp", { timeout: 120_000 }, () => {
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
      const url = `https://app.animaquill.com/?${new URLSearchParams({ open: id ?? "", name: name ?? "" })}`;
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
    const call = async (client: Client, name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, textOf(result)).toBeFalsy();
      return textOf(result);
    };
    // The page says what it has open a moment after it connects, later on a busy computer.
    await waitFor(async () => {
      const result = await first.callTool({ name: "aq_project_status", arguments: {} });
      const said = textOf(result);
      return said.startsWith("project: ");
    }, 50_000);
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
    page.close();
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
    expect(said).toContain("at https://app.animaquill.com/ (Chrome or Edge)");
    expect(said).toContain("帮助 › 连接电脑上的 AI 工具 › 连接");
    expect(said).toContain(`There is no animaquill.json in ${empty}, nor in any folder above`);
    expect(said).toMatch(/starts the AI tool in it, or gives the MCP server --project/);
    expect(readFileSync(opened, "utf8")).toBe("https://app.animaquill.com/\n");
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
    const env = { ANIMAQUILL_HOME: tempFolder(), ANIMAQUILL_RELAY_PORTS: "47590:2" };
    const client = await connect(tempFolder(), env, ["--project", tempFolder()]);
    const result = await client.callTool({ name: "aq_project_status", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/no-project.*--project/s);
    await client.close();
  });
});

/** Waits for something to be true, or gives what it was. */
async function waitFor<T>(attempt: () => Promise<T | false>, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const got = await attempt();
    if (got !== false) return got;
    if (Date.now() > until) throw new Error("waited in vain");
    await new Promise((done) => setTimeout(done, 100));
  }
}

describe("the skill", () => {
  const SKILL = fileURLToPath(new URL("../../../../skills/animaquill/", import.meta.url));
  const pages = () => [
    "SKILL.md",
    ...readdirSync(join(SKILL, "references")).map((name) => `references/${name}`),
  ];

  it("has what Agent Skills ask for: a name of its folder and a description", () => {
    const text = read(SKILL, "SKILL.md");
    const head = /^---\nname: (.+)\ndescription: (.+)\n/.exec(text);
    expect(head?.[1]).toBe("animaquill");
    expect((head?.[2] ?? "").length).toBeLessThanOrEqual(1024);
    for (const [, link] of text.matchAll(/\]\((references\/[^)]+)\)/g)) {
      expect(existsSync(join(SKILL, link as string)), link).toBe(true);
    }
  });

  it("says what makes a video look good, as the prompt of the editor does", () => {
    const skill = read(SKILL, "SKILL.md").replaceAll("`", "");
    const said = String(DEFAULT_TEXTS["system.craft"]).split("\n- ").slice(1);
    // The last one is of AGENTS.md, which the skill says in its own words.
    expect(said.length).toBeGreaterThan(3);
    for (const line of said.slice(0, -1)) expect(skill).toContain(line);
    expect(skill).toContain('under "This project", for the next conversation');
  });

  it("gives batches that aq_edit takes, and names only tools there are", () => {
    const tools = listedTools();
    const edit = tools.find(({ name }) => name === "aq_edit");
    const names = new Set(tools.map(({ name }) => name));
    let batches = 0;
    for (const page of pages()) {
      const text = read(SKILL, page);
      for (const [name] of text.matchAll(/\baq_[a-z_]+/g))
        expect(names, `${page}: ${name}`).toContain(name);
      for (const [, block] of text.matchAll(/```json\n([\s\S]*?)```/g)) {
        const operations = JSON.parse(block as string);
        expect(edit?.validate({ operations }), `${page}: ${block}`).toBeUndefined();
        batches += 1;
      }
    }
    expect(batches).toBeGreaterThanOrEqual(2);
    // The check is no formality.
    expect(edit?.validate({ operations: [{ op: "clip.add", timeline: "main" }] })).toBeDefined();
  });
});

describe("the marketplace of Claude Code plugins", () => {
  // The format, as https://code.claude.com/docs/en/plugins/marketplace-reference and
  // https://code.claude.com/docs/en/plugins/manifest-reference have it (read 2026-11-15).
  const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
  const marketplace = JSON.parse(read(ROOT, ".claude-plugin/marketplace.json")) as {
    name: string;
    owner: { name: string };
    plugins: {
      name: string;
      source: string;
      skills: string[];
      mcpServers: Record<string, { command: string; args: string[] }>;
    }[];
  };
  const ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

  it("has a name, an owner and one plugin, as names of plugin ids can be", () => {
    expect(marketplace.name).toMatch(ID);
    expect(marketplace.name).not.toMatch(/\.\./);
    expect(marketplace.owner.name.length).toBeGreaterThan(0);
    expect(marketplace.plugins.map(({ name }) => name)).toEqual(["animaquill"]);
    for (const { name } of marketplace.plugins) {
      expect(name).toMatch(ID);
      expect(name).not.toMatch(/^(claude|anthropic)/i);
    }
  });

  it("is the plugin itself, at the root of the repository, with the skill and the server", () => {
    const [plugin] = marketplace.plugins;
    expect(plugin?.source).toBe("./");
    // Without a plugin.json of its own, the entry is the manifest, servers included.
    expect(existsSync(join(ROOT, ".claude-plugin/plugin.json"))).toBe(false);
    for (const path of plugin?.skills ?? []) {
      expect(path.startsWith("./") && !path.includes("..")).toBe(true);
      expect(existsSync(join(ROOT, path, "SKILL.md")), path).toBe(true);
    }
    expect(plugin?.mcpServers).toEqual({
      animaquill: { command: "npx", args: ["-y", "animaquill@latest", "mcp"] },
    });
  });

  it("is what the README says to install", () => {
    const readme = read(ROOT, "packages/local/README.md");
    expect(readme).toContain("claude plugin marketplace add animaquill/animaquill");
    const [plugin] = marketplace.plugins;
    expect(readme).toContain(`claude plugin install ${plugin?.name}@${marketplace.name}`);
    const { command, args } = plugin?.mcpServers.animaquill ?? { command: "", args: [] };
    expect(readme).toContain(
      `claude mcp add --scope user animaquill -- ${command} ${args.join(" ")}`,
    );
    expect(readme).toContain(`codex mcp add animaquill -- ${command} ${args.join(" ")}`);
  });
});

describe("the types of the scene runtime", () => {
  const OSS = fileURLToPath(new URL("../../../../", import.meta.url));

  it("have those of aq/kit as it is built in", () => {
    // Run `pnpm --filter @animaquill/scene-kit guide` when it changed.
    expect(read(OSS, "packages/local/types/kit.d.ts")).toBe(
      read(OSS, "packages/scene-kit/src/kit/kit.d.ts"),
    );
  });

  /** The names of `aq` that a table of the scene runtime lists, from the line of each. */
  const namesIn = (table: string) =>
    [...table.matchAll(/^\| `aq\.([a-z]+)/gm)].map(([, name]) => name as string);
  it.each([
    ["scene-runtime.md", /^## 声音$/m],
    ["scene-runtime.en.md", /^## Sound$/m],
  ])("go along with the npm package, and declare what aq has by docs/%s", (document, heading) => {
    const [scenes = "", sounds = ""] = read(OSS, `docs/${document}`).split(heading);
    const manifest = JSON.parse(read(OSS, "packages/local/package.json")) as { files: string[] };
    expect(manifest.files).toContain("types");
    const scene = read(OSS, "packages/local/types/scene.d.ts");
    const sound = read(OSS, "packages/local/types/sound.d.ts");
    const declared = (types: string) =>
      new Set([...types.matchAll(/^\s+(?:readonly )?([a-z]+)[(:]/gm)].map(([, name]) => name));
    expect(namesIn(scenes).length).toBeGreaterThanOrEqual(6);
    for (const name of namesIn(scenes)) expect(declared(scene), name).toContain(name);
    expect(namesIn(sounds)).toEqual(["runtime", "sound"]);
    for (const name of namesIn(sounds)) expect(declared(sound), name).toContain(name);
  });
});
