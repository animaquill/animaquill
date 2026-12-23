import { createProject } from "@animaquill/schema";
import { describe, expect, it } from "vitest";
import { clipNameOf } from "./clip-name.ts";
import type { ProjectState } from "./model.ts";
import { ProjectStore } from "./store.ts";

function setup(): ProjectState {
  const store = ProjectStore.create(createProject({ name: "名字" }));
  const state = store.getState();
  return {
    ...state,
    scenes: { s1: { name: "标题动画" } },
    sounds: { n1: { name: "叮" } },
    assets: {
      a1: { path: "assets/海边/日落.mp4" },
      a2: { path: "assets/x.png", name: "封面图" },
    },
  } as unknown as ProjectState;
}

const nameOf = (clip: { readonly name?: string; readonly source: object }) =>
  clipNameOf(setup(), clip as never);

describe("what a clip is called", () => {
  it("is the name somebody gave it first", () => {
    expect(nameOf({ name: "开场", source: { kind: "scene", scene: "s1" } })).toBe("开场");
  });

  it("is what its scene, its sound or its file is called", () => {
    expect(nameOf({ source: { kind: "scene", scene: "s1" } })).toBe("标题动画");
    expect(nameOf({ source: { kind: "sound", sound: "n1" } })).toBe("叮");
    expect(nameOf({ source: { kind: "video", media: { asset: "a1" } } })).toBe("日落.mp4");
    expect(nameOf({ source: { kind: "image", media: { asset: "a2" } } })).toBe("封面图");
  });

  it("is its words on one line", () => {
    expect(nameOf({ source: { kind: "caption", text: "第一行\n第二行 " } })).toBe("第一行 第二行");
    expect(nameOf({ source: { kind: "caption", text: "  " } })).toBeUndefined();
  });

  it("is nothing for a color, or for what is not there any more", () => {
    expect(nameOf({ source: { kind: "color", color: "#ff0000" } })).toBeUndefined();
    expect(nameOf({ source: { kind: "scene", scene: "gone" } })).toBeUndefined();
  });
});
