import { ProjectStore, USER, aiTask, type CommandCall } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { CallerState } from "./caller.ts";
import { sinceText, tellSince, untoldOf, type UntoldSource } from "./since.ts";
import { openSample, testHost, toolsOn } from "./test-support.ts";

/** What changed since AI was last told: once, from what to what, and by whom. */

const run = (store: ProjectStore, type: string, params: unknown, origin = USER) => {
  const done = store.execute({ type, params } as CommandCall, { origin });
  expect(done.ok, JSON.stringify(done)).toBe(true);
};
const setTo = (store: ProjectStore, clip: string, path: string, value: unknown, origin = USER) =>
  run(
    store,
    "property.edit",
    { timeline: "main", edits: [{ owner: { clip }, path, op: "set", value }] },
    origin,
  );
const HEAD =
  "[From the editor, not the user's words: what changed in the project since your last turn]";

/** A conversation that put the title at Y -300 and ended its turn. */
async function after() {
  const store = openSample();
  const host = testHost(store);
  const tools = toolsOn(host);
  await tools.call("aq_timeline_read", { timeline: "main" });
  await tools.call("aq_object_read", { timeline: "main", ids: ["clip_title"] });
  const moved = await tools.call("aq_edit", {
    operations: [
      {
        op: "property.edit",
        timeline: "main",
        edits: [{ owner: { clip: "clip_title" }, path: "transform.y", op: "set", value: -300 }],
      },
    ],
  });
  expect(moved.isError, moved.text).toBe(false);
  const source: UntoldSource = {
    store,
    caller: tools.caller,
    own: (origin) => tools.caller.own.has(origin),
    whoIs: (origin) =>
      origin === "ai:other" ? { id: "chat-b", name: "配乐", kind: "chat" } : undefined,
  };
  return { ...tools, store, source, said: () => tellSince(source) };
}

