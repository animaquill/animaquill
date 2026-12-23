import { afterEach, describe, expect, it, vi } from "vitest";
import { Shaders, blurLevels, blurred } from "./shaders.ts";

describe("a wide blur", () => {
  it("works on a smaller copy the wider it is, and comes out as wide as it should", () => {
    expect(blurLevels(2)).toEqual({ halvings: 0, rest: 2 });
    for (const sigma of [4.5, 8, 20, 60, 200, 800]) {
      const { halvings, rest } = blurLevels(sigma);
      // What is left to blur costs the same however wide the blur is.
      expect(rest).toBeLessThanOrEqual(4);
      expect(rest).toBeGreaterThan(1.5);
      const halved = (1.25 * (4 ** halvings - 1)) / 3;
      expect(Math.sqrt(halved + (rest * 2 ** halvings) ** 2)).toBeCloseTo(sigma, 6);
    }
  });
});

describe("without WebGL 2", () => {
  it("says that it does not work, and notes what went without", () => {
    const shaders = new Shaders();
    expect(shaders.works).toBe(false);
    expect(shaders.takeMissed()).toBe(false);
    const nothing = {} as OffscreenCanvasRenderingContext2D;
    expect(() => shaders.shade(nothing, 10, 10, () => {})).toThrow("No WebGL 2");
    expect(shaders.takeMissed()).toBe(true);
    expect(shaders.takeMissed()).toBe(false);
  });
});

/** A graphics card that only counts the memory of the textures that are there. */
function countingGraphics() {
  const sizes = new Map<object, number>();
  let bound: object = {};
  const own: Record<string, unknown> = {
    RGBA16F: "fine",
    isContextLost: () => false,
    getProgramParameter: () => true,
    getExtension: () => ({}),
    createTexture: () => ({}),
    bindTexture: (_kind: unknown, texture: object) => {
      bound = texture;
    },
    texImage2D: (...given: unknown[]) => {
      // Of a picture without sizes, or empty with them.
      const [, , format, width, height] = given;
      const picture = given.at(-1) as { width: number; height: number } | null;
      const pixels = picture ? picture.width * picture.height : Number(width) * Number(height);
      sizes.set(bound, pixels * (format === "fine" ? 8 : 4));
    },
    deleteTexture: (texture: object) => sizes.delete(texture),
  };
  const gl = new Proxy(own, { get: (target, key) => target[key as string] ?? (() => ({})) });
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return gl;
      }
    },
  );
  return {
    megabytes: () => [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0) / 2 ** 20,
    textures: () => sizes.size,
  };
}

describe("the memory of steps", () => {
  afterEach(() => vi.unstubAllGlobals());
  const onto = new Proxy({}, { get: () => () => {}, set: () => true }) as never;
  const frame = (shaders: Shaders, width: number, height: number) => {
    shaders.shade(onto, width, height, (run) => {
      const picture = run.picture({ width, height } as ImageBitmap);
      const soft = blurred(run, picture, 40);
      run.finish("", { picture: run.step("", { soft }, width, height, true) });
    });
    shaders.end();
  };

  it("stays within bounds while a clip takes another size with every frame", () => {
    const graphics = countingGraphics();
    const shaders = new Shaders();
    let most = 0;
    for (let at = 0; at < 300; at += 1) {
      const scale = 1 + (0.3 * at) / 300;
      frame(shaders, Math.round(1920 * scale), Math.round(1080 * scale));
      most = Math.max(most, graphics.megabytes());
    }
    // What the largest frame takes, what waits, and no more. Without a bound it was thousands.
    expect(most).toBeLessThan(200);
  });

  it("is taken again by the next frame of the same size, and goes when none takes it", () => {
    const graphics = countingGraphics();
    const shaders = new Shaders();
    frame(shaders, 3840, 2160);
    const [textures, megabytes] = [graphics.textures(), graphics.megabytes()];
    for (let at = 0; at < 20; at += 1) frame(shaders, 3840, 2160);
    expect([graphics.textures(), graphics.megabytes()]).toEqual([textures, megabytes]);
    for (let at = 0; at < 400; at += 1) shaders.end();
    expect(graphics.textures()).toBe(0);
  });
});
