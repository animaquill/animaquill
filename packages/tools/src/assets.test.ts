import { describe, expect, it } from "vitest";
import { testHost, toolsOn } from "./test-support.ts";

describe("the assets of a project, as AI has them", () => {
  it("come with how many clips use each, and with their tags once they have some", async () => {
    const { call } = toolsOn(testHost());
    const line = async (id: string) => {
      const { text } = await call("aq_search", { kinds: ["asset"], query: id });
      return text.split("\n").find((each) => each.startsWith(`asset ${id}`));
    };
    expect(await line("interview")).toMatch(/uses=1$/);
    expect(await line("raw-footage")).toMatch(/uses=0$/);
    expect(await line("raw-footage")).not.toContain("tags=");
    await call("aq_object_read", { ids: ["raw-footage"] });
    const operations = [
      {
        op: "asset.update",
        asset: "raw-footage",
        changes: { name: "海边空镜", tags: ["空镜", "片尾"] },
      },
    ];
    expect((await call("aq_edit", { operations })).text).not.toMatch(/^error/);
    expect(await line("raw-footage")).toContain('"海边空镜"');
    expect(await line("raw-footage")).toContain('tags="空镜","片尾" uses=0');
    expect((await call("aq_project_status")).text).toContain('tags="空镜","片尾"');
  });

  it("are found by their tags", async () => {
    const { call } = toolsOn(testHost());
    const operations = [{ op: "asset.update", asset: "logo", changes: { tags: ["品牌"] } }];
    await call("aq_object_read", { ids: ["logo"] });
    expect((await call("aq_edit", { operations })).text).not.toMatch(/^error/);
    const { text } = await call("aq_search", { query: "品牌" });
    expect(text).toMatch(/^asset logo .*tags="品牌"/m);
  });

  it("take the place of one another on the timeline, and count again", async () => {
    const { call } = toolsOn(testHost());
    await call("aq_object_read", { ids: ["clip_interview", "interview", "raw-footage"] });
    const operations = [
      { op: "source.replace", kind: "asset", from: "interview", to: "raw-footage" },
    ];
    expect((await call("aq_edit", { operations })).text).not.toMatch(/^error/);
    const { text } = await call("aq_search", { kinds: ["asset"], query: "raw-footage" });
    expect(text).toMatch(/^asset raw-footage .*uses=1$/m);
  });
});
