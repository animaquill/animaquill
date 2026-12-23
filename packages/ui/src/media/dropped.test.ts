import { afterEach, describe, expect, it, vi } from "vitest";
import { droppedFiles, pictureFrom, pictureName } from "./dropped.ts";

const fileEntry = (name: string) => ({
  name,
  isDirectory: false,
  file: (resolve: (file: File) => void) => resolve(new File([name], name)),
});
const folderEntry = (name: string, parts: readonly (readonly unknown[])[]) => ({
  name,
  isDirectory: true,
  createReader: () => {
    const left = [...parts];
    return { readEntries: (resolve: (part: unknown) => void) => resolve(left.shift() ?? []) };
  },
});
const drop = (files: readonly File[], entries: readonly unknown[]) =>
  ({
    files,
    items: entries.map((entry) => ({ webkitGetAsEntry: () => entry })),
  }) as unknown as DataTransfer;

describe("what people drop from the system", () => {
  it("is every file a project can use, also in folders within folders", async () => {
    const inner = folderEntry("里面", [[fileEntry("深.png")]]);
    // The browser hands out what is in a folder in parts.
    const outer = folderEntry("素材", [
      [fileEntry("一.mp4"), fileEntry("说明.txt")],
      [fileEntry("二.wav"), inner],
    ]);
    const loose = new File(["三"], "三.mov");
    const found = await droppedFiles(
      drop([loose, new File([], "素材")], [fileEntry("三.mov"), outer]),
    );
    expect(found.files?.map(({ name }) => name)).toEqual(["三.mov", "一.mp4", "二.wav", "深.png"]);
    expect(found.failed).toEqual([]);
  });

  it("says so of a folder with nothing to use in it", async () => {
    const found = await droppedFiles(
      drop([new File([], "文档")], [folderEntry("文档", [[fileEntry("稿子.docx")]])]),
    );
    expect(found).toEqual({
      files: [],
      failed: [{ name: "文档", problem: { reason: "empty-folder" } }],
    });
  });
});

describe("a picture dragged from a page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is called what its address says, with the extension of what it is", () => {
    const name = (address: string, type = "image/jpeg") => pictureName(address, type, "网页图片");
    expect(name("https://example.com/a/%E5%B1%B1.png?w=200")).toBe("山.jpg");
    expect(name("https://example.com/")).toBe("网页图片.jpg");
    expect(name("data:image/png;base64,AAAA", "image/png")).toBe("网页图片.png");
  });

  it("comes in as a file, or says that the page does not let it go", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async () => {
      return new Response(new Blob(["图"], { type: "image/png" }));
    });
    const got = await pictureFrom("https://example.com/猫.png", "网页图片");
    expect(got.files?.map(({ name, type }) => [name, type])).toEqual([["猫.png", "image/png"]]);
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("CORS")));
    expect((await pictureFrom("https://example.com/猫.png", "网页图片")).failed).toEqual([
      { name: "猫", problem: { reason: "not-fetched" } },
    ]);
  });
});
