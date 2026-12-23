import { ProjectStore } from "@animaquill/core";
import { createProject } from "@animaquill/schema";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import zhCN from "../i18n/zh-CN.json";
import {
  canTakeFileOf,
  fileProblemText,
  freeName,
  importNews,
  type ImportReport,
} from "./import-report.ts";

/** Chinese as people read it, for the words of this file. */
const t = ((key: string, words: Record<string, unknown> = {}) => {
  const text = key
    .split(".")
    .reduce<unknown>((part, name) => (part as Record<string, unknown>)?.[name], zhCN);
  if (typeof text !== "string") throw new Error(`No words for ${key}`);
  return text.replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) => String(words[name]));
}) as unknown as TFunction;

const report = (changes: Partial<ImportReport>): ImportReport => ({
  added: [],
  known: [],
  restored: [],
  sameName: [],
  silent: [],
  failed: [],
  ...changes,
});
const file = (name: string) => ({ id: name, name });

describe("what people read about the files they brought in", () => {
  it("is nothing where all of it just came in", () => {
    expect(importNews(t, report({ added: [file("一.mp4")] }))).toBeUndefined();
  });

  it("says why, and what to do, for one", () => {
    const news = importNews(
      t,
      report({
        failed: [
          {
            name: "采访.avi",
            problem: { reason: "format", format: "AVI", kind: "video" },
          },
        ],
      }),
    );
    expect(news).toEqual({
      message: "“采访.avi”是 AVI 格式，这个浏览器读不了。转成 MP4（H.264）再导入。",
      details: [],
    });
  });

  it("is one line for many, with each of them for who looks", () => {
    const news = importNews(
      t,
      report({
        added: [file("好的.mp4")],
        known: [{ ...file("旧的.png"), file: "旧的.png" }],
        failed: [
          { name: "a.docx", problem: { reason: "type" } },
          { name: "b.mp4", problem: { reason: "broken" } },
          { name: "c.mov", problem: { reason: "codec", track: "video", codec: "ProRes" } },
        ],
      }),
    );
    expect(news?.message).toBe("导入了 1 个文件，3 个没导入，1 个本来就有。");
    expect(news?.details.map(({ name }) => name)).toEqual(["a.docx", "b.mp4", "c.mov", "旧的.png"]);
    expect(news?.details[2]?.text).toContain("ProRes");
  });

  it("has words for everything that can go wrong", () => {
    for (const reason of ["type", "broken", "too-large", "not-kept", "not-read"] as const)
      expect(fileProblemText(t, { reason })).not.toBe("");
    for (const why of ["too-long", "full", "folder", "other"] as const)
      expect(fileProblemText(t, { reason: "not-copied", why })).toContain("复制");
    for (const reason of ["empty-folder", "not-fetched"] as const)
      expect(fileProblemText(t, { reason })).not.toBe("");
  });
});

describe("the file of another asset", () => {
  const store = ProjectStore.create(createProject({ name: "换文件" }));
  const run = (type: string, params: object) =>
    expect(store.execute({ type, params } as never)).toMatchObject({ ok: true });
  for (const [id, kind, info] of [
    ["film", "video", { duration: "4", hasAudio: true }],
    ["take", "video", { duration: "4", hasAudio: true }],
    ["silent", "video", { duration: "4", hasAudio: false }],
    ["voice", "audio", { duration: "4" }],
  ] as const)
    run("asset.add", { id, asset: { kind, path: `assets/${id}`, info } });
  const can = (asset: string, by: string) => canTakeFileOf(store.getState(), asset, by);

  it("goes in its place only where it is the same kind of media", () => {
    expect(can("film", "take")).toBe(true);
    expect(can("film", "voice")).toBe(false);
    expect(can("voice", "film")).toBe(false);
    expect(can("film", "gone")).toBe(false);
  });

  it("needs sound where clips play the sound of the video", () => {
    expect(can("film", "silent")).toBe(true);
    const timeline = store.getState().manifest.timelines[0] as string;
    run("track.add", { timeline, id: "sound", kind: "audio" });
    const source = { kind: "audio", media: { asset: "film" } };
    run("clip.add", { timeline, track: "sound", start: "0", duration: "4", source });
    expect(can("film", "silent")).toBe(false);
    expect(can("film", "take")).toBe(true);
  });
});

describe("a name nothing else has", () => {
  it("counts up before the extension", () => {
    expect(freeName("片头.mp4", new Set())).toBe("片头.mp4");
    expect(freeName("片头.mp4", new Set(["片头.mp4", "片头 (2).mp4"]))).toBe("片头 (3).mp4");
    expect(freeName("README", new Set(["README"]))).toBe("README (2)");
  });
});
