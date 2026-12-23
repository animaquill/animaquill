import type { RenderLayer } from "@animaquill/core";
import { effectWorksAt, missingTransitionAt, shownAt } from "@animaquill/core/view";
import type { SceneStatus } from "./index.ts";

/** Why there is no picture of a moment. There is never a picture with something missing in it. */
export type StillFailure =
  /** The editor does not have the file of this clip. */
  | { readonly reason: "missing-file"; readonly layer: string; readonly file: string }
  | { readonly reason: "cannot-decode"; readonly layer: string; readonly file: string }
  /** The scene of this clip is not running, and what is left of it is a placeholder. */
  | { readonly reason: "scene"; readonly layer: string; readonly status: SceneStatus }
  /**
   * A transition of this clip that this editor cannot do yet, or does not know. The preview shows a
   * fade there, and a picture that goes out into the world does not get something else.
   */
  | { readonly reason: "transition"; readonly layer: string }
  /** The scene says it got to the frame, and its picture of that frame never came. */
  | {
      readonly reason: "scene-frame";
      readonly layer: string;
      readonly wanted: number;
      /** The frame of the picture it does have. */
      readonly got?: number;
    }
  /** The file of a font of its text could not be had or read: `font` is its name. */
  | { readonly reason: "font"; readonly layer: string; readonly font: string }
  /** What its scene imports of the built-in libraries could not be loaded, by id. */
  | { readonly reason: "library"; readonly layer: string; readonly libraries: readonly string[] }
  /** The encoder of an export failed, which may be the graphics card, and is no fault of the project. */
  | { readonly reason: "encoder"; readonly message: string }
  /**
   * An effect or a transition needs shaders, and this browser has no WebGL 2: usually its graphics
   * acceleration is off. The preview goes on without it.
   */
  | { readonly reason: "graphics" }
  /** The compositor stopped answering. */
  | { readonly reason: "compositor" }
  /** Drawing or reading back went wrong, which says something about the browser. */
  | { readonly reason: "failed"; readonly message: string };

export class StillFailed extends Error {
  readonly failure: StillFailure;

  constructor(failure: StillFailure) {
    super(`No still: ${failure.reason}`);
    this.failure = failure;
  }
}

export const failureOf = (error: unknown): StillFailure =>
  error instanceof StillFailed
    ? error.failure
    : { reason: "failed", message: error instanceof Error ? error.message : String(error) };

/**
 * Files that take the editor a moment. The preview draws what it has and draws again when the rest
 * comes, and a picture that goes out into the world only gets one chance.
 */
export class FileArrivals {
  readonly #waiting = new Map<string, PromiseWithResolvers<Blob | undefined>>();

  /** Resolves to undefined when the editor says that it does not have the file. */
  wait(id: string): Promise<Blob | undefined> {
    let waiting = this.#waiting.get(id);
    if (!waiting) {
      waiting = Promise.withResolvers();
      this.#waiting.set(id, waiting);
    }
    return waiting.promise;
  }

  settle(id: string, file: Blob | undefined): void {
    this.#waiting.get(id)?.resolve(file);
    this.#waiting.delete(id);
  }
}

/** What a strict picture is made from. What it gives is for the caller to draw and to close. */
export interface StillSources<Picture extends { close(): void }> {
  /** Resolves when the file is here, to undefined when it is not going to be. */
  file(id: string): Promise<Blob | undefined>;
  /** Resolves to undefined, or rejects, when the file cannot be read. */
  image(layer: RenderLayer, id: string, file: Blob): Promise<Picture | undefined>;
  video(layer: RenderLayer, id: string, file: Blob): Promise<Picture | undefined>;
  /** A text, laid out in its own fonts. Rejects with `StillFailed` when one of them is not there. */
  text(layer: RenderLayer): Promise<Picture>;
  /** The picture of the frame the scene has to be on. Rejects with `StillFailed` if there is none. */
  scene(layer: RenderLayer): Promise<Picture>;
}

async function pictureFor<Picture extends { close(): void }>(
  layer: RenderLayer,
  seconds: number,
  sources: StillSources<Picture>,
): Promise<Picture | undefined> {
  const { source } = layer;
  if (missingTransitionAt(layer, seconds)) {
    throw new StillFailed({ reason: "transition", layer: layer.id });
  }
  // Nothing of it reaches the picture, so nothing about it can be wrong with the picture.
  if (source.kind === "color" || shownAt(layer, seconds) <= 0) return undefined;
  if (source.kind === "scene") return sources.scene(layer);
  if (source.kind === "text") return sources.text(layer);
  const { file: id } = source;
  const file = await sources.file(id);
  if (!file) throw new StillFailed({ reason: "missing-file", layer: layer.id, file: id });
  const read = source.kind === "image" ? sources.image : sources.video;
  const picture = await read(layer, id, file).catch(() => undefined);
  if (!picture) throw new StillFailed({ reason: "cannot-decode", layer: layer.id, file: id });
  return picture;
}

/**
 * Waits for the files that the effects at a moment take, and fails when one of them does not come
 * or is not what it should be. The preview goes on without it.
 */
export async function stillEffectFiles(
  layers: readonly RenderLayer[],
  seconds: number,
  read: (id: string) => Promise<"read" | "missing-file" | "cannot-decode">,
): Promise<void> {
  for (const layer of layers) {
    for (const effect of layer.effects ?? []) {
      if (!effect.files || !effectWorksAt(effect, seconds)) continue;
      for (const file of Object.values(effect.files)) {
        const reason = await read(file);
        if (reason !== "read") throw new StillFailed({ reason, layer: layer.id, file });
      }
    }
  }
}

/**
 * Everything a moment needs, by layer, or a failure and nothing at all. Undefined is for what takes
 * no picture. It waits for all of them, because what did arrive has to be closed again.
 */
export async function stillPictures<Picture extends { close(): void }>(
  layers: readonly RenderLayer[],
  seconds: number,
  sources: StillSources<Picture>,
): Promise<readonly (Picture | undefined)[]> {
  const all = await Promise.allSettled(layers.map((layer) => pictureFor(layer, seconds, sources)));
  const failed = all.find((result) => result.status === "rejected");
  if (!failed)
    return all.map((result) => (result.status === "fulfilled" ? result.value : undefined));
  for (const result of all) if (result.status === "fulfilled") result.value?.close();
  throw failed.reason;
}