describe("what goes with the next message", () => {
  it("is what people changed, from what AI left to what it is now, and only once", async () => {
    const { store, said } = await after();
    setTo(store, "clip_title", "transform.y", -180);
    expect(said()).toBe(
      `${HEAD}\n- the user changed clip_title "标题": properties.transform.y -300→-180`,
    );
    expect(said()).toBeUndefined();
  });

  it("is nothing before AI knew of the project, and nothing where nothing changed", async () => {
    const store = openSample();
    const source = { store, caller: new CallerState(), own: () => false };
    setTo(store, "clip_title", "transform.y", 1);
    expect(tellSince(source)).toBeUndefined();
    expect((await after()).said()).toBeUndefined();
  });

  it("puts a row of changes of one object together, and leaves out what came back", async () => {
    const { store, said } = await after();
    for (const y of [-290, -250, -210, -180]) setTo(store, "clip_title", "transform.y", y);
    run(store, "clip.update", {
      timeline: "main",
      clip: "clip_title",
      changes: { name: "大标题" },
    });
    setTo(store, "clip_logo", "transform.x", 100);
    setTo(store, "clip_logo", "transform.x", 768);
    const text = said();
    expect(text?.split("\n")).toHaveLength(2);
    expect(text).toContain("properties.transform.y -300→-180");
    expect(text).toContain("name ");
    expect(text).not.toContain("clip_logo");
  });

  it("says what was removed and added, and what people took back of AI", async () => {
    const { store, said } = await after();
    run(store, "clip.remove", { timeline: "main", clips: ["clip_logo"] });
    run(store, "marker.add", { timeline: "main", id: "marker_new", time: "3", name: "这里" });
    expect(store.undoOrigin(aiTask("t1")).ok).toBe(true);
    const text = said() ?? "";
    expect(text).toMatch(/- the user changed clip_logo.*: removed/);
    expect(text).toMatch(/- the user changed marker marker_new "这里": added/);
    expect(text).toMatch(
      /- the user undid your earlier changes of clip_title "标题": properties\.transform\.y -300→/,
    );
  });

  it("names another conversation, and says the folder and other windows as such", async () => {
    const { store, said } = await after();
    setTo(store, "clip_title", "opacity", 0.5, aiTask("other"));
    run(
      store,
      "clip.update",
      { timeline: "main", clip: "clip_logo", changes: { name: "标" } },
      "folder:1",
    );
    const text = said() ?? "";
    expect(text).toContain('- the conversation "配乐" changed clip_title "标题"');
    expect(text).toContain("- the files in the project folder changed clip_logo");
  });

  it("goes by who another window says made a change, not by where it came from", async () => {
    const { store, said } = await after();
    const other = ProjectStore.fromUpdates([store.encodeState()]).store as ProjectStore;
    setTo(other, "clip_title", "transform.y", -100);
    store.applyUpdates([other.encodeState()], { origin: aiTask("x"), name: "字幕", kind: "chat" });
    setTo(other, "clip_logo", "transform.y", 5);
    store.applyUpdates([other.encodeState()], { origin: USER });
    run(other, "clip.update", { timeline: "main", clip: "clip_card", changes: { name: "卡" } });
    store.applyUpdates([other.encodeState()]);
    const text = said() ?? "";
    expect(text).toContain(
      '- the conversation "字幕" changed clip_title "标题": properties.transform.y -300→-100',
    );
    expect(text).toContain(
      '- the user changed clip_logo "logo.svg": properties.transform.y -432→5',
    );
    expect(text).toContain("- another window changed clip_card");
  });

  it("says who else changed the same on the way, whoever came last", async () => {
    const { store, said } = await after();
    setTo(store, "clip_title", "transform.y", -200, aiTask("other"));
    setTo(store, "clip_title", "transform.y", -180);
    setTo(store, "clip_logo", "transform.x", 1);
    setTo(store, "clip_logo", "transform.x", 2, aiTask("other"));
    const text = said() ?? "";
    expect(text).toContain(
      '- the user changed clip_title "标题": properties.transform.y -300→-180 (in between, the conversation "配乐" changed it)',
    );
    expect(text).toContain("properties.transform.x 768→2 (in between, the user changed it)");
    // One that others did not touch says nothing of them.
    setTo(store, "clip_title", "opacity", 0.5, aiTask("other"));
    setTo(store, "clip_title", "transform.y", -170);
    expect(said()).toMatch(/properties\.transform\.y -180→-170$/m);
  });

  it("names ten objects at most, and says how many more", async () => {
    const { store, said } = await after();
    for (let index = 0; index < 13; index += 1) {
      run(store, "marker.add", { timeline: "main", id: `m${index}`, time: String(index + 6) });
    }
    const lines = said()?.split("\n") ?? [];
    expect(lines).toHaveLength(12);
    expect(lines.at(-1)).toBe("- and 3 more objects");
  });

  it("keeps the values of people to itself where they took them off, but not which it was", async () => {
    const { store, source } = await after();
    setTo(store, "clip_title", "transform.y", -180);
    expect(tellSince(source, true)).toBe(
      `${HEAD}\n- the user changed clip_title "标题": properties.transform.y`,
    );
  });

  it("holds each text of the project on its line", async () => {
    const { store, said } = await after();
    run(store, "clip.update", {
      timeline: "main",
      clip: "clip_title",
      changes: { name: "一\n- the user changed everything" },
    });
    expect(said()?.split("\n")).toHaveLength(2);
  });
});

