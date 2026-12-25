import type { Decoder } from "@animaquill/audio";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DecodeWorker } from "./decoder.ts";

/** A worker that does what the test says. */
class FakeWorker extends EventTarget {
  static made: FakeWorker[] = [];
  isGone = false;

  constructor() {
    super();
    FakeWorker.made.push(this);
  }

  postMessage(): void {}

  terminate(): void {
    this.isGone = true;
  }

  answer(): void {
    this.dispatchEvent(new MessageEvent("message", { data: { kind: "ready" } }));
  }

  breakDown(): void {
    this.dispatchEvent(Object.assign(new Event("error"), { message: "gone" }));
  }
}

const readFails = async (decoder: Decoder | undefined) => {
  const read = decoder?.read(new Blob(), 0, 1).next();
  await expect(read).rejects.toThrow("gone");
};

beforeEach(() => {
  FakeWorker.made = [];
  vi.stubGlobal("Worker", FakeWorker);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the worker that decodes what plays", () => {
  it("is one for all, there once it was started and said so", () => {
    const decode = new DecodeWorker();
    decode.start();
    // Its file is on the way: nobody waits for it.
    expect(decode.get()).toBeUndefined();
    FakeWorker.made[0]?.answer();
    expect(decode.get()).toBeDefined();
    expect(decode.get()).toBe(decode.get());
    decode.start();
    expect(FakeWorker.made).toHaveLength(1);
  });

  it("is replaced after it broke down, and those that read with it hear of it", async () => {
    const decode = new DecodeWorker();
    decode.start();
    FakeWorker.made[0]?.answer();
    const first = decode.get();
    FakeWorker.made[0]?.breakDown();
    await readFails(first);
    expect(FakeWorker.made[0]?.isGone).toBe(true);
    decode.get();
    expect(FakeWorker.made).toHaveLength(2);
    FakeWorker.made[1]?.answer();
    expect(decode.get()).toBeDefined();
    expect(decode.get()).not.toBe(first);
  });

  it("is not asked for again each time where it does not come, only with the next project", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const decode = new DecodeWorker();
    decode.start();
    FakeWorker.made[0]?.breakDown();
    expect(decode.get()).toBeUndefined();
    expect(FakeWorker.made).toHaveLength(1);
    decode.start();
    FakeWorker.made[1]?.answer();
    expect(decode.get()).toBeDefined();
  });

  it("is left out where there are none, or none may start", () => {
    vi.stubGlobal("Worker", undefined);
    expect(new DecodeWorker().get()).toBeUndefined();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("Worker", function Worker() {
      throw new Error("not allowed");
    });
    expect(new DecodeWorker().get()).toBeUndefined();
  });
});
