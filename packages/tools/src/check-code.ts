import {
  buildRenderPlan,
  entryOf,
  onlyClip,
  sceneFilesOf,
  sceneSourceOf,
  withId,
  type ProjectState,
  type RenderLayer,
} from "@animaquill/core";
import { checkOf, pictureFindings } from "./look-report.ts";
import { planOf } from "./look-facts.ts";
import type {
  FoundProblem,
  LookFailure,
  NotRun,
  RanObject,
  RunRequest,
  SceneToRun,
  ToolHost,
} from "./types.ts";

/**
 * The part of `aq_check_run` that runs code: which scenes and sounds it is about, at which moments
 * they run, and what to say of the ones that did not. Nothing here says that code is fine that
 * nobody ran.
 */

export interface Owner {
  readonly kind: "scene" | "sound";
  readonly id: string;
}

/** So many scenes and sounds run for one check, and for so many seconds. */
export const MOST_RUN = 20;
export const RUN_SECONDS = 30;

/** The scene or sound whose code a file is, by its path; shared code is every one's. */
export function ownersOfPath(state: ProjectState, path: string): readonly Owner[] {
  const [top, id] = path.split("/");
  if (top === "scenes" && id !== undefined && entryOf(state.scenes, id))
    return [{ kind: "scene", id }];
  if (top === "sounds" && id !== undefined && entryOf(state.sounds, id))
    return [{ kind: "sound", id }];
  if (top === "code") return allCode(state);
  return [];
}

const allCode = (state: ProjectState): readonly Owner[] => [
  ...Object.keys(state.scenes).map((id) => ({ kind: "scene", id }) as const),
  ...Object.keys(state.sounds).map((id) => ({ kind: "sound", id }) as const),
];

/** The first clip on a timeline that shows a scene, the timelines in the order of the project. */
function layerOfScene(state: ProjectState, scene: string) {
  for (const timeline of state.manifest.timelines) {
    const plan = buildRenderPlan(state, timeline);
    const layer = plan?.layers
      .filter(({ source }) => source.kind === "scene" && source.scene === scene)
      .toSorted((a, b) => a.start - b.start)[0];
    if (plan && layer) return { timeline, plan, layer };
  }
  return undefined;
}

/** Whether any clip that is not hidden shows or plays a scene or a sound. */
export function hasClips(state: ProjectState, { kind, id }: Owner): boolean {
  if (kind === "scene") return layerOfScene(state, id) !== undefined;
  return Object.values(state.timelines).some((timeline) =>
    Object.values(timeline.clips).some(
      ({ source, hidden }) => !hidden && source.kind === "sound" && source.sound === id,
    ),
  );
}

/** The first frame of a clip, one in the middle and its last one, on the timeline. */
export function momentsOf(
  { start, end }: Pick<RenderLayer, "start" | "end">,
  fps: number,
): readonly number[] {
  const first = Math.ceil(start * fps - 0.001);
  const last = Math.max(first, Math.ceil(end * fps - 0.001) - 1);
  const middle = Math.round((first + last) / 2);
  // A little into the frame, so that rounding does not land on the one before.
  return [...new Set([first, middle, last])].map((frame) => (frame + 0.01) / fps);
}

/** What a check is asked to run: what changed and was not checked since, all there is, or nothing. */
export type RunKind = "changed" | "all" | "none";

/** What came of running code for a check. */
export interface CodeRun {
  /** How many scenes and sounds ran to their end, and at how many moments. */
  readonly scenes: number;
  readonly sounds: number;
  readonly moments: number;
  /** What should have run and did not, with why, in words. */
  readonly missed: readonly { readonly owner: Owner; readonly why: string }[];
  /** Everything asked for had run already, as it is. */
  readonly upToDate: boolean;
}

function failureText(failure: LookFailure): string {
  switch (failure.reason) {
    case "scene":
      return failure.state === "stopped"
        ? `it stopped${failure.message ? `: ${failure.message}` : ""}`
        : failure.state === "off"
          ? "scenes are turned off in this editor"
          : failure.state === "unsupported"
            ? "this browser cannot capture scenes"
            : failure.state === "too-new"
              ? "it was written for a newer editor"
              : `it did not get ready (${failure.state})`;
    case "scene-frame":
      return `it did not give its frame ${failure.wanted}`;
    case "encoder":
    case "failed":
      return `drawing failed in this browser: ${failure.message}`;
    case "compositor":
      return "the renderer of the editor stopped answering";
    default:
      return `it could not be drawn (${failure.reason})`;
  }
}

const BUSY = {
  playing: "the user was playing the preview",
  exporting: "the user was exporting",
  hidden: "the editor page is in the background, where the browser draws nothing",
} as const;

function whyNot(why: NotRun): string {
  switch (why.reason) {
    case "time":
      return why.busy
        ? `not run within ${RUN_SECONDS} s: ${BUSY[why.busy]}`
        : `not run within the ${RUN_SECONDS} s of a check`;
    case "stopped":
      return "the task was stopped";
    case "failed":
      return failureText(why.failure);
    case "sound-failed":
      return `its sound could not be made${why.message ? ` (${why.message})` : ""}`;
  }
}

