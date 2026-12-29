import type {
  Channel,
  Glimpse,
  Insets,
  PageText,
  PlannedFont,
  Rect,
  RenderLayer,
  RenderPlan,
  SceneSource,
} from "@animaquill/core";
import type { LayerChanges, ShownText } from "./plan.ts";
import type {
  SceneBox,
  SceneFailure,
  ScenePhase,
  SceneProblem,
  SoundFailureReason,
  SoundLoad,
  SceneElementBox,
} from "@animaquill/scene";
import type { PlayedSecond } from "./health.ts";
import type { StillFailure } from "./still.ts";

export { scenesNear, showsAt } from "./cursor.ts";
export { GraphicsWatch } from "./graphics-watch.ts";
export type { PlayedSecond, ScenePace, SlowLayer } from "./health.ts";
export { layerWith, withText, type LayerChanges, type ShownText } from "./plan.ts";
export { whileItMoves } from "./encoding.ts";
export { failureOf, StillFailed, type StillFailure } from "./still.ts";
export {
  DIFF_THRESHOLD,
  diffPixels,
  diffPicture,
  markRect,
  sheetSize,
  SHEET_BAR,
  SHEET_GAP,
} from "./look.ts";

/**
 * How many pixels of a corner of the compositor scenes share. A scene that has no pixel of its own on
 * the screen does not get drawn, so a compositor that is not for looking at keeps this much showing.
 */
export const SCENE_CORNER = 16;

export interface FrameTiming {
  /** Where on the timeline. */
  readonly seconds: number;
  /** How long this frame took. */
  readonly ms: number;
  /** Of that, how long it waited for pictures. The rest is drawing. */
  readonly decodeMs: number;
  /** Of the rest, what laying out and drawing texts took. Without any, nothing. */
  readonly textMs?: number;
  /** Whether the next clip was being prepared meanwhile, which competes for the decoder. */
  readonly gettingReady: boolean;
  /** Videos that had to start decoding at a keyframe for it. This is what causes a stutter. */
  readonly cold: number;
  /** How far time had moved on by the time it was done. */
  readonly behindMs: number;
  /** Frames given up before this one because the playhead left them. They have no timing of their own. */
  readonly abandoned: number;
  /** Which clips `cold` was about. Ids only, never names. */
  readonly coldClips?: readonly ColdClip[];
}

/** A clip whose video had to start decoding at a keyframe for a frame. */
export interface ColdClip {
  readonly layer: string;
  readonly kind: "video";
  /** Of what was decoded, as it shows. */
  readonly width?: number;
  readonly height?: number;
  /** What was decoded is a smaller copy of the video, see `ToCompositor` "file". */
  readonly standIn?: true;
}

/** What changed about the curves of a layer, by property path. Null takes a property away. */
export type ChannelChanges = Readonly<Record<string, Channel | null>>;

/**
 * What changed of what a clip holds for its scene, by path, as the clip stores it: see
 * `RenderLayer.content`. Null takes a path away.
 */
export type ContentChanges = Readonly<
  Record<string, NonNullable<RenderLayer["content"]>[string] | null>
>;

/** A scene in one state of its code, for `SceneSetup.skip`: with other code it is another one. */
export const sceneKey = (scene: string, revision: string): string => `${scene}@${revision}`;

