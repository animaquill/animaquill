import { memoryUnsentFiles, memoryUnsentWords } from "@animaquill/host";
import { describe, expect, it, vi } from "vitest";
import { memoryWindow } from "../workbench/memory-library.ts";
import { messageOf, nameFor, shapeIn, StartAsk, type AskWords } from "./ask.ts";

const file = (name: string, text = "x", lastModified = 1) =>
  new File([text], name, { lastModified });

describe("what a project of the start page is called", () => {
  it("goes by how the words begin, twelve characters at most", () => {
    expect(nameFor("讲讲海水为什么会是咸的一分半", [])).toBe("讲讲海水为什么会是咸的一");
    // Up to a comma, or a space between words, where the cut would leave a piece of what follows.
    expect(nameFor("讲讲海水为什么是咸的，一分半，手机上也看得清", [])).toBe(
      "讲讲海水为什么是咸的",
    );
    expect(nameFor("Why is the sky blue", [])).toBe("Why is the");
    expect(nameFor("Supercalifragilistic", [])).toBe("Supercalifra");
    expect(nameFor("解释复利。竖屏 45 秒", [])).toBe("解释复利");
    expect(nameFor("\n  解释   复利，\n第二行", [])).toBe("解释 复利");
    // Counted in characters as people see them: none is cut in two.
    expect(nameFor("🎬".repeat(20), [])).toBe("🎬".repeat(12));
  });

  it("goes by the first file where there are no words, and else is for others to say", () => {
    expect(nameFor("  ", [file("口播 第 3 集.mp3"), file("b.txt")])).toBe("口播 第 3 集");
    expect(nameFor("。。", [])).toBeUndefined();
  });
});

describe("the shape words ask for", () => {
  it.each([
    ["解释复利，竖屏 45 秒", "portrait"],
    ["做成 9:16 的", "portrait"],
    ["横版，讲黑洞", "landscape"],
    ["1:1 的头像动画", "square"],
    ["讲讲黑洞", undefined],
    ["11:16 开始的那场会", undefined],
    ["横屏改成竖屏", undefined],
  ])("%s: %s", (text, shape) => {
    expect(shapeIn(text)).toBe(shape);
  });

  it("is followed until people choose one themselves", () => {
    const ask = new StartAsk({ memory: memoryWindow() });
    ask.write("解释复利，竖屏 45 秒");
    expect(ask.getSnapshot().shape).toBe("portrait");
    ask.setShape("square");
    ask.write("解释复利，竖屏 30 秒");
    expect(ask.getSnapshot().shape).toBe("square");
  });
});

describe("what goes to AI", () => {
  const words: AskWords = {
    length: (seconds) => `约 ${seconds} 秒。`,
    assets: (list) => `素材：${list}`,
    script: (name) => `稿子 ${name}：`,
  };

  it("has every word people wrote, then what they chose and brought", () => {
    const text = "第一行  \n\n第二行";
    const message = messageOf(
      { text, length: 60 },
      [{ name: "稿.md", text: "# 稿子\n" }],
      [{ label: "图.png", href: "aq://asset/a1" }],
      words,
    );
    expect(message.startsWith(text)).toBe(true);
    expect(message).toContain("约 60 秒。");
    expect(message).toContain("(aq://asset/a1)");
    expect(message.endsWith("稿子 稿.md：\n# 稿子")).toBe(true);
    expect(messageOf({ text: "只有话", length: undefined }, [], [], words)).toBe("只有话");
  });
});

