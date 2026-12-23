import { describe, expect, it } from "vitest";
import { ProjectStore, USER } from "@animaquill/core";
import { HOWTO_PAGES, TYPE_PAGES } from "./guide/pages.ts";
import { DEFAULT_TEXTS } from "./texts/index.ts";
import { openSample, testHost, toolsOn } from "./test-support.ts";

/**
 * Notes (批注) are in the format and in files that people write, and the editor does not show them
 * yet: AI is not told of them, or it would put questions where nobody sees them.
 */

/** A note of the project: not the notes of a project in AGENTS.md, and not the note of a marker. */
const NOTES =
  /note\.(add|answer|update|remove)|\["note"\]|"join","note"|markers, notes|howto\/notes|notes\.json|批注/;

describe("notes, for AI", () => {
  it("are nowhere in the tools or the manual", async () => {
    const { tools, call } = toolsOn(testHost(openSample()));
    const list = [...tools.values()].map(({ name, description, inputSchema }) =>
      JSON.stringify({ name, description, inputSchema }),
    );
    expect(list.join("\n")).not.toMatch(NOTES);
    expect(JSON.stringify(DEFAULT_TEXTS)).not.toMatch(NOTES);
    for (const { topic, text } of [...HOWTO_PAGES, ...TYPE_PAGES]) {
      expect(`${topic}\n${text}`).not.toMatch(NOTES);
    }
    const { text } = await call("aq_guide", {});
    expect(text).not.toMatch(NOTES);
    const topics = [...text.matchAll(/^(\S+\/\S+) /gm)].map(([, topic]) => topic as string);
    expect(topics.length).toBeGreaterThan(60);
    for (const topic of topics) {
      for (let part = 1, more = true; more; part += 1) {
        const page = await call("aq_guide", { topic: `${topic}:${part}` });
        expect(page.text, topic).not.toMatch(NOTES);
        more = page.text.includes("\nmore: ");
      }
    }
    expect((await call("aq_guide", { query: "批注" })).text).toContain("nothing found");
  });

  it("has operations that are as if they were not there", async () => {
    const store = openSample();
    const { call } = toolsOn(testHost(store));
    const before = store.getState();
    for (const operation of [
      { op: "note.add", timeline: "main", time: "1", text: "?" },
      { op: "note.answer", note: "note_1" },
      { op: "note.update", note: "note_1", changes: { status: "done" } },
      { op: "note.remove", note: "note_1" },
    ]) {
      const { isError, text } = await call("aq_edit", { operations: [operation] });
      expect(isError).toBe(true);
      expect(text).toContain("error unknown-operation");
      expect(text).toContain(`there is no operation "${operation.op}"`);
    }
    expect(store.getState()).toBe(before);
  });

  it("does not come up in a search", async () => {
    const { call } = toolsOn(testHost(openSample()));
    expect((await call("aq_search", {})).text).not.toContain("note_1");
    expect((await call("aq_search", { kinds: ["note"] })).isError).toBe(true);
  });

  it("stays in the project and its files as people wrote it, whatever AI does", async () => {
    const store = openSample();
    const written = store.exportFiles().files.get("notes.json");
    expect(written).toContain("note_1");
    const { call } = toolsOn(testHost(store));
    await call("aq_object_read", { ids: ["clip_card"] });
    const done = await call("aq_edit", {
      operations: [
        { op: "clip.update", timeline: "main", clip: "clip_card", changes: { name: "卡片" } },
      ],
    });
    expect(done.isError).toBe(false);
    expect(store.exportFiles().files.get("notes.json")).toBe(written);
    expect(ProjectStore.open(store.exportFiles().files).store?.getState().notes).toEqual(
      store.getState().notes,
    );
    // People still change them the way they did.
    const changes = { status: "done" };
    const params = { note: "note_1", changes };
    expect(store.execute({ type: "note.update", params }, { origin: USER }).ok).toBe(true);
  });
});
