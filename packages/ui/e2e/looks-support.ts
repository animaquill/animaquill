import type { Page } from "@playwright/test";
import { BUILT_IN_TRANSITIONS } from "@animaquill/schema";
import { plannedFonts, type RenderLayer, type RenderPlan } from "@animaquill/core";
import { CATALOG } from "@animaquill/fonts";
import { content, expect, findCompositor } from "./support.ts";

/**
 * Pictures of transitions and effects as the compositor makes them for an export: plans that go
 * straight to it, with sample pictures, and stills of moments of them put together in one image.
 */

/** Sample pictures, drawn by the browser: a landscape, a page of a science video, and two figures. */
export const SAMPLES: Readonly<Record<string, string>> = {
  landscape: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
    <defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#1d3f7a"/><stop offset=".55" stop-color="#e58a5c"/><stop offset="1" stop-color="#ffd9a0"/></linearGradient>
    <linearGradient id="w" x2="0" y2="1"><stop stop-color="#e39a6a"/><stop offset="1" stop-color="#1c3a5e"/></linearGradient></defs>
    <rect width="1280" height="720" fill="url(#s)"/><circle cx="860" cy="330" r="62" fill="#fff3d0"/>
    <path d="M0 430 180 260 330 380 520 190 760 420 930 300 1280 450V720H0Z" fill="#5a4a78"/>
    <path d="M0 500 240 390 460 490 700 380 980 500 1280 400V720H0Z" fill="#2c2f55"/>
    <rect y="540" width="1280" height="180" fill="url(#w)"/>
    <path d="M790 545h140l-30 14h-80zM800 590h120l-20 10h-80zM815 640h90l-14 8h-60z" fill="#ffe3b0"/>
    <path d="M150 720V470l-34 60h20l-40 70h26l-48 80h70v40zM230 720V520l-26 48h14l-30 56h20l-36 60h52v36z" fill="#141a2e"/></svg>`,
  lesson: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
    <rect width="1280" height="720" fill="#f4efe4"/><rect x="0" y="0" width="1280" height="96" fill="#17624f"/>
    <circle cx="56" cy="48" r="20" fill="#f7c948"/><rect x="92" y="36" width="260" height="24" rx="12" fill="#ffffff"/>
    <circle cx="430" cy="400" r="190" fill="none" stroke="#17624f" stroke-width="10"/><ellipse cx="430" cy="400" rx="190" ry="66" fill="none" stroke="#d1495b" stroke-width="8"/>
    <ellipse cx="430" cy="400" rx="66" ry="190" fill="none" stroke="#2f6fd0" stroke-width="8"/><circle cx="430" cy="400" r="46" fill="#f7c948"/><circle cx="620" cy="400" r="20" fill="#d1495b"/><circle cx="430" cy="210" r="20" fill="#2f6fd0"/>
    <g fill="#26332f"><rect x="740" y="230" width="420" height="44" rx="8"/><rect x="740" y="320" width="380" height="20" rx="10" opacity=".6"/><rect x="740" y="366" width="410" height="20" rx="10" opacity=".6"/><rect x="740" y="412" width="300" height="20" rx="10" opacity=".6"/></g>
    <rect x="740" y="480" width="200" height="66" rx="33" fill="#d1495b"/></svg>`,
  sticker: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">
    <path d="M150 180 170 60 260 140h80l90-80 20 120c60 60 70 260-60 330-60 30-160 30-220 0C10 440 90 240 150 180Z" fill="#f28a3c"/>
    <circle cx="225" cy="270" r="26" fill="#22222a"/><circle cx="375" cy="270" r="26" fill="#22222a"/><path d="M280 330h40l-20 24z" fill="#7a3b1a"/>
    <path d="M300 354c0 40-60 40-60 10M300 354c0 40 60 40 60 10" fill="none" stroke="#7a3b1a" stroke-width="10"/><path d="M210 420c40 60 140 60 180 0 10 90-190 90-180 0Z" fill="#ffe2c0"/></svg>`,
  green: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
    <defs><radialGradient id="g"><stop stop-color="#2fc84a"/><stop offset="1" stop-color="#1d9a36"/></radialGradient><filter id="b"><feGaussianBlur stdDeviation="2.2"/></filter></defs>
    <rect width="1280" height="720" fill="url(#g)"/><g filter="url(#b)"><path d="M400 720c0-170 90-220 240-220s240 50 240 220z" fill="#34507e"/>
    <path d="M585 430h110v90c-20 40-90 40-110 0z" fill="#d79a78"/><ellipse cx="640" cy="330" rx="104" ry="130" fill="#eab391"/>
    <path d="M530 330c-20-150 60-190 120-184 80 4 120 60 100 184-14-60-40-84-60-90-50 20-110 10-140 30-14 16-16 40-20 60Z" fill="#3a2520"/>
    <path d="M470 720c0-60 20-100 50-130M810 720c0-60-20-100-50-130" stroke="#5c9c6a" stroke-width="6" fill="none"/></g>
    <circle cx="602" cy="330" r="9" fill="#2a1c18"/><circle cx="680" cy="330" r="9" fill="#2a1c18"/><path d="M610 392c20 14 44 14 62 0" stroke="#8a4a3a" stroke-width="6" fill="none"/></svg>`,
};

