import {
  buildRenderPlan,
  channelOf,
  layerSpecOf,
  fitOf,
  isSceneOwned,
  samePlan,
  type ProjectState,
  type ProjectStore,
  type RenderLayer,
  type RenderPlan,
  type Size,
  filesOfLayer,
  entryOf,
  plannedFonts,
  type PlannedFont,
} from "@animaquill/core";
import type { ProjectLibrary } from "@animaquill/host";
import {
  layerWith,
  withText,
  sceneKey,
  scenesNear,
  type ChannelChanges,
  type ContentChanges,
  type FrameTiming,
  type FromCompositor,
  type LayerChanges,
  type PlayBase,
  type SceneSetup,
  type ShownText,
  type ToCompositor,
} from "@animaquill/render";
import { type PropertyValue, effectOfPath } from "@animaquill/schema";
import { pictureOrigin } from "../audition/origins.ts";
import type { DiagnosticsRecorder } from "../diagnostics/recorder.ts";
import { pageGraphics } from "../graphics/page-graphics.ts";
import type { MediaLibrary } from "../media/library.ts";
import type { StandIn, StandIns } from "../proxy/proxies.ts";
import type { ElementBoxes } from "../overlay/element-boxes.ts";
import type { SceneHandles } from "../overlay/scene-handles.ts";
import { pixelsOn, placePicture } from "../overlay/screen.ts";
import type { SceneRegistrations } from "../properties/registrations.ts";
import type { PreviewedValues, PropertyWriter } from "../properties/writer.ts";
import type { TimelineEditor } from "../timeline/editor.ts";
import { filesOfScene, sceneContent } from "./content.ts";
import type { FrameRateFeed, PreviewFrameRate } from "./frame-rate.ts";
import { drawSize } from "./draw-size.ts";
import { PictureMotion, Settled } from "./motion.ts";
import type { PictureSizes, PreviewQuality } from "./quality.ts";
import { KeyboardKeeper } from "./keyboard.ts";
import { CompositorLine } from "./line.ts";
import type { PreviewStatus } from "./status.ts";
import { CompositorWatch, randomNonce } from "./watch.ts";
import { projectKeyOf } from "../workbench/session.ts";
import type { ReadinessReports } from "./readiness.ts";
import { fontFileOf, usesFont } from "./scene-fonts.ts";
import {
  NOTHING_TYPED,
  poppedTextOf,
  settledTextOf,
  shownTextOf,
  withTypedValues,
  type TypedTexts,
} from "../text/typed.ts";
import type { TextTyping } from "../text/typing.ts";

/** What is around the picture in the frame of the compositor. */
const OUTSIDE = "#000";

/** Over this a frame misses the next refresh of a 60 Hz screen. */
const SLOW_FRAME_MS = 17;
/** More than a recording needs, and a message cannot make the report grow without end. */
const MAX_LONG_TASKS = 100;
const MAX_COLD_CLIPS = 8;
/** An id of a project, see `Id`. Anything else goes as `?`. */
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/**
 * Which clips started decoding at a keyframe for a frame, as `clip_1 video 3840x2160` and so on: ids
 * and sizes only, never names, so that a report can tell which video it was by the layout.
 */
function describeCold(clips: FrameTiming["coldClips"]): string | undefined {
  if (!clips || clips.length === 0) return undefined;
  const size = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && value > 0 ? value : "?";
  return clips
    .slice(0, MAX_COLD_CLIPS)
    .map(({ layer, kind, width, height, standIn }) => {
      const id = typeof layer === "string" && ID.test(layer) ? layer : "?";
      const proxy = standIn === true ? " proxy" : "";
      return `${id} ${kind === "video" ? kind : "?"} ${size(width)}x${size(height)}${proxy}`;
    })
    .join(", ");
}

/**
 * The clock of a playing timeline is the sound, and what goes by itself has to stay with it. What is
 * ahead cannot go back and has to wait for the sound, so this is how far ahead it can get.
 */
const CORRECT_TIME_EVERY_MS = 250;
/** Off by more than this, as where the sound stood still or leapt, it hears of that at once. */
const OFF_MS = 30;

type ShownValues = ReturnType<PreviewedValues["get"]>;

const NOTHING_SHOWN: PreviewedValues = new Map();

/** While people drag this one, the words show it at its fullest: see `poppedTextOf`. */
const POP = "text.speaking.pop";

/**
 * A property the way the compositor gets it: one that is built in, or one of an effect of the
 * layer. Null when it has nothing to go on.
 */
function channelFor(layer: RenderLayer, path: string, value: PropertyValue | undefined) {
  const spec = layerSpecOf(layer, path);
  return (value !== undefined && spec && channelOf(value, spec.type)) || null;
}

/** What a layer needs to hear to go from showing one thing on top of its plan to another. */
function changesOf(
  state: Pick<ProjectState, "assets">,
  layer: RenderLayer,
  was: ShownValues,
  now: ShownValues,
): LayerChanges | undefined {
  const channels: Record<string, ChannelChanges[string]> = {};
  const content: Record<string, ContentChanges[string]> = {};
  const files: Record<string, string | null> = {};
  let fit: RenderLayer["fit"] | undefined;
  let changed = false;
  let forScene = false;
  for (const path of new Set([...(was?.keys() ?? []), ...(now?.keys() ?? [])])) {
    const shown = now?.has(path) === true;
    const value = now?.get(path);
    if (shown && was?.has(path) === true && was.get(path) === value) continue;
    changed = true;
    if (path === "fit") fit = shown ? fitOf(value === undefined ? {} : { fit: value }) : layer.fit;
    else if (layer.content && isSceneOwned(path)) {
      // The scene works these out itself, so they go as the clip would store them.
      content[path] = (shown ? value : layer.content[path]) ?? null;
      forScene = true;
    } else if (layerSpecOf(layer, path)?.type === "asset") {
      const asset = typeof value === "object" && "asset" in value ? value.asset : undefined;
      const before = effectOfPath(path);
      const settled = layer.effects?.find(({ id }) => id === before?.effect)?.files;
      files[path] =
        (shown
          ? asset !== undefined && entryOf(state.assets, asset)?.hash
          : before && settled?.[before.parameter]) || null;
    } else channels[path] = shown ? channelFor(layer, path, value) : (layer.channels[path] ?? null);
  }
  if (!changed) return undefined;
  const fonts = fontsWith(state, layer, channels, now);
  return {
    channels,
    ...(fit === undefined ? {} : { fit }),
    ...(forScene && { content }),
    ...(Object.keys(files).length > 0 && { files }),
    ...(fonts && { fonts }),
  };
}