/** What the compositor needs to know to run scenes. Comes first, and only comes once. */
export interface SceneSetup {
  /** Where scenes run. None means a host that has no way of running them. */
  readonly origins: readonly string[];
  /** Where they must not run any more, see `OriginPool`. That outlives a compositor. */
  readonly retired?: readonly string[];
  /**
   * The one of them where another compositor of this page has its scenes: these go there last. What
   * runs there keeps the process, with all that the others left in it, and hangs together with them.
   * Nobody may leave this out by accident: undefined says that the order of `origins` sees to it.
   */
  readonly last: string | undefined;
  /** Where the compositor itself is, which scenes must stay away from. */
  readonly compositor: string;
  /** For development: a normal page with no capture, to run scenes in any browser. */
  readonly stage?: "plain";
  /** False to get out of a project that takes the preview down whenever it opens. */
  readonly run: boolean;
  /**
   * Scenes that do not run in this state of their code, see `sceneKey`: they took the page down
   * when the project was open last. Other code of the same scene runs.
   */
  readonly skip?: readonly string[];
  /**
   * Scenes that hung in this page as they are now, or that had to be taken away for what they did,
   * by `hungKey`: they do not start again by themselves, and count as stopped the way they did.
   */
  readonly hung?: ReadonlyMap<string, SceneStatus>;
  /**
   * Starts a scene over by itself after it hung, a few times. For what people asked for and would
   * have to start from the beginning, such as an export: a busy machine can hold up any scene once.
   * Elsewhere a scene that hung is left alone, or it would take one origin after the other with it.
   */
  readonly startsOver?: boolean;
  /**
   * Whoever wants to know has only so much time, such as a check of AI. A scene that hangs is called
   * so no later than elsewhere then, also where scenes are slow, see `Pace`: with more patience the
   * time would be up first, and nobody would hear of it.
   */
  readonly hasDeadline?: boolean;
  /**
   * The graphics card went away a short while ago, as far as the editor knows: WebGL that is not
   * there may only be held back by the browser, which this page cannot tell by itself. It waits for
   * that then, and gives out no picture of a scene that has to do without.
   */
  readonly isCardUnsure?: boolean;
  /**
   * Compositors were cut off from the graphics card more than once while the card was fine: this
   * browser does that now and then to a page that gets pictures on the card from another process, as
   * scenes send them. From memory they do no harm. That takes about twice as long, so it is not for
   * where all goes well.
   */
  readonly picturesInMemory?: boolean;
}

/** A scene as far as its code can tell. */
export type SceneVersion = Pick<SceneSource, "scene" | "revision" | "params">;

/**
 * Tells versions of scenes apart. One that hung hangs again, or does the same harm again: with
 * other code or parameters it may not.
 */
export const hungKey = ({ scene, revision, params }: SceneVersion): string =>
  JSON.stringify([scene, revision, params]);

/** What nothing but the code of a scene does, and nothing next to it can make it do. */
const HARM: ReadonlySet<SceneStatus["reason"]> = new Set(["flood", "focus", "oversized", "replay"]);

/** Whether a scene was taken away for what its code did to the page around. */
export const isHarm = ({ state, reason }: SceneStatus): boolean =>
  state === "stopped" && HARM.has(reason);

/**
 * Whether a scene stopped because its code hung, or did harm. It would do so again, and each time
 * costs an origin, of which a page has few, see `OriginPool`: nothing that starts by itself runs it
 * another time.
 */
export const isHung = (status: SceneStatus): boolean => {
  const { state, reason, phase } = status;
  const hangs = state === "stopped" && (reason === "silent" || reason === "stuck");
  return isHarm(status) || (hangs && phase !== "hello");
};

/** How a scene is doing, for showing that to people. */
export interface SceneStatus {
  readonly state:
    /** It is on its way. Nothing is wrong, and until then there is no picture of it. */
    | "opening"
    | "ready"
    /** It hung, and it is being started again. */
    | "retrying"
    /** This browser cannot capture it. */
    | "unsupported"
    /** It was written for a newer editor. */
    | "too-new"
    /** It is not running, because somebody said so, or because of `skipped`. */
    | "off"
    /** It failed for good, until somebody retries. */
    | "stopped"
    | "closed";
  readonly reason?: SceneFailure["reason"];
  /** What the scene said, for `failed`. */
  readonly message?: string;
  /** What it was doing, and which frame it was on and on its way to. */
  readonly phase?: ScenePhase;
  readonly frame?: number;
  readonly target?: number;
  /** For `off`: only this one is, see `SceneSetup.skip`. */
  readonly skipped?: true;
}

/** The time of something that goes on by itself. */
export interface PlayBase {
  /** Where on the timeline. */
  readonly seconds: number;
  /** When, on the clock of the page that gets it, see `PageClock`. */
  readonly at: number;
  /** Timeline seconds per real second. */
  readonly rate: number;
  /** The last moment that shows, where time is going to stop: a scene goes no further by itself. */
  readonly until?: number;
  /**
   * Somebody moved the playhead, as opposed to the time being corrected a little, or going on from
   * where the picture is, as when playing starts or gets another speed.
   */
  readonly jump: boolean;
}

/** A box drawn on a frame that AI looks at, in world units, with the name of what it is. */
export interface LookMarkSpec {
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly label: string;
  /** Part of it is off the picture: it is drawn red. */
  readonly problem: boolean;
}

/** One moment of a look, with what to draw on it and, in an overview, the time to print. */
export interface LookCell {
  readonly seconds: number;
  /** Printed on a bar under the cell. */
  readonly label?: string;
  readonly marks: readonly LookMarkSpec[];
}

