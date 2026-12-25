import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";
import zhCN from "../i18n/zh-CN.json" with { type: "json" };
import { nameOfPath } from "./names.ts";

const i18n = createInstance();
await i18n.init({ lng: "zh-CN", resources: { "zh-CN": { translation: zhCN } } });

describe("what a property is called where only its path is known", () => {
  it("is its name with the group that tells it from others", () => {
    expect(nameOfPath(i18n.t, "transform.x")).toBe("位置 X");
    expect(nameOfPath(i18n.t, "text.speaking.color")).toBe("说到的词 正在说的");
    expect(nameOfPath(i18n.t, "text.second.color")).toBe("第二种文字 颜色");
    expect(nameOfPath(i18n.t, "opacity")).toBe("不透明度");
  });

  it("is by the last part for an effect, and the path for what nobody named", () => {
    expect(nameOfPath(i18n.t, "effect.blur.radius")).toBe("半径");
    expect(nameOfPath(i18n.t, "param.constructor")).toBe("param.constructor");
  });
});
