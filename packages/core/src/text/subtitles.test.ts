import { formatTime, parseTime } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { decodeSubtitles, readSubtitles, writeSubtitles } from "./subtitles.ts";

const read = (text: string, bilingual?: boolean) => {
  const { subtitles, ...rest } = readSubtitles(text, bilingual);
  return {
    ...rest,
    subtitles: subtitles.map(({ from, to, ...said }) => [formatTime(from), formatTime(to), said]),
  };
};
const texts = (text: string, bilingual?: boolean) =>
  readSubtitles(text, bilingual).subtitles.map(({ text: said, second }) =>
    second ? [said, second] : said,
  );

const PLAIN = `1
00:00:01,000 --> 00:00:03,500
第一句

2
00:00:03,500 --> 00:00:06,040
第二句
有两行
`;

describe("reading subtitles", () => {
  it("reads an SRT file", () => {
    expect(read(PLAIN)).toEqual({
      bilingual: false,
      skipped: [],
      subtitles: [
        ["1", "3.5", { text: "第一句" }],
        ["3.5", "6.04", { text: "第二句\n有两行" }],
      ],
    });
  });

  it("reads files of Windows and of old Macs, and a byte order mark", () => {
    expect(texts(`\u{feff}${PLAIN.replaceAll("\n", "\r\n")}`)).toEqual([
      "第一句",
      "第二句\n有两行",
    ]);
    expect(texts(PLAIN.replaceAll("\n", "\r"))).toEqual(["第一句", "第二句\n有两行"]);
  });

  it("reads one without numbers, and one without empty lines", () => {
    expect(
      texts("00:00:01,000 --> 00:00:02,000\n一\n\n00:00:02,000 --> 00:00:03,000\n二\n"),
    ).toEqual(["一", "二"]);
    expect(
      texts("1\n00:00:01,000 --> 00:00:02,000\n一\n2\n00:00:02,000 --> 00:00:03,000\n二"),
    ).toEqual(["一", "二"]);
  });

  it("keeps a number that somebody says", () => {
    expect(
      texts("1\n00:00:01,000 --> 00:00:02,000\n倒数\n10\n\n2\n00:00:02,000 --> 00:00:03,000\n9\n"),
    ).toEqual(["倒数\n10", "9"]);
  });

  it("takes marks out, and leaves signs that are none", () => {
    expect(
      texts(
        '1\n00:00:01,000 --> 00:00:02,000\n<i>斜体</i> <font color="#fff">白</font>\n\n2\n00:00:02,000 --> 00:00:03,000\n{\\an8}上面 a < b > c\n',
      ),
    ).toEqual(["斜体 白", "上面 a < b > c"]);
  });

  it("reads times as other programs write them", () => {
    expect(
      read("1\n0:0:1.5 --> 0:0:2,25 X1:40 X2:600\n一\n\n2\n00:03 --> 00:04\n二").subtitles.map(
        (one) => one.slice(0, 2),
      ),
    ).toEqual([
      ["1.5", "2.25"],
      ["3", "4"],
    ]);
  });

  it("reads WebVTT with settings, names, notes and styles", () => {
    const vtt = `WEBVTT - 标题

STYLE
::cue { color: red }

NOTE 说明

intro
00:01.000 --> 00:02.500 align:start position:0%
<v 小明>你好 &amp; 再见

00:00:03.000 --> 00:00:04.000
a &lt; b <00:00:03.500>c
`;
    expect(read(vtt).subtitles).toEqual([
      ["1", "2.5", { text: "你好 & 再见" }],
      ["3", "4", { text: "a < b c" }],
    ]);
  });

  it("sees that a file has two languages", () => {
    const two = `1
00:00:01,000 --> 00:00:02,000
你好
Hello

2
00:00:02,000 --> 00:00:03,000
再见
Goodbye
`;
    expect(texts(two)).toEqual([
      ["你好", "Hello"],
      ["再见", "Goodbye"],
    ]);
    expect(texts(two, false)).toEqual(["你好\nHello", "再见\nGoodbye"]);
    const same = "1\n00:00:01,000 --> 00:00:02,000\nHallo\nHello\n";
    expect(texts(same)).toEqual(["Hallo\nHello"]);
    expect(texts(same, true)).toEqual([["Hallo", "Hello"]]);
  });

  it("leaves out what is broken, says where, and reads the rest", () => {
    const broken = `1
00:00:01,000 --> 00:99:02,000
坏的时间

2
00:00:02,000 --> 00:00:03,000

3
00:00:05,000 --> 00:00:04,000
倒着

4
00:00:06,000 --> 00:00:07,000
好的
`;
    expect(read(broken)).toEqual({
      bilingual: false,
      skipped: [
        { line: 2, why: "time" },
        { line: 6, why: "empty" },
        { line: 9, why: "backwards" },
      ],
      subtitles: [["6", "7", { text: "好的" }]],
    });
  });

  it("keeps what people say about times", () => {
    for (const line of [
      "比分 1:0 -> 2:0",
      "上午 9:00 -> 10:00",
      "9:30 --> 10:00 开会",
      "9:30 --> 10:00",
      "9：30 → 10：00",
    ]) {
      const file = PLAIN.replace("第一句", line).replace("第二句", `比赛时间安排\n${line}`);
      expect(texts(file), line).toEqual([line, `比赛时间安排\n${line}\n有两行`]);
      const from = parseTime("1");
      const to = parseTime("2");
      const said = [
        { from, to, text: line },
        { from: to, to: parseTime("3"), text: `说\n${line}` },
      ];
      for (const format of ["srt", "vtt"] as const) {
        const again = readSubtitles(writeSubtitles(said, { format }));
        expect(again, `${format} ${line}`).toEqual({
          subtitles: said,
          skipped: [],
          bilingual: false,
        });
      }
    }
  });

  it("reads times with signs of Chinese typing, and with other arrows", () => {
    for (const line of [
      "00：00：04,000 --> 00：00：05，000",
      "00:00:04,000 —> 00:00:05,000",
      "00:00:04,000 → 00:00:05,000",
      "00:00:04, 000 --> 00:00:05, 000",
      "００:００:０４,０００ ——> 00∶00∶05.000",
    ]) {
      for (const gap of ["\n\n", "\n"]) {
        const file = `1\n00:00:01,000 --> 00:00:02,000\n第一句${gap}2\n${line}\n第二句\n`;
        expect(read(file), line).toEqual({
          bilingual: false,
          skipped: [],
          subtitles: [
            ["1", "2", { text: "第一句" }],
            ["4", "5", { text: "第二句" }],
          ],
        });
      }
    }
  });

  it("says which times it cannot read, and leaves them out of the subtitle before", () => {
    for (const line of [
      "00:00:0x,000 --> 00:00:05,000",
      "00:00:04,000 --> 00:00:05,000 第二句",
      "00:00:04,000,1 → 00:00:05,000",
    ]) {
      for (const gap of ["\n\n", "\n"]) {
        const file = `1\n00:00:01,000 --> 00:00:02,000\n第一句${gap}2\n${line}\n第二句\n`;
        expect(read(file), line).toEqual({
          bilingual: false,
          skipped: [{ line: gap === "\n" ? 5 : 6, why: "time" }],
          subtitles: [["1", "2", { text: "第一句" }]],
        });
      }
    }
  });

  it("keeps a number that is all a subtitle says in a file without numbers", () => {
    expect(
      texts(
        "00:00:01,000 --> 00:00:02,000\n2024\n00:00:02,000 --> 00:00:03,000\n2025\n00:00:03,000 --> 00:00:04,000\n今年\n",
      ),
    ).toEqual(["2024", "2025", "今年"]);
    // With numbers, it is the one of the next.
    expect(
      read("1\n00:00:01,000 --> 00:00:02,000\n2\n00:00:02,000 --> 00:00:03,000\n二\n").skipped,
    ).toEqual([{ line: 2, why: "empty" }]);
  });

  it("puts them in order, and finds nothing in another file", () => {
    expect(
      texts("1\n00:00:05,000 --> 00:00:06,000\n后\n\n2\n00:00:01,000 --> 00:00:02,000\n先"),
    ).toEqual(["先", "后"]);
    expect(read('{"a": 1} --> x')).toEqual({ bilingual: false, skipped: [], subtitles: [] });
  });
});

