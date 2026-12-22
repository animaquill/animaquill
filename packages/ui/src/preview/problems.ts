import { entryOf, type ClipState, type ProjectState } from "@animaquill/core";
import { LIBRARIES, THREE_ADDONS, builtInInstead, isMissingAddon } from "@animaquill/scene-kit";
import type { SceneStatus } from "@animaquill/render";
import type { SceneProblem } from "@animaquill/scene";
import type { TFunction } from "i18next";
import type zhCN from "../i18n/zh-CN.json";

/** What people call a clip with a scene: what they named it, or else what the scene is called. */
export function sceneClipName(
  clip: ClipState | undefined,
  state: ProjectState | undefined,
  t: TFunction,
): string {
  const scene = clip?.source.kind === "scene" ? (clip.source.scene as string) : undefined;
  const known = scene === undefined ? undefined : entryOf(state?.scenes, scene);
  return clip?.name ?? known?.name ?? t("timeline.kind.scene");
}

const fieldsOf = ({ message = "", file = "", line, target = "", code = "" }: SceneProblem) => ({
  message,
  file,
  line: line ?? 0,
  target,
  code,
  // Text from a project is text, whatever it looks like.
  interpolation: { escapeValue: false },
});

/** The libraries a scene can import by name alone. */
const LIBRARY_NAMES = LIBRARIES.filter(({ pinned }) => !pinned)
  .map(({ name }) => name)
  .join("、");

/** The parts of three there are, by what they are called: the folders say nothing to people. */
const ADDON_NAMES = THREE_ADDONS.map((path) => path.replace(/^.*\/|\.js$/g, "")).join("、");

/** What a problem of a scene says in words. A code nobody knows yet shows as it is. */
export function describeProblem(t: TFunction, problem: SceneProblem): string {
  const fields = fieldsOf(problem);
  const { kind, code, line } = problem;
  if (kind === "error") {
    return line === undefined
      ? t("scene.problems.error", fields)
      : t("scene.problems.errorAt", fields);
  }
  if (kind === "rejection") return t("scene.problems.rejection", fields);
  if (kind === "resource") return t("scene.problems.resource", fields);
  if (kind === "blocked") return t("scene.problems.blocked", fields);
  // Where something built in does the same, that is the answer.
  const isLibrary = code === "bare-import" || code === "external-url";
  const instead = isLibrary ? builtInInstead(fields.target) : undefined;
  const isAddon = isLibrary && isMissingAddon(fields.target);
  const answer = isAddon ? "-addon" : instead === undefined ? "" : "-instead";
  return t(`scene.problems.codes.${code}${answer}`, {
    ...fields,
    instead,
    addons: ADDON_NAMES,
    libraries: LIBRARY_NAMES,
    defaultValue: t("scene.problems.other", fields),
  });
}

type StoppedScene = keyof typeof zhCN.preview.stoppedScene;

const RUNTIME_FAILURES = new Set(["missing-entry", "runtime-load", "frame-out-of-range"]);

/** What people should know about a scene that does not run. */
export function describeStatus(
  t: TFunction,
  name: string,
  { state, reason, message = "" }: SceneStatus,
): string {
  if (state === "too-new") return t("preview.tooNew", { name });
  if (state === "retrying") return t("preview.retrying", { name });
  // What a scene says about itself can be a code of the runtime, which has words of its own.
  const said = reason === "failed" && RUNTIME_FAILURES.has(message) ? message : reason;
  return t(`preview.stoppedScene.${(said ?? "silent") as StoppedScene}`, {
    name,
    message,
    interpolation: { escapeValue: false },
  });
}
