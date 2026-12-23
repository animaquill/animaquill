import type { ToolCallEntry, ToolEntry } from "@animaquill/agent";
import { describe, expect, it } from "vitest";
import { plainTranslate } from "../i18n/failures.ts";
import {
  approvalText,
  argFields,
  heldWhy,
  timeText,
  toolErrorCode,
  toolSummary,
  type Names,
  type Say,
} from "./toolSummary.ts";

const say: Say = (key, options) => {
  const text = plainTranslate(key, options);
  return text === key && typeof options?.defaultValue === "string" ? options.defaultValue : text;
};
const names: Names = {
  timeline: (id) => (id === undefined || id === "main" ? "正片" : undefined),
  object: (id) => ({ clip_open: "开场", clip_city: "城市" })[id],
};
const call = (name: string, args: Record<string, unknown>): ToolCallEntry => ({
  id: "c",
  name,
  args,
});
const result = (data: Record<string, unknown>, ok = true, text = ""): ToolEntry => ({
  role: "tool",
  call: "c",
  name: "x",
  ok,
  text,
  at: 0,
  data,
});
const line = (name: string, args: Record<string, unknown>, done?: ToolEntry) =>
  toolSummary(say, call(name, args), done, names);

describe("the line of a call of a tool", () => {
  it("says what was exported, and how far it is", () => {
    expect(line("aq_export", { preset: "vertical", name: "预告" })).toBe("预告 · 竖屏");
    expect(line("aq_export", {})).toBe("");
    expect(line("aq_export", { action: "check" })).toBe("检查成片");
    const report = (value: Record<string, unknown>) =>
      line("aq_export", {}, result({ export: { action: "start", report: value } }));
    const file = { path: "exports/预告.mp4", width: 1080, height: 1920, seconds: 92.4 };
    expect(report({ status: "running", name: "预告", done: 0.347 })).toBe("预告 · 34%");
    expect(report({ status: "done", done: 1, file: { ...file, bytes: 86_400_000 } })).toBe(
      "预告.mp4 · 1080×1920 · 1:32 · 86 MB",
    );
    const issues = [{ kind: "black", from: 0, to: 2 }];
    expect(report({ status: "done", done: 1, check: { issues } })).toBe("找到 1 处要看的");
    expect(approvalText(say, result({ approved: "once" }))).toBe("允许了");
  });

  it("says what each of the twelve tools did, without JSON", () => {
    expect(line("aq_project_status", {})).toBe("");
    expect(line("aq_selection_read", { at: "now" })).toBe("现在的");
    expect(line("aq_selection_read", { at: "sent" })).toBe("最新一条消息发出时的");
    expect(line("aq_selection_read", { at: "sent", messages_back: 2 })).toBe(
      "往前第 2 条消息发出时的",
    );
    // Once it ran, by the first words of the message, as the result named it.
    expect(
      line(
        "aq_selection_read",
        { at: "sent", messages_back: 1 },
        result({ message: "把开场放慢…" }),
      ),
    ).toBe("「把开场放慢…」发出时的");
    expect(line("aq_selection_read", {})).toBe("");
    expect(line("aq_timeline_read", { from: "50", to: "62" })).toBe("正片 0:50–1:02");
    expect(line("aq_timeline_read", { timeline: "tl_b", tracks: ["v1", "v2"] })).toBe(
      "tl_b · 2 条轨道",
    );
    expect(line("aq_object_read", { ids: ["clip_open"] })).toBe("「开场」");
    expect(line("aq_object_read", { ids: ["clip_open", "clip_city", "clip_x"] })).toBe(
      "「开场」、「城市」 等 3 个",
    );
    expect(line("aq_search", { query: "标题", kinds: ["clip"] })).toBe("「标题」 · 片段");
    expect(line("aq_file_read", { path: "scenes/title/main.js" })).toBe("main.js");
    expect(line("aq_guide", { topic: "ops/clip.move" })).toBe("ops/clip.move");
    expect(
      line("aq_edit", { summary: "加黑场和淡出", operations: [{ op: "clip.add" }, { op: "x" }] }),
    ).toBe("加黑场和淡出 · 2 个操作");
    expect(line("aq_edit", { dry_run: true, operations: [{ op: "clip.add" }] })).toBe(
      "试运行 · 1 个操作",
    );
    const lines = result({
      changes: [{ kind: "file", id: "f", lines: { added: 12, removed: 3 } }],
    });
    expect(line("aq_file_edit", { path: "scenes/title/main.js" }, lines)).toBe("main.js +12 −3 行");
    expect(line("aq_file_write", { path: "code/util.js" }, lines)).toBe("util.js +12 −3 行");
    expect(line("aq_check_run", {}, result({ problems: [{}, {}, {}] }))).toBe("3 个问题");
    expect(line("aq_check_run", {}, result({ problems: [] }))).toBe("通过");
    expect(line("aq_check_run", {}, result({ problems: [], notRun: 2 }))).toBe("2 个没跑成");
    expect(line("aq_check_run", {})).toBe("");
    expect(line("aq_propose", { question: "标题用哪种颜色？冷一点还是暖一点？" })).toBe(
      "标题用哪种颜色？",
    );
    expect(line("project_overview", {})).toBe("");
  });

  it("writes times of the tools as people read them", () => {
    expect([timeText("0"), timeText("75.5"), timeText("1:20"), timeText(undefined)]).toEqual([
      "0:00",
      "1:15.5",
      "1:20",
      undefined,
    ]);
  });

  it("shows arguments as name and value, an operation by its name and object", () => {
    const fields = argFields({
      summary: "加黑场",
      operations: [
        { op: "clip.add", track: "v1", start: "0" },
        { op: "clip.update", id: "clip_open", properties: { opacity: 0 } },
      ],
      dry_run: false,
      base: { a: 1 },
    });
    expect(fields).toEqual([
      { key: "summary", value: "加黑场", multiline: false },
      { key: "operations", value: "clip.add v1\nclip.update clip_open", multiline: true },
      { key: "dry_run", value: "false", multiline: false },
      { key: "base", value: '{"a":1}', multiline: false },
    ]);
  });

  it("reads the code of an error from the result", () => {
    expect(toolErrorCode(result({}, false, "error conflict: the user changed clip_title"))).toBe(
      "conflict",
    );
    expect(toolErrorCode(result({}, true, "error conflict"))).toBeUndefined();
  });

  it("says what people answered to a change they were asked about, and that no is no failure", () => {
    const changes = [
      { kind: "clip", id: "a" },
      { kind: "marker", id: "b" },
    ];
    expect(approvalText(say, result({ changes, approved: "once" }))).toBe("允许了 2 处");
    expect(approvalText(say, result({ changes, approved: "task" }))).toBe("允许了 2 处");
    // Allowed before, for the whole task: nothing to say on each.
    expect(approvalText(say, result({ changes, approved: "earlier" }))).toBeUndefined();
    const declined = result({ declined: true }, false, "error declined: the user was shown");
    expect(approvalText(say, declined)).toBe("没允许");
    expect(heldWhy(declined)).toBe("declined");
    expect(heldWhy(result({ afterDeclined: true }, false, "error not-run: x"))).toBe(
      "afterDeclined",
    );
    expect(heldWhy(result({}, false, "error stopped: x"))).toBe("stopped");
    expect(heldWhy(result({}, false, "error plan-first: x"))).toBe("plan");
    // Somebody changed or held what AI was about to change: it looks again, and nothing failed.
    expect(heldWhy(result({}, false, "error conflict: x"))).toBe("conflict");
    expect(heldWhy(result({ busy: [] }, false, "error busy: x"))).toBe("busy");
    // A conversation that is busy is something else.
    expect(heldWhy(result({}, false, "error busy: x"))).toBeUndefined();
    // People allowed it and it did not happen: that they are told as it is.
    expect(
      heldWhy(result({ changedWhileAsked: true }, false, "error conflict: x")),
    ).toBeUndefined();
    expect(heldWhy(result({ declined: true }, true, "done"))).toBeUndefined();
  });
});
