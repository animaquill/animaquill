import { describe, expect, it } from "vitest";
import { done, inEnglish, main, said, textOf, withCaptions, wordsOf } from "./caption-support.ts";
import { replica, sync } from "./fuzz-support.ts";

const THREE = [
  ["a", "0", "4", "第一句"],
  ["b", "4", "4", "第二句"],
  ["c", "8", "4", "第三句"],
] as const;

describe("captions when other clips are edited", () => {
  it("lose just the time that is taken out, and what follows moves back", () => {
    const store = withCaptions(THREE, [["v", "3", "2"]]);
    const result = done(store, "clip.remove", { clips: ["v"], ripple: true });
    expect(said(store)).toEqual(["0+3 第一句", "3+3 第二句", "6+4 第三句"]);
    expect(result.captionsRemoved).toBeUndefined();
    expect(result.split).toBeUndefined();
  });

  it("keep one that was shorter than a frame, when an edit takes a little of it", () => {
    const store = withCaptions([["a", "0", "0.02", "很短"]]);
    const result = done(store, "timeline.removeRange", { from: "0.005", to: "0.01", ripple: true });
    expect(said(store)).toEqual(["0+0.015 很短"]);
    expect(result.captionsRemoved).toBeUndefined();
    expect(result.removed).toEqual([]);
    const gone = withCaptions([["a", "0", "0.02", "很短"]], [["v", "0", "0.02"]]);
    const removed = done(gone, "clip.remove", { clips: ["v"], ripple: true });
    expect(said(gone)).toEqual([]);
    expect(removed.captionsRemoved).toEqual(["a"]);
  });

  it("go when all of their time is taken out, and the result says so; undo brings them back", () => {
    const store = withCaptions(THREE, [["v", "3.5", "5"]]);
    const before = main(store);
    const result = done(store, "clip.remove", { clips: ["v"], ripple: true });
    expect(said(store)).toEqual(["0+3.5 第一句", "3.5+3.5 第三句"]);
    expect(result.captionsRemoved).toEqual(["b"]);
    store.undo();
    expect(main(store)).toEqual(before);
  });

  it("stay whole on the side where more of them is when time is put in", () => {
    const store = withCaptions(THREE);
    done(store, "timeline.openGap", { at: "5", duration: "10" });
    expect(said(store)).toEqual(["0+4 第一句", "15+3 第二句", "18+4 第三句"]);
    const other = withCaptions(THREE);
    done(other, "timeline.openGap", { at: "7", duration: "10" });
    expect(said(other)).toEqual(["0+4 第一句", "4+3 第二句", "18+4 第三句"]);
  });

  it("are not there twice after a stretch is lifted out of the middle of one", () => {
    const store = withCaptions([["a", "0", "10", "一整句话"]]);
    done(store, "timeline.removeRange", { from: "6", to: "8" });
    expect(said(store)).toEqual(["0+6 一整句话"]);
  });

  it("lose the stretch when it is taken out along with everything after it", () => {
    const store = withCaptions(THREE, [["v", "0", "12"]]);
    const result = done(store, "timeline.removeRange", { from: "3", to: "9", ripple: true });
    expect(said(store)).toEqual(["0+3 第一句", "3+3 第三句"]);
    expect(result.removed).toEqual(["b"]);
  });

  it("stay where they are when their track takes no part", () => {
    const store = withCaptions(THREE, [["v", "3", "2"]]);
    done(store, "clip.remove", { clips: ["v"], ripple: true, rippleTracks: ["V1"] });
    expect(said(store)).toEqual(["0+4 第一句", "4+4 第二句", "8+4 第三句"]);
  });

  it("follow a ripple trim of a clip", () => {
    const store = withCaptions(THREE, [["v", "0", "6"]]);
    done(store, "clip.trim", { clip: "v", end: "5", ripple: true });
    expect(said(store)).toEqual(["0+4 第一句", "4+3 第二句", "7+4 第三句"]);
    const longer = withCaptions(THREE, [["v", "0", "5"]]);
    done(longer, "clip.trim", { clip: "v", end: "7", ripple: true });
    expect(said(longer)).toEqual(["0+4 第一句", "7+3 第二句", "10+4 第三句"]);
  });

  it("make way whole when a caption lands on the middle of one", () => {
    const store = withCaptions([
      ["a", "0", "10", "一整句话"],
      ["b", "20", "2", "短的"],
    ]);
    done(store, "clip.move", { clips: [{ clip: "b", start: "6" }], overlap: "overwrite" });
    expect(said(store)).toEqual(["0+6 一整句话", "6+2 短的"]);
  });

  it("keep each word at the moment it is said at", () => {
    const words = [
      { text: "一", time: "0" },
      { text: "二", time: "1" },
      { text: "三", time: "3" },
    ];
    const store = withCaptions([["a", "10", "4", "一二三", { words }]], [["v", "10.5", "1"]]);
    done(store, "clip.remove", { clips: ["v"], ripple: true });
    expect(said(store)).toEqual(["10+3 一二三"]);
    // The second one was said in what is gone: it comes right where that was.
    expect(wordsOf(main(store).clips["a"])).toEqual([
      { text: "一", time: "0" },
      { text: "二", time: "0.5" },
      { text: "三", time: "2" },
    ]);
  });

  it("keep a pause at the moment it is at, and the word after it goes on where both meet", () => {
    const words = [
      { text: "一", time: "0" },
      { text: "", time: "1" },
      { text: "二", time: "3" },
    ];
    const cut = (start: string, duration: string) => {
      const store = withCaptions([["a", "10", "5", "一二", { words }]], [["v", start, duration]]);
      done(store, "clip.remove", { clips: ["v"], ripple: true });
      return wordsOf(main(store).clips["a"])?.map(({ text, time }) => `${text}@${time}`);
    };
    expect(cut("10.5", "0.25")).toEqual(["一@0", "@0.75", "二@2.75"]);
    expect(cut("11.5", "1")).toEqual(["一@0", "@1", "二@2"]);
    // Then the last one of the two is said, which is the word.
    expect(cut("10.5", "2.5")).toEqual(["一@0", "@0.5", "二@0.5"]);
  });

  it("still go with the sound after ten cuts in a film with captions all through", () => {
    const store = withCaptions(
      Array.from({ length: 60 }, (_, index) => [`c${index}`, `${index}`, "1", `第${index}句`]),
    );
    done(store, "track.add", { id: "A1", kind: "audio" });
    done(store, "clip.add", {
      track: "A1",
      start: "0",
      duration: "60",
      source: { kind: "audio", media: { asset: "voice" } },
    });
    for (let cut = 0; cut < 10; cut++) {
      const from = 3.4 + cut * 4;
      const to = from + 0.5 + (cut % 3) * 0.7;
      done(store, "timeline.removeRange", { from: `${from}`, to: `${to}`, ripple: true });
    }
    const { clips } = main(store);
    const time = (value: string | undefined) => {
      const [n = "0", d = "1"] = (value ?? "0").split("/");
      return Number(n) / Number(d);
    };
    const sounds = Object.values(clips).filter(({ track }) => track === "A1");
    expect(sounds).toHaveLength(11);
    const captions = Object.values(clips).filter(({ track }) => track === "C1");
    expect(new Set(captions.map(textOf)).size).toBe(captions.length);
    for (const caption of captions) {
      // In the middle of it, the sound is at the second that it had before.
      const middle = time(caption.start) + time(caption.duration) / 2;
      const sound = sounds.find(
        ({ start, duration }) => time(start) <= middle && middle < time(start) + time(duration),
      );
      const heard = middle - time(sound?.start) + time(sound?.offset);
      expect(`第${Math.floor(heard)}句`).toBe(textOf(caption));
    }
  });

  it("still go with a sound that got faster and then lost a stretch", () => {
    const words = [
      { text: "第二", time: "0" },
      { text: "句", time: "3" },
    ];
    const store = withCaptions([THREE[0], ["b", "4", "4", "第二句", { words }], THREE[2]]);
    done(store, "track.add", { id: "A1", kind: "audio" });
    done(store, "clip.add", {
      id: "voice",
      track: "A1",
      start: "0",
      duration: "12",
      source: { kind: "audio", media: { asset: "voice" } },
    });
    const before = main(store);
    done(store, "clip.setSpeed", { clips: ["voice"], speed: 2, ripple: true });
    expect(said(store)).toEqual(["0+2 第一句", "2+2 第二句", "4+2 第三句"]);
    expect(wordsOf(main(store).clips["b"])?.map(({ time }) => time)).toEqual(["0", "1.5"]);
    done(store, "timeline.removeRange", { from: "1", to: "3", ripple: true });
    expect(said(store)).toEqual(["0+1 第一句", "1+1 第二句", "2+2 第三句"]);
    // Said at second 7 of the sound: 1.5 on the timeline now, half a second into the caption.
    expect(wordsOf(main(store).clips["b"])?.map(({ time }) => time)).toEqual(["0", "0.5"]);
    const sounds = Object.values(main(store).clips).filter(({ track }) => track === "A1");
    expect(sounds.map(({ start, duration, time }) => [start, duration, time?.speed])).toEqual([
      ["0", "1", 2],
      ["1", "3", 2],
    ]);
    store.undo();
    store.undo();
    expect(main(store)).toEqual(before);
  });

  it("move the words of a version along too", () => {
    const words = [
      { text: "Hello", time: "0" },
      { text: "there", time: "3" },
    ];
    const store = withCaptions([["a", "0", "4", "你好"]], [["v", "1", "1"]], {
      a: { text: "Hello there", words },
    });
    done(store, "clip.remove", { clips: ["v"], ripple: true });
    expect(inEnglish(store)["a"].words.map(({ time }: { time: string }) => time)).toEqual([
      "0",
      "2",
    ]);
  });
});

