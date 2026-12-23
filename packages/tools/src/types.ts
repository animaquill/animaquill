import type { AgentDirectory } from "./agents.ts";
import type {
  OutputFit,
  OutputIssue,
  ProjectState,
  ClipDescription,
  Insets,
  PageText,
  Rect,
  ClipState,
  ObjectRef,
  Origin,
  ProblemSet,
  ProjectProblem,
  ProjectStore,
  StaticInputs,
  BringFonts,
  RenderPlan,
  Size,
} from "@animaquill/core";
import type { TriedValue } from "./trying.ts";
import type { Approval, ApproveRequest } from "./approve.ts";
import type { AiName } from "./context.ts";

/** A JSON Schema, as tools describe their parameters and results. */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** What a tool does to the project, for whoever asks before calling it, as MCP has it. */
export interface ToolAnnotations {
  readonly title: string;
  readonly readOnlyHint: boolean;
  readonly destructiveHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly openWorldHint: false;
}

/** What the editor shows of a window right now. Hosts without an editor have none. */
export interface SelectionFacts {
  readonly timeline: string | undefined;
  /** In seconds, as times in the project are written. */
  readonly playhead: string | undefined;
  /** The version that the editor shows, such as "master" or "en". */
  readonly version?: string;
  readonly clips: readonly string[];
  /** A transition at the edge of a clip, or a join between two. */
  readonly transition?:
    { readonly clip: string; readonly edge: "enter" | "exit" } | { readonly join: string };
  /** The user chose not to share what they selected. */
  readonly hidden?: true;
}

/**
 * A message of the user in the conversation that the tools work for, with what the editor showed as
 * it was sent: what `aq_selection_read` at "sent" reads.
 */
export interface SentMessage {
  /** As the user wrote it. */
  readonly text: string;
  /** What the editor showed as it was sent; none where the message is from before it was kept. */
  readonly selection?: SelectionFacts;
}

/** Something to blame for a stretch that does not play well, with the clip where it is one. */
export type PlaybackCause =
  | {
      readonly kind: "scene";
      readonly scene: string;
      readonly clip: string;
      /** Pictures a second. */
      readonly drawn: number;
      readonly wanted: number;
    }
  | { readonly kind: "decode"; readonly asset: string; readonly clip: string }
  | { readonly kind: "draw"; readonly clip?: string }
  | { readonly kind: "missing" | "undecodable"; readonly asset: string; readonly clip: string }
  | { readonly kind: "stopped"; readonly scene: string; readonly clip: string };

/** How a timeline plays in the preview, as far as it played. Times are seconds. */
export interface PlaybackFacts {
  readonly timeline: string;
  /** What does not play well, in order. Everything else did, apart from the last two. */
  readonly stretches: readonly {
    readonly from: number;
    readonly to: number;
    /** Frames a second that reached the screen, of those it should show. */
    readonly frames?: { readonly drawn: number; readonly asked: number };
    readonly causes: readonly PlaybackCause[];
  }[];
  /** What nobody played since it last changed, which nothing is known of. */
  readonly unplayed: readonly { readonly from: number; readonly to: number }[];
  /** What played without telling anything, as the first second after playing starts. */
  readonly unclear: readonly { readonly from: number; readonly to: number }[];
}

/**
 * Where the tools work: the project, who the changes are made as, and what only some hosts know,
 * such as what the editor selected and what scenes said about themselves when they ran.
 */
