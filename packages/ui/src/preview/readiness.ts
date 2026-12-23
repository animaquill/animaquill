import {
  sceneSourceOf,
  sourceResourceOf,
  type ClipState,
  type ProjectState,
} from "@animaquill/core";
import type { PlayedSecond, SceneStatus } from "@animaquill/render";
import type { PlaybackFacts } from "@animaquill/tools";
import type { MissingFiles } from "../resources/missing-files.ts";
import type { ClipBox, TimelineModel } from "../timeline/model.ts";
import { Emitter } from "../workbench/emitter.ts";

/**
 * Which stretches of the timeline do not play well in the preview, and what is to blame: those that
 * dropped frames when they played, and those that cannot play at all, as with a file that is gone.
 * Where nothing is known, as where nobody played yet, it says so to AI and nothing to people.
 *
 * What a second of the timeline came to stays until something it depends on changes: a clip that was
 * to blame, the file that plays for a video, or a smaller picture. Where it played well that is any
 * clip there, also one that was not there then: nobody played what is there now. Only in memory.
 */

/** What the preview says of how it goes, see `PreviewLink`. */
export interface ReadinessReports {
  played(second: PlayedSecond): void;
  /** By its hash. */
  cannotDecode(file: string): void;
  restored(file: string): void;
}

/** Something to blame, on the clip `clip` where it is a single one. */
export type ReadinessCause =
  /** Waiting for the pictures of a video. */
  | {
      readonly kind: "decode";
      readonly clip: string;
      readonly asset: string;
      readonly file: string;
    }
  /** Drawing the picture, mostly this clip. */
  | { readonly kind: "draw"; readonly clip?: string }
  /** A scene that gave fewer pictures a second than it should. */
  | {
      readonly kind: "scene";
      readonly clip: string;
      readonly scene: string;
      readonly drawn: number;
      readonly wanted: number;
    }
  | { readonly kind: "missing"; readonly clip: string; readonly asset: string }
  | { readonly kind: "undecodable"; readonly clip: string; readonly asset: string }
  | {
      readonly kind: "stopped";
      readonly clip: string;
      readonly scene: string;
      readonly status: SceneStatus;
    };

/** A stretch of the timeline with something wrong, in seconds. */
export interface ReadinessStretch {
  /** `broken` cannot play as it is; `dropped` lost frames when it played. */
  readonly kind: "dropped" | "broken";
  readonly from: number;
  readonly to: number;
  /** Frames a second that reached the screen, and those the preview was asked for. */
  readonly frames?: { readonly drawn: number; readonly asked: number };
  readonly causes: readonly ReadinessCause[];
}

export interface ReadinessSnapshot {
  readonly timeline: string | undefined;
  /** In order of time, none over another. */
  readonly stretches: readonly ReadinessStretch[];
}

/** What it needs to know of the editor, as it is now. */
export interface ReadinessHost {
  /** Another project is another object. */
  project(): object | undefined;
  state(): ProjectState | undefined;
  model(): TimelineModel | undefined;
  missing(): MissingFiles;
  /** Whether something smaller plays instead of this file. */
  standsIn(file: string): boolean;
  /** The share of the full resolution that the preview draws. */
  scale(): number;
  /** Whether the preview shows something else than the project, or something else keeps it busy. */
  disturbed(): boolean;
}

export const READINESS_RULES = {
  /** Losing more than this share of the frames shows. */
  dropped: 0.2,
  /** A scene that gives less than this share of its pictures shows. */
  sceneKeeps: 0.8,
  /**
   * With less than this share of its frames even asked for, the whole computer was too busy, and
   * anything lags a little then: only what is behind by more than half is to blame itself.
   */
  busy: 0.8,
  keepsWhenBusy: 0.5,
  /** Fewer than this many frames in a second say little. */
  leastFrames: 5,
} as const;

/** Stretches this close to each other are one. */
const TOUCHING = 0.05;
const NONE: readonly ReadinessStretch[] = [];

interface Frames {
  drawn: number;
  asked: number;
  seconds: number;
}

interface Suspect {
  readonly kind: "decode" | "draw" | "scene";
  readonly clip?: string;
  readonly drawn?: number;
  readonly wanted?: number;
  /** How long it was there to be counted, where that is not all of what the frames are about. */
  readonly seconds?: number;
}