describe("the letters of a file", () => {
  it("are UTF-8, GB18030, or what it says itself", () => {
    const text = "字幕";
    const utf16 = Uint8Array.from([0xff, 0xfe, 0x57, 0x5b, 0x55, 0x5e]);
    expect(decodeSubtitles(new TextEncoder().encode(text))).toBe(text);
    expect(decodeSubtitles(Uint8Array.from([0xd7, 0xd6, 0xc4, 0xbb]))).toBe(text);
    expect(decodeSubtitles(utf16)).toBe(text);
    // Big5, which only somebody who knows can say.
    expect(decodeSubtitles(Uint8Array.from([0xa6, 0x72, 0xb9, 0xf5]), "big5")).toBe(text);
    expect(decodeSubtitles(new Uint8Array([1]), "no-such")).toBeUndefined();
  });
});

describe("writing subtitles", () => {
  const { subtitles } = readSubtitles(PLAIN);

  it("gives back the file that was read, to the letter", () => {
    expect(writeSubtitles(subtitles, { format: "srt" })).toBe(PLAIN);
    const vtt = writeSubtitles(subtitles, { format: "vtt" });
    expect(vtt.startsWith("WEBVTT\n\n00:00:01.000 --> 00:00:03.500\n第一句\n\n")).toBe(true);
    expect(readSubtitles(vtt).subtitles).toEqual(subtitles);
  });

  it("writes a stretch with its start as zero", () => {
    expect(
      writeSubtitles(subtitles, { format: "srt", from: parseTime("3"), to: parseTime("5") }),
    ).toBe(
      "1\n00:00:00,000 --> 00:00:00,500\n第一句\n\n2\n00:00:00,500 --> 00:00:02,000\n第二句\n有两行\n",
    );
  });

  it("writes one language or both, and leaves out those that have nothing to say in it", () => {
    const two = [
      { ...subtitles[0]!, text: "你好\n\n啊", second: "a < b" },
      { ...subtitles[1]!, text: "再见" },
    ];
    expect(writeSubtitles(two, { format: "srt", which: "second" })).toBe(
      "1\n00:00:01,000 --> 00:00:03,500\na < b\n",
    );
    expect(writeSubtitles(two, { format: "srt" })).toContain("你好\n啊\na < b\n");
    expect(writeSubtitles(two, { format: "vtt" })).toContain("a &lt; b");
    expect(writeSubtitles(two, { format: "srt", which: "text" })).not.toContain("a < b");
  });
});
