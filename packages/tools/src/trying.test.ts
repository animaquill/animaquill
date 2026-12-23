import { entryOf, type ProjectStore } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { testHost, toolsOn } from "./test-support.ts";
import type { TriedValue } from "./trying.ts";

/** Values people try in the editor and did not save: AI hears of them and leaves them alone. */

function prepared() {
  const host = testHost();
  const store = host.store() as ProjectStore;
  const [clip, other] = Object.keys(entryOf(store.getState().timelines, "main")?.clips ?? {});
  if (clip === undefined || other === undefined) throw new Error("the sample has no two clips");
  const tried: TriedValue = { timeline: "main", clip, path: "opacity", value: 0.5 };
  const write = (owner: string, path = "opacity", value = 0.9) => ({
    operations: [
      {
        op: "property.edit",
        timeline: "main",
        edits: [{ owner: { clip: owner }, path, op: "set", value }],
      },
    ],
  });
  return { ...toolsOn(host), host, store, clip, other, tried, write };
}

describe("what the user tries", () => {
  it("shows where AI reads what it is about", async () => {
    const { host, call, clip, other, tried } = prepared();
    const said = /the user is trying these values in the editor, not saved, .*opacity=0\.5/;
    const reads = () =>
      Promise.all([
        call("aq_project_status"),
        call("aq_timeline_read", { timeline: "main" }),
        call("aq_object_read", { ids: [clip] }),
      ]);
    for (const { text } of await reads()) expect(text).not.toMatch(said);
    host.tried = [tried];
    for (const { text } of await reads()) expect(text).toMatch(said);
    expect((await call("aq_object_read", { ids: [other] })).text).not.toMatch(said);
  });

  it("is not written, which AI is told, and everything else is", async () => {
    const { host, store, call, caller, clip, other, tried, write } = prepared();
    await call("aq_object_read", { ids: [clip, other] });
    host.tried = [tried];
    const revision = store.revisionId;
    const refused = await call("aq_edit", write(clip));
    expect(refused.text).toMatch(/^error busy: the user is trying this value .*opacity=0\.5/);
    // Doing the same again would undo what the user is about to save.
    expect(refused.text).toMatch(/saved or dropped them, read them again before deciding/);
    expect(refused.text).not.toMatch(/same call/);
    expect(refused.isError).toBe(true);
    expect(store.revisionId).toBe(revision);
    caller.beginAnswer();
    expect((await call("aq_edit", write(clip, "transform.rotation", 3))).isError).toBe(false);
    expect((await call("aq_edit", write(other))).isError).toBe(false);
    host.tried = [];
    expect((await call("aq_edit", write(clip))).isError).toBe(false);
  });

  it("counts also when people started to try it while AI asked them", async () => {
    const { host, store, call, clip, tried, write } = prepared();
    await call("aq_object_read", { ids: [clip] });
    const revision = store.revisionId;
    host.approve = async () => {
      host.tried = [tried];
      return "once";
    };
    expect((await call("aq_edit", write(clip))).text).toMatch(/^error busy/);
    expect(store.revisionId).toBe(revision);
  });
});
