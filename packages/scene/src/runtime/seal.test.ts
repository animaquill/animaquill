import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { sealRealm } from "./seal.ts";

/** A realm like that of a worker, where the function arrives as text and nothing else does. */
function realm() {
  const context = createContext({});
  runInContext("class WebSocket {}; globalThis.WebSocket = WebSocket;", context);
  runInContext("globalThis.held = WebSocket.prototype;", context);
  runInContext(`(${String(sealRealm)})();`, context);
  return (code: string): unknown => runInContext(code, context);
}

describe("sealRealm", () => {
  it("says what is closed, in words", () => {
    const run = realm();
    expect(run("typeof globalThis.WebSocket")).toBe("function");
    expect(() => run("new globalThis.WebSocket('ws://a.test')")).toThrow(
      "场景里不能联网：WebSocket",
    );
  });

  it("leaves no way back to the real one", () => {
    const run = realm();
    expect(run("held.constructor === globalThis.WebSocket")).toBe(true);
    expect(run("delete globalThis.WebSocket; globalThis.WebSocket")).toBeUndefined();
  });

  it("does not make up what the browser does not have", () => {
    expect(realm()("'WebTransport' in globalThis")).toBe(false);
  });

  it("lets code have something of its own by that name", () => {
    expect(realm()("globalThis.WebSocket = 1; globalThis.WebSocket")).toBe(1);
  });

  it("can be written into a page", () => {
    expect(String(sealRealm)).not.toMatch(/<\/script|<!--/i);
  });
});