/** What a look watches out for on each moment, see `pictureIssues` of the core. */
export interface LookCheck {
  /** How far text has to stay from the edges, in world units; nothing where it may go anywhere. */
  readonly safe?: Insets;
  /** The insets count as they are, not only text that is almost at the edge. */
  readonly strict?: boolean;
}

/**
 * A picture for AI to look at, made, drawn on and encoded in the compositor: one moment, or many in
 * one picture (`columns` wide), at the size of the plan. Nothing but encoded pictures leaves it.
 */
export interface LookSpec {
  readonly cells: readonly LookCell[];
  readonly columns: number;
  /** Measure the text of the scenes on the picture, of each moment. */
  readonly texts: boolean;
  /**
   * Work out what tells whether something is wrong with it: how the text stands out from what is
   * behind it, whether what looks wrong is only on its way, whether there is anything on it at all.
   */
  readonly check?: LookCheck;
  /** How things move: where the elements of the pages are, and how much of each moment differs. */
  readonly motion?: boolean;
  /** The picture as it was, as PNG of the same size: what differs comes back, with a picture of it. */
  readonly base?: Blob;
  /** Also the picture without its boxes. */
  readonly clean?: boolean;
  /** Also the picture as PNG, to be the base of a comparison. */
  readonly lossless?: boolean;
}

/**
 * The text of a clip on a picture of a look: of the page of a scene, see `SceneText` of the scenes,
 * or the lines of a text, from the top left of its box in units of it.
 */
export interface LookLayerTexts {
  readonly layer: string;
  readonly texts: readonly PageText[];
  readonly more: boolean;
  /** Where its elements are, where the look asked for how things move. */
  readonly boxes?: readonly SceneBox[];
}

/** What a look came to for one of its moments. */
export interface LookedCell {
  readonly texts: readonly LookLayerTexts[];
  /** It is one color or a smooth gradient, with nothing on it. */
  readonly flat?: boolean;
  /**
   * There may be more wrong with it than what was found: a scene did not say in time what text it
   * shows, or something looked wrong, and nobody could look again whether that stays.
   */
  readonly unsettled?: boolean;
  /** The share of its pixels that differ from the moment before it in the look. */
  readonly changed?: number;
}

/** What a look came to. */
export interface LookResult {
  readonly image: Blob;
  readonly width: number;
  readonly height: number;
  readonly clean?: Blob;
  readonly lossless?: Blob;
  readonly diff?: {
    readonly image: Blob;
    /** Of the pixels, 0 to 1. */
    readonly ratio: number;
    /** Around the pixels that differ, in pixels of the picture. */
    readonly box?: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };
  };
  /** One for each of its moments. */
  readonly cells: readonly LookedCell[];
}

/**
 * The picture as it would be exported, for a plan that has fewer pixels or shows only a part of it.
 * Scenes get their `pixelRatio` from this, so that what their code draws is the same in all of them.
 */
export interface FullPicture extends Pick<RenderPlan, "width" | "height"> {
  /** Where the camera is in it, if the plan has another one, as for a part made large. */
  readonly camera?: RenderPlan["camera"];
}

/**
 * Where a picture has something, small: how much of each of its cells is covered, on average, from 0,
 * where it is clear, to 255. Row after row, from the top left.
 */
export interface PictureCover {
  readonly columns: number;
  readonly rows: number;
  readonly cells: Uint8Array;
}