/** What is known of one second of a timeline. */
interface Cell {
  /** The part of it that played. */
  from: number;
  to: number;
  /** Whether that says anything about how it plays. */
  readonly judged: boolean;
  /** Without anything here it played well, where it was judged. */
  readonly suspects: readonly Suspect[];
  readonly frames: Frames;
  /** The clips of the whole second as they were, by id. */
  readonly clips: ReadonlyMap<string, string>;
  /** Those of them to blame. Undefined where it depends on all of them. */
  readonly blamed: ReadonlySet<string> | undefined;
  /** Something that is not to blame changed: what is still is, and nobody played the rest. */
  stale: boolean;
  /** How large the pictures are and how many a second. */
  readonly format: string;
  /** A smaller picture than this may well play. */
  readonly scale: number | undefined;
}

interface Mutable {
  kind: ReadinessStretch["kind"];
  from: number;
  to: number;
  frames: Frames | undefined;
  causes: Map<string, { cause: ReadinessCause; seconds: number }>;
}

/** A part of the timeline, in seconds. */
interface Span {
  readonly from: number;
  readonly to: number;
}

const touches = (a: Span, b: Span) => a.from - b.to < TOUCHING && b.from - a.to < TOUCHING;

const texts = new WeakMap<ClipState, string>();

/** What of a clip has a say in how it plays, as text: all but its name. */
function textOfClip(clip: ClipState): string {
  const known = texts.get(clip);
  if (known !== undefined) return known;
  const { name: _name, ...rest } = clip;
  const text = JSON.stringify(rest);
  texts.set(clip, text);
  return text;
}

const keyOf = (cause: ReadinessCause): string => {
  if (cause.kind === "missing" || cause.kind === "undecodable") return `file ${cause.asset}`;
  return `${cause.kind} ${cause.clip ?? ""}`;
};

const clamp = (from: number, to: number, box: ClipBox) => ({
  from: Math.max(from, box.start),
  to: Math.min(to, box.end),
});

export class Readiness implements ReadinessReports {
  readonly #host: ReadinessHost;
  readonly #emitter = new Emitter();
  #project: object | undefined;
  /** What is known of each second, by timeline. */
  #played = new Map<string, Map<number, Cell>>();
  /** Files the preview cannot decode. */
  #undecodable = new Set<string>();
  /** Scenes that stopped, by clip, with the clip as it was then. */
  #stopped = new Map<string, { readonly status: SceneStatus; readonly signature: string }>();
  /** Something else had a part in how it played since the last second. */
  #disturbed = false;
  #snapshot: ReadinessSnapshot = { timeline: undefined, stretches: NONE };
  /** The snapshot as text, so that listeners only hear of what is new. */
  #text = "";

