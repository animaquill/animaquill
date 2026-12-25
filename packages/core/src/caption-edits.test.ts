import { describe, expect, it } from "vitest";
import {
  done,
  inEnglish,
  main,
  run,
  said,
  seconds,
  textOf,
  withCaptions,
  wordsOf,
} from "./caption-support.ts";
import { subtitlesOf } from "./caption-edits.ts";
import { writeSubtitles } from "./text/subtitles.ts";
import type { ProjectStore } from "./store.ts";
import type { ClipState } from "./model.ts";
import { randomFrom } from "./fuzz-support.ts";

const failure = (store: ProjectStore, type: string, params: object): any => {
  const before = main(store);
  const outcome = run(store, type, params);
  if (outcome.ok) throw new Error("It went through");
  // All or nothing.
  expect(main(store)).toEqual(before);
  return outcome.error;
};

const captionTracks = (store: ProjectStore) =>
  Object.values(main(store).tracks).flatMap((track) => (track.kind === "caption" ? [track] : []));

describe("caption.add", () => {
  it("ends each where the next one starts, and gives the last one time to be read", () => {
    const store = withCaptions([["old", "20", "2", "后面的"]]);
    done(store, "caption.add", {
      items: [
        { start: "1", text: "一二三四五" },
        { start: "3", end: "4", text: "有结束", second: "ends" },
        { start: "6", text: "一二三四五六七八九十一" },
      ],
    });
    expect(said(store)).toEqual([
      "1+2 一二三四五",
      "3+1 有结束 | ends",
      "6+2.4 一二三四五六七八九十一",
      "20+2 后面的",
    ]);
  });

  it("has words with moments where all others on the track do, also where those go", () => {
    const words = [{ text: "一", time: "0" }];
    const timed = [["a", "0", "1", "一", { words }]] as const;
    const added = { start: "2", end: "4", text: "你好" };
    const more = [
      { text: "你", time: "0" },
      { text: "好", time: "1" },
    ];
    for (const extra of [{}, { start: "0", end: "1" }]) {
      const store = withCaptions(timed);
      const items = [{ ...added, ...extra }];
      const { ids } = done(store, "caption.add", { items, replace: true });
      expect(wordsOf(main(store).clips[ids[0]])).toHaveLength(2);
      if (!("start" in extra)) expect(wordsOf(main(store).clips[ids[0]])).toEqual(more);
    }
    const mixed = withCaptions([...timed, ["b", "1", "1", "二"]]);
    const { ids } = done(mixed, "caption.add", { items: [added] });
    expect(wordsOf(main(mixed).clips[ids[0]])).toBeUndefined();
  });

  it("makes a track that looks like captions where there is none, all in one step", () => {
    const store = withCaptions([]);
    done(store, "track.remove", { track: "C1" });
    const before = main(store);
    const { track } = done(store, "caption.add", { items: [{ start: "0", text: "你好" }] });
    expect(captionTracks(store).map(({ id }) => id)).toEqual([track]);
    expect(captionTracks(store)[0]?.properties).toMatchObject({ "text.stroke.color": "#000000" });
    store.undo();
    expect(main(store)).toEqual(before);
  });

  it("says every overlap at once, and lines up what is only rounding", () => {
    const store = withCaptions([["old", "5", "2", "已经有的"]]);
    const error = failure(store, "caption.add", {
      items: [
        { start: "0", end: "2", text: "一" },
        { start: "1", end: "3", text: "二" },
        { start: "6", end: "8", text: "三" },
      ],
    });
    expect(error).toMatchObject({
      code: "caption-overlap",
      params: {
        count: 2,
        overlaps: [
          { first: { id: "items.0", text: "一" }, second: { id: "items.1", text: "二" }, by: "1" },
          { first: { id: "old" }, second: { id: "items.2" }, by: "1" },
        ],
      },
    });
    done(store, "caption.add", {
      items: [
        { start: "0", end: "2.04", text: "一" },
        { start: "2", end: "3", text: "二" },
        { start: "6.98", end: "8", text: "三" },
      ],
    });
    expect(said(store)).toEqual(["0+2 一", "2+1 二", "5+2 已经有的", "7+1 三"]);
  });

  it("replaces what is there when asked to", () => {
    const store = withCaptions([
      ["a", "0", "2", "旧一"],
      ["b", "2", "2", "旧二"],
      ["c", "4", "2", "旧三"],
    ]);
    const result = done(store, "caption.add", {
      replace: true,
      items: [{ start: "1", end: "4", text: "新的" }],
    });
    expect(said(store)).toEqual(["0+1 旧一", "1+3 新的", "4+2 旧三"]);
    expect(result.captionsRemoved).toEqual(["b"]);
  });

  it("takes only a track of captions, and no end before the start", () => {
    const store = withCaptions([]);
    const items = [{ start: "3", end: "2", text: "一" }];
    expect(failure(store, "caption.add", { items }).params).toMatchObject({
      rule: "end-before-start",
    });
    expect(failure(store, "caption.add", { track: "V1", items }).code).toBe("wrong-track");
  });

  it("takes a thousand at once, in one step", () => {
    const store = withCaptions([]);
    const items = Array.from({ length: 1000 }, (_, i) => ({ start: String(i), text: `第${i}句` }));
    expect(done(store, "caption.add", { items }).ids).toHaveLength(1000);
    store.undo();
    expect(said(store)).toEqual([]);
  });
});

