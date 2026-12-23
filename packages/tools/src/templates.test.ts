import { describe, expect, it } from "vitest";
import { toolsOn } from "./test-support.ts";

const add = { op: "scene.add", id: "hook" };
const edit = (...operations: readonly object[]) => ({ summary: "加片头", operations });

describe("scene.add from a template", () => {
  it("makes a scene like any other, and says what to set next", async () => {
    const { call, host } = toolsOn();
    await call("aq_timeline_read", { timeline: "main" });
    const result = await call(
      "aq_edit",
      edit(
        { ...add, template: "title-hero", params: { title: "黑洞是什么？" } },
        {
          op: "clip.add",
          timeline: "main",
          track: "track_video",
          start: "36",
          duration: "5",
          source: { kind: "scene", scene: "hook" },
        },
      ),
    );
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain('title (text) "黑洞是什么？"');
    expect(result.text).toContain("scenes/hook/index.html | made for a clip of 5 s");
    const scene = host.store()?.getState().scenes["hook"];
    // It knows where it is from, for people to give it another look, and has all of it in itself.
    expect(scene).toMatchObject({
      name: "黑洞是什么？",
      entry: "index.html",
      template: "title-hero",
    });
  });

  it.each([
    [
      { ...add, template: "title-hero", params: { theme: "dark" } },
      /params\.theme: "ink", "paper"/,
    ],
    [{ ...add, template: "title" }, /template/],
    [{ ...add }, /take template \(with params\), or manifest and files/],
    [{ ...add, template: "stat", files: { "a.js": "" } }, /take template or files, not both/],
  ])("writes nothing and says what fits: %j", async (operation, says) => {
    const { call, host } = toolsOn();
    const result = await call("aq_edit", edit(operation));
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(says);
    expect(result.text).not.toMatch(/undefined|\[object/);
    expect(host.store()?.getState().scenes["hook"]).toBeUndefined();
  });
});

describe("sound.add from a template", () => {
  it("makes a sound like any other, and says what its clips take", async () => {
    const { call, host } = toolsOn();
    const result = await call(
      "aq_edit",
      edit(
        { op: "sound.add", id: "bgm", template: "music", params: { mood: "明亮" } },
        { op: "sound.add", id: "sfx", template: "sfx" },
      ),
    );
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain('mood (one of 平静, 明亮, 好奇, 紧张) "明亮"');
    expect(result.text).toContain("sounds/bgm/music.js | as long as its clip");
    expect(result.text).toContain("made for a clip of, by kind: 转场呼啸 1 s, 弹出 0.2 s");
    const { sounds, files } = host.store()!.getState();
    expect(sounds["bgm"]).toMatchObject({ name: "配乐", entry: "music.js" });
    expect(sounds["sfx"]?.template).toBe("sfx");
    expect(files["sounds/sfx/sfx.js"]).toContain("aq.sound(");
  });

  it.each([
    [{ template: "music", params: { mood: "sad" } }, /params\.mood: "平静", "明亮"/],
    [{ template: "ding" }, /template: expected "music" or "sfx"/],
    [{}, /take template \(with params\), or manifest and files/],
    [{ template: "sfx", files: { "a.js": "" } }, /take template or files, not both/],
  ])("writes nothing and says what fits: %j", async (params, says) => {
    const { call, host } = toolsOn();
    const result = await call("aq_edit", edit({ op: "sound.add", id: "new", ...params }));
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(says);
    expect(host.store()?.getState().sounds["new"]).toBeUndefined();
  });
});