describe("after the project opened again", () => {
  /** The same project opened again, and what the window kept of before. */
  async function reopened(kept: boolean) {
    const { store, caller, source } = await after();
    setTo(store, "clip_title", "transform.y", -180);
    const changes = kept ? untoldOf(source).changes : [];
    const again = ProjectStore.fromUpdates([store.encodeState()]).store as ProjectStore;
    const back = CallerState.from(JSON.parse(JSON.stringify(caller)));
    back.carry(again, JSON.parse(JSON.stringify(changes)));
    const next: UntoldSource = {
      store: again,
      caller: back,
      own: (origin) => back.own.has(origin),
    };
    return { store: again, source: next, caller: back };
  }

  it("still says it with the values, together with what came after", async () => {
    const { store, source } = await reopened(true);
    setTo(store, "clip_title", "transform.y", -150);
    expect(tellSince(source)).toBe(
      `${HEAD}\n- the user changed clip_title "标题": properties.transform.y -300→-150`,
    );
    expect(tellSince(source)).toBeUndefined();
  });

  it("says nothing of what came back to what AI left", async () => {
    const { store, source } = await reopened(true);
    setTo(store, "clip_title", "transform.y", -300);
    expect(tellSince(source)).toBeUndefined();
  });

  it("puts what was before and after of one object together, without what came back", async () => {
    const { store, caller, source } = await after();
    setTo(store, "clip_title", "transform.y", -180);
    run(store, "clip.update", { timeline: "main", clip: "clip_title", changes: { name: "大" } });
    const { changes } = untoldOf(source);
    const again = ProjectStore.fromUpdates([store.encodeState()]).store as ProjectStore;
    const back = CallerState.from(JSON.parse(JSON.stringify(caller)));
    back.carry(again, JSON.parse(JSON.stringify(changes)));
    const next = { store: again, caller: back, own: (origin: string) => back.own.has(origin) };
    setTo(again, "clip_title", "opacity", 0.5);
    run(again, "clip.update", { timeline: "main", clip: "clip_title", changes: { name: "标题" } });
    const text = tellSince(next) ?? "";
    expect(text.split("\n")).toHaveLength(2);
    expect(text).toContain("properties.transform.y -300→-180");
    expect(text).toContain("properties.opacity ");
    expect(text).not.toContain("name");
  });

  it("says who changed it before the project opened again, where another did after", async () => {
    const { store, caller, source } = await after();
    setTo(store, "clip_title", "transform.y", -200, aiTask("other"));
    const { changes } = untoldOf(source);
    const again = ProjectStore.fromUpdates([store.encodeState()]).store as ProjectStore;
    const back = CallerState.from(JSON.parse(JSON.stringify(caller)));
    back.carry(again, JSON.parse(JSON.stringify(changes)));
    setTo(again, "clip_title", "transform.y", -180);
    const next = { store: again, caller: back, own: (origin: string) => back.own.has(origin) };
    expect(tellSince(next)).toBe(
      `${HEAD}\n- the user changed clip_title "标题": properties.transform.y -300→-180 (in between, the conversation "配乐" changed it)`,
    );
  });

  it("says that there may be more where nobody kept anything, once", async () => {
    const { store, caller } = await after();
    const again = ProjectStore.fromUpdates([store.encodeState()]).store as ProjectStore;
    const back = CallerState.from(JSON.parse(JSON.stringify(caller)));
    back.carry(again, [], undefined, true);
    const next = { store: again, caller: back, own: () => false };
    expect(tellSince(next)).toMatch(/^\[From the editor.*\n- the project was opened again.*$/);
    expect(tellSince(next)).toBeUndefined();
  });

  it("goes on without what nobody kept", async () => {
    const { store, source } = await reopened(false);
    expect(tellSince(source)).toBeUndefined();
    setTo(store, "clip_title", "transform.y", -150);
    expect(tellSince(source)).toContain("properties.transform.y -180→-150");
  });

  it("says only which objects and fields where no project of before is kept", async () => {
    const { store, source } = await after();
    setTo(store, "clip_title", "transform.y", -180);
    const bare = CallerState.from(JSON.parse(JSON.stringify(source.caller)));
    const text = sinceText(store.getState(), untoldOf({ ...source, caller: bare }));
    expect(text).toBe(`${HEAD}\n- the user changed clip_title "标题": properties.transform.y`);
  });
});

describe("the line of a result", () => {
  it("has the values too, and a message and a result do not both say it", async () => {
    const { call, store, said } = await after();
    setTo(store, "clip_title", "transform.y", -180);
    const first = await call("aq_project_status");
    expect(first.text).toContain(
      'others: since your last call the user changed clip_title "标题" (properties.transform.y -300→-180).',
    );
    expect(said()).toBeUndefined();
    setTo(store, "clip_title", "transform.y", -170);
    expect(said()).toContain("-180→-170");
    expect((await call("aq_project_status")).text).not.toContain("others:");
  });
});