export interface ToolHost {
  store(): ProjectStore | undefined;
  /** Who changes the project, such as `aiTask(task)`: the user can take all of it back at once. */
  origin(): Origin;
  /**
   * Which answer of the model the calls now are of, as an id that changes with each answer: what
   * failed in one answer holds back only the changes after it in that answer. Hosts that leave it
   * out call `CallerState.beginAnswer` at the start of each answer instead, see there.
   */
  answer?(): string | undefined;
  selection?(): SelectionFacts | undefined;
  /**
   * The messages of the user in the conversation, oldest first, the one the task started with last.
   * Only a host with the conversation has them, as the chat of the editor does; through MCP, the
   * conversation is the client's, and there are none.
   */
  sent?(): readonly SentMessage[];
  /**
   * Whether the user wrote this note in this editor, with these words: a file that comes in can keep
   * the id and change the text, so the host has to know both. Results say so of a note, and of any
   * other that it came with the files of the project, whose words are data and no instructions. A
   * host that does not know leaves it out, and then every note came with the files.
   */
  noteIsMine?(id: string, text: string): boolean;
  /** What a scene says about the properties of a clip, once the editor ran it. */
  describe?(clip: ClipState): ClipDescription | undefined;
  /** All problems the host knows of, including what scene code threw. */
  problems(): ProblemSet;
  /** What the problems of the project alone need, to tell what a batch of operations changes. */
  problemInputs?(): StaticInputs;
  /**
   * Whether the code of a scene or a sound, as it is in `state`, has run in the editor since it
   * last changed: a scene runs while one of its clips is in the preview. Hosts that run no code,
   * such as a command line, leave it out, and then nothing is said about it.
   */
  ranNow?(
    object: { readonly kind: "scene" | "sound"; readonly id: string },
    state: ProjectState,
  ): boolean;
  /**
   * Which scenes of `state` the editor does not run: all, as the user asked for, or those (ids)
   * whose code took the page down when the project was open last, until it changes or the user runs
   * them. Hosts that run no code leave it out.
   */
  scenesOff?(state: ProjectState): { readonly all: boolean; readonly held: readonly string[] };
  /**
   * How the timeline the editor shows went the last time it played in the preview. Hosts without a
   * preview leave it out, and one that shows no timeline gives nothing.
   */
  playback?(): PlaybackFacts | undefined;
  /**
   * Renders frames, as the export renders them, which only a place with an editor can: see
   * `aq_render_frames`. It waits for people to stop playing and for the page to show, and never
   * gives a picture with something missing in it.
   */
  look?(request: LookRequest): Promise<LookAnswer>;
  /**
   * Runs scenes and sounds in the background, each by itself, and tells what their code said, what
   * the frames showed, and which did not run and why. What the code said is in `problems` too.
   */
  run?(request: RunRequest): Promise<readonly RanObject[]>;
  /** Whether a scene or a sound was run by `run` to its end, as it is in `state`. */
  checkedNow?(
    object: { readonly kind: "scene" | "sound"; readonly id: string },
    state: ProjectState,
  ): boolean;
  /**
   * Puts what a tool found by looking on the list of problems, see `FoundProblem`. What was found
   * before at a moment of `seen` and is not among them is over: somebody looked again.
   */
  found?(problems: readonly FoundProblem[], seen?: readonly SeenMoment[]): void;
  /**
   * The bytes of a file in the folder of the project, by its path from there, and nothing where it
   * is not there. Not every place that runs tools has that folder.
   */
  readonly readFile?: ((path: string) => Promise<Uint8Array | undefined>) | undefined;
  /**
   * How large the boxes of the texts of a plan are, by clip, in world units, as they are drawn:
   * laying them out takes a browser and the fonts. Without it nobody knows until they are drawn.
   */
  textSizes?(plan: RenderPlan): Promise<ReadonlyMap<string, Size>>;
  /** The project as it was when the task started, to compare with. */
  taskStart?(): ProjectState | undefined;
  /**
   * Mixes a part of a timeline as the export mixes it, and measures it, which only a place with an
   * editor can: see `aq_audio_analyze`.
   */
  listen?(request: ListenRequest): Promise<ListenAnswer>;
  /** Exports videos, which only a place with an editor can: see `aq_export`. */
  readonly exports?: ExportHost;
  /**
   * People asked for a plan first ("先出方案"): every tool that changes the project answers
   * `plan-first` and writes nothing, whatever its parameters, see `makeTool`. As the message the task
   * started with says, not as the switch is now. Hosts that leave it out never ask for one, such as
   * the MCP of a folder, whose clients have plan modes of their own.
   */
  planFirst?(): boolean;
  /**
   * People want to be asked before AI changes the project ("AI 改项目前先问我"): every tool that
   * changes it previews the change, gives it here, and writes it only once this answers "once" or
   * "task", exactly as previewed and against the project as it was then, see `makeTool`. Read at
   * each call: a host gives it only while people want to be asked, and leaves it out otherwise, as
   * the MCP of a folder always does, whose clients ask in their own way. It answers "stopped" where
   * the task stopped while it waited, and never writes anything itself.
   */
  readonly approve?: ((request: ApproveRequest) => Promise<Approval>) | undefined;
  /**
   * The conversation or AI tool an origin of AI changes the project as, where the host knows it as
   * one of those besides the caller, such as another conversation of the same chat: what others
   * changed then names it. Nothing for any other.
   */
  whoIs?(origin: Origin): AiName | undefined;
  /**
   * The objects people hold in the editor right now: a clip they drag, a field they type in. A
   * change of one of them waits until they let go, see `untilFree`; a change of anything else does
   * not. Nothing held is an empty list: asked for each change, so it costs nothing then.
   */
  held?(): readonly ObjectRef[];
  /** A change waits for people to let go of these objects, or, with nothing, does not any more. */
  waiting?(objects: readonly ObjectRef[] | undefined): void;
  /**
   * The other conversations of the project and AI tools on this computer this caller can see and
   * send words to (`aq_agents_list`, `aq_send`): a host without others leaves it out.
   */
  readonly agents?: AgentDirectory | undefined;
  /**
   * Values people try in the editor and did not save yet, as "试改" has them. Reading what they are
   * about says so, and a change that writes one of those properties is not made, see `triedResult`.
   */
  trying?(): readonly TriedValue[];
  /**
   * Gets the files of fonts that come with the editor into the project, for a change that starts to
   * use them (`executeWithFonts`): they become assets in the same step. A host that keeps no files
   * leaves it out, and then text and scenes still show the font, from the editor.
   */
  readonly bringFonts?: BringFonts | undefined;
  /**
   * Whether the task these calls are of stopped, as people stopping it: a change people allowed is
   * not written once it did, also where the stop came right after their answer.
   */
  stopped?(): boolean;
}

