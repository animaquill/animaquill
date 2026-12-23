import { describe, expect, it } from "vitest";
import { openSample, testHost, toolsOn } from "./test-support.ts";

/** What AI does with captions, from many at once to files, as it sees it. */

const edit = (tools: ReturnType<typeof toolsOn>, ...operations: object[]) =>
  tools.call("aq_edit", { operations });

const SRT = `1
00:00:00,000 --> 00:00:01,500
第一句
First

2
00:00:01,500 --> 00:00:03,000
第二句
Second

3
00:00:05,000 --> 00:00:04,000
坏的
Bad
`;

/** A host with files in the folder of its project. */
function withFiles(files: Record<string, Uint8Array>) {
  const host = testHost(openSample());
  const asked: string[] = [];
  return {
    asked,
    tools: toolsOn({
      ...host,
      readFile: async (path) => {
        asked.push(path);
        return files[path];
      },
    }),
    host,
  };
}

const utf8 = (text: string) => new TextEncoder().encode(text);

describe("captions for AI", () => {
  it("writes sixty at once, and reads them back with every word", async () => {
    const tools = toolsOn();
    const items = Array.from({ length: 60 }, (_, index) => ({
      start: String(10 + index * 0.25),
      text: `第${index}句话`,
    }));
    const added = await edit(tools, { op: "caption.add", timeline: "main", items });
    expect(added.isError).toBeFalsy();
    expect(added.text).toMatch(/added 60 captions on track_captions: .+ and 50 more/);
    const list = await tools.call("aq_timeline_read", { tracks: ["track_captions"] });
    expect(list.text).toContain("captions 1-61 of 61 on track_captions, by start:");
    expect(list.text).toMatch(/clip_\w+ 10\.\.10\.25 "第0句话"/);
    expect(list.text).toContain('"第59句话"');
  });

  it("lists captions after the other clips, a hundred at a time", async () => {
    const tools = toolsOn();
    const items = Array.from({ length: 150 }, (_, index) => ({
      start: String(10 + index * 0.1),
      text: `句${index}`,
    }));
    await edit(tools, { op: "caption.add", timeline: "main", items });
    const list = await tools.call("aq_timeline_read");
    expect(list.text).toContain("and then 151 captions on track_captions");
    const shown = list.text.split("\n").filter((line) => /"句\d+"/.test(line));
    expect(shown.length).toBeGreaterThan(90);
    expect(shown.length).toBeLessThanOrEqual(100);
  });

  it("imports a file of the project folder, and says what it left out", async () => {
    const { tools, asked } = withFiles({ "subs/a.srt": utf8(SRT) });
    const result = await edit(tools, {
      op: "caption.import",
      timeline: "main",
      file: "./subs/a.srt",
      start: "10",
    });
    expect(asked).toEqual(["subs/a.srt"]);
    expect(result.text).toContain("added 2 captions on track_captions");
    expect(result.text).toContain("left out 1 of the file: line 12: it ends before it starts");
    const list = await tools.call("aq_timeline_read", { from: "10" });
    expect(list.text).toContain('"第一句" second="First"');
  });

  it("refuses files that are not there, not in the folder or no subtitles, and writes nothing", async () => {
    const { tools, asked, host } = withFiles({ "a.txt": utf8("你好"), "b.bin": utf8("") });
    const before = host.store()?.getState();
    const text = async (file: string, more = {}) => {
      tools.caller.beginAnswer();
      return (await edit(tools, { op: "caption.import", timeline: "main", file, ...more })).text;
    };
    expect(await text("c.srt")).toContain('there is no file "c.srt" in the project folder');
    for (const path of ["../c.srt", "/etc/passwd", "a/../../b", "C:\\a.srt", "a\\..\\b"]) {
      expect(await text(path)).toContain("is not a path in the project folder");
    }
    expect(asked).toEqual(["c.srt"]);
    expect(await text("a.txt")).toContain("error not-subtitles");
    expect(await text("b.bin")).toContain("is empty");
    expect(await text("a.txt", { text: SRT })).toContain("Exactly one of text and file");
    expect(await text("a.txt", { encoding: "no-such" })).toContain("not in the encoding");
    expect(host.store()?.getState()).toBe(before);
    const online = await edit(toolsOn(), { op: "caption.import", timeline: "main", file: "a.srt" });
    expect(online.text).toContain("text takes what the file says");
  });

  it("gives the captions of a stretch as a file", async () => {
    const tools = toolsOn();
    await edit(tools, { op: "caption.import", timeline: "main", text: SRT, start: "10" });
    const file = await tools.call("aq_timeline_read", { as: "srt", from: "10", to: "12" });
    expect(file.text).toContain("srt of timeline main");
    expect(file.text).toContain("1\n00:00:00,000 --> 00:00:01,500\n第一句\nFirst\n");
    expect(file.text).toContain("2\n00:00:01,500 --> 00:00:02,000\n第二句\nSecond");
    const second = await tools.call("aq_timeline_read", { as: "vtt", which: "second", from: "10" });
    expect(second.text).toContain("WEBVTT\n\n00:00:00.000 --> 00:00:01.500\nFirst\n");
    expect(second.text).not.toContain("第一句");
  });

  it("says which captions went with the time that others left", async () => {
    const tools = toolsOn();
    await edit(tools, {
      op: "caption.add",
      timeline: "main",
      items: [{ start: "12", end: "13", text: "会没的" }],
    });
    await tools.call("aq_timeline_read");
    const result = await edit(tools, {
      op: "timeline.removeRange",
      timeline: "main",
      from: "11",
      to: "14",
      tracks: ["track_captions"],
      ripple: true,
    });
    expect(result.isError).toBeFalsy();
    const list = await tools.call("aq_timeline_read");
    expect(list.text).not.toContain("会没的");
  });

  it("says every overlap of a batch at once", async () => {
    const tools = toolsOn();
    const result = await edit(tools, {
      op: "caption.add",
      timeline: "main",
      items: [
        { start: "10", end: "12", text: "一" },
        { start: "11", end: "13", text: "二" },
        { start: "12", end: "14", text: "三" },
      ],
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("caption-overlap");
    expect(result.text).toContain("items.0");
    expect(result.text).toContain("items.2");
  });
});