/** What a text is drawn with once the name of its font is another, of its own or the second one's. */
function fontsWith(
  state: Pick<ProjectState, "assets">,
  { source, channels: had }: RenderLayer,
  changed: Readonly<Record<string, ChannelChanges[string]>>,
  now: ShownValues,
): readonly PlannedFont[] | undefined {
  const paths = ["text.font", "text.second.font"];
  if (source.kind !== "text" || !paths.some((path) => path in changed)) return undefined;
  const names = paths.flatMap((path) => {
    const channel = had[path];
    const own = channel?.kind === "still" ? channel.value : undefined;
    const value = now?.has(path) === true ? now.get(path) : own;
    return value === undefined ? [] : [[path, value] as const];
  });
  return plannedFonts(state, Object.fromEntries(names), source);
}

/** Whether two drags hold the same clips at the same places, so that the plan stays as it is. */
function sameHeld(a: TimelineEditor["held"], b: TimelineEditor["held"]): boolean {
  if (a === b) return true;
  if (!a || !b || a.clips.size !== b.clips.size) return false;
  for (const [id, clip] of a.clips) {
    const other = b.clips.get(id);
    if (
      !other ||
      other.start !== clip.start ||
      other.duration !== clip.duration ||
      other.offset !== clip.offset ||
      other.time !== clip.time
    ) {
      return false;
    }
  }
  return true;
}

/** A plan with clips of one color in the one that people are trying on them. */
function inColor(plan: RenderPlan, shown: TimelineEditor["shownColor"]): RenderPlan {
  if (!shown) return plan;
  const layers = plan.layers.map((layer) =>
    layer.source.kind === "color" && shown.clips.has(layer.id)
      ? { ...layer, source: { ...layer.source, color: shown.color } }
      : layer,
  );
  return { ...plan, layers };
}

/** A plan with something on top of it, for the compositor to start from. */
export function withShown(
  state: Pick<ProjectState, "assets">,
  plan: RenderPlan,
  shown: PreviewedValues,
): RenderPlan {
  if (shown.size === 0) return plan;
  const layers = plan.layers.map((layer) => {
    const changes = changesOf(state, layer, undefined, shown.get(layer.id));
    return changes ? layerWith(layer, changes) : layer;
  });
  return { ...plan, layers };
}

/**
 * A plan drawn on fewer pixels. The world and every box in it stay as they are, so pictures, videos
 * and the canvases scenes capture into all get smaller along with it.
 */
function drawnAt(plan: RenderPlan, { width, height }: Size): RenderPlan {
  return width === plan.width && height === plan.height ? plan : { ...plan, width, height };
}

/** Whether a property of a clip is about its picture: not its sound, nor an effect of that. */
function showsOn(layer: RenderLayer, path: string): boolean {
  if (path.startsWith("audio.")) return false;
  const of = effectOfPath(path);
  return !of || layer.effects?.some(({ id }) => id === of.effect) === true;
}

/** The frame of the compositor, in CSS pixels, and how many pixels of the screen go into one. */
interface Viewport extends Size {
  readonly ratio: number;
}

const isSameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height;

/** Which state of its scene each clip shows. */
function revisionsOf({ layers }: RenderPlan): ReadonlyMap<string, string> {
  const revisions = new Map<string, string>();
  for (const { id, source } of layers) {
    if (source.kind === "scene") revisions.set(id, source.revision);
  }
  return revisions;
}

/** Which scene each clip shows, in which state of it, see `sceneKey`. */
function shownBy({ layers }: RenderPlan): ReadonlyMap<string, string> {
  const shows = new Map<string, string>();
  for (const { id, source } of layers) {
    if (source.kind === "scene") shows.set(id, sceneKey(source.scene, source.revision));
  }
  return shows;
}

/**
 * The line to the compositor in its sandbox. The sandbox has no network and no storage, so the plan,
 * the time and the files all go through here.
 */