/** From the editor to the compositor. */
export type ToCompositor =
  | ({ readonly type: "setup" } & SceneSetup)
  | {
      readonly type: "plan";
      readonly plan: RenderPlan;
      /** The project without what `plan` has on top of it, if it has anything. */
      readonly settled?: RenderPlan;
      /** The picture as it would be exported, when `plan` is not just that. */
      readonly full?: FullPicture;
      /**
       * How large it gets once it stands still, where that is not as large as `plan`. What is kept
       * for going back and forth goes by this, or starting to play would have it all made again.
       */
      readonly still?: Pick<RenderPlan, "width" | "height">;
      /** And how large while it moves, where that is not as large as `plan`: it stands still then. */
      readonly moving?: Pick<RenderPlan, "width" | "height">;
    }
  /**
   * Where the picture goes in the frame of the compositor, in CSS pixels, however many pixels it is
   * drawn with: the editor works that out, see `placePicture`, and this only puts it there. Its `x`
   * and `y` count from the middle of the frame, so that it stays there while the frame is resized.
   * `outside` is the color around it. Without this the picture fills the frame.
   */
  | { readonly type: "view"; readonly picture: Rect; readonly outside: string }
  /** Changes one layer on the spot, for what is not in the project yet. A new plan ends it. */
  | {
      readonly type: "channels";
      readonly layer: string;
      readonly channels: ChannelChanges;
      readonly fit?: RenderLayer["fit"];
      /** For what the scene of the layer works out itself. */
      readonly content?: ContentChanges;
      /** For the files that its effects take, see `LayerChanges`. */
      readonly files?: NonNullable<LayerChanges["files"]>;
      /** For a text, whose font people try out. */
      readonly fonts?: readonly PlannedFont[];
      /** For a text that people type. */
      readonly text?: ShownText;
    }
  | {
      readonly type: "file";
      readonly id: string;
      readonly file: Blob;
      /**
       * The file is a smaller copy of a video, a proxy, to decode in its place: it shows at the size
       * the video shows at, so that the picture is the same apart from its sharpness. Only for the
       * preview. Another file for the id, also the video itself, takes its place. `serial` says
       * which stand-in this is, for "stand-in-failed".
       */
      readonly standIn?: {
        readonly width: number;
        readonly height: number;
        readonly serial: number;
      };
    }
  /**
   * What it asked for with `needs` is not there, so that waiting for it is over. It asks again when
   * it needs the file the next time, unless the editor `sendsLater`: that knows that it has none, and
   * sends it by itself once there is one.
   */
  | { readonly type: "no-file"; readonly id: string; readonly sendsLater?: true }
  /** A jump is somebody moving the playhead, as opposed to time carrying it along while playing. */
  | { readonly type: "seek"; readonly seconds: number; readonly jump: boolean }
  /**
   * Time goes on by itself from here on, for what can follow it without being told every frame.
   * Sent again now and then to correct it, and after a jump.
   */
  | ({ readonly type: "play" } & PlayBase)
  | { readonly type: "pause" }
  /** What a scene is made of. It gets this and nothing else. */
  | {
      readonly type: "scene-files";
      readonly scene: string;
      readonly revision: string;
      /** By path from the root of the project. */
      readonly files: ReadonlyMap<string, Blob>;
      /** By id. */
      readonly assets: ReadonlyMap<string, Blob>;
      /**
       * Something the one before had to do without is in this one, or the file of an asset came
       * back, changed or went. What runs since then starts again, with this.
       */
      readonly more?: true;
    }
  /** Which scenes do not run from now on, in place of `SceneSetup.skip`. */
  | { readonly type: "skip"; readonly scenes: readonly string[] }
  /** Somebody wants to give a scene that stopped another chance. */
  | { readonly type: "scene-retry"; readonly layer: string }
  /**
   * The clips whose scenes say where the objects of their code are, from now on, while they stand
   * still, see `scene-handles`. The editor also hears where their pictures have something, see
   * `scene-cover`. All of them each time; the scenes of other clips stop.
   */
  | { readonly type: "handles"; readonly layers: readonly string[] }
  /**
   * The elements of the pages of scenes, by layer, whose places are said from now on while they
   * stand still, see `scene-elements`. All of them each time; the scenes of other layers stop.
   */
  | { readonly type: "elements"; readonly of: ReadonlyMap<string, readonly string[]> }
  /** Runs the code of a sound, which comes back as `sound-done` or `sound-failed`. */
  | { readonly type: "sound-make"; readonly request: number; readonly load: SoundLoad }
  /** Nobody needs that sound any more. */
  | { readonly type: "sound-cancel"; readonly request: number }
  /** The samples of a sound have been read, so what made them can go. */
  | { readonly type: "sound-release"; readonly request: number }
  /**
   * The frame with this index, out of this many, keeps writing to the editor. `sender` is its number
   * among those that did. The editor can go on saying this for a while after the frame is gone.
   */
  | {
      readonly type: "evict";
      readonly index: number;
      readonly frames: number;
      readonly sender: number;
    }
  /** A frame in here took the keyboard. Only while it still has it can this page tell which one. */
  | { readonly type: "focus-taken"; readonly request: number }
  /** Whether this page is still there. */
  | { readonly type: "ping"; readonly nonce: number }
  /**
   * Nobody needs this page any more. Its scenes leave, whatever it was doing ends, and it does
   * nothing it is told after this. Answered by `left` once no scene is in there any more, which
   * takes as long as the slowest of them: only then can the page go, see `Farewell`.
   */
  | { readonly type: "leave"; readonly nonce: number }
  /** Timing costs little, but nothing should run that nobody asked for. */
  | { readonly type: "record"; readonly on: boolean }
  /**
   * This compositor is for an export. Comes before anything else. From here on it draws what `still`
   * asks for and nothing by itself, so nothing else touches the picture or the decoders.
   */
  | { readonly type: "exporting" }
  /** A picture of this moment of the plan with everything in it, or a reason why there is none. */
  | { readonly type: "still"; readonly request: number; readonly seconds: number }
  /** A picture for AI, see `LookSpec`: answered by "look". */
  | ({ readonly type: "look"; readonly request: number } & LookSpec)
  /** Draws a moment the way `still` does, and says what it looks like, see `Glimpse` of the core. */
  | { readonly type: "glimpse"; readonly request: number; readonly seconds: number }
  /** Starts the encoder of an export. There is one, and it gets the frames that follow. */
  | { readonly type: "encode-start"; readonly request: number; readonly config: VideoEncoderConfig }
  /** Draws a moment the way `still` does, and encodes it. */
  | ({ readonly type: "encode-frame"; readonly request: number } & FrameToEncode)
  /** Everything there is to encode has been asked for. Answered once all of it came out. */
  | { readonly type: "encode-end"; readonly request: number }
  /**
   * Everything asked for so far comes out, and the encoder goes on with the next frame, which has to
   * be a key frame. That is where an export can go on from after a crash.
   */
  | { readonly type: "encode-flush"; readonly request: number }
  /** Asks for evenly spread frames of a video or an image that moves, side by side in one image. */
  | {
      readonly type: "strip";
      readonly request: number;
      readonly file: Blob;
      readonly count: number;
      readonly height: number;
    };

