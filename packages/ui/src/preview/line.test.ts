import type { FromCompositor, ToCompositor } from "@animaquill/render";
import { FOREIGN_MESSAGE_RULES, pageTime } from "@animaquill/scene";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompositorLine } from "./line.ts";

const limit = FOREIGN_MESSAGE_RULES.burstMessages;

/** A page that remembers who listens. */
function fakePage() {
  const listeners = new Set<(event: MessageEvent) => void>();
  return {
    listeners,
    addEventListener: (_type: string, listener: never) => void listeners.add(listener),
    removeEventListener: (_type: string, listener: never) => void listeners.delete(listener),
  };
}

function fakePort() {
  return { postMessage: vi.fn(), close: vi.fn() };
}

function setup(flooded?: () => void) {
  const scene = {} as { parent: unknown };
  const contentWindow = { postMessage: vi.fn(), length: 1, 0: scene };
  scene.parent = contentWindow;
  const frame = { contentWindow: contentWindow as typeof contentWindow | null };
  const heard = vi.fn<(message: FromCompositor) => void>();
  const line = new CompositorLine(frame as unknown as HTMLIFrameElement, heard, flooded);
  const page = fakePage();
  line.listen(page);

  /** Says something to the page, and counts how often anybody reads what. */
  const say = (
    source: unknown,
    data: unknown = { type: "pong" },
    ports: unknown[] = [],
    type = "message",
  ) => {
    const read = vi.fn(() => data);
    const event = {
      type,
      source,
      ports,
      get data() {
        return read();
      },
    };
    for (const listener of page.listeners) listener(event as unknown as MessageEvent);
    return read;
  };
  const ready = (port?: unknown) => say(contentWindow, { type: "ready" }, port ? [port] : []);
  const flood = (source: unknown = scene) => {
    for (let message = 0; message <= limit; message += 1) say(source);
  };
  return { line, page, frame, contentWindow, scene, heard, say, ready, flood };
}

const PING: ToCompositor = { type: "ping", nonce: 1 };
const EVICT = { type: "evict", index: 0, frames: 1, sender: 1 };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what a compositor line hears", () => {
  it("is what the compositor says", () => {
    const { heard, say, contentWindow } = setup();
    say(contentWindow, { type: "pong", nonce: 3 });
    expect(heard.mock.calls).toEqual([[{ type: "pong", nonce: 3 }]]);
  });

  it("is nothing from anybody else, whose message never gets built", () => {
    const { heard, say, scene } = setup();
    const reads = [say(scene), say({ parent: scene }), say({}), say(null)];
    for (const read of reads) expect(read).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
  });

  it("is nothing without a sender, not even once the frame has no window any more", () => {
    const { heard, say, frame } = setup();
    frame.contentWindow = null;
    const read = say(null, { type: "ready" });
    expect(read).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
  });

  it("is on the page it is given", () => {
    const own = vi.fn();
    vi.stubGlobal("addEventListener", own);
    const { page } = setup();
    expect(page.listeners.size).toBe(1);
    expect(own).not.toHaveBeenCalled();
  });

  it("is nothing where this page cannot read it", () => {
    const { heard, say, contentWindow } = setup();
    say(contentWindow, null, [], "messageerror");
    expect(heard).not.toHaveBeenCalled();
  });
});

