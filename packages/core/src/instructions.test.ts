import { describe, expect, it } from "vitest";
import { INSTRUCTIONS_START, projectNotes, withProjectNotes } from "./instructions.ts";

describe("the notes of a project in AGENTS.md", () => {
  it("are what stands below the heading, and nothing in a new project", () => {
    expect(projectNotes(undefined)).toBe("");
    expect(projectNotes(INSTRUCTIONS_START)).toBe("");
    const file = withProjectNotes(undefined, "深蓝底，白字\n标题 96 像素");
    expect(file.startsWith("# ")).toBe(true);
    expect(projectNotes(file)).toBe("深蓝底，白字\n标题 96 像素");
    expect(projectNotes(withProjectNotes(file, ""))).toBe("");
  });

  it("are the whole of a file people wrote without the heading", () => {
    expect(projectNotes("只用圆角\n")).toBe("只用圆角");
    expect(withProjectNotes("只用圆角\n", "只用直角").trim()).toBe("只用直角");
  });
});
