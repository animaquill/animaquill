import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { diskWriter } from "@animaquill/core/disk-folder";
import { DEFAULT_TEXTS } from "@animaquill/tools";
import {
  CallerState,
  createToolset,
  mcpInstructions,
  mcpToolsOf,
  type ToolHost,
} from "@animaquill/tools";
import { afterEach, describe, expect, it } from "vitest";
import { check, describe as describeProject, guide } from "./commands.ts";
import { findProject } from "./find.ts";
import { listedTools } from "./server.ts";
import { findTarget } from "./target.ts";
import { cleanUp, sampleFolder, tempFolder } from "./test-support.ts";

afterEach(cleanUp);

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
