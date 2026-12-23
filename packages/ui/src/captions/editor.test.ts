import { ProjectStore, type CommandFailure } from "@animaquill/core";
import type { SettingsStore } from "@animaquill/host";
import { rational } from "@animaquill/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runWithFonts } from "../text/with-fonts.ts";
import { TimelineEditor } from "../timeline/editor.ts";
import { fixLength } from "../timeline/length-support.ts";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import { ProjectSession } from "../workbench/session.ts";
import { CaptionEditor } from "./editor.ts";

async function setup() {
  const session = new ProjectSession(new MemoryLibrary(), memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  await session.create("字幕");
  const store = session.store as ProjectStore;
  fixLength(store);
  const settings: SettingsStore = {
    load: async () => undefined,
    save: async () => {},
    listen: () => () => {},
  };
  const commandFailed = vi.fn<(failure: CommandFailure) => void>();
  const timeline = new TimelineEditor(session, memoryWindow(), settings, {
    commandFailed,
    joinsRemoved: vi.fn(),
    lockedLeft: vi.fn(),
    cannotSplit: vi.fn(),
  });
  await timeline.load();
  timeline.setViewport(1000, 400);
  const changedMeanwhile = vi.fn<(other: string, useOther: () => void) => void>();
  const removedMeanwhile = vi.fn<(text: string, putBack: () => void) => void>();
  const captions = new CaptionEditor({
    session,
    timeline,
    // The fonts are there: what matters here is what is written, and when.
    run: runWithFonts(
      async () => [],
      () => true,
    ),
    messages: { commandFailed, changedMeanwhile, removedMeanwhile },
  });
  const run = (type: string, params: object) => {
    const result = store.execute({ type, params: { timeline: "main", ...params } });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.results[0];
  };
  const add = (...items: readonly (readonly [string, string, string, string?])[]) =>
    (
      run("caption.add", {
        items: items.map(([start, end, text, second]) => ({
          start,
          end,
          text,
          ...(second && { second }),
        })),
      }) as { readonly ids: readonly string[] }
    ).ids;
  /** What the project says, in the order of time. */
  const said = () =>
    Object.values(store.getState().timelines["main"]?.clips ?? {})
      .filter(({ source }) => source.kind === "text")
      .toSorted((a, b) => Number(a.start) - Number(b.start))
      .map(({ source }) => (source as { readonly text: string }).text);
  /** Lets what waits for a font or for the operation before go on. */
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const row = (index: number) => captions.getSnapshot().rows[index]?.id as string;
  /** Types into the row people are on, and gets there as the page does. */
  const type = (text: string) => {
    const { active } = captions.getSnapshot();
    if (active) captions.type(active, "text", text);
  };
  return {
    store,
    timeline,
    captions,
    run,
    add,
    said,
    settle,
    row,
    type,
    commandFailed,
    changedMeanwhile,
    removedMeanwhile,
  };
}

let world: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  world = await setup();
});

const steps = (store: ProjectStore, what: () => void | Promise<void>) => {
  const before = store.getState();
  return {
    async areOne() {
      await what();
      await world.settle();
      expect(store.getState()).not.toEqual(before);
      store.undo();
      expect(store.getState()).toEqual(before);
      store.redo();
    },
  };
};