/** Code that makes something move by itself, as far as reading it tells. */
const MOVES =
  /@keyframes\b|\.animate\s*\(|\baq\.frame\s*\(\s*(?:async\s*)?(?:function\b[^(]*)?\(?\s*[\w$]+/;

/** A scene whose code is there to move, and whose frames are all the same picture. */
function stillScene(state: ProjectState, ran: RanObject, run: SceneToRun): FoundProblem[] {
  if (!ran.ran || ran.moments.length < 3) return [];
  if (ran.moments.slice(1).some(({ changed }) => changed !== 0)) return [];
  const [first = 0, , last = 0] = run.moments;
  if (last - first < 0.9) return [];
  const own = sceneFilesOf(state, run.scene).filter((path) =>
    path.startsWith(`scenes/${run.scene}/`),
  );
  if (!own.some((path) => MOVES.test(entryOf(state.files, path) ?? ""))) return [];
  const revision = sceneSourceOf(state, run.scene)?.revision;
  const clip = JSON.stringify(entryOf(state.timelines, run.timeline)?.clips[run.clip]);
  return [
    {
      problem: withId({
        source: "picture",
        severity: "check",
        code: "nothing-moves",
        params: { scene: run.scene },
        subject: { kind: "clip", id: run.clip, timeline: run.timeline },
      }),
      holds: (now) =>
        sceneSourceOf(now, run.scene)?.revision === revision &&
        JSON.stringify(entryOf(now.timelines, run.timeline)?.clips[run.clip]) === clip,
    },
  ];
}

/** What the frames of a scene that ran by itself show, as problems. */
function foundIn(
  state: ProjectState,
  ran: RanObject,
  run: SceneToRun,
  check: RunRequest["check"],
): readonly FoundProblem[] {
  const full = planOf(state, run.timeline, undefined);
  if (!ran.ran || !full) return [];
  const plan = onlyClip(full, run.clip);
  const [layer] = plan.layers;
  // Whether the timeline starts empty is about all that shows then, not about this clip alone.
  const alone = full.layers.every(
    ({ id, source, start }) => id === layer?.id || source.kind === "color" || start > 0,
  );
  const enters = full.layers.find(({ id }) => id === layer?.id)?.enter !== undefined;
  const moments = run.moments.map((seconds, index) => {
    const seen = ran.moments[index] ?? { texts: [] };
    return { seconds, seen: alone && !enters ? seen : { ...seen, flat: false } };
  });
  return [
    ...pictureFindings(state, run.timeline, plan, moments, check),
    ...stillScene(state, ran, run),
  ];
}

/** Runs what a check is about, and puts what it finds on the list of problems of the host. */
export async function runCode(
  host: ToolHost,
  state: ProjectState,
  changed: ReadonlySet<string>,
  kind: RunKind,
): Promise<CodeRun> {
  const wanted = new Map<string, Owner>();
  const from =
    kind === "all" ? allCode(state) : [...changed].flatMap((path) => ownersOfPath(state, path));
  for (const owner of from) wanted.set(`${owner.kind}\n${owner.id}`, owner);
  const missed: { owner: Owner; why: string }[] = [];
  const scenes: SceneToRun[] = [];
  const sounds: string[] = [];
  let known = 0;
  for (const owner of wanted.values()) {
    if (kind === "changed" && host.checkedNow?.(owner, state)) {
      known += 1;
      continue;
    }
    if (!hasClips(state, owner)) {
      // Of all the code there is, what nothing shows is no part of the film.
      if (kind === "changed")
        missed.push({ owner, why: "it has no clips on a timeline, so there is nothing to run" });
      continue;
    }
    if (scenes.length + sounds.length >= MOST_RUN) {
      missed.push({ owner, why: `a check runs at most ${MOST_RUN}` });
      continue;
    }
    if (owner.kind === "sound") {
      sounds.push(owner.id);
      continue;
    }
    const at = layerOfScene(state, owner.id);
    if (!at) continue;
    const { num, den } = at.plan.scenes.fps;
    scenes.push({
      scene: owner.id,
      timeline: at.timeline,
      clip: at.layer.id,
      moments: momentsOf(at.layer, num / den),
    });
  }
  const upToDate = known > 0 && scenes.length + sounds.length + missed.length === 0;
  const nothing = { scenes: 0, sounds: 0, moments: 0, missed, upToDate };
  if (!host.run || scenes.length + sounds.length === 0) return nothing;
  const [format] = state.manifest.formats;
  const stage = scenes[0] && planOf(state, scenes[0].timeline, undefined)?.stage;
  const check = format && stage ? checkOf(format, stage, undefined) : {};
  const results = await host.run({ state, scenes, sounds, within: RUN_SECONDS, check });
  const count = { scenes: 0, sounds: 0, moments: 0 };
  const found: FoundProblem[] = [];
  for (const result of results) {
    if (!result.ran) {
      missed.push({ owner: { kind: result.kind, id: result.id }, why: whyNot(result.why) });
      continue;
    }
    if (result.kind === "sound") {
      count.sounds += 1;
      continue;
    }
    count.scenes += 1;
    count.moments += result.moments.length;
    const run = scenes.find(({ scene }) => scene === result.id);
    if (run) found.push(...foundIn(state, result, run, check));
  }
  host.found?.(found);
  return { ...count, missed, upToDate };
}

/** The scenes and sounds on timelines whose code did not run in this editor as it is now. */
export function neverRan(host: ToolHost, state: ProjectState): readonly Owner[] {
  return allCode(state).filter(
    (owner) =>
      hasClips(state, owner) &&
      host.checkedNow?.(owner, state) !== true &&
      host.ranNow?.(owner, state) !== true,
  );
}
