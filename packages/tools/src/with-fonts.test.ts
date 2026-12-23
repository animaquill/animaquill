import type { FontTrouble } from "@animaquill/core";
import type { CatalogFont } from "@animaquill/fonts";
import { describe, expect, it } from "vitest";
import type { ApproveRequest, Approval } from "./approve.ts";
import { openSample, testHost, toolsOn, type TestHost } from "./test-support.ts";

/** What tools do where a change starts to use a font that comes with the editor. */

const PATH = "scenes/title/fonts.css";
const FONT = "font-smiley-sans";
const write = { path: PATH, text: 'h1 { font-family: "得意黑" }' };
const add = {
  operations: [
    { op: "project.rename", name: "新名字" },
    {
      op: "scene.add",
      id: "poster",
      manifest: { name: "海报", entry: "index.html", runtime: 1 },
      files: { "index.html": '<h1 style="font-family: 得意黑">好</h1>' },
    },
  ],
};

function open(bring: "had" | FontTrouble = "had") {
  const store = openSample();
  const host = testHost(store);
  const brought: string[] = [];
  const all: TestHost = {
    ...host,
    bringFonts: async (fonts: readonly CatalogFont[]) => {
      brought.push(...fonts.map(({ id }) => id));
      return bring === "had" ? [] : fonts.map((font) => ({ font, reason: bring }));
    },
  };
  return { store, host: all, brought };
}

describe("fonts of the editor", () => {
  it("come into the project with the change, and the result says so", async () => {
    const { store, host, brought } = open();
    const { call } = toolsOn(host);
    await call("aq_project_status");
    const result = await call("aq_edit", add);
    expect(result.text).toContain("done: 2 operations as one step");
    expect(result.text).toContain("created: poster (operations[1])");
    expect(result.text).toContain("added fonts: 得意黑");
    expect(brought).toEqual(["smiley-sans@1"]);
    expect(store.getState().assets).toHaveProperty(FONT);
    const file = await call("aq_file_write", write);
    expect(file.text).not.toContain("added fonts");
    expect(brought).toHaveLength(1);
  });

  it("come with a file too, and go with one undo", async () => {
    const { store, host } = open();
    const { call } = toolsOn(host);
    const result = await call("aq_file_write", write);
    expect(result.text).toContain("added fonts: 得意黑");
    expect(result.data?.changes).toContainEqual(
      expect.objectContaining({ kind: "asset", id: FONT, change: "added" }),
    );
    store.undoOrigin(host.origin());
    expect(store.getState().files[PATH]).toBeUndefined();
    expect(store.getState().assets).not.toHaveProperty(FONT);
  });

  it("stop the whole change where they cannot be had, and are not asked for in a dry run", async () => {
    const { store, host, brought } = open("download");
    const { call } = toolsOn(host);
    await call("aq_project_status");
    const before = store.revision;
    const dry = await call("aq_edit", { ...add, dry_run: true });
    expect(dry.text).toContain("added fonts: 得意黑");
    expect(brought).toEqual([]);
    const refused = await call("aq_edit", add);
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^error font-unavailable: .*得意黑.* Nothing was written\.$/);
    expect(store.revision).toBe(before);
  });

  it("say what is in the way where the folder does not take them", async () => {
    for (const [reason, said] of [
      ["access", "allowed access to the folder"],
      ["occupied", "assets/fonts/smiley-sans@1.woff2 in the project folder, and another file"],
      ["write", "could not be written"],
    ] as const) {
      const { call } = toolsOn(open(reason).host);
      await call("aq_project_status");
      const { text } = await call("aq_edit", add);
      expect(text).toContain(said);
      expect(text).not.toContain("network");
    }
  });

  it("are written exactly as people saw them, and come only once people allowed it", async () => {
    const { store, host, brought } = open();
    const asked: { request: ApproveRequest; answer: (answer: Approval) => void }[] = [];
    host.approve = (request) => new Promise((answer) => asked.push({ request, answer }));
    const { call } = toolsOn(host);
    await call("aq_project_status");
    for (const [tool, args] of [
      ["aq_edit", add],
      ["aq_file_write", { ...write, text: "h1 { font-family: 霞鹜文楷 }" }],
    ] as const) {
      const before = brought.length;
      const running = call(tool, args);
      await expect.poll(() => asked.length).toBeGreaterThan(0);
      const { request, answer } = asked.pop()!;
      expect(brought).toHaveLength(before);
      answer("once");
      const result = await running;
      expect(result.data?.approved).toBe("once");
      expect(store.getState()).toEqual(request.after);
      expect(brought).toHaveLength(before + 1);
    }
  });

  it("are no reason to write once the task stopped", async () => {
    const { store, host } = open();
    let stopped = false;
    const { call } = toolsOn({
      ...host,
      bringFonts: async () => {
        stopped = true;
        return [];
      },
      stopped: () => stopped,
    });
    const before = store.revision;
    const result = await call("aq_file_write", write);
    expect(result.text).toContain("error stopped");
    expect(store.revision).toBe(before);
  });
});