describe("typing captions", () => {
  it("writes ten from an empty track with Enter alone, each one step to undo", async () => {
    const { captions, type, said, settle, store } = world;
    captions.add();
    for (let number = 1; number <= 10; number += 1) {
      type(`第${number}句`);
      const { active } = captions.getSnapshot();
      captions.next(active as string, "text", `第${number}句`.length);
      await settle();
    }
    // The last one that nobody typed in leaves nothing behind.
    captions.commit();
    expect(said()).toEqual(Array.from({ length: 10 }, (_, index) => `第${index + 1}句`));
    const { rows } = captions.getSnapshot();
    expect(rows).toHaveLength(10);
    expect(rows.map(({ start }) => start)).toEqual(rows.map((_, at) => rational(BigInt(at * 3))));
    store.undo();
    expect(said()).toHaveLength(9);
  });

  it("puts nothing into the project for a new one that stays empty", () => {
    const { captions, store } = world;
    const before = store.getState();
    captions.add();
    expect(captions.getSnapshot().rows).toHaveLength(1);
    captions.commit();
    expect(captions.getSnapshot().rows).toHaveLength(0);
    expect(store.getState()).toBe(before);
  });

  it("keeps a new empty one while people are only in another window", () => {
    const { captions } = world;
    captions.add();
    captions.commit({ leaving: false });
    expect(captions.getSnapshot().rows).toHaveLength(1);
  });

  it("writes what was typed once people leave, in one step", async () => {
    const { captions, add, said, row, store } = world;
    add(["0", "2", "你好"]);
    captions.type(row(0), "text", "你好呀");
    expect(said()).toEqual(["你好"]);
    await steps(store, () => captions.commit()).areOne();
    expect(said()).toEqual(["你好呀"]);
  });

  it("goes to the next one at the end, and on to a new one after the last", async () => {
    const { captions, add, row, settle } = world;
    const [first, second] = add(["0", "2", "一"], ["2", "4", "二"]);
    captions.next(first as string, "text", 1);
    expect(captions.getSnapshot().goal).toMatchObject({ id: second, field: "text" });
    captions.next(second as string, "text", 1);
    await settle();
    expect(captions.getSnapshot().rows).toHaveLength(3);
    expect(captions.getSnapshot().goal).toMatchObject({ id: row(2), field: "text" });
    expect(captions.getSnapshot().rows[2]).toMatchObject({
      fresh: true,
      start: rational(4n),
      end: rational(7n),
    });
  });

  it("deletes one that has nothing left in it", async () => {
    const { captions, add, said, row, store } = world;
    add(["0", "2", "一"], ["2", "4", "二"]);
    captions.type(row(0), "text", "");
    await steps(store, () => captions.commit()).areOne();
    expect(said()).toEqual(["二"]);
  });

  it("puts a new one after the one at the playhead, in the first place with room", () => {
    const { captions, timeline, add } = world;
    add(["0", "2", "一"], ["2", "4", "二"], ["9", "10", "三"]);
    timeline.goTo(10);
    captions.add();
    expect(captions.getSnapshot().rows.find(({ fresh }) => fresh)).toMatchObject({
      start: rational(4n),
      end: rational(7n),
    });
  });
});

describe("cutting and merging", () => {
  it("cuts in the middle together with what was typed, as one step", async () => {
    const { captions, add, said, row, store, settle } = world;
    add(["0", "4", "今天天气很好我们出去走走"]);
    captions.type(row(0), "text", "今天天气真好，我们出去走走");
    await steps(store, () => captions.next(row(0), "text", 7)).areOne();
    expect(said()).toEqual(["今天天气真好，", "我们出去走走"]);
    await settle();
    expect(captions.getSnapshot().rows).toHaveLength(2);
  });

  it("goes to the start of the second part", async () => {
    const { captions, add, row, settle } = world;
    add(["0", "4", "一二三四"]);
    captions.next(row(0), "text", 2);
    await settle();
    expect(captions.getSnapshot().goal).toMatchObject({
      id: row(1),
      field: "text",
      caret: "start",
    });
  });

  it("cuts a new one that is not in the project yet", async () => {
    const { captions, type, said, settle } = world;
    captions.add();
    type("一二三四");
    captions.next(captions.getSnapshot().active as string, "text", 2);
    await settle();
    expect(said()).toEqual(["一二", "三四"]);
  });

  it("merges with the one before and leaves the caret where they meet", async () => {
    const { captions, add, said, row, store, settle } = world;
    add(["0", "2", "今天"], ["2", "4", "很好"]);
    captions.type(row(1), "text", "真好");
    await steps(store, () => void captions.mergeWith(row(1), -1)).areOne();
    expect(said()).toEqual(["今天真好"]);
    await settle();
    expect(captions.getSnapshot().goal).toMatchObject({ id: row(0), caret: 2 });
  });

  it("merges what is in a new one into the one before", async () => {
    const { captions, add, said, type, row, settle } = world;
    add(["0", "2", "今天"]);
    captions.next(row(0), "text", 2);
    type("很好");
    captions.mergeWith(captions.getSnapshot().active as string, -1);
    await settle();
    expect(said()).toEqual(["今天很好"]);
    expect(captions.getSnapshot().rows).toHaveLength(1);
    expect(captions.getSnapshot().rows[0]?.end).toEqual(rational(5n));
  });

  it("does not merge the first one with nothing", () => {
    const { captions, add, row } = world;
    add(["0", "2", "一"]);
    expect(captions.mergeWith(row(0), -1)).toBe(false);
  });
});

