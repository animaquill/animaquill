import {
  buildRenderPlan,
  entryOf,
  isShownAt,
  onlyClip,
  sceneFilesOf,
  sceneSourceOf,
  withId,
  type ProjectState,
  type RenderLayer,
} from "@animaquill/core";
import { checkOf, pictureFindings, seenMoments } from "./look-report.ts";
import { planOf } from "./look-facts.ts";
import { stoppedText } from "./problems-en.ts";
import type {
  FoundProblem,
  LookFailure,
  NotRun,
  RanObject,
  RunRequest,
  SeenMoment,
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
        ? `it stopped: ${failure.message ?? stoppedText(failure.why)}`
        : failure.state === "off"
          ? failure.skipped
            ? "the editor holds it back, as the page hung with this code; it runs again once its code changes"
            : "scenes are turned off in this editor"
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
        : why.crowded
          ? `it stopped while other scenes ran next to it, maybe because of one of them, and the ${RUN_SECONDS} s of a check left no time to run it by itself; the next check does`
          : `not run within the ${RUN_SECONDS} s of a check`;
    case "stopped":
      return "the task was stopped";
    case "failed":
      return failureText(why.failure);
    case "sound-failed":
      return `its sound could not be made${why.message ? ` (${why.message})` : ""}`;
  }
}

/** The body of the callback of each `aq.frame` of a text, with what its time is called there. */
function* frameCallbacks(
  text: string,
): Generator<{ readonly time: string; readonly body: string }> {
  const starts =
    /\baq\.frame\s*\(\s*(?:async\s+)?(?:function\b[^(]*)?\(?\s*([A-Za-z_$][\w$]*)\s*[),]?[^{(]{0,60}?(?==>|\{)/g;
  for (const found of text.matchAll(starts)) {
    let depth = 1;
    let at = text.indexOf("(", found.index) + 1;
    const from = found.index + found[0].length;
    for (; at < text.length && depth > 0; at += 1) {
      if (text[at] === "(") depth += 1;
      else if (text[at] === ")") depth -= 1;
    }
    yield { time: found[1] as string, body: text.slice(from, at - 1).replace(/^=>/, " ") };
  }
}

/**
 * Whether code makes something move by itself, as far as reading it tells: animations of CSS and of
 * elements, and frames that do sums with their time. One that only reads parameters at its time, or
 * draws the same at every one, stands still on purpose.
 */
export function animates(text: string): boolean {
  if (/@keyframes\b|\.animate\s*\(/.test(text)) return true;
  for (const { time, body } of frameCallbacks(text)) {
    const name = `(?<![\\w$.])${time.replaceAll("$", "\\$")}(?![\\w$])`;
    // Not what goes into a call as it is, but `t * 2`, `1 - t`, `t < 3` and `Math.sin(t)`.
    const sums = new RegExp(
      `${name}\\s*(?:[-+*/%<]|>)|(?:[-+*/%<]|(?<!=)>)=?\\s*${name}|\\bMath\\.\\w+\\(\\s*${name}`,
    );
    if (sums.test(body)) return true;
  }
  return false;
}

/** A scene whose code is there to move, and whose frames are all the same picture. */
function stillScene(state: ProjectState, ran: RanObject, run: SceneToRun): FoundProblem[] {
  // Code that went wrong says so itself, and that is why nothing moves then.
  if (!ran.ran || ran.moments.length < 3 || ran.problems.length > 0) return [];
  if (ran.moments.slice(1).some(({ changed }) => changed !== 0)) return [];
  const [first = 0, , last = 0] = run.moments;
  if (last - first < 0.9) return [];
  const own = sceneFilesOf(state, run.scene).filter((path) =>
    path.startsWith(`scenes/${run.scene}/`),
  );
  if (!own.some((path) => animates(entryOf(state.files, path) ?? ""))) return [];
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

/** What a scene by itself does not tell where other clips are on the picture with it. */
const NOT_ALONE = ["text-contrast", "text-overlap", "picture-empty"];

/** What the frames of a scene that ran by itself show, as problems, and what they were able to. */
function foundIn(
  state: ProjectState,
  ran: RanObject,
  run: SceneToRun,
  format: string,
  check: RunRequest["check"],
): { readonly found: readonly FoundProblem[]; readonly seen: readonly SeenMoment[] } {
  const full = planOf(state, run.timeline, undefined);
  if (!ran.ran || !full) return { found: [], seen: [] };
  const plan = onlyClip(full, run.clip);
  // What is behind its letters, or in front, is not there when it runs by itself.
  const isAlone = (seconds: number) =>
    full.layers.every((layer) => layer.id === run.clip || !isShownAt(layer, seconds));
  // Whether the timeline starts empty is about all that shows then, not about this clip alone.
  const starts = full.layers.every(
    ({ id, source, start }) => id === run.clip || source.kind === "color" || start > 0,
  );
  const enters = full.layers.find(({ id }) => id === run.clip)?.enter !== undefined;
  const moments = run.moments.map((seconds, index) => {
    const looked = ran.moments[index] ?? { texts: [] };
    const seen = starts && !enters ? looked : { ...looked, flat: false };
    if (isAlone(seconds)) return { seconds, seen };
    const texts = seen.texts.map((each) => ({
      ...each,
      texts: each.texts.map(({ contrast: _contrast, ...text }) => text),
    }));
    return { seconds, seen: { ...seen, texts } };
  });
  return {
    found: [
      ...pictureFindings(state, run.timeline, format, plan, moments, check),
      ...stillScene(state, ran, run),
    ],
    seen: seenMoments(run.timeline, format, plan, moments, (seconds) =>
      isAlone(seconds) ? [] : NOT_ALONE,
    ),
  };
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
  const seen: SeenMoment[] = [];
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
    if (!run || !format) continue;
    const saw = foundIn(state, result, run, format.id, check);
    found.push(...saw.found);
    seen.push(...saw.seen);
  }
  host.found?.(found, seen);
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

/**
 * The files of code that changed in the conversation and did not run in this editor since, for the
 * summary of a turn: it calls nothing fine that is among them.
 */
export function unrunFiles(
  host: ToolHost,
  state: ProjectState,
  changed: ReadonlySet<string>,
): readonly string[] {
  const ran = new Map<string, boolean>();
  const isRun = (owner: Owner) => {
    const key = `${owner.kind}\n${owner.id}`;
    const known =
      ran.get(key) ??
      (host.checkedNow?.(owner, state) === true || host.ranNow?.(owner, state) === true);
    ran.set(key, known);
    return known;
  };
  return [...changed].filter((path) => {
    const owners = ownersOfPath(state, path);
    // Of shared code, what no timeline shows is no reason to doubt it.
    const shown = owners.filter((owner) => hasClips(state, owner));
    return owners.length > 0 && !(shown.length > 0 && shown.every(isRun));
  });
}
