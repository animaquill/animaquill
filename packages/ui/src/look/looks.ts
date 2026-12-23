import {
  buildRenderPlan,
  momentOfSceneFrame,
  type ProjectState,
  type RenderPlan,
  onlyClip,
  type ProjectProblem,
  withId,
  sceneSourceOf,
  type SceneSource,
} from "@animaquill/core";
import type { ChatImageStore } from "@animaquill/host";
import {
  StillFailed,
  type FullPicture,
  type LookResult,
  type LookSpec,
  type StillFailure,
  type LookedCell,
  type SceneStatus,
} from "@animaquill/render";
import {
  LOOK_SIDES,
  type LookAnswer,
  type LookFailure,
  type LookRequest,
  type LookSize,
  type LookedShot,
  type LookedMoment,
  type NotRun,
  type RanObject,
  type RanProblem,
  type RunRequest,
  type SceneToRun,
} from "@animaquill/tools";
import { Emitter } from "../workbench/emitter.ts";
import type { SceneEars } from "../export/compositor.ts";
import { sceneProblem } from "../problems/list.ts";

/**
 * The frames AI looks at in the browser: rendered as the export renders them, in compositors of
 * their own that nobody sees, so that the preview stays where it is. AI gives way to people: while
 * they play (where the settings say so) or export, it waits, and while the page is in the
 * background, where the browser draws nothing, it waits too and says so. What is drawn on the
 * pictures and what differs between two is worked out in the compositor; only encoded pictures come
 * out of it, and those are kept where the pictures of conversations are.
 */

/** What looking at frames is doing now, for the line over the input of the chat. */
export type LookPhase =
  | { readonly kind: "idle" }
  | { readonly kind: "rendering"; readonly done: number; readonly total: number }
  /** People play, or export: AI waits for them. */
  | { readonly kind: "playing" }
  | { readonly kind: "exporting" }
  /** The page is in the background, where the browser draws nothing. */
  | { readonly kind: "hidden" };

/** What renders a look: a compositor of a project in one state, as an export has one. */
export interface LookCompositor {
  look(spec: LookSpec): Promise<LookResult>;
  dispose(): void;
}

export interface FrameLooksOptions {
  /**
   * A compositor of its own, for the project as it is in `state`, drawing `plan`, which is a smaller
   * picture or a part of `full`.
   */
  readonly compositor: (
    state: ProjectState,
    plan: RenderPlan,
    full: FullPicture,
    heard?: SceneEars,
  ) => LookCompositor;
  /** The code of a scene ran here, at a revision, and what it did wrong. */
  readonly heard?: (scene: string, revision: string, problem?: ProjectProblem) => void;
  /** A scene stopped with nothing next to it, so because of its own code, see `isHung`. */
  readonly stopped?: (
    scene: Pick<SceneSource, "scene" | "revision" | "params">,
    status: SceneStatus,
  ) => void;
  /** A scene ran by itself from its first frame to its last, see `run`. */
  readonly checked?: (scene: string, revision: string) => void;
  /** Makes a sound of the project, for `run`: resolves to why it could not be made. */
  readonly makeSound?: (
    state: ProjectState,
    sound: string,
    signal: AbortSignal,
  ) => Promise<string | undefined>;
  readonly images: ChatImageStore;
  /** What people do with the computer now, which AI gives way to. */
  readonly busy: () => "playing" | "exporting" | undefined;
  /** Whether AI waits while people play, as the settings say. */
  readonly waitsForPlayback: () => boolean;
  /** How large pictures are where AI does not say, as the settings say. */
  readonly size: () => LookSize;
  readonly hidden: () => boolean;
  /** Listens to what `busy` and `hidden` say; resolves to stop listening. */
  readonly watch: (changed: () => void) => () => void;
  /** Tells people, once a look waits for the page to come back, where they allowed notifications. */
  readonly notify?: () => void;
}

