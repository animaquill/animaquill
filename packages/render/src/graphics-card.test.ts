import { afterEach, describe, expect, it, vi } from "vitest";
import { hasCard } from "./graphics-card.ts";

/** A browser whose WebGL says that this draws it, says nothing, or is not there. */
function browser(name: string | null | undefined) {
  const lost = vi.fn();
  const extensions: Record<string, object | null> = {
    WEBGL_debug_renderer_info: name === null ? null : { UNMASKED_RENDERER_WEBGL: 0x9246 },
    WEBGL_lose_context: { loseContext: lost },
  };
  const gl = {
    getExtension: (which: string) => extensions[which],
    getParameter: (which: number) => (which === 0x9246 ? name : undefined),
  };
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => (name === undefined ? null : gl);
    },
  );
  return { lost };
}

describe("whether there is a graphics card", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)", true],
    ["ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)", true],
    ["ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)", true],
    ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)", false],
    ["ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)", false],
    ["ANGLE (Mesa, llvmpipe (LLVM 19.1.7, 256 bits), OpenGL 4.5)", false],
  ])("goes by what draws: %s", (name, isCard) => {
    const { lost } = browser(name);
    expect(hasCard()).toBe(isCard);
    // It is given back either way.
    expect(lost).toHaveBeenCalledOnce();
  });

  it("takes one that keeps its name to itself for a card, and none for none", () => {
    browser(null);
    expect(hasCard()).toBe(true);
    browser(undefined);
    expect(hasCard()).toBe(false);
  });

  it("is asked once, and not before somebody needs to know", async () => {
    const { lost } = browser("ANGLE (Apple, ANGLE Metal Renderer: Apple M5, Unspecified Version)");
    vi.resetModules();
    const { drawsOnCard } = await import("./graphics-card.ts");
    expect(lost).not.toHaveBeenCalled();
    expect([drawsOnCard(), drawsOnCard()]).toEqual([true, true]);
    expect(lost).toHaveBeenCalledOnce();
  });

  it("takes a browser that does not let anybody ask for one without", () => {
    vi.stubGlobal("OffscreenCanvas", undefined);
    expect(hasCard()).toBe(false);
  });
});
