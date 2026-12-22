import {
  type ClipState,
  type ProjectState,
  SCENE_API_CODES,
  SCENE_LOADER_CODES,
} from "@animaquill/core";
import type { SceneFailureReason, SceneProblem } from "@animaquill/scene";
import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { createI18n } from "../i18n/i18n.ts";
import zhCN from "../i18n/zh-CN.json";
import { describeProblem, describeStatus, sceneClipName } from "./problems.ts";

const { t } = await createI18n();

const of = (problem: Omit<SceneProblem, "frame">) =>
  describeProblem(t as TFunction, { frame: 0, ...problem });

describe("what a problem says", () => {
  it("says where code went wrong", () => {
    expect(of({ kind: "error", message: "x is not defined", file: "a.js", line: 3 })).toBe(
      "代码出错：x is not defined（a.js 第 3 行）",
    );
    expect(of({ kind: "error", message: "oops" })).toBe("代码出错：oops");
  });

  it("leaves text from a project as it is", () => {
    expect(of({ kind: "error", message: "<b>&amp;" })).toBe("代码出错：<b>&amp;");
  });

  it("says what a code means, with what it is about", () => {
    expect(of({ kind: "api", code: "missing-asset", target: "logo" })).toBe(
      "这个素材场景拿不到：logo。aq.asset 里要直接写项目里有的素材 ID",
    );
    expect(of({ kind: "loader", code: "missing-file", target: "a.png" })).toBe(
      "文件不在：a.png。路径从写它的那个文件算起，图片和字体放进素材",
    );
  });

  it("shows a code nobody knows yet as it is", () => {
    expect(of({ kind: "api", code: "from-the-future" })).toBe("from-the-future");
  });

  it("has words for every problem the runtime and the loader know of", () => {
    const known = Object.keys(zhCN.scene.problems.codes);
    expect(known).toEqual(expect.arrayContaining([...SCENE_LOADER_CODES, ...SCENE_API_CODES]));
  });

  it("says what works instead of a library that is not there", () => {
    expect(of({ kind: "loader", code: "bare-import", target: "gsap" })).toBe(
      '没有这个模块：gsap。换成 import { timeline } from "aq/kit"',
    );
    const cdn = "https://cdn.jsdelivr.net/npm/three@0.160/build/three.min.js";
    expect(of({ kind: "loader", code: "external-url", target: cdn })).toContain(
      '换成 import * as THREE from "three"',
    );
    const jsm = "https://unpkg.com/three@0.160.0/examples/jsm/";
    const room = `${jsm}environments/RoomEnvironment.js`;
    expect(of({ kind: "loader", code: "external-url", target: room })).toContain(
      '换成 import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"',
    );
    const orbit = "three/addons/controls/OrbitControls.js";
    expect(of({ kind: "loader", code: "bare-import", target: orbit })).toMatch(
      /^three 的这个附加模块没有带：.*OrbitControls\.js。把它的单文件 ES 模块放进 code\/.*带着的有 RoomEnvironment、.*BufferGeometryUtils$/,
    );
    const far = `${jsm}controls/OrbitControls.js`;
    expect(of({ kind: "loader", code: "external-url", target: far })).toMatch(
      /^场景不能联网，three 的这个附加模块也没有带：.*。把它的单文件 ES 模块放进/,
    );
    expect(of({ kind: "loader", code: "bare-import", target: "left-pad" })).toBe(
      "没有这个模块：left-pad。能直接用的有 aq/kit、animejs、d3、three、katex、lottie-web，项目里的文件用 ./ 开头的路径",
    );
  });
});

describe("what is said of a scene that stopped", () => {
  const reasons: Record<SceneFailureReason, true> = {
    failed: true,
    flood: true,
    focus: true,
    "no-origin": true,
    oversized: true,
    replay: true,
    silent: true,
    stuck: true,
  };

  it.each(Object.keys(reasons) as SceneFailureReason[])("is a sentence for %s", (reason) => {
    const said = describeStatus(t as TFunction, "片头", { state: "stopped", reason });
    expect(said).toContain("片头");
    expect(said).not.toContain("preview.");
  });
});

describe("what a clip is called", () => {
  const state = { scenes: { a: { name: "片头", entry: "index.html", runtime: 1 } } } as never;
  const clip = (extra: object) =>
    ({ id: "c", start: "0", duration: "1", track: "t", ...extra }) as ClipState;

  it("is what people named it", () => {
    const named = clip({ name: "我的片段", source: { kind: "scene", scene: "a" } });
    expect(sceneClipName(named, state as ProjectState, t as TFunction)).toBe("我的片段");
  });

  it("is what its scene is called", () => {
    const plain = clip({ source: { kind: "scene", scene: "a" } });
    expect(sceneClipName(plain, state as ProjectState, t as TFunction)).toBe("片头");
  });

  it("is at least something", () => {
    expect(sceneClipName(undefined, state as ProjectState, t as TFunction)).toBe("场景");
    const gone = clip({ source: { kind: "scene", scene: "nope" } });
    expect(sceneClipName(gone, state as ProjectState, t as TFunction)).toBe("场景");
  });
});