/** The plan of a timeline as AI wants it: at a size, or only a part of the picture, larger. */
export function lookPlan(
  base: RenderPlan,
  side: number,
  region?: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  /** Of an overview: `side` is how wide each of its cells is. */
  cell = false,
): RenderPlan {
  if (region) {
    const across = region.width >= region.height;
    const width = Math.max(1, Math.round(across ? side : (side * region.width) / region.height));
    const height = Math.max(1, Math.round(across ? (side * region.height) / region.width : side));
    // Pixels for a unit of the world are zoom × the short side / 1080, see `viewMatrix`.
    const zoom = (width / region.width) * (1080 / Math.min(width, height));
    return {
      ...base,
      width,
      height,
      camera: {
        "camera.x": { kind: "still", value: region.x + region.width / 2 },
        "camera.y": { kind: "still", value: region.y + region.height / 2 },
        "camera.zoom": { kind: "still", value: zoom },
      },
    };
  }
  const scale = side / (cell ? base.width : Math.max(base.width, base.height));
  return {
    ...base,
    width: Math.max(1, Math.round(base.width * scale)),
    height: Math.max(1, Math.round(base.height * scale)),
  };
}

/**
 * What a plan draws where nothing makes it smaller: the scenes in a look are told of that size, so
 * that what their code draws is what an export has, however small or close the look is.
 */
const fullOf = ({ width, height, camera }: RenderPlan): FullPicture => ({ width, height, camera });

/** Why a picture has nothing, in the words of the tools. */
function failureOf(error: unknown): LookFailure {
  if (!(error instanceof StillFailed)) {
    if (error instanceof DOMException && error.name === "AbortError") return { reason: "stopped" };
    return { reason: "failed", message: error instanceof Error ? error.message : String(error) };
  }
  const { failure } = error;
  switch (failure.reason) {
    case "scene":
      return {
        reason: "scene",
        layer: failure.layer,
        state: failure.status.state,
        ...(failure.status.reason !== undefined && { why: failure.status.reason }),
        ...(failure.status.message !== undefined && { message: failure.status.message }),
        ...(failure.status.skipped && { skipped: true as const }),
      };
    default:
      return failure;
  }
}

/** What the browser did not get done in time says nothing of the code, and next time it may. */
const PASSING = new Set(["capture-timeout", "content-timeout", "slow-work"]);

/** What the scenes of a compositor say while it works, each thing once. */
class Heard implements SceneEars {
  readonly #plan: RenderPlan;
  readonly #tell: FrameLooksOptions["heard"];
  /** Nothing else runs now, so what stops does so because of itself. */
  readonly #isAlone: boolean;
  readonly #stoppedItself: FrameLooksOptions["stopped"];
  readonly #problems = new Map<string, RanProblem>();
  readonly #ran = new Set<string>();

  constructor(
    plan: RenderPlan,
    tell: FrameLooksOptions["heard"],
    isAlone: boolean,
    stoppedItself?: FrameLooksOptions["stopped"],
  ) {
    this.#plan = plan;
    this.#tell = tell;
    this.#isAlone = isAlone;
    this.#stoppedItself = stoppedItself;
  }