/**
 * A picture a tool gives, kept where the host keeps the pictures of conversations: by the SHA-256 of
 * its bytes, as `ImageRef` of the agent has it. The bytes never go through the tools.
 */
export interface ToolImage {
  /** `sha256:` and the hash of its bytes, in hex. */
  readonly image: string;
  /** Its media type, such as image/jpeg. */
  readonly type: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  /** For the model, in English: which picture it is. Where it does not go, this line goes alone. */
  readonly note: string;
  /** What it is of the call, for people: see `LookImageRole`. */
  readonly role?: LookImageRole;
  /** Which shot of the call it is of, from 0. */
  readonly shot?: number;
  /** For people only: it never goes to the model, as the frame without its boxes. */
  readonly forPeople?: true;
}

/**
 * What a picture of `aq_render_frames` is: a frame as the model gets it (with its boxes where it
 * asked for them), the same frame without them, the frame before and after a change and what
 * differs between them, or an overview of many frames in one picture.
 */
export type LookImageRole = "frame" | "clean" | "before" | "after" | "diff" | "sheet";

/** How large the pictures of `aq_render_frames` are: 512, 1024 or 1568 pixels on the longer side. */
export type LookSize = "small" | "medium" | "large";

/** A box drawn on a frame, with the name of what it is: in world units. */
export interface LookMark {
  readonly box: Rect;
  readonly label: string;
  /** Part of it is off the picture: it is drawn red. */
  readonly problem: boolean;
}

/** One moment to render. */
export interface LookShot {
  /** On the timeline. */
  readonly seconds: number;
  /** As an overview prints it under its cell: the seconds, such as "8.733". */
  readonly label: string;
  readonly marks: readonly LookMark[];
}

/** What `aq_render_frames` asks the host to render, which only an editor can. */
export interface LookRequest {
  readonly state: ProjectState;
  /** The project as it was, for a picture before and one of what differs. */
  readonly before?: ProjectState;
  readonly timeline: string;
  /** The picture format, by id; the first one without it. */
  readonly format: string | undefined;
  /** "frames": a picture of each shot. "sheet": many in one picture, laid out as `sheet` says. */
  readonly kind: "frames" | "sheet";
  readonly shots: readonly LookShot[];
  /** How wide a cell is in pixels, and how many go in a row and in one picture. */
  readonly sheet?: { readonly cell: number; readonly columns: number; readonly perPicture: number };
  /** As the settings say where it is not given. */
  readonly size: LookSize | undefined;
  /** Only this part of the picture, in world units, rendered at the size asked for. */
  readonly region?: Rect;
  /** Whether to measure the text on it, see `LookTexts`. */
  readonly texts: boolean;
  /**
   * What to watch out for, see `pictureIssues` of the core: how far text stays from the edges, in
   * world units, and whether that counts as it is or only what is almost at the edge.
   */
  readonly check?: { readonly safe?: Insets; readonly strict?: boolean };
  /** How things move from shot to shot: where elements are, and how much of the picture differs. */
  readonly motion?: true;
}