describe("caption.update", () => {
  const two = () =>
    withCaptions([
      ["a", "0", "2", "一"],
      ["b", "2", "2", "二"],
    ]);

  it("changes many at once, and two can change places", () => {
    const store = two();
    done(store, "caption.update", {
      items: [
        { id: "a", start: "2", end: "4", second: "one" },
        { id: "b", start: "0", end: "2", text: "贰" },
      ],
    });
    expect(said(store)).toEqual(["0+2 贰", "2+2 一 | one"]);
    done(store, "caption.update", { items: [{ id: "a", second: "" }] });
    expect(said(store)).toEqual(["0+2 贰", "2+2 一"]);
  });

  it("keeps the moments of words that are still there, and gives the others some", () => {
    const words = [
      { text: "你好", time: "0" },
      { text: "世界", time: "1" },
    ];
    const store = withCaptions([["a", "0", "2", "你好世界", { words }]]);
    done(store, "caption.update", { items: [{ id: "a", text: "你好地球" }] });
    expect(wordsOf(main(store).clips["a"])).toEqual([
      words[0],
      { text: "地", time: "1" },
      { text: "球", time: "1.5" },
    ]);
    done(store, "caption.update", { items: [{ id: "a", text: "" }] });
    expect(wordsOf(main(store).clips["a"])).toBeUndefined();
  });

  it("gives new words moments in the time that the caption has after the same change", () => {
    const words = Array.from("一二三四五六", (text, index) => ({ text, time: String(index) }));
    const changed = (start: string, change: object) => {
      const store = withCaptions([["a", start, "6", "一二三四五六", { words }]]);
      done(store, "caption.update", { items: [{ id: "a", ...change }] });
      const list = wordsOf(main(store).clips["a"]) as typeof words;
      return list.map(({ text, time }) => `${text}@${time}`).join(" ");
    };
    expect(changed("0", { end: "2", text: "换了说法" })).toBe("换@0 了@0.5 说@1 法@1.5");
    expect(changed("0", { start: "4", text: "换了说法" })).toBe("换@4 了@4.5 说@5 法@5.5");
    expect(changed("0", { end: "9", text: "一二三四五六七八九" })).toMatch(
      / 六@5 七@6 八@7 九@8$/u,
    );
    // One that starts earlier has a clock that starts earlier.
    expect(changed("2", { start: "0", text: "一二三四五六七" })).toMatch(/^一@2 .* 六@7 七@7\.5$/u);
    // One that only moves takes its words along.
    expect(changed("0", { start: "3", end: "9", text: "一二三四五好" })).toMatch(/^一@0 .* 好@5$/u);
  });

  it("keeps the moments of words that a string of the string table says", () => {
    const words = [
      { text: "今天", time: "0" },
      { text: "去", time: "2.5" },
      { text: "爬山", time: "3" },
    ];
    const line = ["a", "0", "4", "", { text: { string: "hello" }, words }] as const;
    const store = withCaptions([line], [], {}, { hello: "今天去爬山" });
    done(store, "caption.update", { items: [{ id: "a", text: "今天去爬山" }] });
    expect(main(store).clips["a"]?.source).toEqual({ kind: "text", text: "今天去爬山", words });
    store.undo();
    done(store, "caption.update", { items: [{ id: "a", text: "明天去爬山" }] });
    expect(wordsOf(main(store).clips["a"])?.slice(-2)).toEqual(words.slice(1));
  });

  it("leaves words without moments without them in one that was merged", () => {
    const words = [
      { text: "好", time: "0" },
      { text: "的", time: "0.5" },
    ];
    const store = withCaptions([
      ["a", "0", "1", "好的", { words }],
      ["b", "1", "5", "然后我们接下来看看这个功能怎么用"],
    ]);
    done(store, "caption.merge", { clips: ["a", "b"] });
    for (const text of [
      "好的然后我们接下来看看这个功能怎么用\n",
      "好的然后我们接下来看看那个功能怎么用",
    ]) {
      done(store, "caption.update", { items: [{ id: "a", text }] });
      // Nothing is said any more where those begin.
      expect(wordsOf(main(store).clips["a"])).toEqual([...words, { text: "", time: "1" }]);
    }
  });

  it("changes nothing when one of them cannot be", () => {
    const store = two();
    const items = [
      { id: "b", text: "改了" },
      { id: "a", end: "3" },
    ];
    expect(failure(store, "caption.update", { items }).code).toBe("caption-overlap");
    expect(failure(store, "caption.update", { items: [{ id: "x", text: "" }] }).code).toBe(
      "not-found",
    );
  });
});

