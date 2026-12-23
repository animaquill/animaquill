import { ProjectStore } from "@animaquill/core";
import { rational } from "@animaquill/schema";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runWithFonts } from "../text/with-fonts.ts";
import { TimelineEditor } from "../timeline/editor.ts";
import { fixLength } from "../timeline/length-support.ts";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import { Notifications } from "../workbench/notifications.ts";
import { ProjectSession } from "../workbench/session.ts";
import { CaptionEditor } from "./editor.ts";
import { CaptionFiles } from "./files.ts";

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
  const settings = { load: async () => undefined, save: async () => {}, listen: () => () => {} };
  const commandFailed = vi.fn();
  const timeline = new TimelineEditor(session, memoryWindow(), settings, {
    commandFailed,
    joinsRemoved: vi.fn(),
    lockedLeft: vi.fn(),
    cannotSplit: vi.fn(),
  });
  await timeline.load();
  const run = runWithFonts(
    async () => [],
    () => true,
  );
  const messages = { commandFailed, changedMeanwhile: vi.fn(), removedMeanwhile: vi.fn() };
  const captions = new CaptionEditor({ session, timeline, run, messages });
  const notifications = new Notifications();
  const saved: { readonly name: string; readonly file: Blob }[] = [];
  const show = vi.fn();
  const files = new CaptionFiles({
    t: ((key: string, options?: { count?: number }) =>
      options?.count === undefined ? key : `${key} ${options.count}`) as never,
    session,
    timeline,
    captions,
    run,
    notifications,
    saveFile: (file, name) => void saved.push({ file, name }),
    show,
  });
  const main = () => store.getState().timelines["main"];
  /** What is on each track of captions, from the front one. */
  const said = () => {
    const tracks = captions.getSnapshot().tracks.map(({ id }) => id);
    return tracks.map((track) =>
      Object.values(main()?.clips ?? {})
        .filter((clip) => clip.track === track)
        .toSorted((a, b) => Number(a.start) - Number(b.start))
        .map(({ start, source }) => {
          const { text, second } = source as { readonly text: string; readonly second?: string };
          return [start, text, ...(second === undefined ? [] : [second])].join("|");
        }),
    );
  };
  return { store, captions, files, notifications, saved, show, said };
}

const fileOf = (name: string, text: string | Uint8Array) => ({
  name,
  bytes: async () => (typeof text === "string" ? new TextEncoder().encode(text) : text),
});
const entry = (from: string, to: string, ...lines: readonly string[]) =>
  `00:00:${from},000 --> 00:00:${to},000\n${lines.join("\n")}\n`;

let world: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  world = await setup();
});