describe("what a compositor line says", () => {
  it("goes by the window, also once there is a port", () => {
    const { line, contentWindow, ready } = setup();
    const port = fakePort();
    line.send(PING);
    ready(port);
    line.send(PING);
    expect(contentWindow.postMessage.mock.calls).toEqual([
      [PING, "*"],
      [PING, "*"],
    ]);
    expect(port.postMessage).not.toHaveBeenCalled();
  });

  describe("of a time", () => {
    const HOUR = 3_600_000;
    /** The time it hears when it is told to play from now on. */
    function heardAt({ line, contentWindow }: ReturnType<typeof setup>): number {
      const play = { type: "play", seconds: 1, at: pageTime(), rate: 1, jump: true } as const;
      line.send(play);
      const said = contentWindow.postMessage.mock.lastCall?.[0] as typeof play;
      expect(said).toEqual({ ...play, at: said.at });
      return said.at - pageTime();
    }

    it("goes as it is to a page with the same clock, or one that said nothing of it", () => {
      const context = setup();
      expect(heardAt(context)).toBe(0);
      vi.advanceTimersByTime(300);
      context.ready();
      expect(heardAt(context)).toBe(0);
      context.say(context.contentWindow, { type: "ready", clock: pageTime() });
      expect(heardAt(context)).toBe(0);
    });

    it("goes as one of the clock there, which can be another after the computer slept", () => {
      const context = setup();
      vi.advanceTimersByTime(300);
      context.say(context.contentWindow, { type: "ready", clock: pageTime() + HOUR });
      expect(heardAt(context)).toBeCloseTo(HOUR);
      // Another page in its place, which began by the same time of day as this one.
      vi.advanceTimersByTime(300);
      context.say(context.contentWindow, { type: "ready", clock: pageTime() });
      expect(heardAt(context)).toBe(0);
    });

    it("goes by what the clock there showed in an answer", () => {
      const context = setup();
      vi.advanceTimersByTime(300);
      context.say(context.contentWindow, { type: "ready", clock: pageTime() - 70 });
      expect(heardAt(context)).toBe(0);
      context.line.send(PING);
      vi.advanceTimersByTime(4);
      context.say(context.contentWindow, { type: "pong", nonce: 1, clock: pageTime() - 70 });
      expect(heardAt(context)).toBeCloseTo(-70);
    });
  });

  it("goes ahead by the window until there is a port, and by the port from then on", () => {
    const { line, contentWindow, ready } = setup();
    const port = fakePort();
    line.sendAhead(PING);
    expect(contentWindow.postMessage.mock.calls).toEqual([[PING, "*"]]);
    ready(port);
    line.sendAhead(PING);
    expect(port.postMessage.mock.calls).toEqual([[PING]]);
    expect(contentWindow.postMessage).toHaveBeenCalledTimes(1);
  });

  it("takes a scene that writes too much away by the port, and goes on by the window", () => {
    const { line, contentWindow, ready, flood, heard } = setup();
    const port = fakePort();
    ready(port);
    heard.mockClear();
    flood();
    expect(port.postMessage.mock.calls).toEqual([[EVICT]]);
    expect(contentWindow.postMessage).not.toHaveBeenCalled();
    expect(heard).not.toHaveBeenCalled();
    line.send(PING);
    expect(contentWindow.postMessage.mock.calls).toEqual([[PING, "*"]]);
  });

  it("takes one away that writes what this page cannot read, too", () => {
    const { ready, say, scene } = setup();
    const port = fakePort();
    ready(port);
    for (let message = 0; message <= limit; message += 1) say(scene, null, [], "messageerror");
    expect(port.postMessage.mock.calls).toEqual([[EVICT]]);
  });

  it("tells once of a scene that has to go, however often the compositor hears it", () => {
    const flooded = vi.fn();
    const { ready, flood, contentWindow } = setup(flooded);
    const port = fakePort();
    ready(port);
    flood();
    vi.advanceTimersByTime(1000);
    flood();
    expect(port.postMessage.mock.calls).toEqual([[EVICT], [EVICT]]);
    expect(flooded).toHaveBeenCalledTimes(1);
    const next = { parent: contentWindow };
    Object.assign(contentWindow, { 0: next });
    flood(next);
    expect(port.postMessage).toHaveBeenLastCalledWith({ ...EVICT, sender: 2 });
    expect(flooded).toHaveBeenCalledTimes(2);
  });

  it("takes the port of a page that loaded again, and closes the old one", () => {
    const { line, ready } = setup();
    const first = fakePort();
    const second = fakePort();
    ready(first);
    expect(first.close).not.toHaveBeenCalled();
    ready(second);
    expect(first.close).toHaveBeenCalledTimes(1);
    line.sendAhead(PING);
    expect(second.postMessage.mock.calls).toEqual([[PING]]);
    expect(first.postMessage).not.toHaveBeenCalled();
    expect(second.close).not.toHaveBeenCalled();
  });
});

describe("a compositor line that is over", () => {
  it("hears nothing after it stopped listening, and can still say something", () => {
    const { line, page, contentWindow, ready, say, heard } = setup();
    const port = fakePort();
    ready(port);
    heard.mockClear();
    line.stopListening();
    say(contentWindow);
    expect(heard).not.toHaveBeenCalled();
    expect(page.listeners.size).toBe(0);
    line.send(PING);
    line.sendAhead(PING);
    expect(contentWindow.postMessage.mock.calls).toEqual([[PING, "*"]]);
    expect(port.postMessage.mock.calls).toEqual([[PING]]);
    expect(port.close).not.toHaveBeenCalled();
  });

  it("closes its port and stops listening when it is disposed", () => {
    const { line, page, ready } = setup();
    const port = fakePort();
    ready(port);
    line.dispose();
    expect(port.close).toHaveBeenCalledTimes(1);
    expect(page.listeners.size).toBe(0);
  });
});