export type Sample = "landscape" | "lesson" | "sticker" | "green";

export const still = (value: unknown) => ({ kind: "still", value }) as const;

/** A layer that shows a sample, whole on the picture. */
export function sampleLayer(
  id: string,
  sample: Sample,
  start: number,
  end: number,
  more: Partial<RenderLayer> = {},
): RenderLayer {
  return {
    id,
    start,
    end,
    offset: 0,
    source: { kind: "image", file: sample },
    fit: "contain",
    channels: {},
    ...more,
  };
}

/** An effect with what it takes, as the layer has it. */
export function withEffects(
  layer: RenderLayer,
  effects: readonly { readonly type: string; readonly values: Readonly<Record<string, unknown>> }[],
): RenderLayer {
  const channels: Record<string, unknown> = { ...layer.channels };
  effects.forEach(({ values }, index) => {
    for (const [name, value] of Object.entries(values))
      channels[`effect.fx${index}.${name}`] = still(value);
  });
  return {
    ...layer,
    channels: channels as RenderLayer["channels"],
    effects: effects.map(({ type }, index) => ({ id: `fx${index}`, type })),
  };
}

export const planOf = (
  layers: readonly RenderLayer[],
  joins: RenderPlan["joins"] = [],
  size: readonly [number, number] = [640, 360],
  background = "#000000",
): RenderPlan => ({
  width: size[0],
  height: size[1],
  stage: { width: 1920, height: 1080 },
  camera: {},
  scenes: { format: "f", language: "zh-CN", fps: { num: 30, den: 1 } },
  background,
  layers: [...layers],
  joins: [...joins],
});

export interface Moment {
  readonly plan: RenderPlan;
  readonly seconds: number;
}

/** Each moment as a still, side by side, `columns` to a row, as a PNG, with each cell this wide. */
export async function sheetOf(
  page: Page,
  moments: readonly Moment[],
  columns: number,
  cell: number,
): Promise<Buffer> {
  await expect
    .poll(async () =>
      (await findCompositor(page))?.evaluate(() => document.querySelector("canvas") !== null),
    )
    .toBe(true);
  const base64 = await content(page, "preview")
    .locator("iframe")
    .evaluate(
      async (element: HTMLIFrameElement, given) => {
        const target = element.contentWindow as Window;
        const files = new Map<string, Blob>();
        for (const [id, svg] of Object.entries(given.samples)) {
          const image = new Image();
          image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
          await image.decode();
          const square = svg.includes('viewBox="0 0 600 600"');
          const canvas = new OffscreenCanvas(square ? 600 : 1280, square ? 600 : 720);
          canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
          files.set(id, await canvas.convertToBlob({ type: "image/png" }));
        }
        const first = given.moments[0];
        if (!first) return "";
        const high = Math.round((given.cell * first.plan.height) / first.plan.width);
        const sheet = new OffscreenCanvas(
          given.columns * given.cell,
          Math.ceil(given.moments.length / given.columns) * high,
        );
        const context = sheet.getContext("2d");
        if (!context) return "";
        context.imageSmoothingQuality = "high";
        const post = (message: unknown) => target.postMessage(message, "*");
        let sent = "";
        for (const [index, { plan, seconds }] of given.moments.entries()) {
          const key = JSON.stringify(plan);
          if (key !== sent) {
            post({ type: "plan", plan });
            sent = key;
            for (const layer of plan.layers) {
              const { source } = layer;
              if (source.kind === "text") {
                for (const { file: id } of source.fonts.flatMap((font) => font.files)) {
                  const file = await (await fetch(`/fonts/${given.fonts[id]}`)).blob();
                  post({ type: "file", id, file });
                }
                continue;
              }
              if (source.kind !== "image") continue;
              const file = files.get(source.file);
              if (file) post({ type: "file", id: source.file, file });
            }
          }
          const request = 700_000 + index + Math.floor(Math.random() * 100_000) * 1000;
          const image = await new Promise<ImageBitmap | undefined>((resolve) => {
            const listen = (event: MessageEvent) => {
              const data = event.data as {
                type?: string;
                request?: number;
                image?: ImageBitmap;
                failure?: unknown;
              };
              if (data?.type !== "still" || data.request !== request) return;
              removeEventListener("message", listen);
              if (data.failure) console.error(JSON.stringify(data.failure));
              resolve(data.image);
            };
            addEventListener("message", listen);
            post({ type: "still", request, seconds });
          });
          if (!image) throw new Error(`No still of ${seconds}`);
          const x = (index % given.columns) * given.cell;
          const y = Math.floor(index / given.columns) * high;
          context.drawImage(image, x, y, given.cell, high);
          image.close();
        }
        const bytes = new Uint8Array(await (await sheet.convertToBlob()).arrayBuffer());
        let text = "";
        for (let at = 0; at < bytes.length; at += 8192)
          text += String.fromCharCode(...bytes.subarray(at, at + 8192));
        return btoa(text);
      },
      {
        samples: SAMPLES,
        fonts: Object.fromEntries(CATALOG.map(({ hash, file }) => [hash, file])),
        moments,
        columns,
        cell,
      },
    );
  return Buffer.from(base64, "base64");
}