describe("cutting a caption with clip.split", () => {
  it("divides what it says, and undo puts it back in one step", () => {
    const store = withCaptions([["a", "0", "4", "今天讲黑洞，它很重很小"]]);
    const before = main(store);
    done(store, "clip.split", { clip: "a", at: "2" });
    expect(said(store)).toEqual(["0+2 今天讲黑洞，", "2+2 它很重很小"]);
    store.undo();
    expect(main(store)).toEqual(before);
    store.redo();
    expect(said(store)).toEqual(["0+2 今天讲黑洞，", "2+2 它很重很小"]);
  });

  it("divides what a version says as well", () => {
    const store = withCaptions([["a", "0", "4", "今天讲黑洞，它很重"]], [], {
      a: { text: "Today, black holes" },
    });
    const { id } = done(store, "clip.split", { clip: "a", at: "2" });
    const english = inEnglish(store);
    expect(`${english["a"].text} ${english[id].text}`).toBe("Today, black holes");
  });

  it("leaves the text of a title whole in both parts", () => {
    const store = withCaptions([]);
    const { id } = done(store, "clip.add", {
      track: "V1",
      start: "0",
      duration: "4",
      source: { kind: "text", text: "一个标题" },
    });
    done(store, "clip.split", { clip: id, at: "2" });
    expect(said(store, "V1")).toEqual(["0+2 一个标题", "2+2 一个标题"]);
  });
});