describe("somebody else at the same captions", () => {
  it("keeps what people typed, and offers what the other one wrote", async () => {
    const { captions, add, said, row, run, changedMeanwhile, settle } = world;
    const [id] = add(["0", "2", "你好"]);
    captions.type(row(0), "text", "你好呀");
    run("caption.update", { items: [{ id, text: "您好" }] });
    captions.commit();
    expect(said()).toEqual(["你好呀"]);
    expect(changedMeanwhile).toHaveBeenCalledWith("您好", expect.any(Function));
    await settle();
    changedMeanwhile.mock.calls[0]?.[1]();
    await settle();
    expect(said()).toEqual(["您好"]);
  });

  it("leaves alone what only the other one changed", () => {
    const { captions, add, row, run, store } = world;
    const [id] = add(["0", "2", "你好", "Hello"]);
    captions.type(row(0), "text", "你好呀");
    run("caption.update", { items: [{ id, second: "Hi" }] });
    captions.commit();
    expect(store.getState().timelines["main"]?.clips[id as string]?.source).toMatchObject({
      text: "你好呀",
      second: "Hi",
    });
  });

  it("gives back what was typed in a caption that got deleted", async () => {
    const { captions, add, said, row, run, removedMeanwhile, settle } = world;
    const [id] = add(["1", "2", "你好"], ["2", "4", "二"]);
    captions.type(row(0), "text", "你好呀");
    run("clip.remove", { clips: [id] });
    expect(removedMeanwhile).toHaveBeenCalledWith("你好呀", expect.any(Function));
    removedMeanwhile.mock.calls[0]?.[1]();
    await settle();
    expect(said()).toEqual(["你好呀", "二"]);
  });
});

describe("a locked track", () => {
  it("changes nothing", async () => {
    const { captions, add, row, run, store, settle } = world;
    add(["0", "2", "一二"], ["2", "4", "三"]);
    const { track } = captions.getSnapshot();
    run("track.update", { track, changes: { locked: true } });
    const before = store.getState();
    const first = row(0);
    captions.type(first, "text", "改了");
    captions.commit();
    captions.next(first, "text", 1);
    captions.mergeWith(row(1), -1);
    captions.add();
    captions.setTimes(first, { end: 10 });
    captions.shift(rational(1n), "all");
    captions.selectAll();
    captions.mergeSelected();
    captions.removeSelected();
    captions.startFinding("一");
    captions.setBy("二");
    captions.replaceOne();
    await captions.replaceAll();
    await settle();
    expect(store.getState()).toBe(before);
    captions.unlock();
    captions.type(first, "text", "改了");
    captions.commit();
    expect(store.getState()).not.toBe(before);
  });
});