  constructor(host: ReadinessHost) {
    this.#host = host;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): ReadinessSnapshot => this.#snapshot;

  /** Something of the editor changed that may matter here. */
  sync = (): void => {
    this.#follow();
    if (this.#host.disturbed()) this.#disturbed = true;
    const model = this.#host.model();
    const state = this.#host.state();
    if (model && state) this.#forget(model, state);
    this.#show(model, state);
  };

  /** A second of the timeline that shows played. */
  played(second: PlayedSecond): void {
    this.#follow();
    const disturbed = this.#disturbed || this.#host.disturbed();
    this.#disturbed = this.#host.disturbed();
    const model = this.#host.model();
    const state = this.#host.state();
    if (disturbed || !model || !state || second.to <= second.from) return;
    this.#note(second, model, state);
    this.#show(model, state);
  }

  cannotDecode(file: string): void {
    this.#follow();
    this.#undecodable.add(file);
    this.sync();
  }

  /** The file came again, as after somebody put another one in its place. */
  restored(file: string): void {
    if (this.#undecodable.delete(file)) this.sync();
  }

  /** How the scene of a clip is doing. One that is out of sight now does not run any better. */
  scene(clip: string, status: SceneStatus): void {
    this.#follow();
    if (status.state === "ready") {
      if (this.#stopped.delete(clip)) this.sync();
      return;
    }
    if (status.state !== "stopped" && status.state !== "too-new") return;
    // About this browser or this page, and so about all scenes: the preview says that.
    if (status.reason === "no-origin") return;
    const state = this.#host.state();
    const box = this.#host.model()?.boxes.get(clip);
    if (!state || !box) return;
    this.#stopped.set(clip, { status, signature: signatureOf(state, box.clip) });
    this.sync();
  }

  /** The same for AI, with what is not known. */
  facts(): PlaybackFacts | undefined {
    const { timeline, stretches } = this.#snapshot;
    if (timeline === undefined) return undefined;
    return { timeline, stretches, unplayed: this.unplayed(), unclear: this.unclear() };
  }

  /** What of the timeline that shows nobody played yet as it is now, in seconds. */
  unplayed(): readonly Span[] {
    const model = this.#host.model();
    if (!model) return [];
    const gaps: Span[] = [];
    let at = 0;
    for (const { from, to } of this.#current(model)) {
      if (from - at > TOUCHING) gaps.push({ from: at, to: Math.min(from, model.duration) });
      at = Math.max(at, to);
    }
    // The last frame is as far as playing goes.
    if (model.duration - at > Math.max(TOUCHING, 2 / model.rate.fps)) {
      gaps.push({ from: at, to: model.duration });
    }
    return gaps.filter(({ from, to }) => to > from);
  }

  /** What played without telling anything, as the first second after playing starts, in seconds. */
  unclear(): readonly Span[] {
    const model = this.#host.model();
    if (!model) return [];
    const spans: Span[] = [];
    for (const { from, to, judged } of this.#current(model)) {
      if (judged) continue;
      const last = spans.at(-1);
      const end = Math.min(to, model.duration);
      if (last && from - last.to < TOUCHING) spans[spans.length - 1] = { from: last.from, to: end };
      else if (end > from) spans.push({ from, to: end });
    }
    return spans;
  }

  /** What played of the timeline as it is now, in order. */
  #current(model: TimelineModel): readonly Cell[] {
    return [...(this.#played.get(model.id)?.values() ?? [])]
      .filter(({ stale }) => !stale)
      .toSorted((a, b) => a.from - b.from);
  }

  /** Another project knows nothing of this one. */
  #follow(): void {
    const project = this.#host.project();
    if (project === this.#project) return;
    this.#project = project;
    this.#played = new Map();
    this.#undecodable = new Set();
    this.#stopped = new Map();
    this.#disturbed = false;
  }

  #note(second: PlayedSecond, model: TimelineModel, state: ProjectState): void {
    const { from, to, asked, drawn } = second;
    // What was on its way when a proxy took the place of the video says nothing about the proxy.
    const isOver = second.slow.some(({ kind, layer, standIn }) => {
      const file = kind === "decode" && layer !== undefined ? fileOf(model, layer) : undefined;
      return file !== undefined && standIn !== this.#host.standsIn(file);
    });
    const judged = isOver ? 0 : second.judged;
    const index = Math.floor(from + 1e-6);
    const cells = this.#played.get(model.id) ?? new Map<number, Cell>();
    this.#played.set(model.id, cells);
    const before = cells.get(index);
    const goesOn = before !== undefined && !before.stale && touches(before, second);
    const span = goesOn
      ? { from: Math.min(from, before.from), to: Math.max(to, before.to) }
      : { from, to };
    // It played, and that is all there is to say: what is known of it stays.
    if (judged === 0 && before && (goesOn || before.judged)) {
      if (goesOn) Object.assign(before, span);
      return;
    }
    const suspects: Suspect[] = [];
    const isBusy = asked < second.due * READINESS_RULES.busy;
    const keeps = (usual: number) => (isBusy ? READINESS_RULES.keepsWhenBusy : usual);
    const lost =
      judged > 0 &&
      asked >= READINESS_RULES.leastFrames &&
      drawn < asked * keeps(1 - READINESS_RULES.dropped);
    if (lost) {
      for (const { layer, kind } of second.slow) {
        if (layer !== undefined && model.boxes.has(layer)) suspects.push({ kind, clip: layer });
        else suspects.push({ kind: "draw" });
      }
    }
    for (const { layer, drawn: got, wanted, seconds } of second.scenes) {
      if (judged === 0 || wanted < READINESS_RULES.leastFrames || !model.boxes.has(layer)) continue;
      if (got < wanted * keeps(READINESS_RULES.sceneKeeps)) {
        // It may have shown for a part of the second only, and a second of it is what people read.
        const rates = { drawn: got / seconds, wanted: wanted / seconds, seconds };
        suspects.push({ kind: "scene", clip: layer, ...rates });
      }
    }
    if (lost && suspects.length === 0) suspects.push({ kind: "draw" });
    const named = suspects.flatMap(({ clip }) => (clip === undefined ? [] : [clip]));
    const isNamed = suspects.length > 0 && named.length === suspects.length;
    const there = new Set([...shownIn(model, index, index + 1), ...named]);
    cells.set(index, {
      ...span,
      judged: judged > 0,
      suspects,
      frames: { drawn, asked, seconds: judged },
      clips: new Map([...there].map((clip) => [clip, this.#signatureIn(model, state, clip)])),
      blamed: isNamed ? new Set(named) : undefined,
      stale: false,
      format: formatOf(model, state),
      scale: suspects.some(({ kind }) => kind !== "decode") ? this.#host.scale() : undefined,
    });
  }

  /** Lets go of what is not so any more. */
  #forget(model: TimelineModel, state: ProjectState): void {
    // Of what clips are like now, worked out once for all cells.
    const now = new Map<string, string>();
    const same = (clip: string, was: string) => {
      const is = now.get(clip) ?? this.#signatureIn(model, state, clip);
      now.set(clip, is);
      return is === was;
    };
    const cells = this.#played.get(model.id);
    const format = formatOf(model, state);
    for (const [index, cell] of cells ?? []) {
      const changed = [...cell.clips].flatMap(([clip, was]) => (same(clip, was) ? [] : [clip]));
      const isSame =
        changed.length === 0 &&
        shownIn(model, index, index + 1).every((clip) => cell.clips.has(clip));
      cell.stale = !isSame;
      const { blamed } = cell;
      const holds =
        (blamed ? !changed.some((clip) => blamed.has(clip)) : isSame) &&
        cell.format === format &&
        (cell.scale === undefined || this.#host.scale() >= cell.scale);
      if (!holds || cell.from >= model.duration) cells?.delete(index);
    }
    for (const [clip, { signature }] of this.#stopped) {
      const box = model.boxes.get(clip);
      if (box && signatureOf(state, box.clip) !== signature) this.#stopped.delete(clip);
    }
  }

  /**
   * All that has a say in how a clip plays: also the joins at its ends, and whether something
   * smaller plays for its video, which is less to decode and less to draw.
   */
  #signatureIn(model: TimelineModel, state: ProjectState, clip: string): string {
    const box = model.boxes.get(clip);
    if (!box || !plays(model, clip)) return "";
    const file = fileOf(model, clip);
    const standsIn = file !== undefined && this.#host.standsIn(file);
    const joins = clipsIn(model).joins.get(clip) ?? "";
    return `${signatureOf(state, box.clip)} ${standsIn} ${joins}`;
  }

  #show(model: TimelineModel | undefined, state: ProjectState | undefined): void {
    const stretches = model && state ? this.#stretches(model, state) : NONE;
    const next: ReadinessSnapshot = { timeline: model?.id, stretches };
    const text = JSON.stringify(next);
    if (text === this.#text) return;
    this.#text = text;
    this.#snapshot = next;
    this.#emitter.emit();
  }

  #stretches(model: TimelineModel, state: ProjectState): readonly ReadinessStretch[] {
    const broken = this.#broken(model, state);
    const stretches: Mutable[] = [...broken];
    for (const dropped of this.#droppedIn(model, state)) {
      const over = broken.filter(({ from, to }) => from < dropped.to && to > dropped.from);
      // Where nothing plays anyway, what plays badly is one more thing to know about it.
      for (const stretch of over)
        for (const [key, each] of dropped.causes) stretch.causes.set(key, each);
      let at = dropped.from;
      for (const { from, to } of [...over, { from: dropped.to, to: dropped.to }]) {
        if (from - at > TOUCHING) stretches.push({ ...dropped, from: at, to: from });
        at = Math.max(at, to);
      }
    }
    if (stretches.length === 0) return NONE;
    return stretches
      .toSorted((a, b) => a.from - b.from)
      .map(({ kind, from, to, frames, causes }) => ({
        kind,
        from,
        to,
        ...(kind === "dropped" &&
          frames && {
            frames: {
              drawn: Math.round(frames.drawn / frames.seconds),
              asked: Math.round(frames.asked / frames.seconds),
            },
          }),
        causes: [...causes.values()].map(({ cause }) =>
          cause.kind === "scene"
            ? { ...cause, drawn: Math.round(cause.drawn), wanted: Math.round(cause.wanted) }
            : cause,
        ),
      }));
  }

  #droppedIn(model: TimelineModel, state: ProjectState): readonly Mutable[] {
    const all: Mutable[] = [];
    const cells = [...(this.#played.get(model.id)?.values() ?? [])];
    for (const cell of cells.toSorted((a, b) => a.from - b.from)) {
      const causes = new Map<string, { cause: ReadinessCause; seconds: number }>();
      let from = Number.POSITIVE_INFINITY;
      let to = Number.NEGATIVE_INFINITY;
      for (const suspect of cell.suspects) {
        const cause = causeOf(suspect, model, state);
        const box = cause?.clip === undefined ? undefined : model.boxes.get(cause.clip);
        const part = box ? clamp(cell.from, cell.to, box) : cell;
        if (!cause || part.to <= part.from) continue;
        causes.set(keyOf(cause), { cause, seconds: suspect.seconds ?? cell.frames.seconds });
        from = Math.min(from, part.from);
        to = Math.max(to, Math.min(part.to, model.duration));
      }
      if (causes.size === 0) continue;
      const last = all.at(-1);
      const goesOn =
        last !== undefined &&
        from - last.to < TOUCHING &&
        [...causes.keys()].some((key) => last.causes.has(key));
      if (!goesOn) {
        all.push({ kind: "dropped", from, to, frames: { ...cell.frames }, causes });
        continue;
      }
      last.to = to;
      if (last.frames) {
        last.frames.drawn += cell.frames.drawn;
        last.frames.asked += cell.frames.asked;
        last.frames.seconds += cell.frames.seconds;
      }
      for (const [key, each] of causes) last.causes.set(key, together(last.causes.get(key), each));
    }
    return all;
  }

  #broken(model: TimelineModel, state: ProjectState): readonly Mutable[] {
    const missing = this.#host.missing();
    if (missing.size === 0 && this.#undecodable.size === 0 && this.#stopped.size === 0) return [];
    const all: Mutable[] = [];
    for (const { id, start, end, clip } of model.boxes.values()) {
      if (!plays(model, id)) continue;
      const resource = sourceResourceOf(clip.source);
      let cause: ReadinessCause | undefined;
      const stopped = this.#stopped.get(id);
      if (resource?.kind === "scene" && stopped) {
        cause = { kind: "stopped", clip: id, scene: resource.id, status: stopped.status };
      } else if (resource?.kind === "asset") {
        const hash = state.assets?.[resource.id]?.hash;
        if (missing.has(resource.id)) {
          cause = { kind: "missing", clip: id, asset: resource.id };
        } else if (hash !== undefined && this.#undecodable.has(hash)) {
          cause = { kind: "undecodable", clip: id, asset: resource.id };
        }
      }
      if (!cause || end <= start) continue;
      const causes = new Map([[keyOf(cause), { cause, seconds: 1 }]]);
      all.push({ kind: "broken", from: start, to: end, frames: undefined, causes });
    }
    const merged: Mutable[] = [];
    for (const each of all.toSorted((a, b) => a.from - b.from)) {
      const last = merged.at(-1);
      const shares = last && [...each.causes.keys()].some((key) => last.causes.has(key));
      if (!last || last.to - each.from < (shares ? -TOUCHING : TOUCHING)) {
        merged.push(each);
        continue;
      }
      last.to = Math.max(last.to, each.to);
      for (const [key, value] of each.causes) {
        if (!last.causes.has(key)) last.causes.set(key, value);
      }
    }
    return merged;
  }
}

/** The same thing to blame in two stretches: a scene gave as many pictures as in both together. */
function together(
  a: { cause: ReadinessCause; seconds: number } | undefined,
  b: { cause: ReadinessCause; seconds: number },
) {
  if (!a) return b;
  const seconds = a.seconds + b.seconds;
  if (a.cause.kind !== "scene" || b.cause.kind !== "scene") return { ...a, seconds };
  const mean = (x: number, y: number) => (x * a.seconds + y * b.seconds) / seconds;
  return {
    cause: {
      ...a.cause,
      drawn: mean(a.cause.drawn, b.cause.drawn),
      wanted: mean(a.cause.wanted, b.cause.wanted),
    },
    seconds,
  };
}

/** Whether a clip has a part in what plays. */
function plays(model: TimelineModel, clip: string): boolean {
  const track = model.rowOfClip.get(clip)?.track;
  if (!track || model.boxes.get(clip)?.clip.hidden) return false;
  return track.kind === "audio" ? !track.muted : !track.hidden;
}

interface Shown extends Span {
  readonly clip: string;
}

/** What of a model is asked for each second, worked out once. */
interface Clips {
  /** When each clip with a picture shows, also past its ends where a join has it go on. */
  readonly shown: readonly Shown[];
  /** The joins of each clip as text. */
  readonly joins: ReadonlyMap<string, string>;
}

const clipsOf = new WeakMap<TimelineModel, Clips>();

function clipsIn(model: TimelineModel): Clips {
  const known = clipsOf.get(model);
  if (known) return known;
  const shown: Shown[] = [];
  for (const { id, start, end } of model.boxes.values()) {
    if (!plays(model, id) || model.rowOfClip.get(id)?.track.kind === "audio") continue;
    shown.push({ clip: id, from: start, to: end });
  }
  const joins = new Map<string, string>();
  for (const { id, join, from, to, at, start, end, trouble } of model.joins.values()) {
    const text = JSON.stringify([id, join.transition, trouble]);
    for (const clip of [from.id, to.id]) joins.set(clip, `${joins.get(clip) ?? ""}${text}`);
    if (trouble === "hidden" || trouble === "taken" || !plays(model, from.id)) continue;
    if (model.rowOfClip.get(from.id)?.track.kind === "audio") continue;
    shown.push({ clip: from.id, from: at, to: end }, { clip: to.id, from: start, to: at });
  }
  const clips = { shown, joins };
  clipsOf.set(model, clips);
  return clips;
}

/** The clips with a picture that show between two moments. */
const shownIn = (model: TimelineModel, from: number, to: number): string[] =>
  clipsIn(model).shown.flatMap((each) => (each.from < to && each.to > from ? [each.clip] : []));

/** What everything on the timeline gets drawn for: the first format, which the preview shows. */
function formatOf(model: TimelineModel, state: ProjectState): string {
  const format = state.manifest.formats[0];
  return `${model.fps} ${format?.width} ${format?.height}`;
}

function fileOf(model: TimelineModel, clip: string): string | undefined {
  const resource = sourceResourceOf(model.boxes.get(clip)?.clip.source);
  return resource?.kind === "asset" ? model.assets?.[resource.id]?.hash : undefined;
}

/** What a clip shows and how, as text that changes with it: also the code or the file of it. */
function signatureOf(state: ProjectState, clip: ClipState): string {
  const resource = sourceResourceOf(clip.source);
  const content =
    resource?.kind === "scene"
      ? sceneSourceOf(state, resource.id)?.revision
      : resource?.kind === "asset"
        ? state.assets?.[resource.id]?.hash
        : undefined;
  return `${textOfClip(clip)} ${content ?? ""}`;
}

function causeOf(
  { kind, clip, drawn = 0, wanted = 0 }: Suspect,
  model: TimelineModel,
  state: ProjectState,
): ReadinessCause | undefined {
  if (clip === undefined) return { kind: "draw" };
  const resource = sourceResourceOf(model.boxes.get(clip)?.clip.source);
  if (kind === "scene") {
    return resource?.kind === "scene"
      ? { kind, clip, scene: resource.id, drawn, wanted }
      : undefined;
  }
  const file = resource?.kind === "asset" ? state.assets?.[resource.id]?.hash : undefined;
  if (kind === "decode" && resource?.kind === "asset" && file !== undefined) {
    return { kind, clip, asset: resource.id, file };
  }
  return { kind: "draw", clip };
}