/** The points of a transition that its pictures show: the start, three on the way, and the end. */
export const POINTS = [0, 0.25, 0.5, 0.75, 1] as const;

/** Whether a transition moves the characters of a text, and does nothing to anything else. */
export const isForText = (type: string): boolean =>
  BUILT_IN_TRANSITIONS.picture[type]?.sources?.includes("text") === true;

/** Two lines of a title in the middle of the picture, as large as they go into small pictures. */
function textLayer(
  id: string,
  start: number,
  end: number,
  motion: NonNullable<Extract<RenderLayer["source"], { kind: "text" }>["motion"]>,
): RenderLayer {
  const text = "科学 Go\n动起来";
  return {
    id,
    start,
    end,
    offset: 0,
    source: {
      kind: "text",
      text,
      fonts: plannedFonts({}, {}, { text }),
      maxWidth: 1690,
      pictureWidth: 1920,
      motion,
    },
    fit: "fixed",
    base: { left: -845, right: 845, top: -475, bottom: 475 },
    channels: {
      "text.size": still(330),
      "text.color": still("#d1495b"),
      "text.weight": still(900),
    } as unknown as RenderLayer["channels"],
  };
}

/** A transition at one place, as a plan: a join of two samples, or a sample that comes in or goes. */
export function transitionPlan(
  type: string,
  use: "enter" | "exit" | "join",
  more: {
    readonly values?: Readonly<Record<string, string | number>>;
    readonly curve?: readonly [number, number, number, number] | undefined;
    readonly overshoot?: boolean | undefined;
    readonly size?: readonly [number, number];
  } = {},
): RenderPlan {
  const how = { kind: "built-in" as const, type, values: more.values ?? {} };
  const planned = {
    how,
    duration: 2,
    ...(more.curve && { curve: more.curve }),
    ...(more.overshoot && { overshoot: true as const }),
  };
  if (use === "join") {
    const shows = { from: 0, to: 4 };
    return planOf(
      [sampleLayer("a", "landscape", 0, 2, { shows }), sampleLayer("b", "lesson", 2, 4, { shows })],
      [{ ...planned, id: "j", track: "t", from: "a", to: "b", start: 1, end: 3 }],
      more.size,
    );
  }
  if (isForText(type)) {
    const spec = BUILT_IN_TRANSITIONS.picture[type];
    const values = {
      ...Object.fromEntries(
        (spec?.properties ?? []).flatMap(({ path, default: value }) =>
          value === undefined ? [] : [[path, value]],
        ),
      ),
      ...more.values,
    };
    const moves = { ...planned, how: { ...how, values }, start: 1, end: 3 };
    return planOf(
      [sampleLayer("page", "lesson", 0, 4), textLayer("title", 1, 3, { [use]: moves })],
      [],
      more.size,
    );
  }
  // A cut-out on a page, a little to the right of the middle.
  const channels = {
    "transform.width": still(620),
    "transform.height": still(620),
    "transform.x": still(420),
    "transform.y": still(60),
  } as RenderLayer["channels"];
  return planOf(
    [
      sampleLayer("page", "lesson", 0, 4),
      sampleLayer("cat", "sticker", 1, 3, {
        channels,
        [use]: { ...planned, start: 1, end: 3 },
      }),
    ],
    [],
    more.size,
  );
}