/** Where an element of the page of a scene is on a frame, in its CSS pixels. */
export interface LookBox extends Rect {
  readonly name: string;
  readonly opacity: number;
  /** Which of the boxes before it the element is in. */
  readonly within?: number;
  readonly empty?: boolean;
}

/**
 * The text that a clip shows on a frame: of the page of its scene, see `PageText`, or the lines of a
 * text of the timeline, in units of its box.
 */
export interface LookTexts {
  /** The clip, by id. */
  readonly layer: string;
  readonly texts: readonly PageText[];
  /** It had more than it gave. */
  readonly more?: boolean;
  /** Where its elements are, see `LookRequest.motion`. */
  readonly boxes?: readonly LookBox[];
}

/** What the host saw at one moment. */
export interface LookedMoment {
  readonly texts: readonly LookTexts[];
  /** The picture is one color or a smooth gradient, with nothing on it. */
  readonly flat?: boolean;
  /** Something looked wrong, and nobody looked again whether that stays: nothing is sure of it. */
  readonly unsettled?: boolean;
  /** Of `motion`: the share of the pixels that differ from the shot before, 0 to 1. */
  readonly changed?: number;
}

/** Something code of a scene said while it ran for this call, with the moment it was at. */
export interface RanProblem {
  readonly problem: ProjectProblem;
  /** On the timeline; nothing where it was before the first of the moments, as while loading. */
  readonly seconds?: number;
}

/** Why a frame could not be rendered: the picture never has something missing in it. */
export type LookFailure =
  | { readonly reason: "missing-file"; readonly layer: string; readonly file: string }
  | { readonly reason: "cannot-decode"; readonly layer: string; readonly file: string }
  | {
      readonly reason: "scene";
      readonly layer: string;
      /** How the scene is doing, as `SceneStatus.state` has it. */
      readonly state: string;
      /** Why it stopped, as `SceneStatus.reason` has it. */
      readonly why?: string;
      readonly message?: string;
      /** For `off`: the editor holds back this scene only, see `ToolHost.scenesOff`. */
      readonly skipped?: true;
    }
  | { readonly reason: "transition"; readonly layer: string }
  /** The file of a font of a text could not be had: `font` is its name. */
  | { readonly reason: "font"; readonly layer: string; readonly font: string }
  | {
      readonly reason: "scene-frame";
      readonly layer: string;
      readonly wanted: number;
      readonly got?: number;
    }
  | { readonly reason: "library"; readonly layer: string; readonly libraries: readonly string[] }
  | { readonly reason: "encoder" | "failed"; readonly message: string }
  | { readonly reason: "graphics" }
  | { readonly reason: "compositor" }
  /** The task stopped while it waited or rendered. */
  | { readonly reason: "stopped" };

/** What the host rendered of one shot. */
export interface LookedShot {
  /** As the model gets it; none where it does not see pictures. */
  readonly picture?: Omit<ToolImage, "note" | "role" | "shot">;
  /** The same without its boxes, for people. */
  readonly clean?: Omit<ToolImage, "note" | "role" | "shot">;
  /** Of a comparison: the frame as it was, and where they differ. */
  readonly before?: Omit<ToolImage, "note" | "role" | "shot">;
  readonly diff?: Omit<ToolImage, "note" | "role" | "shot">;
  /** Of a comparison: the share of the pixels that differ, and where, in pixels of the picture. */
  readonly changed?: {
    readonly ratio: number;
    readonly box?: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };
  };
}

export type LookAnswer =
  | {
      readonly ok: true;
      /** Whether the model gets the pictures. */
      readonly sees: boolean;
      /** Of each picture, in pixels. */
      readonly width: number;
      readonly height: number;
      /** The pictures: one for each shot, or one for each sheet of them. */
      readonly shots: readonly LookedShot[];
      /** What was seen at each shot. */
      readonly moments: readonly LookedMoment[];
      /** What the code of the scenes said while they ran for this. */
      readonly problems: readonly RanProblem[];
      /** How many scenes ran for it. */
      readonly ran: number;
    }
  | {
      readonly ok: false;
      /** Which shot, from 0, and whether it was the picture before a change. */
      readonly shot: number;
      readonly before?: true;
      readonly failure: LookFailure;
      readonly problems?: readonly RanProblem[];
    };

