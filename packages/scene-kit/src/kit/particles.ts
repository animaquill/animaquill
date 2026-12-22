import type { Particle, ParticlesOptions, Target } from "aq/kit";
import { complain } from "./complain.ts";
import { addPart, aq, unit } from "./runtime.ts";
import { particlesOf, wrap } from "./swarm.ts";
import { oneElement } from "./targets.ts";

interface Size {
  readonly width: number;
  readonly height: number;
  readonly u: number;
}

type Draw = NonNullable<ParticlesOptions["draw"]>;
type Look = NonNullable<ParticlesOptions["look"]>;

const TURN = Math.PI * 2;

/** A soft round light, drawn once per color: painting a gradient for each would take all day. */
const glows = new Map<string, ImageBitmap>();
const GLOW = 64;
function glowOf(color: string): ImageBitmap {
  const made = glows.get(color);
  if (made) return made;
  const canvas = new OffscreenCanvas(GLOW, GLOW);
  const context = canvas.getContext("2d");
  if (context) {
    const half = GLOW / 2;
    const gradient = context.createRadialGradient(half, half, 0, half, half, half);
    // The color at the edge has to be the same, only without anything of it.
    for (const [at, share] of [
      [0, 100],
      [0.25, 85],
      [0.6, 28],
      [1, 0],
    ] as const) {
      gradient.addColorStop(at, `color-mix(in srgb, ${color} ${share}%, transparent)`);
    }
    context.fillStyle = gradient;
    context.fillRect(0, 0, GLOW, GLOW);
  }
  // A canvas would be copied again for every particle that is drawn from it.
  const glow = canvas.transferToImageBitmap();
  glows.set(color, glow);
  return glow;
}

const LOOKS: Readonly<Record<Look, Draw>> = {
  dust(context, { x, y, depth, a, b, c, color }, seconds, { width, height, u }) {
    const size = (5 + depth ** 3 * 46) * u;
    const speed = (6 + depth * 26) * u;
    const left = wrap(
      x + Math.sin(seconds * 0.25 + a * TURN) * 40 * u + (b - 0.5) * speed * seconds,
      width,
      size,
    );
    const top = wrap(y - speed * seconds, height, size);
    context.globalAlpha =
      (0.75 - depth * 0.5) * (0.55 + 0.45 * Math.sin(seconds * (0.5 + b) + c * TURN));
    // Too small to see that it is soft, and a dot takes a tenth of the time.
    if (size < 12 * u) {
      context.fillStyle = color;
      context.beginPath();
      context.arc(left, top, size * 0.5, 0, TURN);
      context.fill();
      return;
    }
    context.drawImage(glowOf(color), left - size, top - size, size * 2, size * 2);
  },
  snow(context, { x, y, depth, a, b, color }, seconds, { width, height, u }) {
    const size = (2.5 + depth * 8) * u;
    const left = wrap(
      x + Math.sin(seconds * (0.5 + b * 0.6) + a * TURN) * (14 + depth * 30) * u,
      width,
      size,
    );
    const top = wrap(y + (50 + depth * 130) * u * seconds, height, size);
    context.globalAlpha = 0.3 + depth * 0.6;
    context.fillStyle = color;
    context.beginPath();
    context.arc(left, top, size, 0, TURN);
    context.fill();
  },
  stars(context, { x, y, depth, a, b, color }, seconds, { u }) {
    const size = (1.1 + depth ** 6 * 3.4) * u;
    context.globalAlpha =
      (0.35 + depth * 0.65) * (0.7 + 0.3 * Math.sin(seconds * (0.8 + b * 1.6) + a * TURN));
    context.fillStyle = color;
    context.beginPath();
    context.arc(x, y, size, 0, TURN);
    context.fill();
    if (depth > 0.94)
      context.drawImage(glowOf(color), x - size * 5, y - size * 5, size * 10, size * 10);
  },
  bubbles(context, { x, y, depth, a, b, color }, seconds, { width, height, u }) {
    const size = (8 + depth ** 2 * 44) * u;
    const left = wrap(x + Math.sin(seconds * (0.6 + b) + a * TURN) * 24 * u, width, size);
    const top = wrap(y - (30 + depth * 70) * u * seconds, height, size);
    context.globalAlpha = 0.16 + depth * 0.34;
    context.strokeStyle = color;
    context.lineWidth = (1.5 + depth * 2) * u;
    context.beginPath();
    context.arc(left, top, size, 0, TURN);
    context.stroke();
    context.beginPath();
    context.arc(left, top, size * 0.68, Math.PI * 1.08, Math.PI * 1.42);
    context.stroke();
  },
  confetti(context, { x, y, depth, a, b, c, color }, seconds, { width, height, u }) {
    const size = (10 + depth * 16) * u;
    const left = wrap(x + Math.sin(seconds * (1 + b) + a * TURN) * 36 * u, width, size);
    const top = wrap(y + (120 + depth * 200) * u * seconds, height, size);
    context.globalAlpha = 0.95;
    context.fillStyle = color;
    context.save();
    context.translate(left, top);
    context.rotate(seconds * (b - 0.5) * 5 + a * TURN);
    // Turning over in the air makes it narrower and wider.
    context.scale(1, Math.cos(seconds * (2 + c * 3) + a * TURN));
    context.fillRect(-size / 2, -size / 3.4, size, size / 1.7);
    context.restore();
  },
};

