import { describe, expect, it } from "vitest";
import { messagesIn } from "./say.ts";

describe("the messages of a file", () => {
  it("are what is between the lines of ---", () => {
    const text = "做一部片子，\n40 秒。\n---\n标题大一点 --- 再大一点\n---\n\n";
    expect(messagesIn(text)).toEqual({
      messages: ["做一部片子，\n40 秒。", "标题大一点 --- 再大一点"],
      over: false,
    });
  });

  it("leave out one that is still being written", () => {
    expect(messagesIn("第一句\n---\n第二", true).messages).toEqual(["第一句"]);
    expect(messagesIn("第一句\n---\n第二").messages).toEqual(["第一句", "第二"]);
  });

  it("end with 完", () => {
    expect(messagesIn("第一句\n---\n完\n")).toEqual({ messages: ["第一句"], over: true });
  });
});
