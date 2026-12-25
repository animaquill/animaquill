import { orderedTracks, type CommandCall, type ProjectStore } from "@animaquill/core";
import type { WindowMemory } from "@animaquill/host";
import { describe, expect, it, vi } from "vitest";
import { TimelineEditor } from "../timeline/editor.ts";
import { fixLength } from "../timeline/length-support.ts";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { TextTyping, sourceWith, textOf, wordsOf, type TypingSources } from "./typing.ts";
import { runWithFonts } from "./with-fonts.ts";

async function setup({ run }: Partial<Pick<TypingSources, "run">> = {}) {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("打字");
  const store = session.store as ProjectStore;
  fixLength(store);
  const settings = { load: async () => undefined, save: async () => {}, listen: () => () => {} };
  const timeline = new TimelineEditor(session, memoryWindow(), settings, {
    commandFailed: vi.fn(),
  });
  await timeline.load();
  timeline.setViewport(1000, 400);
  const main = () => store.getState().timelines["main"]!;
  const video = orderedTracks(main()).find(({ kind }) => kind === "video")!.id;
  const execute = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
  };
  const add = (id: string, source: object, extra: object = {}) =>
    execute("clip.add", {
      track: video,
      id,
      start: "0",
      duration: "4",
      source: { kind: "text", ...source },
      ...extra,
    });
  let now = 0;
  let restore: (() => void) | undefined;
  const failed = vi.fn();
  const gone = vi.fn(({ use }: { use: () => void; drop: () => void }) => {
    restore = use;
    return () => {};
  });
  const aside = vi.fn((_mine: string, _answers: { use: () => void; drop: () => void }) => () => {});
  const memory: WindowMemory = memoryWindow();
  const make = () =>
    new TextTyping({
      session,
      timeline,
      comparing: () => false,
      run:
        run ??
        (async (into: ProjectStore, calls: readonly CommandCall[]) => into.executeBatch(calls)),
      show: vi.fn(),
      memory,
      messages: { failed, gone, aside },
      now: () => now,
    });
  const typing = make();
  const sourceOf = (id: string) => main().clips[id]?.source as Record<string, unknown> | undefined;
  /** As a field of the page says it after a key. */
  const type = (text: string, at = text.length) => typing.write(text, at, at);
  /** As others do, whose changes undo here leaves alone. */
  const elsewhere = (command: string, params: object) => {
    const other = store.execute({ type: command, params: { timeline: "main", ...params } }, {
      origin: "ai:1",
    } as never);
    if (!other.ok) throw new Error(JSON.stringify(other.error));
  };
  return {
    session,
    store,
    timeline,
    main,
    video,
    execute,
    elsewhere,
    add,
    typing,
    make,
    type,
    sourceOf,
    failed,
    gone,
    aside,
    restore: () => restore?.(),
    memory,
    pass: (ms: number) => {
      now += ms;
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("typing into a text", () => {
  it("shows what is typed and writes it once, at the end", async () => {
    const { add, typing, type, sourceOf, store } = await setup();
    add("t", { text: "你好" });
    const before = store.revisionId;
    expect(typing.start("t", { select: "end" })).toBe(true);
    expect(typing.getSnapshot()).toMatchObject({ text: "你好", anchor: 2, head: 2 });
    type("你好世");
    type("你好世界");
    expect(typing.getTyped().get("t")?.content).toEqual({ text: "你好世界" });
    expect(store.revisionId).toBe(before);
    expect(typing.finish()).toBe(true);
    // It shows as typed until it is written for good, and then the project has the same.
    expect(typing.getSnapshot()).toBeUndefined();
    expect(sourceOf("t")).toEqual({ kind: "text", text: "你好世界" });
    await settled();
    expect(typing.getTyped().size).toBe(0);
    store.undo();
    expect(sourceOf("t")).toEqual({ kind: "text", text: "你好" });
    store.undo();
    expect(sourceOf("t")).toBeUndefined();
  });

  it("leaves nothing to undo where nothing changed", async () => {
    const { add, typing, type, store } = await setup();
    add("t", { text: "你好" });
    const before = store.revisionId;
    typing.start("t", { select: "all" });
    expect(typing.getSnapshot()).toMatchObject({ anchor: 0, head: 2 });
    type("你");
    type("你好");
    typing.finish();
    expect(store.revisionId).toBe(before);
  });

  it("takes a text away that has nothing in it, as one step", async () => {
    const { add, typing, type, sourceOf, store } = await setup();
    add("t", { text: "你好" });
    typing.start("t", { select: "all" });
    type(" ");
    typing.finish();
    expect(sourceOf("t")).toBeUndefined();
    store.undo();
    expect(sourceOf("t")).toEqual({ kind: "text", text: "你好" });
  });

  it("moves the playhead onto the text, selects it, and ends as it leaves or plays", async () => {
    const { add, typing, type, timeline, sourceOf } = await setup();
    add("a", { text: "一" });
    add("b", { text: "二" }, { start: "5" });
    timeline.selectOnly("a");
    typing.start("b", { select: "end" });
    expect(timeline.shownFrame).toBe(150);
    expect([...timeline.getSnapshot().selection]).toEqual(["b"]);
    type("二二");
    timeline.seek(10);
    expect(typing.getSnapshot()).toBeUndefined();
    expect(sourceOf("b")?.["text"]).toBe("二二");
    typing.start("a", { select: "end" });
    type("一一");
    timeline.play(1);
    expect(typing.getSnapshot()).toBeUndefined();
    expect(sourceOf("a")?.["text"]).toBe("一一");
    timeline.pause();
  });

  it("does not start on a locked track, or on what is no text", async () => {
    const { add, typing, execute, video } = await setup();
    add("t", { text: "一" });
    add("c", { kind: "color", color: "#112233" }, { start: "5" });
    expect(typing.start("c", { select: "all" })).toBe(false);
    execute("track.update", { track: video, changes: { locked: true } });
    expect(typing.canStart("t")).toBe(false);
    expect(typing.start("t", { select: "all" })).toBe(false);
    expect(typing.getSnapshot()).toBeUndefined();
  });

  it("goes on in the second language, and takes that away where it is empty", async () => {
    const { add, typing, type, sourceOf } = await setup();
    add("t", { text: "你好", second: "Hello" });
    typing.start("t", { at: { second: true, at: 5 } });
    expect(typing.getSnapshot()).toMatchObject({ field: "second", head: 5 });
    type("Hello!");
    typing.finish();
    expect(sourceOf("t")).toEqual({ kind: "text", text: "你好", second: "Hello!" });
    typing.start("t", { at: { second: true, at: 0 } });
    type("");
    typing.finish();
    expect(sourceOf("t")).toEqual({ kind: "text", text: "你好" });
  });

  it("keeps the moments of words that are still there, and gives the others some", async () => {
    const { add, typing, type, sourceOf } = await setup();
    const words = ["今天", "去", "爬山"].map((text, index) => ({ text, time: String(index) }));
    add("t", { text: "今天去爬山", words });
    typing.start("t", { select: "end" });
    type("今天爬山吧");
    typing.finish();
    expect(sourceOf("t")?.["words"]).toEqual([words[0], words[2], { text: "吧", time: "3.333" }]);
  });

  it("spreads the first words typed into a new one over all of its time", async () => {
    const { add, typing, type, sourceOf } = await setup();
    const words = [
      { text: "字", time: "0" },
      { text: "幕", time: "2" },
    ];
    const spread = [..."字幕组来"].map((text, index) => ({ text, time: String(index) }));
    add("t", { text: "字幕", words });
    typing.start("t", { select: "all" }, { isNew: true });
    type("字幕组来");
    expect(typing.getTyped().get("t")?.content.words).toEqual(spread);
    typing.finish();
    expect(sourceOf("t")?.["words"]).toEqual(spread);
    // From then on it is one like any other.
    await settled();
    typing.start("t", { select: "end" });
    type("字幕组来了");
    typing.finish();
    expect(sourceOf("t")?.["words"]).toEqual([...spread, { text: "了", time: "3.5" }]);
  });

  it("keeps the moments of a text of the string table that stays as it was", async () => {
    const { add, main, store } = await setup();
    const words = ["今天", "去", "爬山"].map((text, index) => ({ text, time: String(index) }));
    add("t", { text: { string: "hello" }, words });
    const now = store.getState();
    const language = now.manifest.languages[0]?.id as string;
    const state = { ...now, locales: { [language]: { hello: { text: "今天去爬山" } } } };
    const clip = textOf(main().clips["t"])!;
    const before = wordsOf(state, clip);
    expect(sourceWith(state, clip, before, { ...before, emphasis: ["爬山"] })).toEqual({
      kind: "text",
      text: { string: "hello" },
      emphasis: ["爬山"],
      words,
    });
    // One that is put back has nothing to go by but what it said.
    const nothing = { text: "", second: "", emphasis: [] };
    expect(sourceWith(state, clip, nothing, before).words).toEqual(words);
  });

  it("holds the clip, so that AI waits", async () => {
    const { add, typing } = await setup();
    add("t", { text: "一" });
    expect(typing.heldObjects).toEqual([]);
    typing.start("t", { select: "all" });
    expect(typing.heldObjects).toEqual([{ kind: "clip", id: "t", timeline: "main" }]);
  });
});

describe("undo while typing", () => {
  it("goes back by what was typed in one go", async () => {
    const { add, typing, type, pass } = await setup();
    add("t", { text: "" });
    typing.start("t", { select: "end" });
    type("a");
    type("ab");
    pass(1500);
    type("abc");
    type("abcd");
    typing.undo();
    expect(typing.getSnapshot()).toMatchObject({ text: "ab", head: 2 });
    typing.undo();
    expect(typing.getSnapshot()?.text).toBe("");
    typing.undo();
    expect(typing.getSnapshot()?.text).toBe("");
    typing.redo();
    typing.redo();
    expect(typing.getSnapshot()?.text).toBe("abcd");
  });

  it("has a step for deleting, for a new line, and after the caret moved", async () => {
    const { add, typing, type } = await setup();
    add("t", { text: "abc" });
    typing.start("t", { select: "end" });
    type("abcd");
    type("abcd\n");
    type("abcd");
    typing.select("text", 0, 0);
    typing.write("xabcd", 1, 1);
    const seen: (string | undefined)[] = [];
    for (let step = 0; step < 4; step += 1) {
      typing.undo();
      seen.push(typing.getSnapshot()?.text);
    }
    expect(seen).toEqual(["abcd", "abcd\n", "abcd", "abc"]);
  });

  it("has one for all an input method put together, and none where it gave up", async () => {
    const { add, typing, pass } = await setup();
    add("t", { text: "一" });
    typing.start("t", { select: "end" });
    typing.composeStart();
    typing.write("一ni", 3, 3, { from: 1, to: 3 });
    expect(typing.getSnapshot()?.composing).toEqual({ from: 1, to: 3 });
    pass(5000);
    typing.write("一ni hao", 7, 7, { from: 1, to: 7 });
    typing.write("一你好", 3, 3);
    typing.composeEnd();
    expect(typing.getSnapshot()).toMatchObject({ text: "一你好", composing: undefined });
    typing.composeStart();
    typing.write("一你好ma", 5, 5, { from: 3, to: 5 });
    typing.write("一你好", 3, 3, { from: 3, to: 3 });
    typing.composeEnd();
    typing.undo();
    expect(typing.getSnapshot()?.text).toBe("一");
  });
});

describe("what others do meanwhile", () => {
  it("lets people bring back a text that went away with what they typed", async () => {
    const { add, typing, type, elsewhere, gone, restore, main, store } = await setup();
    add("t", { text: "一", emphasis: ["一"] }, { properties: { "text.size": 90 } });
    typing.start("t", { select: "end" });
    type("一二");
    elsewhere("clip.remove", { clips: ["t"] });
    expect(typing.getSnapshot()).toBeUndefined();
    expect(gone).toHaveBeenCalledOnce();
    // Something else is in its place now.
    add("other", { kind: "color", color: "#112233" });
    restore();
    await settled();
    const back = Object.values(main().clips).find(({ id }) => id !== "other");
    expect(back).toMatchObject({
      start: "0",
      duration: "4",
      source: { text: "一二", emphasis: ["一"] },
      properties: { "text.size": 90 },
    });
    expect(back?.track).not.toBe(main().clips["other"]?.track);
    store.undo();
    expect(Object.keys(main().clips)).toEqual(["other"]);
  });

  it("says nothing about one that went away before anything was typed", async () => {
    const { add, typing, elsewhere, gone } = await setup();
    add("t", { text: "一" });
    typing.start("t", { select: "end" });
    elsewhere("clip.remove", { clips: ["t"] });
    expect(typing.getSnapshot()).toBeUndefined();
    expect(gone).not.toHaveBeenCalled();
  });

  it("follows a text that changes before anything was typed", async () => {
    const { add, typing, type, elsewhere, sourceOf } = await setup();
    add("t", { text: "一二三" });
    typing.start("t", { select: "end" });
    elsewhere("clip.update", { clip: "t", changes: { source: { kind: "text", text: "四" } } });
    expect(typing.getSnapshot()).toMatchObject({ text: "四", head: 1 });
    type("四五");
    expect(typing.finish()).toBe(true);
    expect(sourceOf("t")?.["text"]).toBe("四五");
  });

  it("puts changes to other lines together with what was typed", async () => {
    const { add, typing, type, elsewhere, sourceOf } = await setup();
    add("t", { text: "一\n二\n三", second: "a" });
    typing.start("t", { select: "end" });
    type("一\n二\n三三");
    const source = { kind: "text", text: "一一\n二\n三", second: "b" };
    elsewhere("clip.update", { clip: "t", changes: { source } });
    expect(typing.getSnapshot()?.text).toBe("一\n二\n三三");
    expect(typing.finish()).toBe(true);
    expect(sourceOf("t")).toEqual({ kind: "text", text: "一一\n二\n三三", second: "b" });
  });

  it.each([
    ["mine", "我改的"],
    ["theirs", "AI 改的"],
  ] as const)("asks where both changed the same line, and keeps %s", async (keep, kept) => {
    const { add, typing, type, elsewhere, sourceOf } = await setup();
    add("t", { text: "原来的" });
    typing.start("t", { select: "all" });
    type("我改的");
    elsewhere("clip.update", { clip: "t", changes: { source: { kind: "text", text: "AI 改的" } } });
    expect(typing.finish()).toBe(false);
    expect(typing.getSnapshot()).toMatchObject({ text: "我改的", clash: "AI 改的" });
    expect(sourceOf("t")?.["text"]).toBe("AI 改的");
    expect(typing.finish(keep)).toBe(true);
    expect(sourceOf("t")?.["text"]).toBe(kept);
    expect(typing.getSnapshot()).toBeUndefined();
  });

  describe("when people go on with something else instead of choosing", () => {
    async function clashing() {
      const world = await setup();
      world.add("t", { text: "原来的" });
      world.add("other", { text: "别处" }, { start: "10" });
      world.typing.start("t", { select: "all" });
      world.type("我改的");
      world.elsewhere("clip.update", {
        clip: "t",
        changes: { source: { kind: "text", text: "AI 改的" } },
      });
      expect(world.typing.leave()).toBe(false);
      return world;
    }

    it("keeps the words of the project, lets them type there, and has theirs one click away", async () => {
      const { typing, type, aside, sourceOf } = await clashing();
      expect(aside).not.toHaveBeenCalled();
      // The next text takes every key right away.
      expect(typing.start("other", { select: "all" })).toBe(true);
      type("接着打");
      expect(typing.finish()).toBe(true);
      expect(sourceOf("other")?.["text"]).toBe("接着打");
      expect(sourceOf("t")?.["text"]).toBe("AI 改的");
      expect(aside).toHaveBeenCalledExactlyOnceWith("我改的", expect.anything());
      await settled();
      aside.mock.calls[0]?.[1].use();
      expect(sourceOf("t")?.["text"]).toBe("我改的");
      expect(typing.getSnapshot()).toBeUndefined();
    });

    it.each(["a playhead elsewhere", "another clip"])("does so for %s too", async (how) => {
      const { typing, timeline, aside } = await clashing();
      if (how === "another clip") timeline.selectOnly("other");
      else timeline.seek(300);
      expect(typing.getSnapshot()).toBeUndefined();
      expect(aside).toHaveBeenCalledOnce();
    });

    it("still has them after a reload, until they are used or not wanted", async () => {
      const { typing, make, aside, sourceOf } = await clashing();
      typing.leaveNow();
      typing.dispose();
      const after = make();
      after.restore();
      expect(aside).toHaveBeenCalledTimes(2);
      expect(aside.mock.calls[1]?.[0]).toBe("我改的");
      after.dispose();
      const again = make();
      again.restore();
      aside.mock.calls[2]?.[1].drop();
      again.dispose();
      make().restore();
      expect(aside).toHaveBeenCalledTimes(3);
      expect(sourceOf("t")?.["text"]).toBe("AI 改的");
    });

    it("puts the text back with them where it is gone by then", async () => {
      const { typing, aside, elsewhere, main } = await clashing();
      typing.leaveNow();
      elsewhere("clip.remove", { clips: ["t"] });
      aside.mock.calls[0]?.[1].use();
      await settled();
      const said = Object.values(main().clips).map(
        ({ source }) => (source as { text: string }).text,
      );
      expect(said.toSorted()).toEqual(["别处", "我改的"].toSorted());
    });
  });

  it("leaves alone what others gave the text apart from its words", async () => {
    const { add, typing, type, elsewhere, main } = await setup();
    add("t", { text: "一" });
    typing.start("t", { select: "end" });
    type("一二");
    const edit = { owner: { clip: "t" }, path: "text.size", op: "set", value: 120 };
    elsewhere("property.edit", { edits: [edit] });
    typing.finish();
    expect(main().clips["t"]).toMatchObject({
      source: { text: "一二" },
      properties: { "text.size": 120 },
    });
  });
});

describe("how what is chosen looks", () => {
  it("stands out and does not any more, as one step with what was typed", async () => {
    const { add, typing, type, sourceOf, store } = await setup();
    add("t", { text: "今天去爬山" });
    typing.start("t", { select: "end" });
    type("今天去爬山吧");
    typing.select("text", 3, 5);
    expect(typing.standsOut).toBe(false);
    typing.toggleStandsOut();
    expect(typing.standsOut).toBe(true);
    expect(typing.getTyped().get("t")?.content.emphasis).toEqual(["爬山"]);
    typing.finish();
    expect(sourceOf("t")).toEqual({ kind: "text", text: "今天去爬山吧", emphasis: ["爬山"] });
    store.undo();
    expect(sourceOf("t")).toEqual({ kind: "text", text: "今天去爬山" });
    store.redo();
    typing.start("t", { select: "end" });
    typing.select("text", 4, 5);
    typing.toggleStandsOut();
    expect(typing.getSnapshot()?.emphasis).toEqual([]);
  });

  it("gets a color: a part stands out in it, all of it is in it", async () => {
    const { add, typing, main, store } = await setup();
    add("t", { text: "今天去爬山" });
    typing.start("t", { select: "end" });
    typing.select("text", 3, 5);
    typing.previewColor("#ff0000");
    expect(typing.getTyped().get("t")).toEqual({
      content: { text: "今天去爬山", emphasis: ["爬山"] },
      values: new Map([["text.emphasis.color", "#ff0000"]]),
    });
    typing.cancelColor();
    expect(typing.isChanged).toBe(false);
    typing.commitColor("#00ff00");
    typing.toggleStandsOut();
    typing.undo();
    typing.undo();
    typing.select("text", 0, 5);
    typing.commitColor("#0000ff");
    typing.finish();
    expect(main().clips["t"]?.properties).toEqual({ "text.color": "#0000ff" });
    expect(main().clips["t"]?.source).toEqual({ kind: "text", text: "今天去爬山" });
    store.undo();
    expect(main().clips["t"]?.properties).toBeUndefined();
  });
});

describe("the font of what is typed", () => {
  const withRun = () =>
    setup({
      run: (into, calls, fonts) =>
        runWithFonts(
          async () => {
            await settled();
            return [];
          },
          () => true,
        )(into, calls, {}, fonts),
    });
  const wait = async () => {
    for (let count = 0; count < 4; count += 1) await settled();
  };

  it("comes with the words of a text that has none, in one step with them", async () => {
    const { add, typing, type, store } = await withRun();
    const fonts = () => Object.keys(store.getState().assets ?? {});
    // As T puts one there, which does not wait for the font.
    add("t", { text: "文字" });
    typing.start("t", { select: "all" });
    type("你好");
    typing.finish();
    await wait();
    expect(fonts()).toEqual(["font-noto-sans-sc"]);
    typing.start("t", { select: "end" });
    type("你好吗");
    typing.finish();
    await wait();
    expect(fonts()).toHaveLength(1);
    store.undo();
    store.undo();
    expect(fonts()).toEqual([]);
    // One that goes away again needs none.
    typing.start("t", { select: "all" });
    type("");
    typing.finish();
    await wait();
    expect(fonts()).toEqual([]);
  });

  it("comes once for two texts typed one right after the other, and neither loses its words", async () => {
    const { add, typing, type, store, sourceOf, failed } = await withRun();
    add("t", { text: "文字" });
    add("u", { text: "文字" }, { start: "4" });
    for (const [id, words] of [
      ["t", "第一句"],
      ["u", "第二句"],
    ] as const) {
      typing.start(id, { select: "all" });
      type(words);
      typing.finish();
    }
    await wait();
    expect([sourceOf("t")?.["text"], sourceOf("u")?.["text"]]).toEqual(["第一句", "第二句"]);
    expect(Object.keys(store.getState().assets ?? {})).toEqual(["font-noto-sans-sc"]);
    expect(failed).not.toHaveBeenCalled();
  });
});

describe("nothing typed goes away", () => {
  it("without the font for it: the words are written all the same", async () => {
    let calls = 0;
    const error = { code: "font-unavailable", params: {} } as never;
    const { add, typing, type, sourceOf, failed } = await setup({
      run: async () => {
        calls += 1;
        await settled();
        return { ok: false, error };
      },
    });
    add("t", { text: "一" });
    typing.start("t", { select: "end" });
    type("一😀");
    typing.finish();
    // Until then it goes on showing, and is not in the project.
    expect(typing.getTyped().get("t")?.content.text).toBe("一😀");
    expect(sourceOf("t")?.["text"]).toBe("一");
    await settled();
    await settled();
    expect(calls).toBe(1);
    expect(failed).toHaveBeenCalledWith(error);
    expect(sourceOf("t")?.["text"]).toBe("一😀");
    expect(typing.getTyped().size).toBe(0);
  });

  it("when the page goes away: it is written once the project is open again", async () => {
    const { add, typing, type, make, sourceOf, elsewhere, memory } = await setup();
    add("t", { text: "一" });
    typing.start("t", { select: "end" });
    type("一二");
    typing.dispose();
    const after = make();
    after.restore();
    expect(sourceOf("t")?.["text"]).toBe("一二");
    await settled();
    // Once only.
    elsewhere("clip.update", { clip: "t", changes: { source: { kind: "text", text: "三" } } });
    make().restore();
    expect(sourceOf("t")?.["text"]).toBe("三");
    expect(memory.read("text-typing") ?? "").toBe("");
  });

  it("when the page goes away and others changed the same line: people choose", async () => {
    const { add, typing, type, make, sourceOf, elsewhere } = await setup();
    add("t", { text: "一" });
    typing.start("t", { select: "end" });
    type("一二");
    typing.dispose();
    elsewhere("clip.update", { clip: "t", changes: { source: { kind: "text", text: "三" } } });
    const after = make();
    after.restore();
    expect(after.getSnapshot()).toMatchObject({ text: "一二", clash: "三" });
    expect(sourceOf("t")?.["text"]).toBe("三");
  });

  it("shows what people type into a text somewhere else, and writes nothing of it", async () => {
    const { add, typing, store } = await setup();
    add("one", { text: "原来的", emphasis: ["来"] });
    const before = store.getState();
    typing.showTyped({ clip: "one", text: "改来改去", second: "" });
    expect(typing.getTyped().get("one")?.content).toEqual({ text: "改来改去", emphasis: ["来"] });
    expect(typing.getSnapshot()).toBeUndefined();
    typing.showTyped({ clip: "gone", text: "没有这条", second: "" });
    expect(typing.getTyped().size).toBe(0);
    typing.showTyped(undefined);
    expect(typing.getTyped().size).toBe(0);
    expect(store.getState()).toBe(before);
  });
});
