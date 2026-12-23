import { type ClipState, type ProjectState, type TransitionNotDone } from "@animaquill/core";
import { type StillFailure, failureOf } from "@animaquill/render";
import type { TFunction } from "i18next";
import type { SoundFailure } from "../media/sounds.ts";
import { describeStatus } from "../preview/problems.ts";
import { clipName } from "../properties/names.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { SoundNotMade } from "./made-sounds.ts";
import { SoundFailed } from "@animaquill/audio";

/**
 * Why a moment did not make it into the file: a picture, a sound that code did not make, or a
 * transition that this editor does not do yet, which would come out otherwise than it says.
 */
export type ExportFailure =
  | StillFailure
  | { readonly reason: "sound-not-made"; readonly layer: string; readonly why: SoundFailure }
  | ({ readonly reason: "not-done"; readonly layer: string } & Pick<
      TransitionNotDone,
      "use" | "media"
    >);

/** The failure for a transition that this editor does not do yet. See `transitionsNotDone`. */
export const notDoneFailure = ({ clip, use, media }: TransitionNotDone): ExportFailure => ({
  reason: "not-done",
  layer: clip,
  use,
  media,
});

/** What stopped a picture or a sound, whichever of the two it was. */
export function failureOfAny(error: unknown): ExportFailure {
  if (error instanceof SoundNotMade) {
    return { reason: "sound-not-made", layer: error.sound.id, why: error.why };
  }
  if (error instanceof SoundFailed) {
    return { reason: error.reason, layer: error.sound.id, file: error.sound.file };
  }
  return failureOf(error);
}

/** What people call what a failure is about. */
function nameOf(
  t: TFunction,
  clip: ClipState | undefined,
  state: ProjectState,
  file: string | undefined,
): string {
  const assets = file === undefined ? [] : Object.values(state.assets ?? {});
  const asset = assets.find(({ hash }) => hash === file);
  return clip ? clipName(t, state, clip) : (asset?.name ?? t("timeline.kind.scene"));
}

/** What people get told about why there is no picture. */
export function describeFailure(
  t: TFunction,
  failure: ExportFailure,
  state: ProjectState,
  timeline: Pick<TimelineEditor, "model">,
): string {
  const plain = { interpolation: { escapeValue: false } };
  if (failure.reason === "compositor") return t("export.failure.compositor");
  if (failure.reason === "graphics") return t("export.failure.graphics");
  if (failure.reason === "encoder") {
    return t("export.failure.encoder", { message: failure.message, ...plain });
  }
  if (failure.reason === "failed") {
    return t("export.failure.other", { message: failure.message, ...plain });
  }
  const clip = timeline.model?.boxes.get(failure.layer)?.clip;
  const file = "file" in failure ? failure.file : undefined;
  const name = nameOf(t, clip, state, file);
  if (failure.reason === "missing-file") {
    return t("export.failure.missingFile", { name, ...plain });
  }
  if (failure.reason === "cannot-decode") {
    return t("export.failure.cannotDecode", { name, ...plain });
  }
  if (failure.reason === "sound-not-made") {
    return t(`sound.failed.${failure.why}`, { name, ...plain });
  }
  if (failure.reason === "scene-frame") {
    return t("export.failure.sceneFrame", { name, wanted: failure.wanted, ...plain });
  }
  if (failure.reason === "library") {
    const libraries = failure.libraries.join("、");
    return t("export.failure.library", { name, libraries, ...plain });
  }
  if (failure.reason === "font") {
    return t("export.failure.font", { name, font: failure.font, ...plain });
  }
  if (failure.reason === "transition") return t("export.failure.transition", { name, ...plain });
  if (failure.reason === "not-done") {
    if (failure.use === "effect") return t("export.failure.effect", { name, ...plain });
    if (failure.media === "sound") return t("export.failure.soundTransition", { name, ...plain });
    const key = failure.use === "join" ? "export.failure.join" : "export.failure.transition";
    return t(key, { name, ...plain });
  }
  const { status } = failure;
  if (status.state === "unsupported") return t("export.failure.sceneUnsupported");
  if (status.state === "off" && status.skipped) {
    return t("export.failure.sceneHeld", { name, ...plain });
  }
  if (status.state === "off") return t("export.failure.sceneOff");
  if (status.state === "too-new") return t("preview.tooNew", { name, ...plain });
  if (status.state === "stopped") return describeStatus(t, name, status);
  return t("export.failure.sceneClosed", { name, ...plain });
}
