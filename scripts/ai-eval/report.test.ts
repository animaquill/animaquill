import { describe, expect, it } from "vitest";
import { errorsIn, issuesIn, tableOf, type TaskResult } from "./report.ts";

const result = (more: Partial<TaskResult> = {}): TaskResult => ({
  task: "sky",
  title: "15 秒科普",
  model: "m",
  ok: true,
  checks: [{ name: "长 13–17 秒", ok: true }],
  rounds: 5,
  calls: 7,
  failed: 0,
  input: 12_000,
  cached: 0,
  output: 900,
  seconds: 40,
  picture: "sky.png",
  ...more,
});

describe("the table of a run", () => {
  it("has a line for each task, and says what did not hold", () => {
    const table = tableOf([
      result(),
      result({
        task: "path",
        title: "沿路径",
        ok: false,
        checks: [{ name: "长 5 秒", ok: false, found: "10 秒" }],
      }),
    ]);
    expect(table).toContain("1 / 2 成");
    expect(table).toContain("path：长 5 秒，实际10 秒");
  });

  it("counts a task that left no result as not done, and tells what nothing measured", () => {
    const unmeasured = { name: "画面检查没有问题", ok: true, unmeasured: true } as const;
    const table = tableOf([result({ checks: [unmeasured] })], [], ["sky", "sound"]);
    expect(table).toContain("1 / 2 成");
    expect(table).toMatch(/^sound\s+没跑完$/m);
    expect(table).toContain("不能算过的核对：\n  sky：画面检查没有问题");
  });

  it("sets each number against the last run", () => {
    const table = tableOf([result()], [result({ ok: false, rounds: 8, input: 11_000 })]);
    expect(table).toContain("成（上次没成）");
    expect(table).toContain("5 (-3)");
    expect(table).toContain("12,000 (+1,000)");
  });
});

describe("what the tools say is wrong", () => {
  it("is read from their results", () => {
    expect(errorsIn("2 problems\nE scene-error scenes/a\nW unused b")).toEqual([
      "E scene-error scenes/a",
    ]);
    expect(issuesIn("code problems: none\npicture issues:\n- t=1 a\n- t=2 b\nframe 1")).toEqual([
      "- t=1 a",
      "- t=2 b",
    ]);
    expect(issuesIn("code problems: none\npicture issues: none")).toEqual([]);
    expect(issuesIn("frame 1 of 2")).toBeUndefined();
  });
});
