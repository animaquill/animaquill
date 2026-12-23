import type { Context2D } from "./compose.ts";

/**
 * Shaders for the effects and transitions that work pixel by pixel. All of them share one WebGL 2
 * canvas, because browsers only keep a few of those alive at once, and a frame with many effects
 * must not take one from a scene. A run uploads its pictures, draws one step after the other into
 * textures that later runs take again, and the last step onto the canvas, from where it goes right
 * away onto the canvas of whoever asked: nothing stays on the shared one.
 *
 * In every shader `uv` goes from 0, 0 at the top left to 1, 1 at the bottom right, as on a canvas,
 * and colors are premultiplied.
 */

/** Something a shader reads: a picture that was uploaded, or what a step before drew. */
export interface ShaderTexture {
  readonly texture: WebGLTexture;
  readonly width: number;
  readonly height: number;
}

interface Target extends ShaderTexture {
  readonly framebuffer: WebGLFramebuffer;
  readonly key: string;
  readonly bytes: number;
}

/** What goes into a shader, by the name of its uniform. More than four numbers are an array. */
export type Uniforms = Readonly<Record<string, number | readonly number[] | ShaderTexture>>;

/** The steps of one run, see `Shaders.shade`. */
export interface ShaderRun {
  /** Uploads a picture. It may be smaller than the rest, as nothing is, which is one clear pixel. */
  picture(source: ImageBitmap | OffscreenCanvas): ShaderTexture;
  /** Uploads plain values, four to a pixel, such as the colors of a table. */
  table(
    data: Uint8Array | Float32Array,
    width: number,
    height: number,
    name: object,
  ): ShaderTexture;
  /**
   * Draws a step into a texture of this size: `fragment` is a fragment shader with `uv` and
   * `color`, without a version and precision. `fine` keeps more than eight bits where the graphics
   * card can, for steps that add up, as those of a blur do.
   */
  step(
    fragment: string,
    uniforms: Uniforms,
    width: number,
    height: number,
    fine?: boolean,
  ): ShaderTexture;
  /** Draws the last step, which is the picture. */
  finish(fragment: string, uniforms: Uniforms): void;
}

/** That this browser has no WebGL 2, or lost it for good: what needs it cannot be drawn. */
export class NoGraphics extends Error {
  constructor() {
    super("No WebGL 2");
  }
}

/** That a patient `Shaders` drew nothing yet: the browser is still compiling what the run takes. */
export class GettingReady extends Error {
  constructor() {
    super("Shaders are being compiled");
  }
}

const VERTEX = `#version 300 es
in vec2 corner;
uniform float upsideDown;
out vec2 uv;
void main() {
  uv = corner;
  float y = corner.y * 2.0 - 1.0;
  gl_Position = vec4(corner.x * 2.0 - 1.0, upsideDown > 0.5 ? -y : y, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
out vec4 color;
`;

interface Program {
  readonly program: WebGLProgram;
  readonly parts: readonly WebGLShader[];
  /** It compiled, and somebody looked. */
  ready: boolean;
  readonly places: Map<string, WebGLUniformLocation | null>;
}

/** Everything that belongs to one context, which goes with it when the graphics card resets. */
interface Graphics {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: OffscreenCanvas;
  readonly programs: Map<string, Program>;
  /** Textures to upload pictures into, by which one of a run they are. */
  readonly pictures: ShaderTexture[];
  readonly tables: Map<object, ShaderTexture & { used: number }>;
  /** What steps draw into, the ones used last at the end. */
  readonly targets: Map<Target, { free: boolean; used: number }>;
  readonly halfFloats: boolean;
  /** The browser compiles beside what runs here, and says when it is done. */
  readonly parallel: boolean;
}

/** `COMPLETION_STATUS_KHR` of the extension `KHR_parallel_shader_compile`. */
const COMPLETION_STATUS = 0x91b1;

/** Frames without a run after which the memory of the pictures and steps goes. */
const KEEP_FRAMES = 300;
/**
 * How much memory of steps, in bytes, waits for a frame that takes it again. What the last frame
 * took always does. A clip that grows takes another size with every frame, and without this each of
 * them would stay for all of those frames.
 */
const SPARE_BYTES = 64 * 2 ** 20;