describe("files of captions", () => {
  it("come in as one step, and show in the list", async () => {
    const { files, store, said, show, notifications } = world;
    const text = `${entry("01", "02", "一")}\n${entry("02", "03", "二")}`;
    await files.import([fileOf("a.srt", text)]);
    expect(said()).toEqual([["1|一", "2|二"]]);
    expect(show).toHaveBeenCalled();
    expect(notifications.getSnapshot()[0]).toMatchObject({ message: "captions.import.done 2" });
    store.undo();
    expect(said()).toEqual([]);
  });

  it("say where the ones went that overlap others, and go there", async () => {
    const { files, captions, notifications, saved, said } = world;
    const text = `${entry("01", "03", "一")}\n${entry("02", "04", "叠着的")}\n${entry("05", "06", "三")}`;
    await files.import([fileOf("a.srt", text)]);
    const [upper, lower] = captions.getSnapshot().tracks.map(({ id }) => id) as [string, string];
    expect(said()).toEqual([["2|叠着的"], ["1|一", "5|三"]]);
    expect(captions.getSnapshot().track).toBe(lower);
    const [notice] = notifications.getSnapshot();
    expect(notice?.message).toBe(
      "captions.import.done 3captions.import.andcaptions.import.beside 1",
    );
    notice?.actions?.[0]?.run();
    expect(captions.getSnapshot().track).toBe(upper);
    expect(captions.getSnapshot().selection.size).toBe(1);
    // Any one of them goes out by itself, or all in one file.
    files.save("srt", "text", [upper]);
    files.save("srt", "text", [upper, lower]);
    expect(saved[0]?.name).toBe("字幕-captions.trackNumber.srt");
    expect(saved[1]?.name).toBe("字幕.srt");
    expect((await saved[0]?.file.text())?.match(/-->/gu)).toHaveLength(1);
    expect((await saved[1]?.file.text())?.match(/-->/gu)).toHaveLength(3);
  });

  it("start where they were dropped, and never go over what is there", async () => {
    const { files, captions, said } = world;
    await files.import([fileOf("a.srt", entry("00", "04", "先来的"))]);
    const track = captions.getSnapshot().track as string;
    await files.import([fileOf("b.srt", entry("00", "02", "后来的"))], {
      start: rational(3n),
      track,
    });
    expect(said().toSorted()).toEqual([["0|先来的"], ["3|后来的"]]);
  });

  it("have two languages where they look like it, which people can take back", async () => {
    const { files, store, notifications, said } = world;
    const text = `${entry("01", "02", "你好", "Hello")}\n${entry("02", "03", "再见", "Bye")}`;
    await files.import([fileOf("a.srt", text)]);
    expect(said()).toEqual([["1|你好|Hello", "2|再见|Bye"]]);
    notifications.getSnapshot()[0]?.actions?.[0]?.run();
    expect(said()).toEqual([["1|你好\nHello", "2|再见\nBye"]]);
    store.undo();
    expect(said()).toEqual([["1|你好|Hello", "2|再见|Bye"]]);
  });

  it("say which entries could not be read, and take the others", async () => {
    const { files, notifications, said } = world;
    const text = `${entry("01", "02", "一")}\n${entry("05", "03", "倒着的")}`;
    await files.import([fileOf("a.srt", text)]);
    expect(said()).toEqual([["1|一"]]);
    const [notice] = notifications.getSnapshot();
    expect(notice?.message).toContain("captions.import.skipped 1");
    expect(notice?.details).toHaveLength(1);
  });

  it("change nothing where a file is something else", async () => {
    const { files, store, notifications } = world;
    const before = store.getState();
    await files.import([fileOf("a.srt", "这不是字幕"), fileOf("b.srt", "")]);
    expect(store.getState()).toBe(before);
    expect(notifications.getSnapshot()[0]?.message).toBe("mediaImport.count.failed 2");
  });

  it("go out as they came in", async () => {
    const { files, captions, saved } = world;
    const text = `1\n${entry("01", "02", "你好", "Hello")}\n2\n${entry("02", "03", "再见", "Bye")}`;
    await files.import([fileOf("a.srt", text)]);
    const tracks = captions.getSnapshot().tracks.map(({ id }) => id);
    files.save("srt", "both", tracks);
    files.save("vtt", "second", tracks);
    expect(saved.map(({ name }) => name)).toEqual(["字幕.srt", "字幕-captions.export.second.vtt"]);
    expect(await saved[0]?.file.text()).toBe(text);
    expect(await saved[1]?.file.text()).toBe(
      "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello\n\n00:00:02.000 --> 00:00:03.000\nBye\n",
    );
  });
});

describe("a script", () => {
  const script = {
    text: "第一句话。第二句话。",
    from: rational(0n),
    to: rational(10n),
    maxChars: 6,
    bilingual: false,
  };

  it("fills the stretch, with every word of it", async () => {
    const { files, store, said } = world;
    expect(await files.spread({ ...script, over: "beside" })).toBe(true);
    const words = said()
      .flat()
      .map((one) => one.split("|")[1])
      .join("");
    expect(words).toBe(script.text);
    store.undo();
    expect(said()).toEqual([]);
  });

  it("in two languages line by line is one caption for each two", async () => {
    const { files, said } = world;
    const text = "原子很小。\nAtoms are small.\n里面几乎是空的。\nThey are mostly empty.";
    await files.spread({ ...script, text, bilingual: true, over: "beside" });
    expect(said()[0]?.map((one) => one.split("|").slice(1))).toEqual([
      ["原子很小。", "Atoms are small."],
      ["里面几乎是空的。", "They are mostly empty."],
    ]);
  });

  it("goes beside the captions that are there, or takes their place, each as one step", async () => {
    const { files, store, said } = world;
    const there = `${entry("01", "02", "旧的")}\n${entry("20", "22", "外面的")}`;
    await files.import([fileOf("a.srt", there)]);
    await files.spread({ ...script, over: "beside" });
    expect(said()).toHaveLength(2);
    expect(said().flat()).toContain("1|旧的");
    store.undo();
    expect(said()).toEqual([["1|旧的", "20|外面的"]]);
    await files.spread({ ...script, over: "replace" });
    expect(said()).toHaveLength(1);
    expect(said().flat()).not.toContain("1|旧的");
    expect(said().flat()).toContain("20|外面的");
    store.undo();
    expect(said()).toEqual([["1|旧的", "20|外面的"]]);
  });
});