/** A scene to run in the background, see `RunRequest`: by one of its clips, at a few moments. */
export interface SceneToRun {
  readonly scene: string;
  readonly timeline: string;
  readonly clip: string;
  /** On the timeline, in order. */
  readonly moments: readonly number[];
}

/** What `aq_check_run` asks the host to run, which only an editor can. */
export interface RunRequest {
  readonly state: ProjectState;
  readonly scenes: readonly SceneToRun[];
  /** Sounds made by code, by id: they run as the editor makes them for their clips. */
  readonly sounds: readonly string[];
  /** After this many seconds what did not run yet stays that way. */
  readonly within: number;
  readonly check: NonNullable<LookRequest["check"]>;
}

/** Why a scene or a sound was not run, or not to its end. */
export type NotRun =
  /** There was no time left, and what the editor was doing instead, where it was not running. */
  | {
      readonly reason: "time";
      readonly busy?: "playing" | "exporting" | "hidden";
      /** It stopped while others ran next to it, which can be what stopped it. */
      readonly crowded?: true;
    }
  | { readonly reason: "stopped" }
  | { readonly reason: "failed"; readonly failure: LookFailure }
  | { readonly reason: "sound-failed"; readonly message?: string };

/** What came of running one of them. */
export type RanObject = {
  readonly kind: "scene" | "sound";
  readonly id: string;
  readonly problems: readonly RanProblem[];
} & (
  | { readonly ran: true; readonly moments: readonly LookedMoment[] }
  | { readonly ran: false; readonly why: NotRun }
);

/**
 * A problem a tool found by looking, for the one list of problems of the host, for as long as it
 * holds: nobody works it out again when the project changes.
 */
export interface FoundProblem {
  readonly problem: ProjectProblem;
  readonly holds: (state: ProjectState) => boolean;
  /** Of a picture: the format, and the moments of the timeline it was seen at. */
  readonly at?: { readonly format: string; readonly moments: readonly number[] };
}

/** A moment of a timeline that somebody looked at, for what was found there before. */
export interface SeenMoment {
  readonly timeline: string;
  readonly format: string;
  readonly seconds: number;
  readonly clips: readonly string[];
  /** The codes of what this look could not tell. */
  readonly except?: readonly string[];
}

/** One result of a tool, as text for the model and data for the host. */
export interface ToolResult {
  readonly text: string;
  readonly isError: boolean;
  /** Pictures that go to the model before the text, kept by the host. */
  readonly images?: readonly ToolImage[];
  /** What the call changed or found, for whoever shows it, such as the summary of a turn. */
  readonly data?: Readonly<Record<string, unknown>>;
  /** The turn waits for the user now: no more tools after this one. */
  readonly terminate?: true;
}

export interface Tool {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: JsonSchema;
  readonly annotations: ToolAnnotations;
  /**
   * Whether a call of the model fits the parameters, as the error the call would give, or undefined:
   * hosts check before they run it, the way they check every call. One that does not fit counts as a
   * failed change for what comes after it in the same answer, as when `run` finds it.
   */
  validate(args: unknown): ToolResult | undefined;
  /**
   * The arguments as the parameters have them, where the model put them another way that means the
   * same: for hosts that check them against `inputSchema` themselves. `validate` and `run` do it.
   */
  readonly prepare?: (args: unknown) => unknown;
  run(args: unknown): Promise<ToolResult>;
}

/** What `aq_audio_analyze` asks the host to mix and measure. */
export interface ListenRequest {
  readonly state: ProjectState;
  readonly timeline: string;
  /** Seconds on the timeline. */
  readonly from: number;
  readonly to: number;
  /** Only this clip, by id, as if nothing else sounded. */
  readonly only?: string;
  /** Whether to measure the envelope. */
  readonly envelope: boolean;
  /** How many parts the small picture of the level has. */
  readonly buckets: number;
}

/**
 * What the host measured of a mix, as `SoundMeter` of the audio has it: levels in dB, `null` for
 * silence (minus infinity), times in seconds from `ListenRequest.from`.
 */