export class Shaders {
  #graphics: Graphics | undefined;
  /** There is no WebGL 2 here: asked once, and then known. */
  #none = false;
  /** There was one, and the browser has not given another one yet. */
  #reset = false;
  #frame = 0;
  #lastRun = 0;
  /** Something asked for shaders since `takeMissed` and there were none. */
  #missed = false;
  readonly #patient: boolean;

  /**
   * Patient ones do not wait for the browser to compile a shader, which holds everything up for as
   * long as that takes: a run throws `GettingReady` until all it takes is there. That is for small
   * pictures on the page of the editor. A frame of a video waits.
   */
  constructor({ patient = false }: { readonly patient?: boolean } = {}) {
    this.#patient = patient;
  }

  /** Whether this browser can run them. */
  get works(): boolean {
    return this.#ready() !== undefined;
  }

  /** Whether something went without since the last time this was asked. */
  takeMissed(): boolean {
    const missed = this.#missed;
    this.#missed = false;
    return missed;
  }

  /** Notes that something that needs shaders was left out, or drawn another way. */
  miss(): void {
    this.#missed = true;
  }

  /**
   * Runs shaders for a picture of this size and puts it on `context`, in place of what was there.
   * Throws `NoGraphics` where there is no WebGL 2.
   */
  shade(context: Context2D, width: number, height: number, draw: (run: ShaderRun) => void): void {
    const graphics = this.#ready();
    if (!graphics) {
      this.miss();
      throw new NoGraphics();
    }
    this.#lastRun = this.#frame;
    const { gl, canvas } = graphics;
    // Only ever grows while it is in use: another size takes all of its memory anew.
    if (canvas.width < width || canvas.height < height) {
      canvas.width = Math.max(canvas.width, width);
      canvas.height = Math.max(canvas.height, height);
    }
    const lent: Target[] = [];
    let pictures = 0;
    const patient = this.#patient;
    // Goes through all steps also when one is not ready, so that all get compiled at once.
    let ready = true;
    const run: ShaderRun = {
      picture: (source) => upload(graphics, pictures++, source),
      table: (data, wide, high, name) => tableOf(graphics, this.#frame, data, wide, high, name),
      step: (fragment, uniforms, wide, high, fine = false) => {
        const target = take(graphics, this.#frame, wide, high, fine && graphics.halfFloats);
        lent.push(target);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
        gl.viewport(0, 0, target.width, target.height);
        const step = programOf(graphics, fragment, patient);
        if (step) paint(gl, step, uniforms, target.width, target.height, false);
        else ready = false;
        return target;
      },
      finish: (fragment, uniforms) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        // The top left of the canvas, as it is drawn from.
        gl.viewport(0, canvas.height - height, width, height);
        const step = programOf(graphics, fragment, patient);
        if (step) paint(gl, step, uniforms, width, height, true);
        else ready = false;
      },
    };
    try {
      draw(run);
    } finally {
      for (const target of lent) {
        const state = graphics.targets.get(target);
        if (state) state.free = true;
      }
    }
    if (!ready) throw new GettingReady();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.filter = "none";
    context.clearRect(0, 0, width, height);
    context.globalCompositeOperation = "source-over";
    context.drawImage(canvas, 0, 0, width, height, 0, 0, width, height);
  }

  /** A frame is done. The memory of what no frame took for a while goes. */
  end(): void {
    this.#frame += 1;
    const graphics = this.#graphics;
    if (!graphics) return;
    const { gl, canvas, targets, tables, pictures } = graphics;
    const latest = this.#frame - 1;
    let spare = 0;
    // The ones used last are at the end of the list, see `take`.
    for (const [target, { used }] of [...targets].toReversed()) {
      if (used === latest) continue;
      spare += target.bytes;
      if (spare <= SPARE_BYTES && latest - used < KEEP_FRAMES) continue;
      gl.deleteFramebuffer(target.framebuffer);
      gl.deleteTexture(target.texture);
      targets.delete(target);
    }
    for (const [name, table] of tables) {
      if (this.#frame - table.used <= KEEP_FRAMES) continue;
      gl.deleteTexture(table.texture);
      tables.delete(name);
    }
    if (this.#frame - this.#lastRun === KEEP_FRAMES) {
      for (const { texture } of pictures) gl.deleteTexture(texture);
      pictures.length = 0;
      canvas.width = 1;
      canvas.height = 1;
    }
  }

  #ready(): Graphics | undefined {
    if (this.#none) return undefined;
    // The graphics card can reset at any time, and then a new canvas starts over.
    if (this.#graphics && !this.#graphics.gl.isContextLost()) return this.#graphics;
    const had = this.#graphics !== undefined || this.#reset;
    this.#graphics = makeGraphics();
    // After a reset the browser may take a while to give another one, so that is asked again.
    if (this.#graphics) this.#reset = false;
    else if (had) this.#reset = true;
    else this.#none = true;
    return this.#graphics;
  }
}

function makeGraphics(): Graphics | undefined {
  if (typeof OffscreenCanvas !== "function") return undefined;
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  if (!gl || gl.isContextLost()) return undefined;
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // Pictures come as the canvas has them: premultiplied, with the first row at the top.
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.disable(gl.BLEND);
  return {
    gl,
    canvas,
    programs: new Map(),
    pictures: [],
    tables: new Map(),
    targets: new Map(),
    halfFloats: gl.getExtension("EXT_color_buffer_float") !== null,
    parallel: gl.getExtension("KHR_parallel_shader_compile") !== null,
  };
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("No shader");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** The program of a fragment shader. Undefined while it compiles, for somebody `patient`. */
function programOf(
  { gl, programs, parallel }: Graphics,
  fragment: string,
  patient: boolean,
): Program | undefined {
  let made = programs.get(fragment);
  if (!made) {
    const program = gl.createProgram();
    const parts = [
      compile(gl, gl.VERTEX_SHADER, VERTEX),
      compile(gl, gl.FRAGMENT_SHADER, HEAD + fragment),
    ];
    for (const part of parts) gl.attachShader(program, part);
    gl.bindAttribLocation(program, 0, "corner");
    gl.linkProgram(program);
    made = { program, parts, places: new Map(), ready: false };
    programs.set(fragment, made);
  }
  if (made.ready) return made;
  const { program, parts } = made;
  // Asking for anything else waits until it is compiled.
  if (patient && parallel && !gl.getProgramParameter(program, COMPLETION_STATUS)) return undefined;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const said = [...parts.map((part) => gl.getShaderInfoLog(part)), gl.getProgramInfoLog(program)];
    throw new Error(said.filter(Boolean).join("\n") || "The program did not link");
  }
  for (const part of parts) gl.deleteShader(part);
  made.ready = true;
  return made;
}

function paint(
  gl: WebGL2RenderingContext,
  { program, places }: Program,
  uniforms: Uniforms,
  width: number,
  height: number,
  upsideDown: boolean,
): void {
  gl.useProgram(program);
  const placeOf = (name: string): WebGLUniformLocation | null => {
    let place = places.get(name);
    if (place === undefined) {
      place = gl.getUniformLocation(program, name);
      places.set(name, place);
    }
    return place;
  };
  let unit = 0;
  for (const [name, value] of Object.entries(uniforms)) {
    const place = placeOf(name);
    if (typeof value === "number") gl.uniform1f(place, value);
    else if ("texture" in value) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value.texture);
      gl.uniform1i(place, unit);
      unit += 1;
    } else if (value.length === 2) gl.uniform2fv(place, value);
    else if (value.length === 3) gl.uniform3fv(place, value);
    else if (value.length === 4) gl.uniform4fv(place, value);
    else gl.uniform1fv(place, value);
  }
  gl.uniform1f(placeOf("upsideDown"), upsideDown ? 1 : 0);
  // How large what is drawn is, for shaders that go by pixels.
  gl.uniform2f(placeOf("size"), width, height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

function newTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

/** A picture in the texture for the first, second and so on of a run, taken again if it fits. */
function upload(
  { gl, pictures }: Graphics,
  index: number,
  source: ImageBitmap | OffscreenCanvas,
): ShaderTexture {
  const { width, height } = source;
  const before = pictures[index];
  gl.activeTexture(gl.TEXTURE0);
  const texture = before?.texture ?? newTexture(gl);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  if (before && before.width === width && before.height === height) {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return before;
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  const made = { texture, width, height };
  pictures[index] = made;
  return made;
}

/** A table that is uploaded once for as long as frames take it, by the thing it was made from. */
function tableOf(
  { gl, tables }: Graphics,
  frame: number,
  data: Uint8Array | Float32Array,
  width: number,
  height: number,
  name: object,
): ShaderTexture {
  const known = tables.get(name);
  if (known) {
    known.used = frame;
    return known;
  }
  gl.activeTexture(gl.TEXTURE0);
  const texture = newTexture(gl);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  if (data instanceof Float32Array) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, data);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const made = { texture, width, height, used: frame };
  tables.set(name, made);
  return made;
}

/** A texture of this size to draw a step into, that nothing in this run has. */
function take(
  { gl, targets }: Graphics,
  frame: number,
  width: number,
  height: number,
  fine: boolean,
): Target {
  const wide = Math.max(Math.round(width), 1);
  const high = Math.max(Math.round(height), 1);
  const key = `${wide}x${high}${fine ? "f" : ""}`;
  for (const [target, state] of targets) {
    if (!state.free || target.key !== key) continue;
    targets.delete(target);
    targets.set(target, { free: false, used: frame });
    return target;
  }
  gl.activeTexture(gl.TEXTURE0);
  const texture = newTexture(gl);
  const [format, type] = fine ? [gl.RGBA16F, gl.HALF_FLOAT] : [gl.RGBA8, gl.UNSIGNED_BYTE];
  gl.texImage2D(gl.TEXTURE_2D, 0, format, wide, high, 0, gl.RGBA, type, null);
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const bytes = wide * high * (fine ? 8 : 4);
  const target = { texture, framebuffer, width: wide, height: high, key, bytes };
  targets.set(target, { free: false, used: frame });
  return target;
}

/** Half as large, from the sixteen pixels around each new one: a wide enough mix not to flicker. */
const HALVE = `
uniform sampler2D picture;
uniform vec2 pixel;
void main() {
  color = 0.25 * (
    texture(picture, uv + pixel * vec2(-1.0, -1.0)) + texture(picture, uv + pixel * vec2(1.0, -1.0)) +
    texture(picture, uv + pixel * vec2(-1.0, 1.0)) + texture(picture, uv + pixel * vec2(1.0, 1.0)));
}`;

/** One way of a Gaussian blur, two pixels to a sample, which lies between them by their weights. */
const GAUSS = `
uniform sampler2D picture;
uniform vec2 pixel;
uniform float sigma;
float weight(float at) { return exp(-0.5 * at * at / (sigma * sigma)); }
void main() {
  vec4 sum = texture(picture, uv);
  float total = 1.0;
  int reach = int(ceil(sigma * 3.0));
  for (int at = 1; at <= reach; at += 2) {
    float a = weight(float(at));
    float b = weight(float(at + 1));
    float both = a + b;
    vec2 off = pixel * (float(at) + b / both);
    sum += both * (texture(picture, uv + off) + texture(picture, uv - off));
    total += 2.0 * both;
  }
  color = sum / total;
}`;

/** The widest blur, in pixels, that is done at the size of the picture. */
const FINEST_SIGMA = 4;
/** What halving a picture once blurs it, as the square of a standard deviation in its pixels. */
const HALVE_VARIANCE = 1.25;

/** How often a picture is halved before a blur of `sigma` pixels, and how wide that is then. */
export function blurLevels(sigma: number): { readonly halvings: number; readonly rest: number } {
  const halvings = sigma <= FINEST_SIGMA ? 0 : Math.ceil(Math.log2(sigma / FINEST_SIGMA));
  const done = (HALVE_VARIANCE * (4 ** halvings - 1)) / 3;
  return { halvings, rest: Math.sqrt(Math.max(sigma * sigma - done, 0)) / 2 ** halvings };
}

/**
 * A Gaussian blur with a standard deviation of `sigma` pixels of the picture, repeating its edge.
 * A wide one works on a smaller copy, which costs less the wider it is and looks the same: what it
 * gives can be smaller than the picture, and is read as any other texture.
 */
export function blurred(run: ShaderRun, picture: ShaderTexture, sigma: number): ShaderTexture {
  if (!(sigma > 0.05)) return picture;
  const { halvings, rest } = blurLevels(sigma);
  let current = picture;
  for (let level = 0; level < halvings; level += 1) {
    const pixel = [1 / current.width, 1 / current.height];
    const width = Math.ceil(current.width / 2);
    const height = Math.ceil(current.height / 2);
    current = run.step(HALVE, { picture: current, pixel }, width, height, true);
  }
  const { width, height } = current;
  const across = { picture: current, pixel: [1 / width, 0], sigma: rest };
  current = run.step(GAUSS, across, width, height, true);
  return run.step(
    GAUSS,
    { picture: current, pixel: [0, 1 / height], sigma: rest },
    width,
    height,
    true,
  );
}