describe("caption.split and caption.merge", () => {
  it("cut after some characters, at the moment that goes with them", () => {
    const store = withCaptions([["a", "0", "4", "一二三四"]]);
    done(store, "caption.split", { clip: "a", after: "一" });
    expect(said(store)).toEqual(["0+1 一", "1+3 二三四"]);
  });

  it("cut where a word is said when words have moments", () => {
    const words = [
      { text: "一二", time: "0" },
      { text: "三四", time: "3" },
    ];
    const store = withCaptions([["a", "10", "4", "一二三四", { words }]]);
    const { id } = done(store, "caption.split", { clip: "a", after: "一二" });
    expect(said(store)).toEqual(["10+3 一二", "13+1 三四"]);
    // The second half reads its words on its own clock, which went on from the cut.
    const right = main(store).clips[id];
    expect(right?.offset).toBe("3");
    expect(wordsOf(right)).toEqual([words[1]]);
  });

  it("say what cannot be cut", () => {
    const store = withCaptions([["a", "0", "4", "一二三四"]]);
    const error = (params: object) => failure(store, "caption.split", { clip: "a", ...params });
    expect(error({}).params.rule).toBe("one-of");
    expect(error({ at: "1", after: "一" }).params.rule).toBe("one-of");
    expect(error({ after: "五" }).code).toBe("text-not-found");
    expect(error({ after: "四" }).params.rule).toBe("cut-outside");
    expect(error({ at: "4" }).params.rule).toBe("cut-outside");
  });

  it("give back what was cut when it is merged, also what a version says", () => {
    const words = [
      { text: "今天", time: "0" },
      { text: "讲黑洞", time: "1" },
      { text: "很重", time: "2.5" },
    ];
    const store = withCaptions(
      [["a", "5", "4", "今天讲黑洞，很重", { words, second: "Black holes, heavy" }]],
      [],
      { a: { text: "Today it is black holes" } },
    );
    const was = main(store).clips["a"];
    const { id } = done(store, "caption.split", { clip: "a", at: "7" });
    done(store, "caption.merge", { clips: [id, "a"] });
    expect(main(store).clips["a"]).toEqual(was);
    expect(Object.keys(main(store).clips)).toEqual(["a"]);
    expect(inEnglish(store)["a"].text).toBe("Today it is black holes");
  });

  it("give back what was cut with its pauses, wherever that was", () => {
    const words = [
      { text: "风", time: "0" },
      { text: "停了", time: "0.5" },
      { text: "", time: "1.5" },
      { text: "雨", time: "3" },
      { text: "还在下", time: "3.5" },
      { text: "", time: "5" },
    ];
    for (const at of ["5.25", "6", "6.5", "7", "8", "8.25", "9", "10", "10.75"]) {
      const store = withCaptions([["a", "5", "6", "风停了雨还在下", { words }]]);
      const was = main(store).clips["a"];
      const { id } = done(store, "caption.split", { clip: "a", at });
      done(store, "caption.merge", { clips: [id, "a"] });
      expect(main(store).clips["a"], at).toEqual(was);
    }
  });

  it("give back what was cut twice, with a pause before the word that a half got early", () => {
    const cases = [
      // Only where it is before the word does a pause at the same moment leave it lit.
      { times: ["0.2", "1", "1", "2"], cuts: ["0.5", "0.8"], back: ["甲", "乙", "丙"] },
      { times: ["0.5", "1.4", "1.9", "2.2"], cuts: ["1.3", "1.4"], back: ["甲", "", "乙", "丙"] },
    ] as const;
    for (const { times, cuts, back } of cases) {
      const words = ["甲", "", "乙", "丙"].map((text, index) => ({ text, time: times[index] }));
      const store = withCaptions([["a", "0", "3", "甲乙丙", { words }]]);
      const { id: b } = done(store, "caption.split", { clip: "a", at: cuts[0] });
      const { id: c } = done(store, "caption.split", { clip: b, at: cuts[1] });
      expect(["a", b, c].map((id) => textOf(main(store).clips[id]))).toEqual(["甲", "乙", "丙"]);
      done(store, "caption.merge", { clips: ["a", b, c] });
      const kept = words.filter(({ text }) => (back as readonly string[]).includes(text));
      expect(wordsOf(main(store).clips["a"])).toEqual(kept);
    }
  });

  describe("merged with words that have moments", () => {
    const merged = (a: object, b: object, [from, more]: readonly [string, object] = ["2", {}]) => {
      const store = withCaptions([
        ["a", "0", "2", "你好", a],
        ["b", from, "2", "再见", { ...b }],
      ]);
      if (Object.keys(more).length > 0) done(store, "clip.trim", { clip: "b", ...more });
      done(store, "caption.merge", { clips: ["a", "b"] });
      return wordsOf(main(store).clips["a"])?.map(({ text, time }) => `${text}@${time}`);
    };
    const hello = { words: [{ text: "你好", time: "0.5" }] };
    const bye = { words: [{ text: "再见", time: "0.25" }] };
    const paused = (list: typeof hello, ...times: readonly string[]) => ({
      words: [...list.words, ...times.map((time) => ({ text: "", time }))],
    });

    it("say nothing from the end of one until the next one is said", () => {
      expect(merged(hello, { words: [{ text: "再见", time: "0" }] })).toEqual([
        "你好@0.5",
        "再见@2",
      ]);
      expect(merged(hello, bye)).toEqual(["你好@0.5", "@2", "再见@2.25"]);
      expect(merged(hello, bye, ["3", {}])).toEqual(["你好@0.5", "@2", "再见@3.25"]);
      // It was over already.
      expect(merged(paused(hello, "1"), bye, ["3", {}])).toEqual(["你好@0.5", "@1", "再见@3.25"]);
      expect(merged({}, bye, ["3", {}])).toEqual(["再见@3.25"]);
      expect(merged({}, {}, ["3", {}])).toBeUndefined();
    });

    it("say nothing while the text of one without moments shows", () => {
      expect(merged(hello, {})).toEqual(["你好@0.5", "@2"]);
      expect(merged(hello, {}, ["3", {}])).toEqual(["你好@0.5", "@2"]);
      expect(merged(paused(hello, "1"), {})).toEqual(["你好@0.5", "@1"]);
      // The end of one that was cut is no other caption.
      const words = [{ text: "你好", time: "0.5" }];
      const store = withCaptions([["a", "0", "4", "你好世界", { words }]]);
      const was = main(store).clips["a"];
      const { id } = done(store, "caption.split", { clip: "a", at: "2" });
      expect(wordsOf(main(store).clips[id])).toBeUndefined();
      done(store, "caption.merge", { clips: ["a", id] });
      expect(main(store).clips["a"]).toEqual(was);
    });

    it("leave out pauses of the time that a caption does not show", () => {
      // It would end the word of the next one.
      expect(merged(paused(hello, "2.5"), bye)).toEqual(["你好@0.5", "@2", "再见@2.25"]);
      expect(merged(paused(hello, "2.5"), bye, ["3", {}])).toEqual(["你好@0.5", "@2", "再见@3.25"]);
      // It would end the word of the one before. What it ended was over from the start.
      const list = { words: [{ text: "再", time: "0" }, ...paused(bye, "0.5").words.slice(1)] };
      const later = { words: [...list.words, { text: "见", time: "1.5" }] };
      expect(merged(hello, later, ["2", { start: "3" }])).toEqual([
        "你好@0.5",
        "@2",
        "再@3",
        "@3",
        "见@3.5",
      ]);
      // After the last one nothing else is said, so it can be made longer again.
      expect(merged(hello, paused(bye, "2.5"))).toEqual(["你好@0.5", "@2", "再见@2.25", "@4.5"]);
    });

    it("light up no word in the time of another caption, of those that were trimmed", () => {
      const store = withCaptions([
        [
          "a",
          "0",
          "3",
          "一二三",
          { words: Array.from("一二三", (text, at) => ({ text, time: ["0", "1", "2.5"][at] })) },
        ],
        [
          "b",
          "3",
          "3",
          "四五六",
          { words: Array.from("四五六", (text, at) => ({ text, time: ["0", "0.5", "2"][at] })) },
        ],
      ]);
      done(store, "clip.trim", { clip: "a", end: "2" });
      done(store, "clip.trim", { clip: "b", start: "4" });
      done(store, "caption.merge", { clips: ["a", "b"] });
      expect(wordsOf(main(store).clips["a"])).toEqual(
        [
          ["一", "0"],
          ["二", "1"],
          ["三", "2"],
          ["", "2"],
          ["四", "4"],
          ["五", "4"],
          ["六", "5"],
        ].map(([text, time]) => ({ text, time })),
      );
    });
  });

  it("have the word lit at every moment that was, wherever the captions and their words lie", () => {
    const isThere = (clip: ClipState, at: number) =>
      at >= seconds(clip.start) && at < seconds(clip.start) + seconds(clip.duration);
    /** What the format says is being said: nothing in a pause, before the first word and in a gap. */
    const litAt = (captions: readonly ClipState[], at: number): string => {
      const clip = captions.find((one) => isThere(one, at));
      const zero = seconds(clip?.start ?? "0") - seconds(clip?.offset ?? "0");
      let lit = { text: "", time: -Infinity };
      for (const { text, time } of wordsOf(clip) ?? []) {
        const moment = zero + seconds(time);
        if (moment <= at && moment >= lit.time) lit = { text, time: moment };
      }
      return lit.text;
    };
    // None of them right where something starts.
    const moments = Array.from({ length: 400 }, (_, index) => index * 0.05 + 0.013);
    const characters = Array.from("甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥天地");
    for (let seed = 0; seed < 60; seed += 1) {
      const random = randomFrom(seed);
      let start = random.int(3);
      const lines = ["a", "b", "c"].map((id, index) => {
        const text = characters.slice(index * 8, index * 8 + 2 + random.int(6));
        const words: { text: string; time: string }[] = [];
        // In hundredths of a second.
        let time = random.chance(0.6) ? 0 : random.int(10) * 10;
        for (const character of random.chance(0.85) ? text : []) {
          words.push({ text: character, time: String(time / 100) });
          time += 10 + random.int(12) * 10;
          if (random.chance(0.25)) words.push({ text: "", time: String(time / 100 - 0.05) });
        }
        const [from, length] = [start, 2 + random.int(4)];
        start += length + (random.chance(0.4) ? 1 : 0);
        const source = words.length > 0 ? { words } : {};
        return [id, String(from), String(length), text.join(""), source] as const;
      });
      const store = withCaptions(lines);
      const captions = () => Object.values(main(store).clips);
      for (const clip of captions()) {
        const [from, to] = [seconds(clip.start), seconds(clip.start) + seconds(clip.duration)];
        const trim = (change: object) => done(store, "clip.trim", { clip: clip.id, ...change });
        if (random.chance(0.3)) trim({ end: String(to - 0.75) });
        if (random.chance(0.3)) trim({ start: String(from + 0.75) });
      }

      const before = captions();
      const whole = before[0] as ClipState;
      const at = seconds(whole.start) + (seconds(whole.duration) * (1 + random.int(8))) / 9;
      const { id } = done(store, "caption.split", { clip: "a", at: at.toFixed(2) });
      const halves = captions().filter((one) => one.id === "a" || one.id === id);
      for (const moment of moments) {
        // The word can be in the half that is not there.
        const own = textOf(halves.find((one) => isThere(one, moment)));
        const lit = litAt([whole], moment);
        const wanted = own.includes(lit) ? lit : "";
        expect(litAt(halves, moment), `${seed} cut at ${at}, ${moment}`).toBe(wanted);
      }
      done(store, "caption.merge", { clips: ["a", id] });
      expect(main(store).clips["a"], `${seed}, whole again`).toEqual(whole);

      done(store, "caption.merge", { clips: ["a", "b", "c"] });
      const after = captions();
      expect(
        moments.map((moment) => litAt(after, moment)),
        `${seed}, merged`,
      ).toEqual(moments.map((moment) => litAt(before, moment)));
    }
  });

  it("have a word of the second language once again that was too short to cut", () => {
    const store = withCaptions([["a", "0", "6", "你好世界朋友们", { second: "Hello!" }]]);
    const { id } = done(store, "caption.split", { clip: "a", at: "3" });
    const { id: third } = done(store, "caption.split", { clip: id, at: "4" });
    expect(said(store).every((line) => line.endsWith("| Hello!"))).toBe(true);
    done(store, "caption.merge", { clips: ["a", id, third] });
    expect(said(store)).toEqual(["0+6 你好世界朋友们 | Hello!"]);
  });

  it("keep a word that is there twice because people wrote it twice", () => {
    const store = withCaptions([
      ["a", "0", "2", "你好", { second: "Hello!" }],
      ["b", "2", "2", "你好啊", { second: "Hello!" }],
      ["c", "10", "2", "多谢大家", { second: "谢谢" }],
    ]);
    done(store, "caption.merge", { clips: ["a", "b"] });
    const { id } = done(store, "caption.split", { clip: "c", at: "11" });
    done(store, "caption.merge", { clips: ["c", id] });
    expect(said(store)).toEqual(["0+4 你好你好啊 | Hello! Hello!", "10+2 多谢大家 | 谢谢"]);
  });

  it("merge several with a gap, and only what is next to each other", () => {
    const store = withCaptions([
      ["a", "0", "1", "你好"],
      ["b", "2", "1", "世界"],
      ["c", "3", "1", "再见"],
    ]);
    const error = failure(store, "caption.merge", { clips: ["a", "c"] });
    expect(error).toMatchObject({ code: "not-adjacent", params: { why: "captions" } });
    done(store, "caption.merge", { clips: ["c", "a", "b"] });
    expect(said(store)).toEqual(["0+4 你好世界再见"]);
  });

  it("are for captions only", () => {
    const store = withCaptions([], [["v", "0", "4"]]);
    expect(failure(store, "caption.split", { clip: "v", at: "1" }).params.holds).toBe("caption");
  });
});

