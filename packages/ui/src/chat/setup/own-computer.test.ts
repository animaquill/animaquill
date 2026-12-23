import { afterEach, describe, expect, it, vi } from "vitest";
import { allowCommand, asksForThisComputer } from "./own-computer.ts";

describe("a program with models on this computer", () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A page at a name, in a browser that knows one of the names of the permission, in a state. */
  function page(hostname: string, known: string | undefined, state = "prompt") {
    vi.stubGlobal("location", { hostname });
    vi.stubGlobal("navigator", {
      permissions: {
        query: async ({ name }: { name: string }) => {
          if (name !== known) throw new TypeError("not a permission");
          return { state };
        },
      },
    });
  }

  it("is asked about first by a browser that will ask people, for a page of the web", async () => {
    page("editor.example", "loopback-network");
    expect(await asksForThisComputer()).toBe(true);
    page("editor.example", "local-network-access");
    expect(await asksForThisComputer()).toBe(true);
    page("editor.example", "loopback-network", "granted");
    expect(await asksForThisComputer()).toBe(false);
    page("editor.example", undefined);
    expect(await asksForThisComputer()).toBe(false);
  });

  it("is not asked about by a page of this very computer", async () => {
    for (const name of ["localhost", "animaquill.localhost", "127.0.0.1", "[::1]"]) {
      page(name, "loopback-network");
      expect(await asksForThisComputer(), name).toBe(false);
    }
  });

  it("lets the editor in with one line of the shell of each system", () => {
    const origin = "https://editor.example";
    for (const system of ["windows", "mac", "linux"] as const) {
      expect(allowCommand("ollama", system, origin)).toContain("OLLAMA_ORIGINS");
      expect(allowCommand("ollama", system, origin)).toContain(origin);
      expect(allowCommand("lmstudio", system, origin)).toBe("lms server start --cors");
      expect(allowCommand("deepseek", system, origin)).toBeUndefined();
    }
  });
});
