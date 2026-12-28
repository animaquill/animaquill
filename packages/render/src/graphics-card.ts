/** What a processor calls itself that draws in place of a graphics card. */
const STAND_INS = /swiftshader|basic render|llvmpipe|softpipe|software/iu;

/**
 * Whether the browser draws on a graphics card, as far as it lets anybody know. Only WebGL tells:
 * without a card there is none, or it says what draws instead.
 */
export function hasCard(): boolean {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext("webgl2", {
      failIfMajorPerformanceCaveat: true,
    });
    if (!gl) return false;
    const names = gl.getExtension("WEBGL_debug_renderer_info");
    const name = names ? String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL)) : "";
    // A page can only have so many, and the one that is there the longest goes first.
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return !STAND_INS.test(name);
  } catch {
    return false;
  }
}

let known: boolean | undefined;

/** The same, asked once and not before somebody needs to know: that can take as long as a frame. */
export const drawsOnCard = (): boolean => (known ??= hasCard());