/** The moments of a transition at `POINTS`: the last one just before it is over. */
export const transitionMoments = (plan: RenderPlan): readonly Moment[] =>
  POINTS.map((point) => ({ plan, seconds: 1 + Math.min(point, 0.9999) * 2 }));

/** What the pictures of a transition show besides its defaults, on the cut between two clips. */
export const TRANSITION_VARIANTS: Readonly<
  Record<string, readonly Readonly<Record<string, string | number>>[]>
> = {
  zoom: [{}, { way: "out" }],
  shape: [
    {},
    { shape: "heart", centerX: 0.34, centerY: 0.55 },
    { shape: "star" },
    { shape: "diamond", softness: 0.2 },
  ],
  spin: [{}, { turn: "left", angle: 180 }],
  blinds: [{}, { direction: "down", count: 14 }],
};

/** The rows of pictures of a transition: each place it can go, and the cut again for each variant. */
export function transitionSheet(type: string): readonly Moment[] {
  const spec = BUILT_IN_TRANSITIONS.picture[type];
  if (!spec) throw new Error(`No transition ${type}`);
  const variants = TRANSITION_VARIANTS[type] ?? [{}];
  return variants.flatMap((values, index) =>
    spec.uses
      .filter((use) => use === "join" || index === 0)
      .flatMap((use) => {
        // Without its curve, so that the points are points of its progress.
        const plan = transitionPlan(type, use, {
          values,
          overshoot: spec.overshoot,
          size: [960, 540],
        });
        return transitionMoments(plan);
      }),
  );
}

type Values = Readonly<Record<string, unknown>>;

interface EffectRow {
  readonly sample?: Sample;
  /** Smaller than the picture, for what shows around it. */
  readonly small?: boolean;
  readonly sets: readonly Values[];
}

/** What the pictures of each effect show: nothing at first, and then more and more of it. */
export const EFFECT_ROWS: Readonly<Record<string, readonly EffectRow[]>> = {
  hue: [{ sets: [{}, { hue: 60 }, { hue: 120 }, { hue: -90 }, { hue: 180 }] }],
  tones: [
    {
      sets: [
        {},
        { highlights: -1 },
        { shadows: 1 },
        { midtones: 0.6 },
        { highlights: 0.6, shadows: -1 },
      ],
    },
  ],
  "motion-blur": [
    {
      sets: [
        {},
        { distance: 30 },
        { distance: 60 },
        { distance: 150, angle: 45 },
        { distance: 300 },
      ],
    },
  ],
  sharpen: [
    { sets: [{}, { amount: 0.5 }, { amount: 0.8 }, { amount: 2 }, { amount: 5, radius: 5 }] },
  ],
  round: [
    { small: true, sets: [{}, { radius: 24 }, { radius: 48 }, { radius: 150 }, { radius: 900 }] },
  ],
  outline: [
    {
      sample: "sticker",
      small: true,
      sets: [
        {},
        { width: 4 },
        { width: 10 },
        { width: 24, color: "#ffd23c" },
        { width: 60, color: "#d1495b" },
      ],
    },
  ],
  shadow: [
    {
      small: true,
      sets: [
        {},
        { opacity: 0.5 },
        { opacity: 0.8, distance: 60, angle: 45 },
        { opacity: 1, blur: 0, distance: 30, color: "#d1495b" },
        { opacity: 0.6, distance: 0, blur: 160 },
      ],
    },
    {
      sample: "sticker",
      small: true,
      sets: [
        {},
        { opacity: 0.5 },
        { opacity: 0.8, distance: 60, angle: 45 },
        { opacity: 1, blur: 0, distance: 30 },
        { opacity: 0.6, distance: 0, blur: 160 },
      ],
    },
  ],
  reflection: [
    {
      small: true,
      sets: [
        {},
        { opacity: 0.45 },
        { opacity: 0.45, gap: 20 },
        { opacity: 0.8, length: 0.8 },
        { opacity: 0.3, length: 0.2 },
      ],
    },
  ],
  flip: [
    { sets: [{}, { horizontal: true }, { vertical: true }, { horizontal: true, vertical: true }] },
  ],
  glow: [
    {
      sets: [
        {},
        { amount: 0.4 },
        { amount: 0.8 },
        { amount: 1.5, threshold: 0.4 },
        { amount: 3, threshold: 0.8, radius: 200 },
      ],
    },
    {
      sample: "sticker",
      small: true,
      sets: [{}, { amount: 0.4 }, { amount: 0.8 }, { amount: 1.5, threshold: 0.4 }, { amount: 3 }],
    },
  ],
  vignette: [
    {
      sets: [
        {},
        { amount: 0.3 },
        { amount: 0.6 },
        { amount: 1, size: 0.2 },
        { amount: 1, size: 0.6, softness: 0, color: "#ffffff" },
      ],
    },
  ],
  grain: [
    { sets: [{}, { amount: 0.15 }, { amount: 0.3 }, { amount: 0.6 }, { amount: 1, size: 8 }] },
  ],
  aberration: [
    {
      sets: [
        {},
        { amount: 8 },
        { amount: 20 },
        { amount: 20, way: "out" },
        { amount: 40, angle: 45 },
      ],
    },
  ],
  pixelate: [{ sets: [{}, { size: 12 }, { size: 24 }, { size: 60 }, { size: 120 }] }],
  mosaic: [
    {
      sample: "green",
      sets: [
        {},
        { size: 30, width: 0.3, height: 0.3 },
        { size: 40, width: 0.24, height: 0.5, centerY: 0.45, shape: "oval" },
        { size: 40, width: 0.24, height: 0.5, centerY: 0.45, shape: "oval", style: "blur" },
        { size: 60 },
      ],
    },
  ],
  "chroma-key": [
    {
      sample: "green",
      sets: [
        {},
        { tolerance: 0.1 },
        { tolerance: 0.35 },
        { tolerance: 0.35, spill: 0 },
        { tolerance: 0.7 },
      ],
    },
  ],
};