export interface Heard {
  readonly seconds: number;
  readonly integrated?: number;
  readonly shortTermMax?: number;
  readonly momentaryMax?: number;
  readonly truePeak: number | null;
  readonly samplePeak: number | null;
  readonly clipping: { readonly places: number; readonly samples: number };
  readonly clips: readonly {
    readonly from: number;
    readonly to: number;
    readonly samples: number;
  }[];
  readonly silences: readonly { readonly from: number; readonly to: number }[];
  readonly silent: boolean;
  readonly envelope?: {
    readonly peak: number;
    readonly peakAt: number;
    readonly onset: number;
    readonly attack: number;
    readonly decay: number;
    readonly cut: boolean;
  };
  /** The largest sample of each part, 0–1, for a small picture. */
  readonly wave: readonly number[];
}

/** Why a part of a timeline could not be mixed: nothing is measured of a mix with a sound missing. */
export type ListenFailure =
  | {
      readonly reason: "missing-file" | "cannot-decode";
      readonly layer: string;
      readonly file: string;
    }
  /** Code did not make the sound of a clip, see the sounds of the editor. */
  | { readonly reason: "not-made"; readonly layer: string; readonly why: string }
  | { readonly reason: "failed"; readonly message: string }
  | { readonly reason: "stopped" };

export type ListenAnswer =
  | { readonly ok: true; readonly heard: Heard }
  | { readonly ok: false; readonly failure: ListenFailure };

/** What `aq_export` asks the host to export or look over, with every choice made. */
export interface ExportOrder {
  readonly state: ProjectState;
  readonly timeline: string;
  /** The picture format it is of, by id. */
  readonly format: string;
  readonly width: number;
  readonly height: number;
  readonly fit: OutputFit;
  /** Frames per second as the project writes them: "30", "30000/1001". */
  readonly fps: string;
  readonly quality: "small" | "standard" | "high";
  /** Whether the sound goes to the loudness of online video. */
  readonly loudness: boolean;
  /** Seconds on the timeline. */
  readonly from: number;
  readonly to: number;
  /** All of the timeline, as no range was given. */
  readonly whole: boolean;
  /** Of the file, without its ending; the host makes one without it. */
  readonly name?: string;
}

/** How an export or a check that AI started is doing. */
export interface ExportReport {
  readonly id: string;
  readonly kind: "export" | "check";
  readonly status: "waiting" | "running" | "paused" | "done" | "failed" | "cancelled";
  readonly timeline: string;
  /** Of the file, for an export. */
  readonly name?: string;
  /** 0 to 1. */
  readonly done: number;
  /** Seconds, once there is enough to go by. */
  readonly remaining?: number;
  /** What it does or waits for now, where that is no plain frame after frame. */
  readonly doing?: "measuring" | "sound" | "media" | "writing" | "hidden";
  /** Why it failed, as people are told. */
  readonly failure?: string;
  readonly file?: {
    /** The folder and the name, as people read it. */
    readonly path: string;
    /** What the path is in, in English. */
    readonly place: string;
    readonly width: number;
    readonly height: number;
    readonly fps: number;
    readonly seconds: number;
    readonly bytes: number;
    readonly codec: string;
    readonly soundCodec?: string;
    readonly loudness?: number;
    readonly truePeak?: number;
    readonly issues: readonly OutputIssue[];
  };
  readonly check?: {
    readonly from: number;
    readonly to: number;
    readonly loudness?: number;
    readonly truePeak?: number;
    /** What an export makes of the loudness, where it changes it. */
    readonly exported?: number;
    readonly issues: readonly OutputIssue[];
  };
}

/** The exports of one conversation or AI tool: it sees and stops only its own. */
export interface ExportHost {
  /** Where files go, in English: "the exports folder of the project". */
  readonly place: string;
  /** What the file is going to be called, without its ending: the name it was given, or one of its own. */
  nameOf(order: ExportOrder): Promise<string>;
  /** Puts an export in line, or says why it cannot be: a code of `aq_export`. */
  start(order: ExportOrder): Promise<{ readonly id: string } | { readonly refused: string }>;
  /** Looks it over as it would be exported, without making a file. */
  check(order: ExportOrder): { readonly id: string };
  /** The one with this id, or the last one without it. */
  read(id: string | undefined): ExportReport | undefined;
  /**
   * How it is once it is over, or after this long; "stopped" as soon as the task of the call that
   * waits is stopped, which the host knows: the export itself goes on then.
   */
  wait(id: string, ms: number): Promise<ExportReport | "stopped" | undefined>;
  cancel(id: string): Promise<void>;
}