/** From the compositor to the editor. */
export type FromCompositor =
  /** Comes with a port, which reaches it from anywhere, see `compositor.ts`. */
  /** With what the clock of its page shows, see `PageClock`. */
  | { readonly type: "ready"; readonly clock?: number }
  /** It needs this file. Nothing leaves the sandbox on its own, and nothing comes in by itself. */
  | { readonly type: "needs"; readonly id: string }
  | { readonly type: "cannot-decode"; readonly id: string }
  /**
   * A stand-in for a video, see "file", cannot be read: the video itself should come instead. Of the
   * stand-in with this serial, which may be one the editor sent another file in place of already.
   */
  | { readonly type: "stand-in-failed"; readonly id: string; readonly serial: number }
  /** It needs this scene, in this state. */
  | { readonly type: "needs-scene"; readonly scene: string; readonly revision: string }
  /**
   * `ran` is what is `ready` or `stopped`, if anything ran for it here. The clip can have other code
   * or parameters by now, and this says nothing of those. One that stopped without it did not run:
   * it is known to have hung or done harm before, see `SceneSetup.hung`, or there is no way to.
   */
  | {
      readonly type: "scene-status";
      readonly layer: string;
      readonly status: SceneStatus;
      readonly ran?: SceneVersion;
    }
  /** With the state of the scene it came from: a newer one may have nothing wrong with it. */
  | {
      readonly type: "scene-problem";
      readonly layer: string;
      readonly revision: string;
      readonly problem: SceneProblem;
    }
  /**
   * What the code of a scene registered and which elements its page has, in the state it came
   * from, as JSON. Only ever data: the editor reads it with `readRegistrationText`.
   */
  | {
      readonly type: "scene-objects";
      readonly layer: string;
      readonly revision: string;
      readonly registration: string;
    }
  /** What the scene of a layer registered before is not all there is any more. */
  | { readonly type: "scene-objects-unsure"; readonly layer: string; readonly revision: string }
  /**
   * Where the objects of the code of a scene are and what can be grabbed of them, on a frame of the
   * scene, in the state it came from. Only ever data: the editor reads it with `readHandles`.
   */
  | {
      readonly type: "scene-handles";
      readonly layer: string;
      readonly revision: string;
      readonly frame: number;
      readonly handles: unknown;
    }
  /**
   * Where the picture has something that a scene shows on a frame of it, in the state it came from,
   * so that people reach what is behind it where it is clear. A scene that got there without a
   * picture has what people see of it then. Without a cover there is no picture that this could be
   * said of.
   */
  | {
      readonly type: "scene-cover";
      readonly layer: string;
      readonly revision: string;
      readonly frame: number;
      readonly cover: PictureCover | undefined;
    }
  /** Where elements of the page of a scene are, on a frame of it, as far as it has them. */
  | {
      readonly type: "scene-elements";
      readonly layer: string;
      readonly revision: string;
      readonly frame: number;
      readonly boxes: readonly SceneElementBox[];
    }
  /** What came out of the code of a sound. Only ever data, and checked again on arrival. */
  | {
      readonly type: "sound-done";
      readonly request: number;
      readonly channels: number;
      readonly frames: number;
      readonly samples: Blob;
    }
  | { readonly type: "sound-failed"; readonly request: number; readonly reason: SoundFailureReason }
  | { readonly type: "sound-problem"; readonly request: number; readonly problem: SceneProblem }
  /** It looked at who took the keyboard. */
  | { readonly type: "focus-checked"; readonly request: number }
  /**
   * While playing, the preview cannot keep up because this video, by the id of its file, decodes
   * too slowly, see `SlowVideos`: a proxy would help. Once for each video. Never for a copy that
   * stands in for one.
   */
  | { readonly type: "slow-video"; readonly id: string }
  /**
   * How the preview kept up with a second of the timeline that just played at normal speed, see
   * `PlaybackHealth`.
   */
  | { readonly type: "health"; readonly second: PlayedSecond }
  /** Scenes must stay away from there, also in the next compositor. */
  | { readonly type: "origin-retired"; readonly origin: string }
  | { readonly type: "pong"; readonly nonce: number; readonly clock?: number }
  /**
   * What it held on the graphics card is gone, see `GraphicsWatch`, and it cannot draw a whole
   * picture any more: another compositor has to take its place. Said once. After that it only
   * goes on with sounds, which no graphics card has a part in, and answers pings, `focus-taken` and
   * `leave`: scenes run in it until it goes. Whatever else was asked of it gets no answer.
   */
  | { readonly type: "graphics-lost" }
  /** The answer to `leave`: its scenes are gone, and no picture comes from here after it. */
  | { readonly type: "left"; readonly nonce: number }
  /** Something went wrong in the compositor itself, with where in its code. */
  | {
      readonly type: "failed";
      readonly name: string | undefined;
      readonly message: string | undefined;
      readonly stack: string | undefined;
    }
  | { readonly type: "frames"; readonly frames: readonly FrameTiming[] }
  /**
   * Long tasks of the compositor while recording, which the editor cannot see from its own page:
   * how long each took, and how many milliseconds before this message it started.
   */
  | {
      readonly type: "long-tasks";
      readonly tasks: readonly { readonly ms: number; readonly ago: number }[];
    }
  /**
   * New places on the timeline that reached the canvas, as how many milliseconds before this message
   * each one did. Comes always, not only while recording, and only when there were any.
   */
  | { readonly type: "painted"; readonly ago: readonly number[] }
  | { readonly type: "strip"; readonly request: number; readonly image: ImageBitmap | undefined }
  | { readonly type: "still"; readonly request: number; readonly image: ImageBitmap }
  | { readonly type: "still"; readonly request: number; readonly failure: StillFailure }
  | ({ readonly type: "look"; readonly request: number } & LookResult)
  /** Which moment of the look had no picture, and why. */
  | {
      readonly type: "look";
      readonly request: number;
      readonly cell: number;
      readonly failure: StillFailure;
    }
  /** What came of an `encode-` message. */
  | {
      readonly type: "encode-answer";
      readonly request: number;
      readonly failure?: StillFailure;
      /** Of a frame that was to be glimpsed at. */
      readonly glimpse?: GlimpseAnswer;
    }
  /** A frame came out of the encoder. They come in the order to decode them in. */
  | ({ readonly type: "encoded" } & EncodedChunk);

/** One frame of an export. Times of the file are in microseconds, as WebCodecs has them. */
export interface FrameToEncode {
  readonly index: number;
  /** Where on the timeline. */
  readonly seconds: number;
  readonly timestamp: number;
  readonly duration: number;
  readonly keyFrame: boolean;
  /** The picture gets looked at too, small, see `Glimpse` of the core. */
  readonly glimpse?: boolean;
}

/** What a glimpse of a picture came to, see `Glimpse` of the core. */
export type GlimpseAnswer = Pick<Glimpse, "gray" | "texts">;

/** What an encoder gave, as it can cross to another page. */
export interface EncodedChunk {
  readonly data: ArrayBuffer;
  readonly key: boolean;
  /** Microseconds. */
  readonly timestamp: number;
  readonly duration: number;
  /** Comes with the first one, and whenever the encoder changes how to decode. */
  readonly decoderConfig?: VideoDecoderConfig;
}