export function effectSheet(type: string): readonly Moment[] {
  return (EFFECT_ROWS[type] ?? []).flatMap(({ sample = "landscape", small, sets }) =>
    [...sets, ...sets].slice(0, 5).map((values) => {
      const channels = {
        "transform.width": still(sample === "sticker" ? 560 : 1000),
        "transform.height": still(560),
        "transform.y": still(-80),
      } as RenderLayer["channels"];
      const layer = sampleLayer("c", sample, 0, 5, small ? { channels } : {});
      const behind = sampleLayer("bg", type === "chroma-key" ? "landscape" : "lesson", 0, 5);
      const plan = planOf([behind, withEffects(layer, [{ type, values }])], [], [960, 540]);
      return { plan, seconds: 1 };
    }),
  );
}

/** How far two pictures of the same size are apart, for each cell of them: 0 to 255 on average. */
export async function differenceOf(
  page: Page,
  one: Buffer,
  other: Buffer,
  columns: number,
  cell: number,
): Promise<readonly number[]> {
  return page.evaluate(
    async (given) => {
      const pixelsOf = async (base64: string) => {
        const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes]));
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext("2d");
        context?.drawImage(image, 0, 0);
        return context?.getImageData(0, 0, image.width, image.height);
      };
      const [a, b] = [await pixelsOf(given.one), await pixelsOf(given.other)];
      if (!a || !b || a.width !== b.width || a.height !== b.height) return [255];
      const high = Math.round((given.cell * 9) / 16);
      const cells = Array.from({ length: given.columns * Math.round(a.height / high) }, () => 0);
      for (let at = 0; at < a.data.length; at += 1) {
        const pixel = Math.floor(at / 4);
        const column = Math.floor((pixel % a.width) / given.cell);
        const row = Math.floor(Math.floor(pixel / a.width) / high);
        const index = row * given.columns + column;
        cells[index] = (cells[index] ?? 0) + Math.abs((a.data[at] ?? 0) - (b.data[at] ?? 0));
      }
      return cells.map((sum) => sum / (given.cell * high * 4));
    },
    { one: one.toString("base64"), other: other.toString("base64"), columns, cell },
  );
}

/** The colors of a picture at places of it, as shares of its width and height. */
export async function colorsOf(
  page: Page,
  png: Buffer,
  places: readonly (readonly [number, number])[],
): Promise<readonly (readonly number[])[]> {
  return page.evaluate(
    async (given) => {
      const bytes = Uint8Array.from(atob(given.png), (char) => char.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes]));
      const context = new OffscreenCanvas(image.width, image.height).getContext("2d");
      context?.drawImage(image, 0, 0);
      return given.places.map(([x, y]) => [
        ...(context
          ?.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1)
          .data.slice(0, 3) ?? []),
      ]);
    },
    { png: png.toString("base64"), places },
  );
}
