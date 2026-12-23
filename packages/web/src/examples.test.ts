import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { examplesIndex } from "./examples.ts";

const made: string[] = [];
afterEach(() => {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folderOf(files: Record<string, string>): string {
  const folder = mkdtempSync(join(tmpdir(), "aq-examples-"));
  made.push(folder);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return folder;
}

const about = (name: string, order?: number) =>
  JSON.stringify({ kind: "example", name, order, cover: "cover.webp" });

describe("the index of the examples", () => {
  test("lists each with the files of its project, in their order", () => {
    const folder = folderOf({
      "README.md": "",
      "b/example.json": about("乙", 1),
      "b/project/animaquill.json": "{}",
      "a/example.json": about("甲", 2),
      "a/cover.webp": "",
      "a/project/animaquill.json": "{}",
      "a/project/.DS_Store": "",
      "a/project/scenes/s/index.html": "",
    });
    expect(examplesIndex(folder)).toEqual({
      version: 1,
      examples: [
        { id: "b", kind: "example", name: "乙", cover: "cover.webp", files: ["animaquill.json"] },
        {
          id: "a",
          kind: "example",
          name: "甲",
          cover: "cover.webp",
          files: ["animaquill.json", "scenes/s/index.html"],
        },
      ],
    });
  });

  test("is there with nothing in it too", () => {
    expect(examplesIndex(folderOf({ "README.md": "" })).examples).toEqual([]);
  });
});