describe("caption.shift", () => {
  const three = () =>
    withCaptions([
      ["a", "1", "1", "一"],
      ["b", "2", "1", "二"],
      ["c", "5", "1", "三"],
    ]);

  it("moves a track, or the part of it from one moment to another", () => {
    const store = three();
    expect(done(store, "caption.shift", { track: "C1", by: "-0.5" }).moved).toHaveLength(3);
    expect(said(store)).toEqual(["0.5+1 一", "1.5+1 二", "4.5+1 三"]);
    done(store, "caption.shift", { track: "C1", by: "1", from: "1.5", to: "4" });
    expect(said(store)).toEqual(["0.5+1 一", "2.5+1 二", "4.5+1 三"]);
  });

  it("goes neither before zero nor over others", () => {
    const store = three();
    expect(failure(store, "caption.shift", { track: "C1", by: "-2" }).params.rule).toBe(
      "before-zero",
    );
    expect(failure(store, "caption.shift", { track: "C1", by: "3", to: "3" }).code).toBe(
      "caption-overlap",
    );
  });
});

describe("caption.replace", () => {
  it("changes a word wherever it is, and keeps moments of words", () => {
    const words = [
      { text: "爱因斯坦", time: "0" },
      { text: "说", time: "1" },
    ];
    const store = withCaptions([
      ["a", "0", "2", "爱因斯坦说", { words }],
      ["b", "2", "2", "你好", { second: "爱因斯坦" }],
      ["c", "4", "2", "别的"],
    ]);
    const { changed } = done(store, "caption.replace", { find: "爱因斯坦", with: "牛顿" });
    expect(changed.toSorted()).toEqual(["a", "b"]);
    expect(said(store)).toEqual(["0+2 牛顿说", "2+2 你好 | 牛顿", "4+2 别的"]);
    expect(wordsOf(main(store).clips["a"])).toEqual([{ ...words[0], text: "牛顿" }, words[1]]);
    expect(failure(store, "caption.replace", { find: "爱因斯坦", with: "" }).code).toBe(
      "text-not-found",
    );
  });

  it("keeps pauses, and none without a word", () => {
    const words = [
      { text: "爱因斯坦", time: "0" },
      { text: "", time: "1" },
      { text: "说", time: "2" },
      { text: "", time: "3" },
    ];
    const store = withCaptions([["a", "0", "4", "爱因斯坦说", { words }]]);
    done(store, "caption.replace", { find: "爱因斯坦", with: "牛顿" });
    expect(wordsOf(main(store).clips["a"])).toEqual([
      { text: "牛顿", time: "0" },
      ...words.slice(1),
    ]);
    done(store, "caption.replace", { find: "牛顿", with: "" });
    expect(wordsOf(main(store).clips["a"])).toEqual(words.slice(1));
    done(store, "caption.replace", { find: "说", with: "" });
    expect(wordsOf(main(store).clips["a"])).toBeUndefined();
  });

  it("takes signs of patterns as they are", () => {
    const store = withCaptions([["a", "0", "2", "价格 $1 (约)"]]);
    done(store, "caption.replace", { find: "$1 (", with: "$& (" });
    expect(textOf(main(store).clips["a"])).toBe("价格 $& (约)");
  });
});