describe("taking back a cut or a merge that somebody else worked on", () => {
  /** All of it is taken back or none, so that no text is there twice and none is gone. */
  const texts = (store: Parameters<typeof said>[0]) =>
    said(store)
      .map((line) => line.replace(/^\S+ /, ""))
      .join("");

  it("leaves a cut alone when the second half was changed", () => {
    const store = withCaptions([["a", "0", "4", "今天讲黑洞，它很重很小"]]);
    const { id } = done(store, "clip.split", { clip: "a", at: "2" });
    const other = replica(store);
    done(other, "caption.update", { items: [{ id, text: "它非常重" }] });
    sync(store, other);
    store.undo();
    expect(texts(store)).toBe("今天讲黑洞，它非常重");
    sync(store, other);
    expect(said(other)).toEqual(said(store));
  });

  it("leaves a cut alone when the first half was changed", () => {
    const store = withCaptions([["a", "0", "4", "今天讲黑洞，它很重很小"]]);
    done(store, "clip.split", { clip: "a", at: "2" });
    const other = replica(store);
    done(other, "caption.update", { items: [{ id: "a", text: "今天讲的是黑洞，" }] });
    sync(store, other);
    store.undo();
    expect(texts(store)).toBe("今天讲的是黑洞，它很重很小");
  });

  it("leaves a merge alone when what came of it was changed", () => {
    const store = withCaptions([
      ["a", "0", "2", "你好"],
      ["b", "2", "2", "世界"],
    ]);
    done(store, "caption.merge", { clips: ["a", "b"] });
    const other = replica(store);
    done(other, "caption.update", { items: [{ id: "a", text: "你好，世界" }] });
    sync(store, other);
    store.undo();
    expect(texts(store)).toBe("你好，世界");
  });

  it("takes back a cut when something else of a half was changed by nobody", () => {
    const store = withCaptions([
      ["a", "0", "4", "今天讲黑洞，它很重很小"],
      ["b", "4", "2", "别的"],
    ]);
    done(store, "clip.split", { clip: "a", at: "2" });
    const other = replica(store);
    done(other, "caption.update", { items: [{ id: "b", text: "改了" }] });
    sync(store, other);
    store.undo();
    expect(said(store)).toEqual(["0+4 今天讲黑洞，它很重很小", "4+2 改了"]);
  });
});