  get problems(): readonly RanProblem[] {
    return [...this.#problems.values()];
  }

  get ran(): number {
    return this.#ran.size;
  }

  sceneOf(id: string) {
    const layer = this.#plan.layers.find((each) => each.id === id);
    return layer?.source.kind === "scene" ? { layer, source: layer.source } : undefined;
  }

  #add(problem: ProjectProblem, seconds: number | undefined): void {
    if (this.#problems.has(problem.id)) return;
    this.#problems.set(problem.id, { problem, ...(seconds !== undefined && { seconds }) });
  }

  problem: SceneEars["problem"] = (id, revision, problem) => {
    const shown = this.sceneOf(id);
    if (!shown || shown.source.revision !== revision || PASSING.has(problem.code ?? "")) return;
    const { layer, source } = shown;
    // On its first frame before anything was asked of it, it was only loading.
    const at = momentOfSceneFrame(layer, problem.frame, this.#plan.scenes.fps);
    const seconds =
      problem.frame > 0 || at >= layer.start ? Math.round(at * 1000) / 1000 : undefined;
    const said = sceneProblem(problem, { kind: "scene", id: source.scene });
    this.#ran.add(source.scene);
    this.#add(said, seconds);
    this.#tell?.(source.scene, revision, said);
  };

  status: SceneEars["status"] = (id, status) => {
    const shown = this.sceneOf(id);
    if (!shown || (status.state !== "ready" && status.state !== "stopped")) return;
    const { source } = shown;
    this.#ran.add(source.scene);
    if (status.state === "ready") {
      this.#tell?.(source.scene, source.revision);
      return;
    }
    const { problem, seconds } = this.#stopped(shown, status);
    this.#add(problem, seconds);
    this.#stoppedItself?.(source, status);
    // One that hangs takes those next to it along, and they are not to blame for good.
    if (this.#isAlone) this.#tell?.(source.scene, source.revision, problem);
  };

  /** It stopped for good: which code, why, and on its way to which moment. */
  #stopped(
    { layer, source }: NonNullable<ReturnType<Heard["sceneOf"]>>,
    { state, reason, message, target }: SceneStatus,
  ): RanProblem {
    const at =
      target === undefined ? undefined : momentOfSceneFrame(layer, target, this.#plan.scenes.fps);
    return {
      problem: withId({
        source: "runtime",
        severity: "error",
        code: "scene-stopped",
        params: { state, ...(reason !== undefined && { reason }) },
        subject: { kind: "scene", id: source.scene },
        file: source.entry,
        ...(message !== undefined && { detail: message }),
      }),
      ...(at !== undefined && at >= layer.start && { seconds: Math.round(at * 1000) / 1000 }),
    };
  }
}

const momentOf = ({ texts, flat, changed, unsettled }: LookedCell): LookedMoment => ({
  texts,
  ...(flat === true && { flat: true }),
  ...(unsettled === true && { unsettled: true }),
  ...(typeof changed === "number" && { changed }),
});

/** Whether what became of a scene can be the doing of one that ran next to it and hung. */
const maybeCrowded = (ran: RanObject | undefined): boolean => {
  if (!ran || ran.ran || ran.why.reason !== "failed") return false;
  const { failure } = ran.why;
  return (
    failure.reason === "compositor" ||
    failure.reason === "scene-frame" ||
    (failure.reason === "scene" && (failure.why === "silent" || failure.why === "stuck"))
  );
};

/** So many scenes run at a time, each in a compositor of its own. */
const AT_ONCE = 3;
/** How large the frames are that scenes run at, on their longer side: nobody looks at them. */
const RUN_SIDE = 512;

/** A moment before and after a change, for people to look at, see `FrameLooks.pictures`. */
export interface PicturesRequest {
  readonly before: ProjectState;
  readonly after: ProjectState;
  readonly timeline: string;
  readonly seconds: number;
  /** Of the long side, in pixels. */
  readonly side: number;
}

/** One of the two pictures, or why it could not be rendered. */
export type PictureSide =
  | { readonly ok: true; readonly image: Blob; readonly width: number; readonly height: number }
  | { readonly ok: false; readonly failure: StillFailure };

export interface PicturesAnswer {
  readonly before: PictureSide;
  readonly after: PictureSide;
}

class Stopped extends Error {
  constructor() {
    super("The task stopped");
  }
}

export class FrameLooks {
  readonly #options: FrameLooksOptions;
  readonly #emitter = new Emitter();
  #phase: LookPhase = { kind: "idle" };
  /** One look at a time: the next waits for the one before. */
  #queue: Promise<unknown> = Promise.resolve();
  #notified = false;
  /** Scenes that stopped next to others, by revision: the next check runs each by itself. */
  readonly #suspects = new Set<string>();

  constructor(options: FrameLooksOptions) {
    this.#options = options;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): LookPhase => this.#phase;

  #set(phase: LookPhase): void {
    this.#phase = phase;
    this.#emitter.emit();
  }

  /** Renders what AI asked for, see `LookRequest`, unless `signal` stops it first. */
  look(request: LookRequest, sees: boolean, signal?: AbortSignal): Promise<LookAnswer> {
    const run = this.#queue.then(() => this.#look(request, sees, signal));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /**
   * One moment of two states of a project, the way `look` renders them, for people who look at what
   * a change did: nothing is kept, and it is nobody's task, so it neither says that AI looks nor
   * waits for people. It still waits for whatever AI looks at, one look at a time.
   */
  pictures(request: PicturesRequest): Promise<PicturesAnswer> {
    const run = this.#queue.then(() => this.#pictures(request));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #pictures({
    before,
    after,
    timeline,
    seconds,
    side,
  }: PicturesRequest): Promise<PicturesAnswer> {
    const now = buildRenderPlan(after, timeline);
    const was = buildRenderPlan(before, timeline);
    // Both at the size of the picture after, each on its own: one can fail and the other not.
    const size = lookPlan(now ?? was ?? ({ width: side, height: side } as RenderPlan), side);
    const render = async (
      state: ProjectState,
      plan: RenderPlan | undefined,
    ): Promise<PictureSide> => {
      if (!plan) {
        return { ok: false, failure: { reason: "failed", message: "No such timeline" } };
      }
      let compositor: LookCompositor | undefined;
      try {
        const drawn = { ...plan, width: size.width, height: size.height };
        compositor = this.#options.compositor(state, drawn, fullOf(plan));
        const result = await compositor.look({
          cells: [{ seconds, marks: [] }],
          columns: 1,
          texts: false,
        });
        return { ok: true, image: result.image, width: result.width, height: result.height };
      } catch (error) {
        const failure: StillFailure =
          error instanceof StillFailed
            ? error.failure
            : {
                reason: "failed",
                message: error instanceof Error ? error.message : String(error),
              };
        return { ok: false, failure };
      } finally {
        compositor?.dispose();
      }
    };
    return { before: await render(before, was), after: await render(after, now) };
  }

  /**
   * Pictures of some moments of a plan, for the small pictures of the interface: like `pictures`,
   * nothing is kept and it is nobody's task. What cannot be drawn is left out. Scenes are told of
   * the full picture that the plan is a small one of.
   */
  views(
    state: ProjectState,
    plan: RenderPlan,
    seconds: readonly number[],
    full: FullPicture,
  ): Promise<readonly (Blob | undefined)[]> {
    const run = this.#queue.then(async () => {
      const compositor = this.#options.compositor(state, plan, full);
      const views: (Blob | undefined)[] = [];
      try {
        for (const at of seconds) {
          const spec = { cells: [{ seconds: at, marks: [] }], columns: 1, texts: false } as const;
          const view = await compositor.look(spec).catch(() => undefined);
          views.push(view?.image);
        }
      } finally {
        compositor.dispose();
      }
      return views;
    });
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /**
   * Until people stop playing or exporting, as far as AI gives way to that, and the page shows.
   * Each of those waits says so, and the page in the background tells people once.
   */
  async #free(signal: AbortSignal | undefined): Promise<void> {
    const { busy, waitsForPlayback, hidden, watch } = this.#options;
    const blocked = (): LookPhase | undefined => {
      const doing = busy();
      if (doing === "exporting") return { kind: "exporting" };
      if (doing === "playing" && waitsForPlayback()) return { kind: "playing" };
      return hidden() ? { kind: "hidden" } : undefined;
    };
    for (let now = blocked(); now; now = blocked()) {
      if (signal?.aborted) throw new Stopped();
      if (now.kind === "hidden" && !this.#notified) {
        this.#notified = true;
        this.#options.notify?.();
      }
      if (this.#phase.kind !== now.kind) this.#set(now);
      await new Promise<void>((done) => {
        const stop = watch(() => {
          stop();
          signal?.removeEventListener("abort", onAbort);
          done();
        });
        const onAbort = () => {
          stop();
          done();
        };
        signal?.addEventListener("abort", onAbort, { once: true });
      });
    }
    if (signal?.aborted) throw new Stopped();
  }

  async #look(
    request: LookRequest,
    sees: boolean,
    signal: AbortSignal | undefined,
  ): Promise<LookAnswer> {
    const side = LOOK_SIDES[request.size ?? this.#options.size()];
    const version = request.format === undefined ? undefined : { format: request.format };
    const now = buildRenderPlan(request.state, request.timeline, version);
    const was = request.before && buildRenderPlan(request.before, request.timeline, version);
    if (!now || (request.before && !was)) {
      return { ok: false, shot: 0, failure: { reason: "failed", message: "No such timeline" } };
    }
    const sheet = request.kind === "sheet" ? request.sheet : undefined;
    const plan = sheet
      ? lookPlan(now, sheet.cell, undefined, true)
      : lookPlan(now, side, request.region);
    const heard = new Heard(
      plan,
      this.#options.heard,
      false,
      // The two of a comparison start on the same origin, and one that hangs takes the other along.
      was ? undefined : this.#options.stopped,
    );
    // The plan as it was, at the same size and from the same place, to compare pixel by pixel.
    const before = was && { ...was, width: plan.width, height: plan.height, camera: plan.camera };
    // One picture for each moment, or for as many as go on a sheet; how many come before each.
    const per = sheet ? Math.max(1, sheet.perPicture) : 1;
    const groups = Array.from({ length: Math.ceil(request.shots.length / per) }, (_, index) =>
      request.shots.slice(index * per, (index + 1) * per).map(({ seconds, label, marks }) => ({
        seconds,
        marks,
        ...(sheet && { label }),
      })),
    );
    const total = groups.length * (before ? 2 : 1);
    let done = 0;
    let shot = 0;
    let isBefore = false;
    const compositors: LookCompositor[] = [];
    this.#notified = false;
    try {
      await this.#free(signal);
      this.#set({ kind: "rendering", done, total });
      const after = this.#options.compositor(request.state, plan, fullOf(now), heard);
      compositors.push(after);
      const earlier =
        before && request.before && this.#options.compositor(request.before, before, fullOf(was));
      if (earlier) compositors.push(earlier);
      const stop = () => {
        for (const compositor of compositors) compositor.dispose();
      };
      signal?.addEventListener("abort", stop, { once: true });
      const step = async <T>(work: () => Promise<T>): Promise<T> => {
        await this.#free(signal);
        this.#set({ kind: "rendering", done, total });
        const result = await work();
        done += 1;
        this.#set({ kind: "rendering", done, total });
        return result;
      };
      const keep = async (blob: Blob | undefined, width: number, height: number) =>
        sees && blob ? this.#options.images.save(blob, { width, height }) : undefined;
      const shots: LookedShot[] = [];
      let width = plan.width;
      let height = plan.height;
      const moments: LookedMoment[] = [];
      try {
        for (const [index, group] of groups.entries()) {
          shot = index;
          let base: LookResult | undefined;
          if (earlier) {
            isBefore = true;
            base = await step(() =>
              earlier.look({
                cells: group.map(({ seconds }) => ({ seconds, marks: [] })),
                columns: 1,
                texts: false,
                lossless: true,
              }),
            );
            isBefore = false;
          }
          const marked = group.some(({ marks }) => marks.length > 0);
          const result = await step(() =>
            after.look({
              cells: group,
              columns: sheet?.columns ?? 1,
              texts: request.texts,
              ...(request.check && { check: request.check }),
              ...(request.motion && { motion: true }),
              ...(marked && { clean: true }),
              ...(base?.lossless && { base: base.lossless }),
            }),
          );
          ({ width, height } = result);
          const picture = await keep(result.image, width, height);
          const clean = marked ? await keep(result.clean, width, height) : undefined;
          const old = await keep(base?.image, width, height);
          const diff = await keep(result.diff?.image, width, height);
          shots.push({
            ...(picture && { picture }),
            ...(clean && { clean }),
            ...(old && { before: old }),
            ...(diff && { diff }),
            ...(result.diff && {
              changed: {
                ratio: result.diff.ratio,
                ...(result.diff.box && { box: result.diff.box }),
              },
            }),
          });
          moments.push(...group.map((_, at) => momentOf(result.cells[at] ?? { texts: [] })));
        }
      } finally {
        signal?.removeEventListener("abort", stop);
      }
      return {
        ok: true,
        sees,
        width,
        height,
        shots,
        moments,
        problems: heard.problems,
        ran: heard.ran,
      };
    } catch (error) {
      if (error instanceof Stopped || signal?.aborted)
        return { ok: false, shot, failure: { reason: "stopped" } };
      const cell = (error as { cell?: unknown }).cell;
      return {
        ok: false,
        shot: shot * per + (sheet && typeof cell === "number" ? cell : 0),
        ...(isBefore && { before: true as const }),
        failure: failureOf(error),
        problems: heard.problems,
      };
    } finally {
      for (const compositor of compositors) compositor.dispose();
      this.#set({ kind: "idle" });
    }
  }

  /**
   * Runs scenes in the background for a check, each by itself in a compositor of its own, at its
   * first frame, in the middle and at its last one, and has the sounds made. A few run at a time;
   * what stopped then runs once more with nothing next to it, since one that hangs stops all. There
   * is only so much time for it, waiting for people included: what did not run in it says so.
   */
  run(request: RunRequest, signal?: AbortSignal): Promise<readonly RanObject[]> {
    const late = AbortSignal.timeout(request.within * 1000);
    const over = signal ? AbortSignal.any([signal, late]) : late;
    const scenes = this.#queue.then(() => this.#runScenes(request, over, signal));
    this.#queue = scenes.catch(() => undefined);
    const sounds = request.sounds.map((sound) => this.#runSound(request, sound, over, signal));
    return Promise.all([scenes, ...sounds]).then(([ran, ...made]) => [...ran, ...made]);
  }

  /** What to say of something there was no time left for, or that the task stopped before. */
  #notRun(signal: AbortSignal | undefined): NotRun {
    if (signal?.aborted) return { reason: "stopped" };
    const { kind } = this.#phase;
    const busy = kind === "playing" || kind === "exporting" || kind === "hidden" ? kind : undefined;
    return { reason: "time", ...(busy && { busy }) };
  }

  async #runSound(
    { state }: RunRequest,
    id: string,
    over: AbortSignal,
    signal: AbortSignal | undefined,
  ): Promise<RanObject> {
    const what = { kind: "sound" as const, id, problems: [] };
    try {
      const failed = await this.#options.makeSound?.(state, id, over);
      return failed === undefined
        ? { ...what, ran: true, moments: [] }
        : { ...what, ran: false, why: { reason: "sound-failed", message: failed } };
    } catch {
      const why: NotRun = signal?.aborted ? { reason: "stopped" } : { reason: "time" };
      return { ...what, ran: false, why };
    }
  }

  async #runScenes(
    request: RunRequest,
    over: AbortSignal,
    signal: AbortSignal | undefined,
  ): Promise<readonly RanObject[]> {
    const { scenes } = request;
    const results = Array.from<RanObject | undefined>({ length: scenes.length });
    const keyOf = ({ scene }: SceneToRun) =>
      `${scene}\n${sceneSourceOf(request.state, scene)?.revision}`;
    let why: NotRun | undefined;
    let done = 0;
    this.#notified = true;
    const runOne = async (index: number, isAlone: boolean): Promise<void> => {
      try {
        await this.#free(over);
      } catch {
        why ??= this.#notRun(signal);
        return;
      }
      this.#set({ kind: "rendering", done: Math.min(done, scenes.length), total: scenes.length });
      const scene = scenes[index] as SceneToRun;
      results[index] = await this.#runScene(request, scene, over, signal, isAlone);
      done += 1;
    };
    const alone = scenes.flatMap((scene, index) =>
      this.#suspects.has(keyOf(scene)) ? [index] : [],
    );
    const together = scenes.flatMap((_, index) => (alone.includes(index) ? [] : [index]));
    const work = async () => {
      for (let index = together.shift(); index !== undefined; index = together.shift()) {
        // oxlint-disable-next-line typescript/no-unnecessary-condition -- the one before may set it
        if (why) return;
        await runOne(index, scenes.length === 1);
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, scenes.length) }, work));
      if (scenes.length > 1) {
        for (const [index, ran] of results.entries()) {
          if (!maybeCrowded(ran)) continue;
          this.#suspects.add(keyOf(scenes[index] as SceneToRun));
          results[index] = undefined;
          alone.push(index);
        }
      }
      for (const index of alone) {
        const scene = scenes[index] as SceneToRun;
        if (!why) await runOne(index, true);
        const ran = results[index];
        const isLate = !ran || (!ran.ran && ran.why.reason === "time");
        if (!isLate) this.#suspects.delete(keyOf(scene));
        else if (!signal?.aborted)
          results[index] = {
            kind: "scene",
            id: scene.scene,
            problems: [],
            ran: false,
            why: { ...this.#notRun(signal), reason: "time", crowded: true },
          };
      }
      return scenes.map(
        ({ scene }, index) =>
          results[index] ?? {
            kind: "scene",
            id: scene,
            problems: [],
            ran: false,
            why: why ?? this.#notRun(signal),
          },
      );
    } finally {
      this.#set({ kind: "idle" });
    }
  }

  async #runScene(
    { state, check }: RunRequest,
    { scene, timeline, clip, moments }: SceneToRun,
    over: AbortSignal,
    signal: AbortSignal | undefined,
    isAlone: boolean,
  ): Promise<RanObject> {
    const full = buildRenderPlan(state, timeline);
    const plan = full && lookPlan(onlyClip(full, clip), RUN_SIDE);
    const what = { kind: "scene" as const, id: scene };
    const heard =
      plan &&
      new Heard(plan, this.#options.heard, isAlone, isAlone ? this.#options.stopped : undefined);
    const layer = plan?.layers[0];
    if (!plan || !heard || layer?.source.kind !== "scene") {
      const failure = { reason: "failed" as const, message: "No such clip" };
      return { ...what, problems: [], ran: false, why: { reason: "failed", failure } };
    }
    const { revision } = layer.source;
    const compositor = this.#options.compositor(state, plan, fullOf(full), heard);
    const stop = () => compositor.dispose();
    over.addEventListener("abort", stop, { once: true });
    try {
      const result = await compositor.look({
        cells: moments.map((seconds) => ({ seconds, marks: [] })),
        columns: moments.length,
        texts: true,
        check,
      });
      this.#options.checked?.(scene, revision);
      return {
        ...what,
        problems: heard.problems,
        ran: true,
        moments: moments.map((_, at) => momentOf(result.cells[at] ?? { texts: [] })),
      };
    } catch (error) {
      const why: NotRun = over.aborted
        ? signal?.aborted
          ? { reason: "stopped" }
          : { reason: "time" }
        : { reason: "failed", failure: failureOf(error) };
      return { ...what, problems: heard.problems, ran: false, why };
    } finally {
      over.removeEventListener("abort", stop);
      compositor.dispose();
    }
  }
}