describe("caption.import", () => {
  const SRT = `1
00:00:01,000 --> 00:00:03,020
甲说

2
00:00:03,000 --> 00:00:05,000
甲又说

3
00:00:04,000 --> 00:00:06,000
乙插话

4
00:00:09,000 --> 00:00:08,000
坏的
`;

  it("puts who speaks at the same time on another track, and says what was left out", () => {
    const store = withCaptions([]);
    const result = done(store, "caption.import", { text: SRT, start: "10" });
    expect(result).toMatchObject({ count: 3, skipped: [{ line: 14, why: "backwards" }] });
    expect(result.tracks).toHaveLength(2);
    expect(result.tracks[0]).toBe("C1");
    expect(said(store)).toEqual(["11+2 甲说", "13+2 甲又说"]);
    expect(said(store, result.tracks[1])).toEqual(["14+2 乙插话"]);
    store.undo();
    expect(captionTracks(store)).toHaveLength(1);
  });

  it("goes to a new track where the one there is not free", () => {
    const store = withCaptions([["old", "1", "3", "已经有的"]]);
    const text = "1\n00:00:01,000 --> 00:00:02,000\n新的\n";
    const { tracks } = done(store, "caption.import", { text });
    expect(tracks).not.toContain("C1");
    expect(said(store)).toEqual(["1+3 已经有的"]);
    expect(failure(store, "caption.import", { text, track: "C1" }).code).toBe("caption-overlap");
  });

  it("gives back the same file, to the letter", () => {
    const text = `1
00:00:01,001 --> 00:00:03,333
第一句
First

2
00:00:03,334 --> 00:01:05,999
第二句
Second
`;
    const store = withCaptions([]);
    done(store, "caption.import", { text });
    expect(said(store)[0]).toBe("1.001+2.332 第一句 | First");
    const back = writeSubtitles(subtitlesOf(store.getState(), main(store)), { format: "srt" });
    expect(back).toBe(text);
  });

  it("takes two hundred in two languages, in one step", () => {
    const store = withCaptions([]);
    const at = (second: number) =>
      `00:${String(Math.floor(second / 60)).padStart(2, "0")}:${String(second % 60).padStart(2, "0")},000`;
    const text = Array.from(
      { length: 200 },
      (_, index) =>
        `${index + 1}\n${at(index * 3)} --> ${at(index * 3 + 3)}\n第${index}句话\nLine number ${index}\n`,
    ).join("\n");
    expect(done(store, "caption.import", { text })).toMatchObject({ count: 200, tracks: ["C1"] });
    expect(said(store)).toHaveLength(200);
    expect(said(store)[199]).toBe("597+3 第199句话 | Line number 199");
    store.undo();
    expect(said(store)).toEqual([]);
  });

  it("says when it is no such file, or when there is none", () => {
    const store = withCaptions([]);
    expect(failure(store, "caption.import", { text: "你好" }).code).toBe("not-subtitles");
    expect(failure(store, "caption.import", { file: "a.srt" }).params.rule).toBe("one-of");
    expect(failure(store, "caption.import", { file: "a.srt", text: SRT }).params.rule).toBe(
      "one-of",
    );
  });
});

