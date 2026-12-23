import { buildRenderPlan, showsAt, transitionsNotDone, type ProjectState } from "@animaquill/core";
import type { FileKind, FolderAccess, LocalFolder, ProjectLibrary } from "@animaquill/host";
import { failureOf, StillFailed } from "@animaquill/render";
import type { TFunction } from "i18next";
import type { PreviewStatus } from "../preview/status.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import type { OutputCheck } from "../problems/output.ts";
import type { Dialogs } from "../workbench/dialogs.ts";
import type { Notifications } from "../workbench/notifications.ts";
import { projectKeyOf, type ProjectSession } from "../workbench/session.ts";
import {
  ExportCompositor,
  exportCompositorOptions,
  type ExportCompositorOptions,
} from "./compositor.ts";
import { savePicture } from "./picture-file.ts";
import { EXPORTS_FOLDER } from "./request.ts";
import { describeFailure, notDoneFailure, type ExportFailure } from "./words.ts";

export interface StillExportOptions {
  readonly session: ProjectSession;
  readonly timeline: TimelineEditor;
  readonly projects: ProjectLibrary;
  readonly folders: FolderAccess;
  /** The folder of the project, whose exports go in there. */
  readonly projectFolder?: () => LocalFolder | undefined;
  readonly preview: PreviewStatus;
  readonly dialogs: Dialogs;
  readonly notifications: Notifications;
  readonly t: TFunction;
  readonly compositorUrl: string;
  readonly sceneOrigins: readonly string[];
  readonly sceneStage: "plain" | undefined;
  /** For tests. */
  readonly compositor?: (options: ExportCompositorOptions) => StillCompositor;
  readonly encode?: (image: ImageBitmap, format: StillFormat) => Promise<Blob>;
  /** Asks before a picture that this editor would make otherwise than the project says. */
  readonly differences?: OutputCheck;
}

export type StillCompositor = Pick<ExportCompositor, "still" | "dispose">;

export type StillFormat = "png" | "jpg";

const KINDS: Readonly<Record<StillFormat, Omit<FileKind, "description">>> = {
  png: { mime: "image/png", extension: "png" },
  jpg: { mime: "image/jpeg", extension: "jpg" },
};
/** How good a JPEG of a frame is: for posting it, with nothing to see of the compression. */
const JPEG_QUALITY = 0.92;

/** A picture to a file, the way it is: PNG has no loss, and nothing has to read the pixels here. */
export async function encodeStill(image: ImageBitmap, format: StillFormat = "png"): Promise<Blob> {
  const canvas = new OffscreenCanvas(image.width, image.height);
  const painter = canvas.getContext("bitmaprenderer");
  if (!painter) throw new Error("No bitmap context");
  painter.transferFromImageBitmap(image);
  return canvas.convertToBlob({ type: KINDS[format].mime, quality: JPEG_QUALITY });
}

/** Ends as soon as people ask for it. What it was waiting for gets stopped by whoever called this. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    work.then(resolve, reject);
  });
}

/**
 * The saved project at the playhead, as a file. There are two ways this ends: a picture with all of
 * it in there, or no picture and what is in the way. Something that only looks finished is the worst
 * thing an export can do, because nobody looks at it again before it goes out.
 */
export class StillExport {
  readonly #options: StillExportOptions;

  constructor(options: StillExportOptions) {
    this.#options = options;
  }

  async run(format: StillFormat = "png"): Promise<void> {
    const { session, timeline, dialogs, notifications, t } = this.#options;
    const { store } = session;
    const { model, shownFrame: frame } = timeline;
    if (!store || !model) return;
    const state = store.getState();
    const plan = buildRenderPlan(state, model.id);
    if (!plan) return;
    if (model.duration === 0) {
      await this.#notice(t("export.emptyTimeline"));
      return;
    }
    const seconds = frame / model.rate.fps;
    // A picture is no sound: only what shows otherwise than the project says stops it.
    const notDone = transitionsNotDone(plan, undefined);
    const otherwise = notDone.find((span) => showsAt(span, seconds));
    if (otherwise) {
      await this.#say(notDoneFailure(otherwise), state);
      return;
    }
    const query = { timeline: model.id, part: "picture", from: seconds, to: seconds } as const;
    if (this.#options.differences && !(await this.#options.differences.confirm(state, query)))
      return;
    const progress = dialogs.progress({
      title: t("export.frameRunning"),
      cancel: t("dialog.cancel"),
      stopping: t("export.frameStopping"),
    });
    const { signal } = progress;
    let compositor: StillCompositor | undefined;
    let failure: unknown;
    try {
      compositor = this.#open(state, projectKeyOf(store), plan);
      const image = await untilAborted(compositor.still(seconds), signal);
      const file = await (this.#options.encode ?? encodeStill)(image, format);
      signal.throwIfAborted();
      const name = t("export.frameFile", {
        name: state.manifest.name,
        frame,
        extension: KINDS[format].extension,
        interpolation: { escapeValue: false },
      });
      const { folders, projectFolder } = this.#options;
      const saved = await savePicture(
        { folders, folder: projectFolder?.(), path: [EXPORTS_FOLDER] },
        file,
        name,
        { ...KINDS[format], description: t("export.cover.kind") },
      );
      notifications.push(
        t("export.frameDone", { file: saved, interpolation: { escapeValue: false } }),
      );
    } catch (error) {
      failure = error;
    } finally {
      compositor?.dispose();
      progress.close();
    }
    if (signal.aborted) notifications.push(t("export.frameCancelled"));
    else if (failure !== undefined) await this.#tell(failure, state);
  }

  #open(
    state: ProjectState,
    project: string,
    plan: ExportCompositorOptions["plan"],
  ): StillCompositor {
    const options = exportCompositorOptions(this.#options, state, project, plan);
    return this.#options.compositor?.(options) ?? new ExportCompositor(options);
  }

  async #tell(error: unknown, state: ProjectState): Promise<void> {
    if (!(error instanceof StillFailed)) console.warn("No still", error);
    await this.#say(failureOf(error), state);
  }

  async #say(failure: ExportFailure, state: ProjectState): Promise<void> {
    await this.#notice(describeFailure(this.#options.t, failure, state, this.#options.timeline));
  }

  async #notice(message: string): Promise<void> {
    const { dialogs, t } = this.#options;
    await dialogs.confirm({
      title: t("export.frameFailed"),
      message,
      confirm: t("dialog.close"),
      noticeOnly: true,
    });
  }
}