const COLORS: Readonly<Record<Look, readonly string[]>> = {
  dust: ["--accent", "--accent", "--accent-2"],
  snow: ["--fg"],
  stars: ["--fg", "--fg", "--fg", "--accent"],
  bubbles: ["--accent-2", "--accent-2", "--accent"],
  confetti: ["--series-1", "--series-2", "--series-3", "--series-4", "--series-5"],
};

/**
 * Colors the way a canvas takes them, which knows nothing about the variables of the page. What is in
 * a canvas has styles like anything else and never shows, so that is where to ask.
 */
function colorsOf(canvas: HTMLCanvasElement, colors: readonly string[]): string[] {
  const probe = document.createElement("i");
  probe.style.transition = "none";
  canvas.append(probe);
  const found = colors.flatMap((color) => {
    const value = color.trim().startsWith("--") ? `var(${color.trim()})` : color;
    if (!CSS.supports("color", value)) {
      complain(`particles: "${color}" is not a color`);
      return [];
    }
    if (!/var\(|currentcolor|light-dark/i.test(value)) return [value];
    probe.style.color = value;
    return [getComputedStyle(probe).color];
  });
  probe.remove();
  return found;
}

export function particles(target: Target, options: ParticlesOptions = {}): void {
  const { count = 120, seed = 1, look = "dust", colors, speed = 1 } = options;
  const canvas = oneElement(target, "particles");
  if (!canvas) return;
  if (!(canvas instanceof HTMLCanvasElement)) {
    complain(`particles: <${canvas.localName}> is not a <canvas>`);
    return;
  }
  const draw = options.draw ?? LOOKS[look];
  if (!draw) {
    complain(`particles: there is no look "${look}"; there is ${Object.keys(LOOKS).join(", ")}`);
    return;
  }
  // Behind the page, where it is out of the way of what one reads.
  canvas.dataset["aqLayer"] ??= "back";
  const context = canvas.getContext("2d");
  if (!context) return;
  const own = colorsOf(canvas, colors ?? []);
  const palette = own.length > 0 ? own : colorsOf(canvas, COLORS[look] ?? COLORS.dust);
  let made: { readonly size: Size; readonly all: readonly Particle[] } | undefined;
  addPart({
    seek: (seconds) => {
      const { clientWidth: width, clientHeight: height } = canvas;
      if (width === 0 || height === 0) return;
      if (made?.size.width !== width || made.size.height !== height) {
        const size = { width, height, u: unit() };
        made = { size, all: particlesOf(count, seed, size, palette) };
      }
      const { pixelRatio } = aq.view;
      const [across, down] = [Math.round(width * pixelRatio), Math.round(height * pixelRatio)];
      if (canvas.width !== across) canvas.width = across;
      if (canvas.height !== down) canvas.height = down;
      context.reset();
      context.scale(across / width, down / height);
      for (const particle of made.all) draw(context, particle, seconds * speed, made.size);
      context.globalAlpha = 1;
    },
  });
}