describe("several at once", () => {
  it("selects a range, and merges and deletes it as one step", async () => {
    const { captions, timeline, add, said, row, store } = world;
    add(["0", "1", "一"], ["1", "2", "二"], ["2", "3", "三"], ["3", "4", "四"]);
    captions.select(row(1), "only");
    captions.select(row(2), "range");
    expect([...timeline.getSnapshot().selection]).toEqual([row(1), row(2)]);
    await steps(store, () => captions.mergeSelected()).areOne();
    expect(said()).toEqual(["一", "二三", "四"]);
    captions.select(row(0), "only");
    captions.select(row(2), "toggle");
    expect(captions.canMerge).toBe(false);
    await steps(store, () => captions.removeSelected()).areOne();
    expect(said()).toEqual(["二三"]);
  });

  it("moves all, those from the playhead on, and the selected ones", async () => {
    const { captions, timeline, add, row, settle } = world;
    add(["1", "2", "一"], ["3", "4", "二"], ["5", "6", "三"]);
    const starts = () =>
      captions.getSnapshot().rows.map(({ start }) => Number(start.n) / Number(start.d));
    captions.shift(rational(1n, 2n), "all");
    await settle();
    expect(starts()).toEqual([1.5, 3.5, 5.5]);
    captions.select(row(1), "only");
    captions.shift(rational(1n), "after");
    await settle();
    expect(starts()).toEqual([1.5, 4.5, 6.5]);
    timeline.selectClips([row(0), row(2)]);
    captions.shift(rational(-1n), "selected");
    await settle();
    expect(starts()).toEqual([0.5, 4.5, 5.5]);
  });
});

describe("finding", () => {
  it("counts, replaces one after the other, and all that is left in one step", async () => {
    const { captions, add, said, store, settle } = world;
    add(["0", "1", "小明和小明"], ["1", "2", "小红"], ["2", "3", "小明", "Ming"]);
    captions.startFinding();
    captions.setFind("小明");
    captions.setBy("小刚");
    expect(captions.getSnapshot().finding).toMatchObject({ at: 0 });
    expect(captions.getSnapshot().finding?.matches).toHaveLength(3);
    captions.replaceOne();
    await settle();
    expect(said()[0]).toBe("小刚和小明");
    expect(captions.getSnapshot().finding).toMatchObject({ at: 0 });
    await steps(store, async () => {
      expect(await captions.replaceAll()).toBe(2);
    }).areOne();
    expect(said()).toEqual(["小刚和小刚", "小红", "小刚"]);
  });
});

describe("following the timeline", () => {
  it("shows the track of a caption that gets selected there, and goes to its row", () => {
    const { captions, timeline, add, run, store } = world;
    add(["0", "1", "一"]);
    const { id: track } = run("track.add", { kind: "caption" }) as { readonly id: string };
    const { ids } = run("caption.add", {
      track,
      items: [{ start: "0", end: "1", text: "另一条" }],
    }) as { readonly ids: readonly string[] };
    expect(captions.getSnapshot().track).not.toBe(track);
    timeline.selectOnly(ids[0] as string);
    expect(captions.getSnapshot()).toMatchObject({ track, active: ids[0], goal: { id: ids[0] } });
    expect(store.getState().timelines["main"]?.tracks[track]).toBeDefined();
  });

  it("says what is being typed for as long as it is not written", async () => {
    const { add, captions, row, type, settle } = world;
    add(["0", "1", "一"], ["1", "2", "二"]);
    const heard: (string | undefined)[] = [];
    const hear = () => {
      const now = captions.typed?.text;
      if (now !== heard.at(-1)) heard.push(now);
    };
    captions.subscribe(hear);
    captions.subscribeTyped(hear);
    captions.enter(row(0), false);
    type("一条");
    captions.commit();
    await settle();
    // Typed and taken back: there is nothing to write, and nothing left to show.
    type("一");
    captions.commit();
    expect(heard).toEqual(["一条", undefined, "一", undefined]);
  });

  it("goes to the caption that is opened from the timeline, and shows it", () => {
    const { add, captions, timeline, row } = world;
    add(["0", "1", "一"], ["1", "2", "二"], ["2", "3", "三"]);
    captions.open(row(2));
    expect(captions.getSnapshot()).toMatchObject({ active: row(2), goal: { field: "text" } });
    expect(captions.current).toBe(row(2));
    // Already in sight, the playhead stays where it is.
    timeline.goTo(timeline.frame + 5);
    const { frame } = timeline;
    captions.open(row(2));
    expect(timeline.frame).toBe(frame);
  });
});