export class PreviewLink {
  readonly #timeline: TimelineEditor;
  readonly #properties: PropertyWriter;
  readonly #store: ProjectStore;
  readonly #projects: ProjectLibrary;
  readonly #onProblem: (file: string) => void;
  readonly #diagnostics: DiagnosticsRecorder;
  readonly #status: PreviewStatus;
  readonly #setup: Omit<SceneSetup, "retired" | "last">;
  readonly #line: CompositorLine;
  readonly #keyboard: KeyboardKeeper;
  readonly #watch: CompositorWatch;
  readonly #painted: FrameRateFeed;
  readonly #quality: PreviewQuality;
  readonly #registrations: SceneRegistrations | undefined;
  /** What the scene of each layer registered last, to say later that it is not sure any more. */
  readonly #registered = new Map<string, { readonly revision: string; readonly params: string }>();
  /** Scenes that went without a library or a font, because there was no network, and which. */
  readonly #lacking = new Map<
    string,
    { readonly scene: string; readonly revision: string; readonly without: readonly string[] }
  >();
  /** Files of assets that came back, changed or went, until the scenes with them are sent again. */
  readonly #touched = new Set<string>();
  readonly #handles: SceneHandles | undefined;
  readonly #standIns: StandIns | undefined;
  readonly #onSlowVideo: ((hash: string) => void) | undefined;
  readonly #readiness: ReadinessReports | undefined;
  readonly #typing: TextTyping | undefined;
  /**
   * What the compositor got for each video it asked for, by id: the stand-in, or undefined for the
   * video itself. A file that comes later takes the place of the one before.
   */
  readonly #sent = new Map<string, Blob | undefined>();
  /** Stand-ins the compositor could not read: the video goes instead, until another one comes. */
  readonly #failedStandIns = new Map<string, Blob>();
  /** Which stand-in each id got last, see "stand-in-failed": one before that is over already. */
  readonly #serials = new Map<string, number>();
  #serial = 0;
  /** Goes up with each file sent for an id, so that one that took a while does not come after. */
  readonly #sending = new Map<string, number>();
  /** Which clips were last asked to say where their objects are. */
  #handlesFor: readonly string[] = [];
  readonly #elements: ElementBoxes | undefined;
  /** What the last plan was drawn at, and what it is while it moves. */
  #sizes: { readonly drawn: Size; readonly still: Size; readonly moving: Size } | undefined;
  /** The frame of the compositor, once somebody measured it. */
  #viewport: Viewport | undefined;
  /** Whether its frame takes any room on the page. */
  #hasRoom = true;
  /** Whether it shows what a drag holds, and not where the playhead is, see `#sendTime`. */
  #isHeld = false;
  /** What the pixels go by: while somebody drags the edge, the browser stretches the picture. */
  readonly #settled = new Settled<Viewport>(
    () => this.#sendPlan(),
    (a, b) => isSameSize(a, b) && a.ratio === b.ratio,
  );
  /** A picture that moves can have fewer pixels than one that stands still, see `drawSize`. */
  readonly #motion = new PictureMotion(() => {
    // The first plan goes by it anyway, and has to come behind where the playhead is.
    if (this.#plan) this.#sendPlan();
  });
  /** The values that a drag had last, for telling whether it goes on. */
  #dragged: PreviewedValues | undefined;
  /** Where the compositor was last told to put the picture. */
  #placed: string | undefined;
  #ready = false;
  /** The number of the ping that went right behind the first plan. */
  #hello: number | undefined;
  #recording = false;
  #plan: RenderPlan | undefined;
  #layers: ReadonlyMap<string, RenderLayer> = new Map();
  /** The layers with scenes that may run, with their keys, see `#noteStarting`. */
  #scenes: readonly (readonly [layer: RenderLayer, key: string])[] = [];
  /** What the compositor heard last does not run. */
  #skip: readonly string[] = [];
  /** What the plan was last made from. */
  #planned: ProjectState | undefined;
  /** What the compositor has on top of the plan, by layer. */
  #shown = NOTHING_SHOWN;
  /** The texts the compositor has as people type them, see `TextTyping`. */
  #typed: TypedTexts = NOTHING_TYPED;
  /** The texts whose words the compositor has popped all the way, see `poppedTextOf`. */
  #popped: ReadonlySet<string> = new Set();
  #stop = () => {};
  /** Set once nothing in the compositor counts any more, see `leave`. */
  #onLateFocus: (() => void) | undefined;

  constructor(
    frame: HTMLIFrameElement,
    timeline: TimelineEditor,
    properties: PropertyWriter,
    store: ProjectStore,
    projects: ProjectLibrary,
    onProblem: (file: string) => void,
    diagnostics: DiagnosticsRecorder,
    media: MediaLibrary,
    status: PreviewStatus,
    /** Where scenes must not run, or only last, is for this to say: it changes on the way. */
    setup: Omit<SceneSetup, "retired" | "last">,
    frameRate: PreviewFrameRate,
    quality: PreviewQuality,
    registrations?: SceneRegistrations,
    handles?: SceneHandles,
    /** Smaller copies of videos, which the preview decodes in their place unless at full quality. */
    standIns?: StandIns,
    /** A video, by its hash, decodes too slowly for the preview to keep up while it plays. */
    onSlowVideo?: (hash: string) => void,
    /** Where elements of scenes are that something is said about over the picture. */
    elements?: ElementBoxes,
    /** Told how what plays keeps up. */
    readiness?: ReadinessReports,
    /** What people type into texts right on the picture. */
    typing?: TextTyping,
  ) {
    this.#typing = typing;
    this.#readiness = readiness;
    this.#elements = elements;
    this.#onSlowVideo = onSlowVideo;
    this.#registrations = registrations;
    this.#handles = handles;
    this.#standIns = standIns;
    this.#timeline = timeline;
    this.#properties = properties;
    this.#store = store;
    this.#projects = projects;
    this.#onProblem = onProblem;
    this.#diagnostics = diagnostics;
    this.#status = status;
    this.#setup = setup;
    this.#line = new CompositorLine(frame, this.#onMessage);
    this.#keyboard = new KeyboardKeeper(frame, (request) => {
      if (this.#onLateFocus) this.#onLateFocus();
      else this.#send({ type: "focus-taken", request });
    });
    this.#watch = new CompositorWatch(
      (nonce) => this.#send({ type: "ping", nonce }),
      (phase) => status.hung(phase),
    );
    const stopProcess = status.process.onHang(() => this.#watch.othersHang());
    this.#painted = frameRate.attach();
    this.#noteMoves();
    document.addEventListener("visibilitychange", this.#noteMoves);
    this.#quality = quality;
    status.noteComing();
    this.#line.listen();
    addEventListener("online", this.#sendLacking);
    const stopStore = store.subscribe(this.#sendPlan);
    const stopView = timeline.subscribeView(this.#sendTime);
    // The timeline may get its model after the compositor said hello.
    const stopTimeline = timeline.subscribe(this.#sendAll);
    const stopDiagnostics = diagnostics.subscribe(this.#sendRecording);
    // The compositor only asks for a file once. A file can also come again, as when it changed on
    // the disk: the one it has cannot be read any more then.
    const stopMedia = media.onRestored((hash) => {
      this.#readiness?.restored(hash);
      void this.#sendFile(hash, true);
      this.#sendScenesWith(hash);
    });
    const stopProperties = properties.subscribe(this.#sendPreview);
    const stopTyping = typing?.subscribe(this.#sendPreview);
    const stopQuality = quality.subscribe(this.#sendPlan);
    const stopStatus = status.subscribe(this.#sendSkip);
    const stopHandles = handles?.subscribeWanted(this.#sendHandles);
    const stopElements = elements?.subscribeWanted(this.#sendElements);
    // A stand-in that comes or goes, or full quality, has the compositor decode another file.
    const stopStandIns = standIns?.subscribe(this.#followStandIns);
    const stopQualityChoice = quality.subscribe(this.#followStandIns);
    this.#stop = () => {
      this.#stop = () => {};
      stopProcess();
      stopStatus();
      status.noteGone();
      stopStandIns?.();
      stopQualityChoice();
      stopHandles?.();
      stopElements?.();
      this.#watch.dispose();
      this.#motion.dispose();
      this.#settled.dispose();
      document.removeEventListener("visibilitychange", this.#noteMoves);
      this.#painted.dispose();
      stopQuality();
      quality.noteSize(undefined);
      stopProperties();
      stopTyping?.();
      stopStore();
      stopView();
      stopTimeline();
      stopDiagnostics();
      stopMedia();
      this.#line.stopListening();
      removeEventListener("online", this.#sendLacking);
    };
  }

  /**
   * Nothing the compositor says counts any more. Gives what tells it to leave, if anything is there
   * that hears it. The keyboard still gets taken back from it until `dispose`: `onLateFocus` hears
   * of something in there that takes it.
   */
  leave(onLateFocus: () => void): ((message: ToCompositor) => void) | undefined {
    this.#onLateFocus = onLateFocus;
    this.#stop();
    return this.#ready ? (message) => this.#send(message) : undefined;
  }

  dispose(): void {
    this.#stop();
    this.#keyboard.dispose();
    this.#line.dispose();
  }

  #send(message: ToCompositor): void {
    this.#line.send(message);
  }

  /** Gives a scene that stopped another chance. */
  retryScene(layer: string): void {
    const source = this.#layers.get(layer)?.source;
    if (source?.kind === "scene") this.#status.retryHung(source);
    this.#send({ type: "scene-retry", layer });
  }

  /** What the compositor says. */
  #onMessage = (data: FromCompositor): void => {
    if (data.type === "ready") {
      // A page that loaded again knows nothing.
      this.#ready = true;
      this.#plan = undefined;
      this.#planned = undefined;
      this.#sizes = undefined;
      this.#placed = undefined;
      this.#lastSeconds = undefined;
      this.#told = undefined;
      this.#recording = false;
      this.#handlesFor = [];
      this.#sent.clear();
      this.#failedStandIns.clear();
      this.#watch.ready();
      this.#status.noteHello();
      this.#status.forgetScenes();
      this.#skip = this.#status.getSnapshot().skip;
      const { retiredOrigins: retired } = this.#status;
      this.#send({
        type: "setup",
        ...this.#setup,
        ...pageGraphics.forSetup(),
        retired,
        last: pictureOrigin(this.#setup.origins, retired),
        ...(this.#skip.length > 0 && { skip: this.#skip }),
      });
      // Where the playhead is comes before the first plan: what shows at the start would open first
      // otherwise, only to go again, which takes seconds.
      this.#sendTime();
      this.#sendAll();
      this.#sendRecording();
      this.#sendHandles();
      this.#sendElements();
      // It answers this behind what it has to say to the plan: which scenes it opens for it.
      this.#hello = randomNonce();
      this.#send({ type: "ping", nonce: this.#hello });
    } else if (data.type === "pong") {
      this.#watch.pong(data.nonce);
      this.#status.worked();
      if (data.nonce === this.#hello) this.#status.noteAnswered();
    } else if (data.type === "graphics-lost") {
      pageGraphics.cutOff();
      this.#status.lostGraphics();
    } else if (data.type === "focus-checked") {
      this.#keyboard.checked(data.request);
    } else if (data.type === "needs-scene") {
      void this.#sendScene(data.scene, data.revision);
    } else if (data.type === "scene-status") {
      const { layer, status, ran } = data;
      this.#status.noteScene(layer, status);
      // Not what the clip has now: that can be newer, and may be what puts an end to it.
      if (ran) {
        this.#status.noteRan(ran.scene, ran.revision);
        this.#status.noteOutcome(ran, status);
      }
    } else if (data.type === "scene-problem") {
      // What is on its way out has no say any more: it would only come back after a fix.
      const shown = this.#layers.get(data.layer)?.source;
      if (shown?.kind === "scene" && shown.revision === data.revision) {
        this.#status.noteProblem(data.layer, data.revision, data.problem);
        this.#status.noteRan(shown.scene, shown.revision);
      }
    } else if (data.type === "scene-handles") {
      this.#handles?.note(data.layer, data.revision, data.frame, data.handles);
    } else if (data.type === "scene-cover") {
      this.#handles?.noteCover(data.layer, data.revision, data.frame, data.cover);
    } else if (data.type === "scene-elements") {
      this.#elements?.note(data.layer, data.revision, data.boxes);
    } else if (data.type === "scene-objects") {
      // What any state of a scene registered is true of that state, also one on its way out.
      const params = this.#registrations?.note(data.revision, data.registration);
      const layer = this.#layers.get(data.layer)?.source;
      if (layer?.kind === "scene") this.#status.noteRan(layer.scene, data.revision);
      if (params !== undefined) {
        this.#registered.set(data.layer, { revision: data.revision, params });
      }
    } else if (data.type === "scene-objects-unsure") {
      const known = this.#registered.get(data.layer);
      if (known?.revision === data.revision)
        this.#registrations?.unsure(known.revision, known.params);
    } else if (data.type === "origin-retired") {
      this.#status.noteRetired(data.origin);
    } else if (data.type === "frames") {
      for (const frame of data.frames) {
        const { ms, seconds, cold, behindMs, decodeMs, textMs, gettingReady, abandoned } = frame;
        const slow = ms > SLOW_FRAME_MS || cold > 0;
        const coldClips = describeCold(frame.coldClips);
        const facts = {
          seconds,
          cold,
          behindMs: Math.round(behindMs),
          decodeMs: Math.round(decodeMs),
          ...(textMs !== undefined && { textMs: Math.round(textMs) }),
          gettingReady,
          abandoned,
          ...(coldClips && { coldClips }),
        };
        this.#diagnostics.noteFrame(ms, facts, slow);
      }
    } else if (data.type === "long-tasks") {
      const now = performance.now();
      for (const { ms, ago } of data.tasks.slice(0, MAX_LONG_TASKS)) {
        if (!Number.isFinite(ms) || !Number.isFinite(ago)) continue;
        this.#diagnostics.note("compositor.longtask", { ms: Math.round(ms) }, now - ago);
      }
    } else if (data.type === "painted") {
      this.#painted.painted(data.ago);
    } else if (data.type === "needs") {
      void this.#sendFile(data.id);
    } else if (data.type === "cannot-decode") {
      this.#onProblem(data.id);
      this.#readiness?.cannotDecode(data.id);
    } else if (data.type === "health") {
      this.#quality.notePlayed(data.second);
      this.#readiness?.played(data.second);
    } else if (data.type === "slow-video") {
      // About the video itself: what stands in for it is as good as it gets.
      if (this.#sent.has(data.id) && this.#sent.get(data.id) === undefined) {
        this.#onSlowVideo?.(data.id);
      }
    } else if (data.type === "stand-in-failed") {
      const sent = this.#sent.get(data.id);
      // About a stand-in that another file took the place of already, as it was on its way.
      if (!sent || this.#serials.get(data.id) !== data.serial) return;
      // The video itself goes instead, as long as the project is open, see `StandIns.failed`.
      this.#failedStandIns.set(data.id, sent);
      this.#standIns?.failed(data.id);
      void this.#sendFile(data.id, true);
    }
  };

  /**
   * The size of the frame of the compositor, in CSS pixels, and how many pixels of the screen go
   * into one. No size where there is no room for it: behind another tab it keeps the one it has.
   * The picture goes to its place right away.
   */
  setViewport(width: number, height: number, ratio = 1): void {
    this.#hasRoom = width > 0 && height > 0;
    this.#noteMoves();
    if (!this.#hasRoom) return;
    this.#viewport = { width, height, ratio };
    const { size } = this.#quality.getSnapshot();
    if (size) {
      const sizes = { ...size, ratio };
      this.#sendView(sizes);
      this.#quality.noteSize(sizes);
    }
    this.#settled.note(this.#viewport);
  }

  /** Nothing new is drawn of what nobody sees or a drag holds, and that is not for lack of time. */
  #noteMoves = (): void => {
    const isSeen = this.#hasRoom && document.visibilityState === "visible";
    this.#painted.moves(isSeen && !this.#isHeld);
  };

  /** Where the picture goes, for the compositor to put it there: see `placePicture`. */
  #sendView(sizes: PictureSizes | undefined): void {
    if (!this.#ready || !this.#viewport || !sizes) return;
    const { width, height, ...at } = placePicture(this.#viewport, sizes);
    const x = at.x - this.#viewport.width / 2;
    const y = at.y - this.#viewport.height / 2;
    const placed = `${x} ${y} ${width} ${height}`;
    if (placed === this.#placed) return;
    this.#placed = placed;
    this.#send({ type: "view", picture: { x, y, width, height }, outside: OUTSIDE });
  }

  #sendRecording = (): void => {
    const on = this.#diagnostics.getRecording();
    if (!this.#ready || on === this.#recording) return;
    this.#recording = on;
    this.#send({ type: "record", on });
  };

  /** People open scenes again that did not run, without the others starting over. */
  #sendSkip = (): void => {
    const { skip } = this.#status.getSnapshot();
    if (!this.#ready || skip === this.#skip) return;
    this.#skip = skip;
    this.#noteStarting(this.#lastSeconds ?? 0);
    this.#send({ type: "skip", scenes: skip });
  };

  /**
   * Which scenes the compositor runs at a moment, written down before it hears of it: should one
   * take this page down, the next opening leaves it out, see `OpeningRecord`.
   */
  #noteStarting(seconds: number): void {
    if (!this.#setup.run || this.#scenes.length === 0) return;
    const { playing, rate } = this.#timeline.getSnapshot();
    const layers = this.#scenes.map(([layer]) => layer);
    const near = new Set(scenesNear(layers, seconds, playing && rate >= 1));
    const starting = this.#scenes.flatMap(([layer, key]) =>
      near.has(layer) && !this.#skip.includes(key) ? [key] : [],
    );
    if (starting.length > 0) this.#status.noteStarting(starting);
  }

  /** Only a few scenes say where their objects are, and only while somebody looks. */
  #sendHandles = (): void => {
    const wanted = this.#handles?.wanted ?? [];
    const asked = this.#handlesFor;
    if (!this.#ready || wanted === asked || (wanted.length === 0 && asked.length === 0)) return;
    this.#handlesFor = wanted;
    this.#send({ type: "handles", layers: wanted });
  };

  #sendElements = (): void => {
    const { wanted } = this.#elements ?? {};
    if (this.#ready && wanted) this.#send({ type: "elements", of: wanted });
  };

  #sendAll = (): void => {
    this.#sendPlan();
    this.#sendTime();
  };

  #sendPlan = (): void => {
    const { model } = this.#timeline;
    if (!this.#ready || !model) return;
    this.#planned = this.#store.getState();
    // What a drag of the speed comes to shows before it is written, see `SpeedEdits`.
    const sped = this.#timeline.triedState;
    this.#sped = sped;
    const state = sped ?? this.#planned;
    // Clips that a drag holds show where it holds them, see `TimelineEditor.held`.
    const { held, shownColor } = this.#timeline;
    this.#held = held;
    // What people hold over a clip or a cut shows there before they let go.
    const tried = this.#timeline.tried;
    this.#tried = tried;
    this.#shownColor = shownColor;
    const built = buildRenderPlan(tried?.state ?? state, model.id, undefined, held?.clips);
    const plan = built && inColor(built, shownColor);
    if (!plan) return;
    const full = { width: plan.width, height: plan.height };
    const { drawn, still, moving, sizes } = this.#sizesOf(full);
    const known = this.#sizes;
    const isAsLarge =
      known &&
      isSameSize(drawn, known.drawn) &&
      isSameSize(still, known.still) &&
      isSameSize(moving, known.moving);
    if (this.#plan && samePlan(plan, this.#plan) && isAsLarge) {
      // The room for it can be another all the same.
      this.#quality.noteSize(sizes);
      return;
    }
    this.#plan = plan;
    this.#sizes = { drawn, still, moving };
    this.#layers = new Map(plan.layers.map((layer) => [layer.id, layer]));
    const shows = shownBy(plan);
    this.#scenes = plan.layers.flatMap((layer) => {
      const key = shows.get(layer.id);
      return key === undefined ? [] : [[layer, key] as const];
    });
    this.#status.noteRevisions(revisionsOf(plan));
    this.#noteStarting(this.#lastSeconds ?? 0);
    // A new plan replaces everything. What is shown on top of it goes along, because the compositor
    // starts to draw as soon as it gets a plan, and the picture must not jump back in between.
    this.#typed = this.#typing?.getTyped() ?? NOTHING_TYPED;
    this.#shown = withTypedValues(this.#properties.getPreviewed(), this.#typed);
    this.#popped = this.#properties.draggedOn(POP);
    const shown = this.#showing(state, plan);
    const scaled = drawnAt(plan, drawn);
    // Before the plan, so that the first picture is in its place already.
    this.#sendView(sizes);
    this.#send({
      type: "plan",
      plan: shown === plan ? scaled : drawnAt(shown, drawn),
      ...(shown !== plan && { settled: scaled }),
      full,
      ...(!isSameSize(still, drawn) && { still }),
      ...(!isSameSize(moving, drawn) && { moving }),
    });
    this.#quality.noteSize(sizes);
  };

  /** How many pixels a picture gets now, still and moving, and what others need of that. */
  #sizesOf(full: Size) {
    const at = this.#settled.value;
    const screen = at && pixelsOn(placePicture(at, { full, ratio: at.ratio }), at.ratio);
    const known = { full, quality: this.#quality.getSnapshot().scale, screen };
    const still = drawSize({ ...known, moving: false });
    const moving = drawSize({ ...known, moving: true });
    const drawn = this.#motion.moving ? moving : still;
    const sizes: PictureSizes = {
      shown: drawn,
      full,
      ...(screen && { screen, room: Math.min(screen.width / full.width, 1) }),
      // Where the picture is goes by the frame as it is now, see `setViewport`.
      ...(this.#viewport && { ratio: this.#viewport.ratio }),
    };
    return { drawn, still, moving, sizes };
  }

  /** Whether a drag has another value now that shows, other than how loud something is. */
  #changesPicture(dragged: PreviewedValues): boolean {
    return [...dragged].some(([id, values]) => {
      const layer = this.#layers.get(id);
      const before = this.#dragged?.get(id);
      return (
        layer !== undefined &&
        [...values].some(([path, value]) => value !== before?.get(path) && showsOn(layer, path))
      );
    });
  }

  /** Only what changed crosses over, because this happens with every move of a drag. */
  #sendPreview = (): void => {
    if (!this.#ready) return;
    // What ends a preview can be the project taking over its values. That comes first, whoever gets
    // to hear about it first, or the old values would show for a moment.
    if (this.#planned !== this.#store.getState()) this.#sendPlan();
    const dragged = this.#properties.getPreviewed();
    if (dragged !== this.#dragged) {
      // Only a lower quality makes it worth fewer pixels: without one, all it does is that text gets
      // softer and sharper again where the preview is larger than the export.
      if (this.#quality.getSnapshot().scale < 1 && this.#changesPicture(dragged))
        this.#motion.moved();
      this.#dragged = dragged;
    }
    const typed = this.#typing?.getTyped() ?? NOTHING_TYPED;
    const previewed = withTypedValues(this.#properties.getPreviewed(), typed);
    if (!this.#plan || (previewed === this.#shown && typed === this.#typed)) return;
    const before = this.#shown;
    const wasTyped = this.#typed;
    const wasPopped = this.#popped;
    const popped = this.#properties.draggedOn(POP);
    // What the compositor asks for is of what shows, see `#sendFile`.
    this.#shown = previewed;
    this.#typed = typed;
    this.#popped = popped;
    const all = [before, previewed, wasTyped, typed, wasPopped, popped];
    for (const id of new Set(all.flatMap((shown) => [...shown.keys()]))) {
      const layer = this.#layers.get(id);
      const planned = this.#planned;
      if (!layer || !planned) continue;
      const same = typed.get(id) === wasTyped.get(id) && popped.has(id) === wasPopped.has(id);
      const text = same ? undefined : (this.#textOn(planned, layer) ?? settledTextOf(layer));
      const changes = changesOf(planned, layer, before.get(id), previewed.get(id));
      if (!changes && !text) continue;
      this.#send({
        type: "channels",
        layer: id,
        ...(changes ?? { channels: {} }),
        ...(text && { text }),
      });
    }
  };

  /** What a layer says on top of the plan, where that is another thing. */
  #textOn(state: Pick<ProjectState, "assets">, layer: RenderLayer): ShownText | undefined {
    const typed = this.#typed.get(layer.id);
    if (typed) return shownTextOf(state, layer, typed);
    return this.#popped.has(layer.id) ? poppedTextOf(layer) : undefined;
  }

  /** A plan with all that shows on top of it. */
  #showing(state: ProjectState, plan: RenderPlan): RenderPlan {
    if (this.#typed.size === 0 && this.#popped.size === 0)
      return withShown(state, plan, this.#shown);
    const layers = plan.layers.map((layer) => {
      const text = this.#textOn(state, layer);
      return text ? withText(layer, text) : layer;
    });
    return withShown(state, { ...plan, layers }, this.#shown);
  }

  #lastSeconds: number | undefined;
  #lastPlayback: TimelineEditor["playbackStart"];
  /** What a drag held when the plan was made, see `TimelineEditor.held`. */
  #held: TimelineEditor["held"];
  /** What was held over the timeline when the plan was made, see `TimelineEditor.tried`. */
  #tried: TimelineEditor["tried"];
  /** The color people were trying when the plan was made, see `TimelineEditor.shownColor`. */
  #shownColor: TimelineEditor["shownColor"];
  /** The project as a drag of the speed had it when the plan was made. */
  #sped: ProjectState | undefined;
  /** The time that scenes go by while it plays, and when they heard of it. */
  #told: (Pick<PlayBase, "seconds" | "at" | "rate"> & { readonly since: number }) | undefined;

  #sendTime = (): void => {
    const { model, shownFrame: frame, playbackStart, held, tried, shownColor } = this.#timeline;
    if (!this.#ready || !model) return;
    // A drag that holds clips somewhere shows them there, at the edit it is about, and once it
    // lets go the plan of the project and the playhead come back.
    const other =
      tried !== this.#tried ||
      shownColor !== this.#shownColor ||
      this.#timeline.triedState !== this.#sped;
    if (other || !sameHeld(held, this.#held)) this.#sendPlan();
    const shown = held ?? tried;
    const wasHeld = this.#isHeld;
    if (wasHeld !== (shown !== undefined)) {
      this.#isHeld = !this.#isHeld;
      this.#noteMoves();
    }
    // Moving the playhead while playing starts playing over from there.
    const { playing: moving, rate } = this.#timeline.getSnapshot();
    // Before the time, so that the first picture that moves is drawn as one.
    this.#motion.play(moving);
    // Backwards and slower than normal, the picture follows the playhead frame by frame, as when
    // people drag it: scenes cannot run backwards, and their timers would run at another speed.
    const playing = moving && rate >= 1 && !shown;
    const { fps } = model.rate;
    const seconds = shown ? shown.seconds : frame / fps;
    const carried = playing && playbackStart !== undefined && playbackStart === this.#lastPlayback;
    // Playing goes on from the picture there is, also as it starts or at another speed, unless
    // somebody moved the playhead. What plays on under a drag is not where that picture is.
    const from = playbackStart ? playbackStart.frame / fps : seconds;
    const jump = !playing || wasHeld || !(carried || from === this.#lastSeconds);
    this.#lastPlayback = shown ? undefined : playbackStart;
    if (seconds !== this.#lastSeconds) {
      if (this.#lastSeconds !== undefined) this.#motion.moved();
      this.#lastSeconds = seconds;
      this.#noteStarting(seconds);
      this.#send({ type: "seek", seconds, jump });
    }
    const { lastFrame: last } = this.#timeline;
    const base = { seconds, rate, jump, ...(last !== undefined && { until: last / fps }) };
    this.#sendPlaying(playing ? base : undefined, carried);
  };

  /**
   * Scenes follow time by themselves, because being told every frame is too slow for them. They hear
   * of it now and then where it only `goesOn`, and at once where it starts or gets another speed.
   */
  #sendPlaying(base: Omit<PlayBase, "at"> | undefined, goesOn: boolean): void {
    const now = performance.now();
    if (!base) {
      if (this.#told) this.#send({ type: "pause" });
      this.#told = undefined;
      return;
    }
    // Not when this is said: frames would begin right at a refresh of the screen, and chance would
    // say at which one a scene gets to its next.
    const at = performance.timeOrigin + (this.#timeline.shownSince ?? now);
    const { seconds, rate } = base;
    const told = this.#told;
    if (goesOn && told && now - told.since < CORRECT_TIME_EVERY_MS) {
      const off = at - told.at - ((seconds - told.seconds) * 1000) / rate;
      if (Math.abs(off) < OFF_MS) return;
    }
    this.#told = { seconds, at, rate, since: now };
    // Playing starts at the moment the picture is at already, which is no news to `#sendTime`.
    this.#noteStarting(seconds);
    this.#send({ type: "play", ...base, at });
  }

  /**
   * What runs starts again with this where something is here that it went without. `isMore` says so
   * of a file of an asset, which nobody here keeps a list of.
   */
  async #sendScene(scene: string, revision: string, isMore = false): Promise<void> {
    const media = this.#projects.media(projectKeyOf(this.#store));
    const content = await sceneContent(
      this.#store.getState(),
      this.#plan,
      { scene, revision },
      (id) => media.get(id),
    );
    if (!content) return;
    const key = `${scene}\n${revision}`;
    const { message, missing, missingFonts } = content;
    const without = [...missing, ...missingFonts];
    const before = this.#lacking.get(key)?.without ?? [];
    if (without.length > 0) this.#lacking.set(key, { scene, revision, without });
    else this.#lacking.delete(key);
    const hasCome = before.some((name) => !without.includes(name));
    // What is still missing is said again: a font below, a library by the scene as it starts.
    if (hasCome) this.#status.noteArrived(revision);
    this.#send(isMore || hasCome ? { ...message, more: true } : message);
    // The scene cannot tell, because the browser takes another font by itself.
    for (const { id, source } of this.#plan?.layers ?? []) {
      if (source.kind !== "scene" || source.scene !== scene || source.revision !== revision)
        continue;
      for (const target of missingFonts) {
        const problem = { kind: "loader", code: "font-missing", target, frame: 0 } as const;
        this.#status.noteProblem(id, revision, problem);
      }
    }
  }

  /** The network is back, so scenes that went without a library may start again, with it. */
  #sendLacking = (): void => {
    const lacking = [...this.#lacking.values()];
    for (const { scene, revision } of lacking) void this.#sendScene(scene, revision);
  };

  /**
   * The file of an asset came back, changed on the disk, which leaves the one that a scene has
   * unreadable, or went: the scenes with it, or with a font from it, start again with what there is.
   * Many files come at once, as when a project goes to a folder, and a scene does that only once.
   */
  #sendScenesWith(file: string): void {
    if (this.#touched.size === 0) queueMicrotask(this.#sendTouched);
    this.#touched.add(file);
  }

  #sendTouched = (): void => {
    const sent = new Set<string>();
    for (const { source } of this.#plan?.layers ?? []) {
      if (source.kind !== "scene") continue;
      const key = `${source.scene}\n${source.revision}`;
      if (sent.has(key) || !filesOfScene(source).some((file) => this.#touched.has(file))) continue;
      sent.add(key);
      void this.#sendScene(source.scene, source.revision, true);
    }
    this.#touched.clear();
  };

  /** The stand-in the compositor should decode in place of a video, if any. */
  #standInFor(id: string): StandIn | undefined {
    // Full quality is what an export has, and is for seeing just that.
    if (this.#quality.getSnapshot().choice === "full") return undefined;
    const standIn = this.#standIns?.standInFor(id);
    if (!standIn || this.#failedStandIns.get(id) === standIn.file) return undefined;
    return standIn;
  }

  /** Sends again what the compositor decodes another file of now, at the moment it is at. */
  #followStandIns = (): void => {
    for (const [id, sent] of this.#sent) {
      if (this.#standInFor(id)?.file !== sent) void this.#sendFile(id, true);
    }
  };

  /** Whether a text is drawn with a font file, also in a font that people only try out. */
  #usesFont(id: string): boolean {
    const plan = this.#plan;
    const state = this.#planned;
    if (!plan || !state) return false;
    return usesFont(plan, id) || usesFont(this.#showing(state, plan), id);
  }

  /**
   * The sandbox runs code from projects, so it only gets what the plan uses. `again` is for a file
   * that changed since: one that is not there any more is taken back, and asked for again later.
   * A video can get a smaller copy that stands in for it, see `StandIns`.
   */
  async #sendFile(id: string, again = false): Promise<void> {
    const planned = this.#planned;
    const layers = this.#plan && planned ? this.#showing(planned, this.#plan).layers : [];
    if (this.#usesFont(id)) {
      const media = this.#projects.media(projectKeyOf(this.#store));
      const font = await fontFileOf(id, (hash) => media.get(hash));
      this.#send(font ? { type: "file", id, file: font } : { type: "no-file", id });
      return;
    }
    const used = layers.some((layer) => filesOfLayer(layer).includes(id));
    if (!used) return;
    const turn = (this.#sending.get(id) ?? 0) + 1;
    this.#sending.set(id, turn);
    const isVideo = layers.some(({ source }) => source.kind === "video" && source.file === id);
    const standIn = isVideo ? this.#standInFor(id) : undefined;
    if (standIn) {
      this.#sendStandIn(id, standIn);
      return;
    }
    const file = await this.#projects.media(projectKeyOf(this.#store)).get(id);
    // Another file for it went meanwhile, which is newer.
    if (this.#sending.get(id) !== turn) return;
    // A stand-in that came while the video was read goes instead: nothing else would send it now.
    const came = isVideo ? this.#standInFor(id) : undefined;
    if (came) {
      this.#sendStandIn(id, came);
      return;
    }
    if (file) {
      this.#sent.set(id, undefined);
      this.#send({ type: "file", id, file });
      if (isVideo) this.#noteVideo(id);
    } else if (again) {
      this.#sent.delete(id);
      this.#send({ type: "no-file", id });
    } else {
      this.#onProblem(id);
      // The picture goes without it from now on. `onRestored` sends it once there is one.
      this.#send({ type: "no-file", id, sendsLater: true });
    }
  }

  #sendStandIn(id: string, { file, width, height }: StandIn): void {
    this.#serial += 1;
    const serial = this.#serial;
    this.#sent.set(id, file);
    this.#serials.set(id, serial);
    this.#send({ type: "file", id, file, standIn: { width, height, serial } });
    this.#diagnostics.note("video.file", { proxy: true, width, height });
  }

  /** That the compositor decodes a video itself, for a recording: how large, never its name. */
  #noteVideo(hash: string): void {
    if (!this.#diagnostics.getRecording()) return;
    const asset = Object.values(this.#store.getState().assets ?? {}).find(
      (each) => each.hash === hash,
    );
    const { width, height } = asset?.info ?? {};
    this.#diagnostics.note("video.file", {
      proxy: false,
      ...(width !== undefined && { width }),
      ...(height !== undefined && { height }),
    });
  }
}