describe("caption.fromScript", () => {
  it("cuts a script and fills the time with it", () => {
    const store = withCaptions([]);
    const text = "你好。今天讲黑洞！它很重。";
    const { count } = done(store, "caption.fromScript", { text, start: "2", end: "8" });
    const captions = said(store);
    expect(count).toBe(3);
    expect(captions.map((line) => line.replace(/^\S+ /, "")).join("")).toBe(text);
    expect(captions[0]?.startsWith("2+")).toBe(true);
    const { from, to } = subtitlesOf(store.getState(), main(store)).at(-1)!;
    expect(Number(from.n) / Number(from.d)).toBeLessThan(8);
    expect(to).toEqual({ n: 8n, d: 1n });
  });

  it("makes one of every two lines where they are in two languages", () => {
    const store = withCaptions([]);
    const text = "原子很小。它几乎是空的。\nAtoms are small. They are mostly empty.\n再见\nBye";
    done(store, "caption.fromScript", { text, start: "0", end: "9" });
    expect(said(store).map((line) => line.replace(/^\S+ /, ""))).toEqual([
      "原子很小。它几乎是空的。 | Atoms are small. They are mostly empty.",
      "再见 | Bye",
    ]);
    store.undo();
    done(store, "caption.fromScript", { text, start: "0", end: "9", bilingual: false });
    expect(said(store).some((line) => line.includes("|"))).toBe(false);
  });

  it("does not go over what is there", () => {
    const store = withCaptions([["old", "3", "1", "已经有的"]]);
    const params = { text: "你好。", start: "2", end: "8" };
    expect(failure(store, "caption.fromScript", params).code).toBe("caption-overlap");
  });
});