describe("the box of the start page", () => {
  it("still has the words after a reload, and after something went wrong", async () => {
    const memory = memoryWindow();
    const ask = new StartAsk({ memory });
    ask.write("讲讲黑洞");
    ask.setLength(60);
    ask.setShape("portrait");
    expect(await ask.start(async () => false)).toBe(false);
    await expect(ask.start(() => Promise.reject(new Error("full")))).rejects.toThrow("full");
    expect(new StartAsk({ memory }).getSnapshot()).toMatchObject({
      text: "讲讲黑洞",
      length: 60,
      shape: "portrait",
      starting: false,
    });
  });

  it("is empty once there is a project of it, made once", async () => {
    const memory = memoryWindow();
    const ask = new StartAsk({ memory });
    ask.write("讲讲黑洞");
    let done: (made: boolean) => void = () => {};
    const make = vi.fn(() => new Promise<boolean>((resolve) => (done = resolve)));
    const starting = ask.start(make);
    expect(ask.isReady).toBe(false);
    expect(await ask.start(make)).toBe(false);
    done(true);
    expect(await starting).toBe(true);
    expect(make).toHaveBeenCalledTimes(1);
    expect(ask.getSnapshot()).toMatchObject({ text: "", files: [], shape: "landscape" });
    expect(new StartAsk({ memory }).getSnapshot().text).toBe("");
  });

  it("takes the same file once, and files alone are enough", () => {
    const ask = new StartAsk({ memory: memoryWindow() });
    expect(ask.isReady).toBe(false);
    const voice = file("口播.mp3");
    ask.addFiles([voice, file("口播.mp3")]);
    ask.addFiles([file("口播.mp3"), file("口播.mp3", "xy")]);
    expect(ask.getSnapshot().files).toHaveLength(2);
    expect(ask.isReady).toBe(true);
    ask.removeFile(voice);
    expect(ask.getSnapshot().files).toHaveLength(1);
  });

  it("starts empty where what was kept is not understood", () => {
    const memory = memoryWindow();
    memory.write("start.ask", '{"text":3,"shape":"round","length":7}');
    expect(new StartAsk({ memory }).getSnapshot()).toMatchObject({
      text: "",
      shape: "landscape",
      length: undefined,
    });
  });

  it("goes on in a new window with what a closed one left, files and model too", async () => {
    const browser = { unsent: memoryUnsentWords(), files: memoryUnsentFiles() };
    const closed = new StartAsk({ memory: memoryWindow(), ...browser });
    closed.write("讲讲黑洞");
    closed.setModel({ service: "s1", model: "m1" });
    closed.addFiles([file("口播.mp3")]);
    const next = new StartAsk({ memory: memoryWindow(), ...browser });
    expect(next.getSnapshot()).toMatchObject({ text: "讲讲黑洞", files: [] });
    await next.load();
    expect(next.getSnapshot()).toMatchObject({
      model: { service: "s1", model: "m1" },
      files: [{ name: "口播.mp3" }],
      lost: [],
    });
    // Once there is a project of it, no window begins with it again.
    await next.start(async () => true);
    expect(new StartAsk({ memory: memoryWindow(), ...browser }).getSnapshot().text).toBe("");
  });

  it("asks for a file again that could not be kept, and waits for it", async () => {
    const memory = memoryWindow();
    const before = new StartAsk({ memory });
    before.write("照这份配音做");
    const voice = file("口播.mp3");
    before.addFiles([voice]);
    const ask = new StartAsk({ memory });
    await ask.load();
    const [lost] = ask.getSnapshot().lost;
    expect(lost?.name).toBe("口播.mp3");
    expect(ask.isReady).toBe(false);
    ask.replaceLost(lost!, []);
    expect(ask.getSnapshot().lost).toHaveLength(1);
    ask.replaceLost(lost!, [file("口播 2.mp3")]);
    expect(ask.getSnapshot()).toMatchObject({ lost: [], files: [{ name: "口播 2.mp3" }] });
    expect(ask.isReady).toBe(true);
  });

  it("does not take away what another window wrote since", async () => {
    const unsent = memoryUnsentWords();
    const one = new StartAsk({ memory: memoryWindow(), unsent });
    one.write("第一句");
    const other = new StartAsk({ memory: memoryWindow(), unsent });
    other.write("另一个窗口的话");
    one.write("");
    expect(new StartAsk({ memory: memoryWindow(), unsent }).getSnapshot().text).toBe(
      "另一个窗口的话",
    );
  });

  it("is empty for good where people emptied it after a reload", () => {
    const [memory, unsent] = [memoryWindow(), memoryUnsentWords()];
    new StartAsk({ memory, unsent }).write("不要了");
    new StartAsk({ memory, unsent }).write("");
    expect(new StartAsk({ memory: memoryWindow(), unsent }).getSnapshot().text).toBe("");
  });
});
