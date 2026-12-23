import {
  Conversation,
  askModel,
  browserSystemPrompt,
  entriesToKeep,
  readEntries,
  readEntry,
  summaryInForce,
  toolSpecsOf,
  type ChatEntry,
  type Endpoint,
  type FakeEndpoint,
  type ModelRef,
  type PackNote,
  type ReasoningLevel,
  type RoomMade,
  type AttachedImage,
  type ServiceConfig,
  type SmallAsk,
  type TaskOutcome,
  type TaskTarget,
  type UserEntry,
  type Inbox,
  type Mail,
  type MessageFrom,
  newSeal,
} from "@animaquill/agent";
import {
  aiTask,
  type ClipDescription,
  type ClipState,
  type CommandFailure,
  type ProblemSet,
  type ProjectState,
  type ProjectStore,
  type ManyUndoResult,
  type ObjectRef,
  type StaticInputs,
  type UndoResult,
} from "@animaquill/core";
import {
  Approvals,
  CallerState,
  DEFAULT_PACK,
  REASONING,
  TOOLSET_VERSION,
  builtinPacks,
  choosePack,
  createToolset,
  tellSince,
  untoldOf,
  usePack,
  type ListenAnswer,
  type ListenRequest,
  type LookAnswer,
  type LookRequest,
  type ModelPack,
  type PackUse,
  type Approval,
  type ApproveRequest,
  type SelectionFacts,
  type ToolHost,
  type UntoldChange,
  type UntoldSource,
  type AgentCard,
  type AgentDirectory,
  type SendOutcome,
  type RanObject,
  type RunRequest,
} from "@animaquill/tools";
import {
  memoryChats,
  type AgentPost,
  type AgentRoom,
  type ChatImageStore,
  type ChatStore,
  type SavedChat,
  type SavedChatSummary,
  type UnsentWords,
  type WindowMemory,
} from "@animaquill/host";
import { exportsOfTask, type PageExports } from "../export/ai-exports.ts";
import { Emitter } from "../workbench/emitter.ts";
import {
  planKey,
  type ManyTakeBack,
  type UndoState,
  type UndoWhyNot,
} from "../workbench/undo-keeper.ts";
import {
  askingIn,
  changesIn,
  cleanTitle,
  firstWords,
  searchChats,
  type Found,
} from "./conversations.ts";
import { ChatAttachments, type FrameShot } from "./attachments.ts";
import { Drafts } from "./drafts.ts";
import { PlanDrafts } from "./plan.ts";
import { plainOf } from "./refs.ts";
import { DEFAULT_IMAGE_BYTES, DEFAULT_SHOT_SIZE, type ShotSize } from "./shots.ts";
import type { ModelPacks } from "./packs.ts";
import { type AiSettingsStore, lacksKey } from "./settings.ts";
import { placesOf, summaryOf, type TurnSummary } from "./summary.ts";
import { groupsOf } from "./turns.ts";
import {
  MAX_ROUNDS,
  MAX_TURN_CHARS,
  MAX_UNATTENDED,
  MAX_WAITING,
  REPEAT_MS,
  WATCH_MS,
  cleanName,
  distinctNames,
  lastAnswerOf,
  roundsOf,
} from "./relay.ts";
import { ANSWER_MS, FRESH_LEFT_MS, cardOf, mailOf, outcomeOf, postedOf } from "./tabs.ts";

/** Why a message cannot go out yet, before any service is asked. */
export type ChatHold =
  | "noProject"
  | "noService"
  | "noModel"
  /** The service has no key, or the only one there is has neither a key nor a model on. */
  | "noKey"
  | "badUrl"
  /** The service of the model of the conversation was taken away. */
  | "modelGone"
  /** The model of the conversation was turned off in the settings. */
  | "modelOff"
  /** The message has pictures, and the model of the conversation takes none. */
  | "noPictures";

const NO_ENTRIES: readonly ChatEntry[] = [];
/** What a message keeps of the editor where nothing shows: no timeline, nothing selected. */
const NOTHING_SHOWN: SelectionFacts = { timeline: undefined, playhead: undefined, clips: [] };

/**
 * What a message keeps of the editor where people took "带上" off for it: nothing, and that they
 * did not share it, which is what AI is told (`aq_selection_read`).
 */
export const WITHHELD: SelectionFacts = { ...NOTHING_SHOWN, hidden: true };

/** Where a conversation was copied from, see `ChatSession.fork`. */
export interface ForkedFrom {
  readonly title: string;
  /** Up to which turn, from 1: the turn whose words went to the new one's input box. */
  readonly turn: number;
}

/**
 * The model a conversation uses, as the chat shows it: its own, or the default where it chose
 * none. `off` and `gone` say that it cannot be used as it is: turned off, or its service gone.
 */
export interface ModelNow {
  readonly ref: ModelRef;
  readonly service: ServiceConfig | undefined;
  readonly state: "ok" | "off" | "gone";
  /** The conversation chose it, rather than taking the default. */
  readonly own: boolean;
}

/**
 * The chat of a window, as its parts read it. Several conversations of the open project can run at
 * once: the fields that are of one conversation are of the one the chat shows (`id`), and `runs`
 * says how each of those the window has stands.
 */
export interface ChatSnapshot {
  /** The conversation shown, which is new until somebody writes in it. */
  readonly conversation: Conversation | undefined;
  readonly id: string | undefined;
  /** Earlier conversations of the open project, newest first. */
  readonly saved: readonly SavedChatSummary[];
  /** Why the last message of the conversation shown did not go out. */
  readonly hold: ChatHold | undefined;
  /** Changes to the project went back or came again, which the buttons of tasks show. */
  readonly undoTick: number;
  /** What the conversation shown is called, and who named it; empty until it has words. */
  readonly title: string;
  readonly titleBy: "auto" | "user" | undefined;
  /** The model the conversation shown chose; none takes the default. */
  readonly model: ModelRef | undefined;
  /** How hard its model reasons, as chosen for this conversation; none as set up. */
  readonly reasoning: ReasoningLevel | undefined;
  readonly forkedFrom: ForkedFrom | undefined;
  /**
   * Models whose pack people chose again from where this conversation picks its model: its next
   * answer with one of them takes the pack chosen now (and says so), see `choosePack`. Kept with the
   * conversation, so that it holds after a reload.
   */
  readonly repick: readonly string[];
  /** Messages that go once the task that runs is done, oldest first. */
  readonly queued: readonly Queued[];
  /**
   * The switch "先出方案" of the conversation shown: its next message asks for a plan first, see
   * `UserEntry.plan`. Each conversation has its own; a new one starts without.
   */
  readonly planFirst: boolean;
  /**
   * What people changed since AI was last told, in the conversation shown: it goes with the next
   * message, see `tellSince`. Empty where AI knows of no project yet.
   */
  readonly since: readonly UntoldChange[];
  /** Its next message says only what they changed, without the values. */
  readonly sinceBare: boolean;
  /**
   * Changes AI wants to make in the conversation shown that wait for people to allow them ("AI
   * 改项目前先问我"), oldest first: the first of a task is the card under it. Never kept: after a
   * reload the task stopped.
   */
  readonly approvals: readonly PendingApproval[];
  /** Those of every conversation of the window, oldest first. */
  readonly allApprovals: readonly PendingApproval[];
  /**
   * Messages of other conversations and AI tools that wait for people to let the conversation
   * shown read them ("先问我"), oldest first.
   */
  readonly mail: readonly Mail[];
  /**
   * The conversation shown answered others so many turns in a row that it stopped: who it went on
   * with, until people say something to it or let it go on ("接着说").
   */
  readonly paused: MessageFrom | undefined;
  /** The conversations the window has, as the list of conversations and the status bar show them. */
  readonly runs: readonly RunSummary[];
  /**
   * Messages between the conversations of the window wait, as they went on so long while nobody
   * said anything (`MAX_UNATTENDED`): until people say something, or let them go on (`goOnAll`).
   */
  readonly held: boolean;
  /**
   * The conversation shown is open in another tab of this browser, which had it first: here it is
   * only to read, until people take it here (`takeHere`). One tab at a time has a conversation.
   */
  readonly elsewhere: boolean;
}

/** How a conversation the window has stands, see `ChatSnapshot.runs`. */
export interface RunSummary {
  readonly id: string;
  /** As people named it, or its first words; empty for one without words. */
  readonly title: string;
  /**
   * A task runs; it waits for people (a change to allow, a question of AI, a plan); or neither.
   * A task that waits for a change to be allowed waits.
   */
  readonly state: "running" | "waiting" | "idle";
  /** It ended a task, or asked, while it was not shown: people have not seen that yet. */
  readonly unseen: boolean;
  /** When the task that runs started. */
  readonly startedAt?: number;
}

/** A change that waits for people to allow it, see `ChatSnapshot.approvals`. */
export interface PendingApproval {
  readonly id: string;
  /** The task that wants to make it. */
  readonly task: string;
  /** The conversation of that task. */
  readonly chat: string;
  readonly request: ApproveRequest;
}

/** What people answer to a change that waits for them. */
export type ApprovalAnswer = Exclude<Approval, "stopped">;

/** A message that waits for the task that runs, with its pictures. */
export interface Queued {
  readonly text: string;
  readonly images?: readonly AttachedImage[];
  /** What the editor showed as people sent it, which goes with it: not what it shows once it goes. */
  readonly selection?: SelectionFacts;
  /** It asks for a plan first, as the switch was when people sent it. */
  readonly plan?: true;
  /** What people asked beside an object, by the ticket of it, see `ChatSession.ask`. */
  readonly ask?: string;
}

/**
 * Where a message people sent beside an object (`ChatSession.ask`) stands: about to go, waiting for
 * what runs (`place` counts what goes before it, and itself; `held` where nothing runs, as the task
 * before it stopped, and it waits for people), or gone out as a task. `lost` where it did not go
 * and never will: people took it out of the queue, or it went back to the box of the chat.
 */
export type AskState =
  | { readonly kind: "starting" }
  | { readonly kind: "queued"; readonly place: number; readonly held: boolean }
  | { readonly kind: "task"; readonly task: string }
  | { readonly kind: "lost" };

/** What `ChatSession.packOptions` gives for a model. */
export interface PackOptions {
  /** People chose the pack it has, rather than leaving it to the one recommended. */
  readonly chosen: boolean;
  /** What the model gets when people choose none. */
  readonly recommended: ModelPack;
  /** What a new conversation with the model gets now. */
  readonly current: ModelPack;
  readonly packs: readonly {
    readonly pack: ModelPack;
    readonly recommended: boolean;
    readonly current: boolean;
  }[];
}

export interface ChatSessionOptions {
  readonly chats: ChatStore | undefined;
  readonly ai: AiSettingsStore;
  /** The model packs installed here; without them, those that come with AnimaQuill. */
  readonly packs?: ModelPacks;
  /** The project of this window, and what this browser keeps it by. */
  readonly project: () => { readonly store: ProjectStore; readonly key: string } | undefined;
  readonly subscribeProject: (listener: () => void) => () => void;
  readonly selection: () => SelectionFacts | undefined;
  /** All problems the editor knows of, which AI checks its work with. */
  readonly problems: () => ProblemSet;
  /** What a scene says about the properties of a clip, once the editor ran it. */
  readonly describe?: (clip: ClipState) => ClipDescription | undefined;
  /** Values people try and did not save, which AI leaves to them, see `ToolHost`. */
  readonly trying?: ToolHost["trying"];
  /** What the problems of the project alone need, to tell what a batch of AI changes. */
  readonly problemInputs?: () => StaticInputs;
  /** Whether the code of a scene or a sound, as it is now, ran in the editor, see `ToolHost`. */
  readonly ranNow?: ToolHost["ranNow"];
  /** Which scenes the editor does not run, see `ToolHost`. */
  readonly scenesOff?: ToolHost["scenesOff"];
  readonly checkedNow?: ToolHost["checkedNow"];
  readonly found?: ToolHost["found"];
  readonly playback?: ToolHost["playback"];
  /** Reads a file in the folder of the project, where it has one on this computer, see `ToolHost`. */
  readonly readFile?: ToolHost["readFile"] | undefined;
  /** Gets fonts of the editor into the project, for a change that starts to use them. */
  readonly bringFonts?: ToolHost["bringFonts"];
  readonly textSizes?: ToolHost["textSizes"];
  /** What taking back or doing again came to, for people. */
  readonly undone: (result: UndoResult) => void;
  /**
   * Takes back all of a task or does it again, one window at a time, and says what came of it, see
   * `UndoKeeper`. Without it the store does it right away, and `undone` says what came of it.
   */
  readonly takeBack?: (task: string, direction: "undo" | "redo") => Promise<unknown>;
  /**
   * Takes back several tasks at once, or does them again, one window at a time, see
   * `UndoKeeper.takeBackMany`. Without it the store does it right away.
   */
  readonly takeBackMany?: (
    tasks: readonly string[],
    direction: "undo" | "redo",
    expected?: string,
  ) => Promise<ManyTakeBack | undefined>;
  /** Whether a task can be taken back here, and why not, see `UndoKeeper.stateOf`. */
  readonly undoStateOf?: (task: string) => UndoState;
  /** For tests: a service that answers from a script, instead of the one people chose. */
  readonly fake?: () => FakeEndpoint | undefined;
  /**
   * Who changes the project as an origin of AI that is no conversation of the chat, such as an AI
   * tool on this computer: what the tools tell AI of what others changed names it.
   */
  readonly whoIs?: ToolHost["whoIs"];
  /**
   * AI tools on this computer that work on the project, as others the conversations see and send
   * words to: each as a card, and how a message gets to one, which reads it with its next call.
   */
  readonly tools?: {
    cards(): readonly AgentCard[];
    deliver(id: string, mail: Mail): SendOutcome;
  };
  /** What people hold in the editor right now, which a change of AI waits for. */
  readonly held?: () => readonly ObjectRef[];
  /** What a conversation does now, in the words of the chat, while a task of it runs. */
  readonly doing?: (conversation: Conversation) => string | undefined;
  /** A conversation of the window went on, for whoever shows where AI is in the project. */
  readonly wentOn?: (chat: string, conversation: Conversation) => void;
  /**
   * Where the conversations of the project in the other windows of this browser are seen and get
   * their messages. Without it the window sees only its own, and those kept.
   */
  readonly post?: AgentPost;
  /** The memory of this window, where drafts and the conversation open are kept. */
  readonly memory?: WindowMemory;
  /** Where drafts outlive the window, see `Drafts`. */
  readonly unsent?: UnsentWords | undefined;
  /** Where the pictures of conversations are kept; without it, for as long as the page. */
  readonly images?: ChatImageStore | undefined;
  /** Renders the frame at the playhead, as the export does, to go with a message. */
  readonly shoot?: (signal: AbortSignal) => Promise<FrameShot | undefined>;
  /** How large a frame goes at most, as set (see `ShotSize`). */
  readonly shotSize?: () => ShotSize;
  /**
   * Renders frames for AI, as `aq_render_frames` asks (see `FrameLooks`): with whether its model
   * sees the pictures, and what stops the task.
   */
  readonly look?: (request: LookRequest, sees: boolean, signal: AbortSignal) => Promise<LookAnswer>;
  /** Runs scenes and sounds for a check, see `ToolHost.run`. */
  readonly run?: (request: RunRequest, signal: AbortSignal) => Promise<readonly RanObject[]>;
  /** Mixes and measures the sound for AI, as `aq_audio_analyze` asks (see `SoundListens`). */
  readonly listen?: (request: ListenRequest, signal: AbortSignal) => Promise<ListenAnswer>;
  /** The exports of one conversation (`aq_export`), which sees only its own. */
  readonly exports?: () => PageExports;
  /** For tests: what a small request to a model answers, such as for a title. See `askModel`. */
  readonly ask?: (
    endpoint: Endpoint,
    key: string | undefined,
    options: SmallAsk,
  ) => Promise<{ readonly ok: boolean; readonly text?: string }>;
}

/**
 * How long changes wait before the conversation is written while a task runs, so that a stream is a
 * few writes. Once the task ends it is written right away.
 */
const SAVE_DELAY_MS = 500;
/** How often a window says again what its conversations do, for the other windows to see. */
const CARDS_MS = 2_000;
/** How long what changed waits to go to the other windows, with what changes meanwhile. */
const PUBLISH_DELAY_MS = 300;
/** The ids of messages of the other windows a window keeps, to read each once. */
const TOOK_KEPT = 1000;
/** How long a tab that deletes a conversation waits for the tab that has it to let go, at most. */
const GONE_TRIES = 50;
const GONE_WAIT_MS = 100;
const TITLE_LENGTH = 40;
/** How many tasks keep the project as they started it, for AI to compare with. */
const KEPT_STARTS = 10;
/** How long to wait for the title the model writes. */
const TITLE_TIMEOUT_MS = 20_000;
/** Where the window keeps which conversation of a project it had open. */
const openKey = (project: string) => `chat.open\n${project}`;

/** Where the window keeps what people changed that a conversation was not told yet, see `#keepSince`. */
const sinceKey = (project: string, chat: string) => `chat.since\n${project}\n${chat}`;
/** Where it keeps which conversations it has that of, the latest last. */
const sincesKey = (project: string) => `chat.since\n${project}`;
/** How many conversations of a project it keeps that of. */
const KEPT_SINCES = 20;
/** How long the project rests before the chat looks what people changed. */
const SINCE_DELAY_MS = 200;
/** What people did themselves, of what others changed. */
const YOURS: ReadonlySet<string> = new Set(["user", "undo", "redo"]);

/** What a conversation was not told yet, as the window keeps it. */
interface KeptSince {
  /** The revision the changes go up to, and the one of the last call of the conversation. */
  readonly at: string;
  readonly lastCall: string;
  readonly reopened?: boolean;
  readonly changes: readonly UntoldChange[];
}

/** Which conversations the window keeps what they were not told of, as far as it can be read. */
function sincesFrom(kept: string | undefined): readonly string[] {
  try {
    const ids: unknown = JSON.parse(kept || "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/** What `#keepSince` kept, as far as it can be read. */
function sinceFrom(kept: string | undefined): KeptSince | undefined {
  if (!kept) return undefined;
  try {
    const { at, lastCall, reopened, changes } = JSON.parse(kept) as Record<string, unknown>;
    if (typeof at !== "string" || typeof lastCall !== "string" || !Array.isArray(changes)) {
      return undefined;
    }
    const fits = changes.every(
      (each: Partial<UntoldChange> | null) =>
        typeof each?.who === "string" &&
        typeof each.kind === "string" &&
        typeof each.id === "string" &&
        Array.isArray(each.fields) &&
        Array.isArray(each.values),
    );
    return fits
      ? { at, lastCall, reopened: reopened === true, changes: changes as UntoldChange[] }
      : undefined;
  } catch {
    return undefined;
  }
}

/** What the model is asked for the title of a conversation: words to the AI, in English. */
export const titlePrompt = (text: string): string =>
  "Write a title of at most 8 words for a conversation that begins with the message below, in the " +
  "language of the message. Reply with the title only, without quotes.\n\nMessage:\n" +
  text.slice(0, 1000);

const newChatId = () =>
  `chat-${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(1))[0]?.toString(36)}`;

/** What people queued in a tab that handed a conversation to this one, see `SavedChat.queued`. */
function queuedOf(kept: unknown): Queued[] {
  if (!Array.isArray(kept)) return [];
  return kept.flatMap((each): Queued[] => {
    if (typeof each !== "object" || each === null) return [];
    const { text, images, selection, plan } = each as Record<string, unknown>;
    if (typeof text !== "string" || text.trim() === "") return [];
    return [
      {
        text,
        ...(Array.isArray(images) && { images: images as AttachedImage[] }),
        ...(typeof selection === "object" &&
          selection !== null && { selection: selection as SelectionFacts }),
        ...(plan === true && { plan: true as const }),
      },
    ];
  });
}

/** How many conversations that have nothing going on a window keeps besides the one shown. */
export const KEPT_IDLE = 8;

/** What a conversation of the window keeps besides what was said, as the snapshot shows it. */
interface RunFields {
  readonly title: string;
  readonly titleBy: "auto" | "user" | undefined;
  readonly model: ModelRef | undefined;
  readonly reasoning: ReasoningLevel | undefined;
  readonly forkedFrom: ForkedFrom | undefined;
  readonly repick: readonly string[];
  readonly queued: readonly Queued[];
  readonly planFirst: boolean;
  readonly since: readonly UntoldChange[];
  readonly sinceBare: boolean;
  readonly hold: ChatHold | undefined;
  readonly mail: readonly Mail[];
  readonly paused: MessageFrom | undefined;
}

/**
 * One conversation the window has, which runs on its own whether it is shown or not: what was
 * said, what its tools read, what it waits to write, what is queued in it.
 */
interface Run {
  readonly id: string;
  /** The project it is of, as this browser keeps it: what it is written under, whatever opens later. */
  readonly project: string | undefined;
  readonly conversation: Conversation;
  /** What the tools keep of it, see `CallerState`. */
  readonly caller: CallerState;
  fields: RunFields;
  /** A pack chosen again that the task starting takes, until an answer comes with it. */
  taking: { readonly model: string; readonly answers: number } | undefined;
  /** The write that waits, and the timer it waits for; the write on its way. */
  pending: (() => Promise<void>) | undefined;
  saving: ReturnType<typeof setTimeout> | undefined;
  writing: Promise<void> | undefined;
  unseen: boolean;
  /** It was deleted: nothing of it is written any more. */
  gone: boolean;
  /** A task of it is about to start: where it goes is being worked out. */
  starting: number;
  /** The last write of it failed: what it has here is newer than what is kept. */
  unsaved: boolean;
  /** Messages of others that wait for it to read them, oldest first, see `Inbox`. */
  inbox: Mail[];
  /** How many turns in a row of others people let it go on past, with "接着说". */
  goOn: number;
  /** How many words of others the task that runs read: see `MAX_TURN_CHARS`. */
  turnChars: number;
  /** Messages the task that runs took, and has not read into its entries yet. */
  steered: number;
  /**
   * The window read it for a message to it or to tell of it, and people have not opened it since:
   * nothing an AI tool on this computer sends wakes it, see `#deliver`.
   */
  unopened: boolean;
  /** What people allowed in the task that runs, which a message of another takes back. */
  approvals: Approvals | undefined;
  /**
   * Another tab of the browser has it, which had it first: here nothing of it goes on, and nothing
   * of it is written, until that tab lets go of it (see `AgentRoom.want`).
   */
  elsewhere: boolean;
  /**
   * It goes to the tab that wants it, once its turn is over: no other turn starts here meanwhile,
   * and what people send waits to go along.
   */
  handing: boolean;
  /**
   * Messages taken from the other tabs that its task read, by their id: done with once what the
   * task wrote is written, so that a tab that goes before loses none of them.
   */
  toSettle: string[];
  /** Whoever takes its messages as they come: the task that runs. */
  readonly mailListeners: Set<() => void>;
  /** What the task that runs reads messages from. */
  mailbox: Inbox;
  /** When it was last shown, or last ran: the one longest ago goes first, see `KEPT_IDLE`. */
  used: number;
  readonly unwatch: () => void;
}

const NO_FIELDS: RunFields = {
  title: "",
  titleBy: undefined,
  model: undefined,
  reasoning: undefined,
  forkedFrom: undefined,
  repick: [],
  queued: [],
  planFirst: false,
  since: [],
  sinceBare: false,
  hold: undefined,
  mail: [],
  paused: undefined,
};

/**
 * The chat of a window: the conversations of the open project, the services they go to, and what
 * their tasks did to the project. Several can run at once, each on its own: showing another only
 * changes which one the chat shows. Conversations are kept by project, in this browser.
 */
export class ChatSession {
  readonly #options: ChatSessionOptions;
  readonly #chats: ChatStore;
  readonly #emitter = new Emitter();
  #snapshot: ChatSnapshot = {
    conversation: undefined,
    id: undefined,
    saved: [],
    undoTick: 0,
    ...NO_FIELDS,
    approvals: [],
    allApprovals: [],
    runs: [],
    held: false,
    elsewhere: false,
  };
  /** What people wrote and did not send yet, by conversation. */
  readonly drafts: Drafts;
  /** The pictures of those drafts. */
  readonly attachments: ChatAttachments;
  /** Plans as people changed them, see `PlanDrafts`. */
  readonly planDrafts: PlanDrafts;
  #project: { readonly store: ProjectStore; readonly key: string } | undefined;
  /** The conversations of the window, in the order they came, and the one shown. */
  readonly #runs = new Map<string, Run>();
  /** What people asked beside objects since the page opened, by ticket, see `ask`. */
  readonly #asks = new Map<
    string,
    { readonly chat: string; readonly starting?: true; readonly task?: string }
  >();
  #shown: Run | undefined;
  /** The project as each of the latest tasks started, for AI to compare with (`taskStart`). */
  readonly #started = new Map<string, ProjectState>();
  /** What people allowed in each run of a task, by what stops the run: only for as long as it. */
  readonly #allowed = new WeakMap<AbortSignal, Approvals>();
  /** How each change that waits for people is answered, by its id. */
  readonly #answers = new Map<string, (answer: Approval) => void>();
  /** The exports of each conversation, see `#exportsOf`. */
  readonly #exports = new Map<string, PageExports>();
  #approvals: readonly PendingApproval[] = [];
  /**
   * Turns that messages of others started, and messages tasks read on their way, in all
   * conversations of the window since people last said something in any: see `MAX_UNATTENDED`.
   */
  readonly #ownBudget = {
    count: 0,
    get: () => this.#ownBudget.count,
    add: (count: number) => {
      this.#ownBudget.count = Math.max(0, this.#ownBudget.count + count);
    },
    reset: () => {
      this.#ownBudget.count = 0;
    },
  };
  /**
   * The other windows of this browser that have the project open, as far as there is `post`: what
   * they have, and the messages for those this window has.
   */
  #room: AgentRoom | undefined;
  #roomTimer: ReturnType<typeof setInterval> | undefined;
  #serving = false;
  /** Messages taken from the other tabs that a conversation of this one has, unread: see `claim`. */
  readonly #claimed = new Set<string>();
  /** The messages of the other windows this window took lately, by id: each is read once. */
  readonly #taken = new Set<string>();
  #publishTimer: ReturnType<typeof setTimeout> | undefined;
  /** The words each one sent each conversation lately, and when: see `REPEAT_MS`. */
  readonly #recent = new Map<string, Map<string, number>>();
  /**
   * Who asked to be told once each conversation is next idle, and until when: by the conversation,
   * so that it holds also where the window reads the conversation again.
   */
  readonly #watchers = new Map<string, Map<string, number>>();
  #askedCount = 0;
  #clock = 0;
  /** The turns of what a conversation said, by their task, see `entriesOf`. */
  readonly #turns = new WeakMap<readonly ChatEntry[], ReadonlyMap<string, readonly ChatEntry[]>>();

  constructor(options: ChatSessionOptions) {
    this.#options = options;
    this.#chats = options.chats ?? memoryChats();
    this.drafts = new Drafts(options.memory, options.unsent);
    this.planDrafts = new PlanDrafts(options.memory);
    this.attachments = new ChatAttachments({
      memory: options.memory,
      images: options.images,
      ...(options.shoot && { shoot: options.shoot }),
      side: () => {
        const size = options.shotSize?.() ?? DEFAULT_SHOT_SIZE;
        return size === "original" ? undefined : size;
      },
      maxBytes: () => this.imageBytes(),
    });
    options.subscribeProject(() => this.#follow());
    // What the window has goes to the other windows as it changes, see `#serveSoon`.
    this.#emitter.subscribe(() => this.#serveSoon());
    this.#follow();
  }

  /**
   * Turns that messages of others started, and messages tasks read on their way, since people last
   * said something: in all conversations of the window, or of all windows of the project in this
   * browser where they share it (see `AgentRoom.budget`). See `MAX_UNATTENDED`.
   */
  get #budget(): { get(): number; add(count: number): void; reset(): void } {
    return this.#room?.budget ?? this.#ownBudget;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): ChatSnapshot => this.#snapshot;

  #set(changes: Partial<ChatSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...changes };
    this.#emitter.emit();
  }

  /** A conversation of the window, by its id; the one shown without one. */
  #runOf(chat?: string): Run | undefined {
    return chat === undefined ? this.#shown : this.#runs.get(chat);
  }

  #stopSince = () => {};
  #sinceTimer: ReturnType<typeof setTimeout> | undefined;
  /** The project as it opened: what changed since then, any conversation can be told with values. */
  #opened: { readonly at: string; readonly state: ProjectState } | undefined;
  /**
   * What the conversations that the window has not read (yet, or any more) were told last: what
   * changes until people open one goes on being counted for it, also over the next reload.
   */
  readonly #asleep = new Map<string, CallerState>();
  /** The conversations the window keeps in its memory what they were not told of, see `#keepSince`. */
  #keptSinces: readonly string[] = [];

  /** What `untoldOf` needs for a conversation, on the project it is of while that is open. */
  #sourceOf(run: Run): UntoldSource | undefined {
    return this.#project?.key === run.project ? this.#sourceFor(run.id, run.caller) : undefined;
  }

  #sourceFor(id: string, caller: CallerState): UntoldSource | undefined {
    const store = this.#project?.store;
    return (
      store && { store, caller, own: (origin) => caller.own.has(origin), whoIs: this.#whoIs(id) }
    );
  }

  /** Another conversation of the window by its name, or an AI tool on this computer. */
  #whoIs(id: string): NonNullable<ToolHost["whoIs"]> {
    return (origin) => {
      const chat = origin.startsWith("ai:") ? this.chatOfTask(origin.slice(3)) : undefined;
      if (chat) {
        return chat.id === id ? undefined : { id: chat.id, name: chat.title, kind: "chat" };
      }
      return this.#options.whoIs?.(origin);
    };
  }

  /** Looks what people changed once the project rests, for all conversations of the window. */
  #lookSoon(): void {
    clearTimeout(this.#sinceTimer);
    this.#sinceTimer = setTimeout(() => this.#noteSinces(), SINCE_DELAY_MS);
  }

  #noteSinces(): void {
    for (const run of this.#runs.values()) this.#noteSince(run);
    for (const [id, caller] of this.#asleep) this.#keepSince(id, caller);
  }

  /**
   * What others changed since a conversation was told last, kept with the window, so that after a
   * reload, when the revisions of the project are new, the next message still says it with its
   * values. Also where nothing changed: it says that what changes from then on is all there is.
   */
  #keepSince(id: string, caller: CallerState): readonly UntoldChange[] | undefined {
    const project = this.#project?.key;
    const source = this.#sourceFor(id, caller);
    if (!source || project === undefined || caller.lastCall === undefined) return undefined;
    const { changes, reopened } = untoldOf(source);
    const kept: KeptSince = {
      at: source.store.revisionId,
      lastCall: caller.lastCall,
      ...(reopened && { reopened }),
      changes,
    };
    this.#options.memory?.write(sinceKey(project, id), JSON.stringify(kept));
    if (!this.#keptSinces.includes(id)) {
      const oldest =
        this.#keptSinces.length < KEPT_SINCES
          ? undefined
          : this.#keptSinces.find((each) => !this.#runs.has(each));
      if (oldest !== undefined) this.#forgetSince(oldest);
      this.#setKeptSinces([...this.#keptSinces, id]);
    }
    return changes;
  }

  #setKeptSinces(ids: readonly string[]): void {
    this.#keptSinces = ids;
    const project = this.#project?.key;
    if (project !== undefined) {
      this.#options.memory?.write(sincesKey(project), JSON.stringify(ids));
    }
  }

  /** Nothing is counted for a conversation any more: it is gone, or there are too many. */
  #forgetSince(id: string): void {
    this.#asleep.delete(id);
    if (!this.#keptSinces.includes(id)) return;
    this.#setKeptSinces(this.#keptSinces.filter((each) => each !== id));
    const project = this.#project?.key;
    if (project !== undefined) this.#options.memory?.write(sinceKey(project, id), "");
  }

  /** The project opened: what the window kept of its conversations goes on from there. */
  #wakeSinces(project: string, store: ProjectStore): void {
    this.#opened = { at: store.revisionId, state: store.getState() };
    this.#keptSinces = sincesFrom(this.#options.memory?.read(sincesKey(project)));
    for (const id of this.#keptSinces) {
      const kept = sinceFrom(this.#options.memory?.read(sinceKey(project, id)));
      if (!kept) continue;
      const caller = new CallerState();
      caller.lastCall = kept.lastCall;
      // Closed and opened again in this page, it can still be the project it was.
      const same = store.revisionOf(kept.at) !== undefined;
      caller.carry(store, kept.changes, same ? { at: kept.at } : this.#opened, kept.reopened);
      this.#asleep.set(id, caller);
    }
  }

  /**
   * Where a conversation read again goes on being told what others changed: from where the window
   * left it. Without that, as in a new tab, from the project as it opened, and it hears that there
   * may be more; where another window went on with it since, from now on.
   */
  #goOnTelling(tools: CallerState, before: CallerState | undefined): void {
    const store = this.#project?.store;
    if (!store || tools.lastCall === undefined) return;
    if (before && tools.goOnFrom(before)) return;
    if (store.revisionOf(tools.lastCall) !== undefined) return;
    tools.carry(store, [], before ? undefined : this.#opened, true);
  }

  /** Shows over the input box what people changed themselves, of what a conversation was not told. */
  #noteSince(run: Run): void {
    const changes = run.project === this.#project?.key && this.#keepSince(run.id, run.caller);
    if (!changes) return;
    const yours = changes.filter(({ who }) => YOURS.has(who));
    if (JSON.stringify(yours) === JSON.stringify(run.fields.since)) return;
    this.#update(run, { since: yours });
  }

  /** What goes with a message sent now of what others changed: said once, see `tellSince`. */
  #tellSince(run: Run): string | undefined {
    const source = this.#sourceOf(run);
    const text = source && tellSince(source, run.fields.sinceBare);
    if (run.fields.sinceBare || run.fields.since.length > 0) {
      this.#update(run, { since: [], sinceBare: false });
    }
    this.#lookSoon();
    return text;
  }

  /** Whether the next message of the conversation shown says the values of what people changed. */
  setSinceBare(bare: boolean): void {
    const run = this.#shown;
    if (run && run.fields.sinceBare !== bare) this.#update(run, { sinceBare: bare });
  }

  /** The conversation of the window a task is of; the one shown where none of them has it. */
  #runOfTask(task: string): Run | undefined {
    for (const run of this.#runs.values()) {
      if (run.conversation.tasks.includes(task)) return run;
    }
    return this.#shown;
  }

  /** Changes what a conversation keeps; the snapshot follows where it is the one shown. */
  #update(run: Run, changes: Partial<RunFields>): void {
    run.fields = { ...run.fields, ...changes };
    if (run === this.#shown) this.#snapshot = { ...this.#snapshot, ...changes };
    this.#snapshot = { ...this.#snapshot, ...this.#overview() };
    this.#emitter.emit();
  }

  /** Whether a conversation has anything going on: a task, a change to allow, a queued message. */
  #busy(run: Run): boolean {
    return (
      run.conversation.running ||
      run.starting > 0 ||
      run.fields.queued.length > 0 ||
      run.inbox.length > 0 ||
      run.fields.mail.length > 0 ||
      this.#approvals.some((each) => each.chat === run.id)
    );
  }

  /**
   * What the snapshot says of all conversations of the window: how each stands, what waits for
   * people. The same objects where nothing changed, so that nothing renders again.
   */
  #overview(): Pick<ChatSnapshot, "runs" | "approvals" | "allApprovals" | "held" | "elsewhere"> {
    const runs: RunSummary[] = [];
    for (const run of this.#runs.values()) {
      const talk = run.conversation.getSnapshot();
      const waits =
        this.#approvals.some((each) => each.chat === run.id) ||
        run.fields.mail.length > 0 ||
        (run.inbox.length > 0 && this.#held()) ||
        (!talk.running && (askingIn(talk.entries) || run.fields.paused !== undefined));
      const state = waits ? "waiting" : talk.running ? "running" : "idle";
      const title =
        run.fields.titleBy !== undefined && run.fields.title
          ? run.fields.title
          : firstWords(talk.entries, TITLE_LENGTH);
      runs.push({
        id: run.id,
        title,
        state,
        unseen: run.unseen,
        ...(talk.running && { startedAt: talk.running.startedAt }),
      });
    }
    const before = this.#snapshot;
    const sameRuns =
      runs.length === before.runs.length &&
      runs.every((run, at) => {
        const was = before.runs[at];
        return (
          was !== undefined &&
          was.id === run.id &&
          was.title === run.title &&
          was.state === run.state &&
          was.unseen === run.unseen &&
          was.startedAt === run.startedAt
        );
      });
    const shown = this.#shown?.id;
    const approvals = this.#approvals.filter((each) => each.chat === shown);
    const sameApprovals =
      approvals.length === before.approvals.length &&
      approvals.every((each, at) => each === before.approvals[at]);
    return {
      runs: sameRuns ? before.runs : runs,
      approvals: sameApprovals ? before.approvals : approvals,
      allApprovals: this.#approvals,
      held: this.#held() && [...this.#runs.values()].some((run) => run.inbox.length > 0),
      elsewhere: this.#shown?.elsewhere === true,
    };
  }

  /** Says again how the conversations stand, where that changed. */
  #refresh(): void {
    const overview = this.#overview();
    const before = this.#snapshot;
    if (
      overview.runs === before.runs &&
      overview.approvals === before.approvals &&
      overview.allApprovals === before.allApprovals &&
      overview.held === before.held &&
      overview.elsewhere === before.elsewhere
    )
      return;
    this.#set(overview);
  }

  /** Another project came: its own conversations, and the tasks of the one before stop. */
  #follow(): void {
    const project = this.#options.project();
    if (project?.store === this.#project?.store && project?.key === this.#project?.key) return;
    // Deleting from a map while going through it is safe: each one comes once. What waits in
    // them waits for whoever opens them next, see `#retire`.
    const room = this.#room;
    for (const run of this.#runs.values()) this.#retire(run);
    if (room) {
      this.#room = undefined;
      clearInterval(this.#roomTimer);
      room.close();
    }
    this.#asleep.clear();
    this.#keptSinces = [];
    this.#opened = undefined;
    this.#shown = undefined;
    this.#project = project;
    if (project) this.#wakeSinces(project.key, project.store);
    this.#stopSince();
    if (project) this.#stopSince = project.store.subscribe(() => this.#lookSoon());
    if (project && this.#options.post) this.#enter(this.#options.post, project.key);
    // A new conversation this window had open, with words in its input box, is that one again.
    const kept = project && this.#options.memory?.read(openKey(project.key));
    const draft = project && kept ? this.drafts.read(project.key, kept) : "";
    this.#start(
      [],
      draft ? kept || undefined : undefined,
      undefined,
      project && kept && draft ? this.drafts.marksOf(project.key, kept) : {},
    );
    if (project) void this.#loadLatest(project.key, kept || undefined);
  }

  /**
   * A conversation the window lets go of: its task stops, and what it waits to write is written,
   * once the task is over, under the project it is of.
   */
  #retire(run: Run): void {
    this.#runs.delete(run.id);
    if (run.caller.lastCall !== undefined) this.#asleep.set(run.id, run.caller);
    this.#handBack(run);
    this.#serveSoon();
    run.conversation.stop();
    const done = () => {
      run.unwatch();
      void this.#flushRun(run);
    };
    if (!run.conversation.running) {
      done();
      return;
    }
    const stop = run.conversation.subscribe(() => {
      if (run.conversation.running) return;
      stop();
      done();
    });
  }

  /**
   * Reads the conversations of the project again, as after people cleared what is kept of them. An
   * empty conversation shows the newest of them.
   */
  reloadList(): Promise<void> {
    const project = this.#project;
    return project ? this.#loadLatest(project.key, this.#snapshot.id) : Promise.resolve();
  }

  /**
   * The conversations of a project, and the one this window had open; else the one a window that is
   * gone left words in, else the newest.
   */
  async #loadLatest(project: string, had: string | undefined): Promise<void> {
    try {
      const saved = await this.#chats.list(project);
      const left = had === undefined ? await this.#leftBehind(project) : undefined;
      if (this.#project?.key !== project) return;
      this.#set({ saved });
      const kept = had ?? left;
      if (
        left !== undefined &&
        !saved.some(({ id }) => id === left) &&
        this.#isUntouched(project)
      ) {
        this.#start([], left, undefined, this.drafts.marksOf(project, left));
        return;
      }
      const open = saved.find((each) => each.id === kept);
      const latest =
        open ?? (this.drafts.read(project, this.#snapshot.id ?? "") ? undefined : saved[0]);
      // Somebody may have started to write meanwhile.
      if (latest && this.#snapshot.conversation?.getSnapshot().entries.length === 0) {
        // With a draft it is open by its id already, before what was said in it was read.
        await this.open(latest.id, latest.id === this.#snapshot.id);
      }
    } catch (error) {
      console.warn("Conversations could not be read", error);
    }
  }

  /** The conversation shown is a new one that people did not write in. */
  #isUntouched(project: string): boolean {
    const { id, conversation } = this.#snapshot;
    return (
      conversation?.getSnapshot().entries.length === 0 && this.drafts.read(project, id ?? "") === ""
    );
  }

  /** The conversation with words that were not sent in a window that is gone, if any. */
  async #leftBehind(project: string): Promise<string | undefined> {
    const left = this.drafts.latest(project);
    if (left === undefined || left === this.#snapshot.id) return undefined;
    const isHeld = await this.#room?.held(left).catch(() => false);
    return isHeld ? undefined : left;
  }

  /**
   * A conversation, from what was kept of it if anything, which the chat shows from now on: what
   * AI read in it still counts, as far as the project is the one it read (a reopened project has
   * new revisions, see `CallerState`). The one shown before goes on where it has words.
   */
  #start(
    entries: readonly ChatEntry[],
    id: string | undefined,
    caller: unknown,
    kept: Partial<
      Pick<
        SavedChat,
        "title" | "titleBy" | "model" | "reasoning" | "forkedFrom" | "repick" | "planFirst"
      >
    > = {},
    show = true,
  ): Run {
    const tools = caller === undefined ? new CallerState() : CallerState.from(caller);
    if (id !== undefined) {
      this.#goOnTelling(tools, this.#runs.get(id)?.caller ?? this.#asleep.get(id));
    }
    const conversation = new Conversation({
      entries,
      // Each answer of the model is one: a change that fails holds back the rest of it.
      onAnswer: () => tools.beginAnswer(),
    });
    const chatId = id ?? newChatId();
    let known = conversation.getSnapshot().entries;
    let running = conversation.running;
    // Set once the run is made, which the listener only needs after.
    let made: Run | undefined;
    const unwatch = conversation.subscribe(() => {
      const run = made;
      if (!run) return;
      const now = conversation.getSnapshot().entries;
      const was = running;
      running = conversation.running;
      this.#options.wentOn?.(run.id, conversation);
      if (now !== known) {
        known = now;
        this.#took(run, now);
        this.#saveSoon(run);
        // Words of another read in the task: what people allowed for all of it is asked again.
        if (now.at(-1)?.role === "message") {
          run.approvals?.revoke();
          run.steered = Math.max(0, run.steered - 1);
        }
        const paused = this.#pausedOf(run);
        if (paused?.id !== run.fields.paused?.id) this.#update(run, { paused });
      }
      if (running) run.used = ++this.#clock;
      // A task that ended has its last answer on the screen: people may leave right after reading
      // it, before a write that waits would come. Where it is not shown, people did not see it.
      if (was && !running) {
        // What it read of the other tabs is done with once what it wrote is written.
        const read = run.toSettle.splice(0);
        void this.#flushRun(run).then(() => {
          if (read.length === 0) return;
          if (run.unsaved) run.toSettle.push(...read);
          else void this.#room?.done(read).catch(() => {});
        });
        if (run !== this.#shown && this.#runs.get(run.id) === run) run.unseen = true;
        this.#lookSoon();
      }
      if (this.#runs.get(run.id) === run) this.#refresh();
    });
    const old = this.#runs.get(chatId);
    // Read again: what waits for it waits for the new one.
    const carried = old ? { inbox: old.inbox, mail: old.fields.mail } : undefined;
    if (old) {
      old.inbox = [];
      old.fields = { ...old.fields, mail: [] };
      this.#retire(old);
    }
    const run: Run = {
      id: chatId,
      project: this.#project?.key,
      conversation,
      caller: tools,
      fields: {
        ...NO_FIELDS,
        title: kept.title ?? "",
        titleBy: kept.titleBy,
        model: kept.model,
        reasoning: readReasoning(kept.reasoning),
        forkedFrom: kept.forkedFrom,
        repick: kept.repick ?? [],
        planFirst: kept.planFirst === true,
      },
      taking: undefined,
      pending: undefined,
      saving: undefined,
      writing: undefined,
      unseen: false,
      gone: false,
      starting: 0,
      unsaved: false,
      inbox: [],
      goOn: 0,
      turnChars: 0,
      steered: 0,
      unopened: false,
      approvals: undefined,
      elsewhere: false,
      handing: false,
      toSettle: [],
      mailListeners: new Set(),
      mailbox: { take: () => [], subscribe: () => () => {}, putBack: () => {} },
      used: ++this.#clock,
      unwatch,
    };
    run.mailbox = this.#mailboxOf(run);
    if (carried) {
      run.inbox = carried.inbox;
      run.fields = { ...run.fields, mail: carried.mail };
    }
    made = run;
    this.#runs.set(chatId, run);
    this.#asleep.delete(chatId);
    run.fields = { ...run.fields, paused: this.#pausedOf(run) };
    if (show) this.#show(run);
    else this.#refresh();
    this.#noteSince(run);
    return run;
  }

  /**
   * Shows a conversation of the window. The one shown before stays where it has anything going on
   * or words to keep; the window keeps at most `KEPT_IDLE` with nothing going on besides.
   */
  #show(run: Run): void {
    const before = this.#shown;
    this.#shown = run;
    run.unseen = false;
    run.unopened = false;
    run.used = ++this.#clock;
    if (
      before &&
      before !== run &&
      this.#runs.get(before.id) === before &&
      !this.#busy(before) &&
      before.conversation.getSnapshot().entries.length === 0
    ) {
      this.#runs.delete(before.id);
      before.unwatch();
    }
    const idle = [...this.#runs.values()]
      .filter((each) => each !== run && !this.#busy(each) && !each.unseen)
      .toSorted((a, b) => a.used - b.used);
    for (const each of idle.slice(0, Math.max(0, idle.length - KEPT_IDLE))) this.#retire(each);
    this.#snapshot = {
      ...this.#snapshot,
      ...run.fields,
      conversation: run.conversation,
      id: run.id,
    };
    this.#snapshot = { ...this.#snapshot, ...this.#overview() };
    this.#emitter.emit();
    const project = this.#project?.key;
    if (project !== undefined) this.#options.memory?.write(openKey(project), run.id);
  }

  /** A pack chosen again came with an answer, which the next ones then keep: it is taken. */
  #took(run: Run, entries: readonly ChatEntry[]): void {
    const taking = run.taking;
    if (!taking || answersIn(entries) <= taking.answers) return;
    run.taking = undefined;
    const { repick } = run.fields;
    if (repick.includes(taking.model)) {
      this.#update(run, { repick: repick.filter((each) => each !== taking.model) });
    }
  }

  /**
   * What the editor shows now, to keep with a message sent now: nothing selected where it shows no
   * timeline, so that the message still says it has a record.
   */
  #shownFacts(): SelectionFacts {
    return this.#options.selection() ?? NOTHING_SHOWN;
  }

  /** What a message sent now would keep of the editor, see `#shownFacts`: for the chat to show it. */
  shownNow(): SelectionFacts {
    return this.#shownFacts();
  }

  /** The tools of one task, on the project that was open when it started, and only that one. */
  #toolsOf(task: string, run: Run, use: PackUse, signal: AbortSignal) {
    const project = this.#project;
    const { conversation, caller } = run;
    const { selection, problems, describe, trying, problemInputs, ranNow, look, listen } =
      this.#options;
    const { scenesOff, playback } = this.#options;
    const { checkedNow, found, run: runCode, bringFonts, textSizes } = this.#options;
    // A task tried again goes on from where it was: it started where it started the first time.
    if (project && !this.#started.has(task)) {
      this.#started.set(task, project.store.getState());
      for (const old of this.#started.keys()) {
        if (this.#started.size <= KEPT_STARTS) break;
        this.#started.delete(old);
      }
    }
    const settings = this.#options.ai;
    const ask = (request: ApproveRequest) => this.#ask(run, task, request, signal);
    let approvals = this.#allowed.get(signal);
    if (!approvals) {
      approvals = new Approvals();
      this.#allowed.set(signal, approvals);
    }
    run.approvals = approvals;
    const sees = () => this.#seesPictures(run) !== false;
    const options = this.#options;
    const tools = createToolset(
      {
        store: () =>
          project && this.#options.project()?.store === project.store ? project.store : undefined,
        origin: () => aiTask(task),
        stopped: () => signal.aborted,
        // As the settings say at each call: turned on or off, from the next change on.
        get approve() {
          return settings.getSnapshot().askBeforeEdit === true ? ask : undefined;
        },
        // As the message the task started with asked, not as the switch is now.
        planFirst: () =>
          conversation
            .getSnapshot()
            .entries.some((entry) => entry.role === "user" && entry.task === task && entry.plan),
        selection,
        // What the editor showed as each message of the conversation was sent, for "sent".
        sent: () =>
          conversation.getSnapshot().entries.flatMap((entry) =>
            // What others sent is no message of the user's.
            entry.role === "user" && !entry.from
              ? [{ text: entry.text, ...(entry.selection && { selection: entry.selection }) }]
              : [],
          ),
        problems,
        ...(describe && { describe }),
        ...(trying && { trying }),
        ...(problemInputs && { problemInputs }),
        ...(ranNow && { ranNow }),
        ...(scenesOff && { scenesOff }),
        ...(checkedNow && { checkedNow }),
        ...(found && { found }),
        ...(runCode && { run: (request: RunRequest) => runCode(request, signal) }),
        ...(playback && { playback }),
        // Read at each call: the folder is there only while a project of this computer is open.
        get readFile() {
          return options.readFile;
        },
        ...(bringFonts && { bringFonts }),
        ...(textSizes && { textSizes }),
        ...(look && {
          look: (request: LookRequest) => look(request, sees(), signal),
        }),
        taskStart: () => this.#started.get(task),
        ...(listen && { listen: (request: ListenRequest) => listen(request, signal) }),
        ...(this.#options.exports && {
          exports: exportsOfTask(this.#exportsOf(run, this.#options.exports), () => signal),
        }),
        agents: this.#agentsOf(run),
        whoIs: this.#whoIs(run.id),
        ...(this.#options.held && { held: this.#options.held }),
        // The line of its work says that it waits for people to let go.
        waiting: (objects) => conversation.setWaits(objects?.[0]),
      },
      caller,
      use.texts,
      { results: use.results, approvals },
    );
    return toolSpecsOf(tools);
  }

  /**
   * Shows a change AI wants to make to people, and waits for their answer: "stopped" once the task
   * stops meanwhile, whatever they click after, and right away for a task that stopped already.
   */
  #ask(run: Run, task: string, request: ApproveRequest, signal: AbortSignal): Promise<Approval> {
    if (signal.aborted) return Promise.resolve("stopped");
    this.#askedCount += 1;
    const id = `${task}#${this.#askedCount}`;
    return new Promise((resolve) => {
      const done = (answer: Approval) => {
        if (!this.#answers.has(id)) return;
        this.#answers.delete(id);
        signal.removeEventListener("abort", stop);
        this.#approvals = this.#approvals.filter((each) => each.id !== id);
        this.#refresh();
        resolve(signal.aborted ? "stopped" : answer);
      };
      const stop = () => done("stopped");
      signal.addEventListener("abort", stop, { once: true });
      this.#answers.set(id, done);
      this.#approvals = [...this.#approvals, { id, task, chat: run.id, request }];
      if (run !== this.#shown) run.unseen = true;
      this.#refresh();
    });
  }

  /** One for as long as a conversation runs in this page, so that a later turn can ask after it. */
  #exportsOf({ id }: Run, make: () => PageExports): PageExports {
    const known = this.#exports.get(id) ?? make();
    this.#exports.set(id, known);
    return known;
  }

  /** People's answer to a change that waits for them, of any conversation, by its id. */
  answerApproval(id: string, answer: ApprovalAnswer): void {
    this.#answers.get(id)?.(answer);
  }

  /**
   * "不允许，并告诉 AI 怎么改": what people wrote while a change of the conversation shown waits for
   * them does not allow the one they see (the first that waits) and goes to AI with it, which reads
   * it in the result of that call and goes on with the task. Only the words: a block of the editor
   * as what it says, pictures stay where they are. Whether there was a change to answer.
   */
  declineWith(text: string): boolean {
    const words = plainOf(text).trim();
    const [first] = this.#snapshot.approvals;
    if (!first || words === "") return false;
    this.answerApproval(first.id, { no: words });
    return true;
  }

  /** Writes a conversation soon: right away once its task is over, see `flush`. */
  #saveSoon(run: Run): void {
    // Another tab has it: that one writes it.
    if (run.elsewhere) return;
    const { project, id } = run;
    const entries = run.conversation.getSnapshot().entries;
    if (project === undefined || run.gone) return;
    if (entries.length === 0) {
      const { model, planFirst } = run.fields;
      this.drafts.mark(project, id, { ...(model && { model }), ...(planFirst && { planFirst }) });
      return;
    }
    const { title: named, titleBy, model, reasoning, forkedFrom, repick, planFirst } = run.fields;
    const title = titleBy !== undefined && named ? named : firstWords(entries, TITLE_LENGTH);
    const changes = changesIn(entries);
    // What the list of all conversations says it had: the model as people call it.
    const now = this.#modelOf(run);
    const modelName =
      now && (this.#options.ai.modelOf(now.ref.service, now.ref.model)?.name ?? now.ref.model);
    const caller = run.caller;
    const handing = run.handing;
    const queued = run.fields.queued;
    run.pending = async () => {
      const chat: SavedChat = {
        id,
        project,
        title,
        updatedAt: Date.now(),
        ...(titleBy !== undefined && named && { titleBy }),
        ...(changes > 0 && { changes }),
        ...(askingIn(entries) && { asking: true as const }),
        entries: entriesToKeep(entries),
        caller: caller.toJSON(),
        ...(model && { model }),
        ...(reasoning !== undefined && { reasoning }),
        ...(forkedFrom && { forkedFrom }),
        ...(modelName && { modelName }),
        ...(repick.length > 0 && { repick }),
        ...(planFirst && { planFirst: true as const }),
        // Going to another tab: what people queued goes along, for that tab to send.
        ...(handing && queued.length > 0 && { queued }),
      };
      try {
        await this.#chats.save(chat);
        run.unsaved = false;
        if (this.#project?.key !== project) return;
        const others = this.#snapshot.saved.filter((saved) => saved.id !== id);
        const {
          entries: _entries,
          caller: _caller,
          model: _model,
          reasoning: _reasoning,
          repick: _repick,
          planFirst: _planFirst,
          ...summary
        } = chat;
        this.#set({ saved: [summary, ...others] });
      } catch (error) {
        run.unsaved = true;
        console.warn("The conversation could not be kept", error);
      }
    };
    clearTimeout(run.saving);
    run.saving = setTimeout(() => void this.#flushRun(run), SAVE_DELAY_MS);
  }

  /** Writes what a conversation waits to write, after what is on its way. */
  async #flushRun(run: Run): Promise<void> {
    clearTimeout(run.saving);
    const pending = run.pending;
    run.pending = undefined;
    const before = run.writing;
    if (!pending) {
      await before;
      return;
    }
    const writing = (async () => {
      await before?.catch(() => {});
      await pending();
    })();
    run.writing = writing;
    try {
      await writing;
    } finally {
      if (run.writing === writing) run.writing = undefined;
    }
  }

  /** Writes what any conversation of the window waits to write. */
  async flush(): Promise<void> {
    this.#noteSinces();
    await Promise.all([...this.#runs.values()].map((run) => this.#flushRun(run)));
  }

  /** What this browser keeps the open project by, which drafts are kept under. */
  get projectKey(): string | undefined {
    return this.#project?.key;
  }

  /** Whether a task of the conversation shown runs. */
  get running(): boolean {
    return this.#shown?.conversation.running === true;
  }

  /** How many conversations of the window have a task that runs. */
  get runningCount(): number {
    let count = 0;
    for (const run of this.#runs.values()) if (run.conversation.running) count += 1;
    return count;
  }

  /** The conversation of the window with this id, where the window has it. */
  conversationOf(chat: string): Conversation | undefined {
    return this.#runs.get(chat)?.conversation;
  }

  /** A conversation from the start, shown. The one before goes on, and stays among the saved ones. */
  newConversation(): void {
    const before = this.#shown;
    if (before) void this.#flushRun(before);
    this.#start([], undefined, undefined);
  }

  /**
   * Shows a conversation of the project. One the window has with something going on is shown as it
   * is; another is read again from where it is kept, for what another window wrote. `again` reads
   * it again in any case, where nothing runs in it.
   */
  async open(id: string, again = false): Promise<void> {
    const project = this.#project?.key;
    if (project === undefined) return;
    const had = this.#runs.get(id);
    if (had && (had.conversation.running || (!again && (had === this.#shown || this.#busy(had))))) {
      if (had !== this.#shown) this.#show(had);
      return;
    }
    if (had) await this.#flushRun(had);
    // What is kept of it is older than what the window has, as it could not be written: the
    // window's, rather than reading it again.
    if (had && had.unsaved && !again && this.#runs.get(id) === had) {
      if (had !== this.#shown) this.#show(had);
      return;
    }
    const fields = had?.fields;
    const said = had?.conversation.getSnapshot().entries;
    const saved = await this.#chats.load(project, id).catch((error: unknown) => {
      console.warn("A conversation could not be read", error);
      return undefined;
    });
    if (this.#project?.key !== project) return;
    // Something started in it meanwhile, or people changed it (its model, its name, "先出方案"),
    // or it waits to be written: as it is now, what was read is no newer.
    const now = this.#runs.get(id);
    const changed =
      !again &&
      now !== undefined &&
      now === had &&
      (now.fields !== fields ||
        now.conversation.getSnapshot().entries !== said ||
        now.pending !== undefined ||
        now.unsaved);
    if (now && (this.#busy(now) || changed)) {
      if (now !== this.#shown) this.#show(now);
      return;
    }
    if (!saved) {
      if (now && now !== this.#shown) this.#show(now);
      return;
    }
    this.#startSaved(id, saved);
  }

  /** A conversation as it was kept, shown from now on unless `show` says not. */
  #startSaved(id: string, saved: SavedChat, show = true): Run {
    // What this editor cannot read stays where it was, and goes back as it was.
    const entries = readEntries(saved.entries);
    return this.#start(
      entries,
      id,
      saved.caller,
      {
        ...(saved.titleBy !== undefined && { title: saved.title, titleBy: saved.titleBy }),
        ...(isModelRef(saved.model) && { model: saved.model }),
        ...(typeof saved.reasoning === "string" && { reasoning: saved.reasoning }),
        ...(isForkedFrom(saved.forkedFrom) && { forkedFrom: saved.forkedFrom }),
        ...(Array.isArray(saved.repick) && {
          repick: saved.repick.filter((model): model is string => typeof model === "string"),
        }),
        ...(saved.planFirst === true && { planFirst: true }),
      },
      show,
    );
  }

  /** Saves what a conversation is now, such as its model, where it has words to keep. */
  #keep(run: Run | undefined): void {
    if (run) this.#saveSoon(run);
  }

  /**
   * The model of the conversation shown from its next turn on, which it keeps: other conversations
   * and the settings stay as they are. Nothing takes the default again, until the first message.
   */
  chooseModel(ref: ModelRef | undefined): void {
    const run = this.#shown;
    // Another tab has it: that one's settings go.
    if (!run || run.elsewhere) return;
    this.#update(run, { model: ref, hold: undefined });
    this.#keep(run);
  }

  /**
   * The switch "先出方案" of the conversation shown, from its next message on: a task that runs
   * goes on as its message asked.
   */
  setPlanFirst(on: boolean): void {
    const run = this.#shown;
    if (!run || run.elsewhere || run.fields.planFirst === on) return;
    this.#update(run, { planFirst: on });
    this.#keep(run);
  }

  /**
   * People accepted a plan ("按这个做"), as they changed it: it goes as their message, and the
   * switch goes off, so that AI does it.
   */
  async acceptPlan(call: string, text: string): Promise<TaskOutcome | undefined> {
    const run = this.#shown;
    const project = this.#project?.key;
    if (!run || run.conversation.running || !text.trim() || project === undefined) return undefined;
    // Another tab has it, or is about to: the plan goes there.
    if (run.elsewhere || run.handing) return undefined;
    const { conversation } = run;
    const went = () =>
      conversation
        .getSnapshot()
        .entries.some((entry) => entry.role === "user" && entry.fromPlan === call);
    // Once it went, and not before: where it cannot go, the switch and the card stay as they were.
    let off = false;
    const goneOff = () => {
      if (off || !went()) return;
      off = true;
      if (run.fields.planFirst) {
        this.#update(run, { planFirst: false });
        this.#keep(run);
      }
      this.planDrafts.write(project, run.id, call, undefined);
    };
    const stop = conversation.subscribe(goneOff);
    try {
      return await this.#send(run, text, [], undefined, { fromPlan: call });
    } finally {
      stop();
      goneOff();
    }
  }

  /** How hard the model of the conversation shown reasons; nothing leaves it to the settings. */
  chooseReasoning(level: ReasoningLevel | undefined): void {
    const run = this.#shown;
    if (!run || run.elsewhere) return;
    this.#update(run, { reasoning: level });
    this.#keep(run);
  }

  /** The model the conversation shown uses, see `ModelNow`; none where there is no default. */
  modelNow(): ModelNow | undefined {
    return this.#modelOf(this.#shown);
  }

  #modelOf(run: Run | undefined): ModelNow | undefined {
    const own = run?.fields.model;
    const { ai } = this.#options;
    if (own) {
      const service = ai.serviceOf(own.service);
      return {
        ref: own,
        service,
        state: !service ? "gone" : service.enabled.includes(own.model) ? "ok" : "off",
        own: true,
      };
    }
    const chosen = ai.defaultModel();
    return chosen
      ? {
          ref: { service: chosen.service.id, model: chosen.model },
          service: chosen.service,
          state: "ok",
          own: false,
        }
      : undefined;
  }

  #reasoningOf(run: Run | undefined, model: string): ReasoningLevel | undefined {
    return run?.fields.reasoning ?? this.#options.ai.getSnapshot().reasoningFor?.[model];
  }

  /** Renames a conversation of the project, which keeps that name: no title comes for it any more. */
  async rename(id: string, title: string): Promise<void> {
    const name = title.trim().slice(0, TITLE_LENGTH * 2);
    const project = this.#project?.key;
    if (!name || project === undefined) return;
    const run = this.#runs.get(id);
    // Another tab has it: that one names it.
    if (run?.elsewhere) return;
    if (run) {
      this.#update(run, { title: name, titleBy: "user" });
      this.#keep(run);
      if (run.conversation.getSnapshot().entries.length === 0) return;
      return this.#flushRun(run);
    }
    const saved = await this.#chats.load(project, id).catch(() => undefined);
    if (!saved || this.#project?.key !== project) return;
    const chat: SavedChat = { ...saved, title: name, titleBy: "user" };
    await this.#chats.save(chat).catch((error: unknown) => {
      console.warn("The conversation could not be kept", error);
    });
    this.#set({
      saved: this.#snapshot.saved.map((each) =>
        each.id === id ? { ...each, title: name, titleBy: "user" } : each,
      ),
    });
  }

  /**
   * Finds words in the conversations of the project: what people said, what AI answered, and the
   * titles. Every conversation kept is read, which are at most 50.
   */
  async search(query: string): Promise<readonly Found[]> {
    const project = this.#project?.key;
    if (project === undefined || !query.trim()) return [];
    await this.flush();
    const chats = await Promise.all(
      this.#snapshot.saved.map(async (summary) => {
        const saved = await this.#chats.load(project, summary.id).catch(() => undefined);
        const entries = (saved?.entries ?? [])
          .map(readEntry)
          .filter((entry) => entry !== undefined);
        return { summary, entries };
      }),
    );
    return searchChats(chats, query);
  }

  /**
   * A new conversation with what the one shown said before a turn, and the words of that turn in
   * its input box, not sent; or, from its answer (`after`), with all of that turn too and the box
   * empty. It keeps the model; the project stays as it is, with what AI changed after.
   */
  fork(task: string, from: "before" | "after" = "before"): void {
    const run = this.#shown;
    const project = this.#project?.key;
    if (!run || run.conversation.running || project === undefined) return;
    const entries = run.conversation.getSnapshot().entries;
    const start = entries.findIndex((entry) => entry.role === "user" && entry.task === task);
    const user = entries[start];
    if (user?.role !== "user") return;
    const turn = entries.slice(0, start + 1).filter((entry) => entry.role === "user").length;
    // After the turn: all of it goes along, up to the next message of people, and the box is empty.
    const next = entries.findIndex((entry, index) => index > start && entry.role === "user");
    const end = from === "before" ? start : next < 0 ? entries.length : next;
    const title = run.fields.title || firstWords(entries, TITLE_LENGTH);
    const { model, reasoning, repick } = run.fields;
    void this.#flushRun(run);
    const copy = newChatId();
    const made = this.#start(entries.slice(0, end), copy, undefined, {
      ...(model && { model }),
      ...(reasoning !== undefined && { reasoning }),
      repick,
      forkedFrom: { title, turn },
    });
    if (from === "before") {
      this.drafts.write(project, copy, user.text);
      this.attachments.restore(project, copy, user.images ?? []);
    }
    this.#keep(made);
  }

  /**
   * Queues a message in the conversation shown to go once its task is done, with what the editor
   * shows now: as people send it, not as it goes. `WITHHELD` where people took that off for it.
   */
  queue(
    text: string,
    images: readonly AttachedImage[] = [],
    selection: SelectionFacts = this.#shownFacts(),
  ): void {
    const run = this.#shown;
    if (!run || run.elsewhere || (!text.trim() && images.length === 0)) return;
    const plan = run.fields.planFirst;
    this.#update(run, {
      queued: [
        ...run.fields.queued,
        { text, ...(images.length > 0 && { images }), selection, ...(plan && { plan: true }) },
      ],
    });
  }

  /**
   * A message people send beside an object of the editor, which is one of the conversation as any
   * other: of the one shown, of the one it goes on (`chat`), or of a new one where another tab has
   * that. It goes now, or is queued behind what runs. Says which conversation, and a ticket to
   * follow it by (`askState`).
   */
  ask(
    text: string,
    images: readonly AttachedImage[] = [],
    { chat, selection = this.#shownFacts() }: { chat?: string; selection?: SelectionFacts } = {},
  ): { readonly chat: string; readonly ticket: string } | undefined {
    if (!this.#project || (!text.trim() && images.length === 0)) return undefined;
    let run = (chat === undefined ? undefined : this.#runs.get(chat)) ?? this.#shown;
    if (!run || run.elsewhere) {
      this.newConversation();
      run = this.#shown;
    }
    if (!run) return undefined;
    const ticket = newChatId();
    const plan = run.fields.planFirst;
    if (run.conversation.running || run.starting > 0) {
      this.#asks.set(ticket, { chat: run.id });
      const queued: Queued = {
        text,
        ...(images.length > 0 && { images }),
        selection,
        ...(plan && { plan: true }),
        ask: ticket,
      };
      this.#update(run, { queued: [...run.fields.queued, queued] });
    } else {
      void this.#send(run, text, images, selection, plan ? { plan: true } : {}, ticket);
    }
    return { chat: run.id, ticket };
  }

  /** Where a message sent with `ask` stands. */
  askState(ticket: string): AskState {
    const ask = this.#asks.get(ticket);
    const run = ask && this.#runs.get(ask.chat);
    if (!ask) return { kind: "lost" };
    if (ask.task !== undefined) return { kind: "task", task: ask.task };
    if (ask.starting) return { kind: "starting" };
    const at = run?.fields.queued.findIndex((each) => each.ask === ticket) ?? -1;
    if (!run || at < 0) return { kind: "lost" };
    const busy = run.conversation.running || run.starting > 0;
    return { kind: "queued", place: at + (busy ? 2 : 1), held: !busy };
  }

  /** Takes a message sent with `ask` out of the queue, where it still waits. Says what it was. */
  unask(ticket: string): Queued | undefined {
    const run = this.#runOf(this.#asks.get(ticket)?.chat);
    const message = run?.fields.queued.find((each) => each.ask === ticket);
    if (!run || !message) return undefined;
    this.#asks.delete(ticket);
    this.#update(run, { queued: run.fields.queued.filter((each) => each !== message) });
    return message;
  }

  /** Sends a message of `ask` that waits though nothing runs any more (`held`). */
  askNow(ticket: string): void {
    const run = this.#runOf(this.#asks.get(ticket)?.chat);
    const message = run?.fields.queued.find((each) => each.ask === ticket);
    if (!run || !message || run.conversation.running || run.starting > 0) return;
    this.#sendNext(
      run,
      message,
      run.fields.queued.filter((each) => each !== message),
    );
  }

  /** Takes a queued message of the conversation shown back, which then does not go. Says what it was. */
  unqueue(index: number): Queued | undefined {
    const run = this.#shown;
    const message = run?.fields.queued[index];
    if (!run || message === undefined) return undefined;
    this.#update(run, { queued: run.fields.queued.filter((_, at) => at !== index) });
    return message;
  }

  /**
   * After a task: the next message queued goes, where the task was done as it should be; after a
   * stop, a failure or the limit it waits for people. The conversation gets a title after its
   * first turn. All of this whether it is shown or not.
   */
  #after(run: Run, outcome: TaskOutcome | undefined): void {
    // How the service did, for the dot beside it in the settings: what failed, until one goes.
    const service = outcome && !this.#options.fake?.() ? this.#modelOf(run)?.service : undefined;
    if (service && outcome?.failure) this.#options.ai.noteRequest(service.id, outcome.failure);
    else if (service && outcome && outcome.end !== "failed" && outcome.end !== "stopped")
      this.#options.ai.noteRequest(service.id, undefined);
    if (this.#runs.get(run.id) !== run || !outcome) return;
    void this.#title(run);
    // It goes to another tab: what people queued and what others sent go along.
    if (run.handing) return;
    const [next, ...rest] = run.fields.queued;
    if (next !== undefined && outcome.end === "done") {
      this.#sendNext(run, next, rest);
      return;
    }
    // What others sent meanwhile, then whoever waits for it to be idle.
    this.#wake(run);
    if (!run.conversation.running && run.inbox.length === 0 && run.starting === 0) {
      void this.#toldIdle(run);
    }
  }

  /**
   * A short title from the model of the conversation, after its first turn: one small request,
   * where the settings say so and people did not name the conversation. Its first words stay
   * otherwise.
   */
  async #title(run: Run): Promise<void> {
    const entries = run.conversation.getSnapshot().entries;
    if (run.fields.titleBy !== undefined || !this.#options.ai.getSnapshot().autoTitle) return;
    if (entries.filter((entry) => entry.role === "user").length !== 1) return;
    const first = entries.find((entry) => entry.role === "user");
    const answered = entries.some((entry) => entry.role === "assistant" && entry.end !== "failed");
    if (first?.role !== "user" || !answered) return;
    const target = await this.#target(run);
    if (typeof target === "string" || ("fake" in target.endpoint && !this.#options.ask)) return;
    const ask = this.#options.ask ?? askModel;
    const said = await ask(target.endpoint as Endpoint, await target.key(), {
      prompt: titlePrompt(first.text),
      timeoutMs: TITLE_TIMEOUT_MS,
      maxChars: 200,
    }).catch(() => undefined);
    const title = said?.ok ? cleanTitle(said.text ?? "", TITLE_LENGTH) : undefined;
    // People may have named it meanwhile, or it went away.
    if (!title || this.#runs.get(run.id) !== run || run.fields.titleBy !== undefined) return;
    this.#update(run, { title, titleBy: "auto" });
    this.#keep(run);
  }

  /**
   * Deletes a conversation of the project. Where its task runs, it stops first and is deleted
   * once the task is over: what it changed stays in the project.
   */
  async remove(id: string): Promise<void> {
    const project = this.#project?.key;
    if (project === undefined) return;
    // The other tabs that have it stop, and let go of it first: else the one that has it would
    // write it again, and take messages for it.
    const room = this.#room;
    if (room) {
      room.gone(id);
      let free = false;
      for (let at = 0; at < GONE_TRIES; at += 1) {
        if (room.owns(id) || !(await room.held(id).catch(() => false))) {
          free = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, GONE_WAIT_MS));
      }
      // One that did not hear, as it was asleep: once more, for when it wakes.
      if (!free) room.gone(id);
    }
    if (this.#project?.key !== project) return;
    const run = this.#runs.get(id);
    if (run) {
      this.#runs.delete(id);
      run.gone = true;
      run.conversation.stop();
      if (run.conversation.running) await idleOf(run.conversation);
      clearTimeout(run.saving);
      run.pending = undefined;
      run.unwatch();
      for (const mail of [...run.inbox, ...run.fields.mail]) this.#claimed.delete(mail.id);
      await run.writing?.catch(() => {});
      if (run === this.#shown) {
        this.#shown = undefined;
        this.#start([], undefined, undefined);
      } else this.#refresh();
    }
    this.drafts.clear(project, id);
    this.#forgetSince(id);
    // What other windows said of it, left for it, or wait for it to be idle for goes with it.
    await this.#room?.forget(id).catch(() => {});
    await this.#chats.remove(project, id).catch((error: unknown) => {
      console.warn("A conversation could not be taken away", error);
    });
    this.#set({ saved: this.#snapshot.saved.filter((saved) => saved.id !== id) });
  }

  /** The packs that can be used here: AnimaQuill's own, then those installed. */
  #packs(): readonly ModelPack[] {
    return this.#options.packs?.getSnapshot().packs ?? builtinPacks();
  }

  /**
   * The packs people can choose for a model, for where they pick a model: each with whether it is
   * the one recommended for the model (what it gets when people choose none: see `choosePack`),
   * and whether it is the one a new conversation gets now. Hidden packs are there only when the
   * settings show them or people chose one for this model.
   */
  packOptions(model: string): PackOptions {
    const packs = this.#packs();
    const settings = this.#options.ai.getSnapshot();
    const chosen = settings.packFor?.[model];
    const recommended = choosePack(model, packs).pack;
    const now = choosePack(model, packs, chosen);
    return {
      chosen: now.by === "chosen",
      recommended,
      current: now.pack,
      packs: packs.map((pack) => ({
        pack,
        recommended: pack.id === recommended.id,
        current: pack.id === now.pack.id,
      })),
    };
  }

  /**
   * A pack for a model from now on (by its name, as the settings keep it: the same choice as there),
   * nothing for the one recommended. From the settings ("next") it comes with the next conversation;
   * from where a conversation picks its model ("now") also with the next answer of the conversation
   * shown, which then says so.
   */
  choosePack(model: string, pack: string | undefined, from: "now" | "next" = "next"): void {
    this.#options.ai.choosePack([model], pack);
    const run = this.#shown;
    if (from !== "now" || !run || run.fields.repick.includes(model)) return;
    this.#update(run, { repick: [...run.fields.repick, model] });
    // Written right away: people may leave right after choosing, and expect it to hold.
    this.#keep(run);
    void this.#flushRun(run);
  }

  /** Whether the next answer of the conversation shown takes the pack chosen for a model now. */
  repicking(model: string): boolean {
    return this.#shown?.fields.repick.includes(model) === true;
  }

  /** The pack people would get for a model in a new conversation, and how. */
  choiceFor(model: string): { readonly pack: ModelPack; readonly note: PackNote } {
    const choice = choosePack(
      model,
      this.#packs(),
      this.#options.ai.getSnapshot().packFor?.[model],
    );
    return { pack: choice.pack, note: noteOf(choice.pack, choice.by) };
  }

  /**
   * The pack for the next answer of a conversation. A conversation keeps its pack, at the version
   * it began with, while the model stays: an update, like another choice in the settings, counts
   * from the next conversation. Where that version is not kept any more, the version installed goes
   * on (the chat says so); a new model, or a pack that is gone, chooses again, see `choosePack`.
   */
  #packFor(
    run: Run,
    model: string,
    entries: readonly ChatEntry[],
  ): { readonly use: PackUse; readonly note: PackNote } {
    const last = entries.findLast((entry) => entry.role === "assistant");
    const repick = run.fields.repick.includes(model);
    // The choice holds until an answer comes with it: that answer then keeps the pack.
    if (repick) run.taking = { model, answers: answersIn(entries) };
    if (!repick && last?.role === "assistant" && last.model === model && last.pack && last.texts) {
      const { id, hash } = last.texts;
      const pinned =
        id === DEFAULT_PACK.id
          ? DEFAULT_PACK
          : (this.#options.packs?.versionOf(id, hash) ??
            this.#packs().find((pack) => pack.id === id));
      if (pinned) return { use: usePack(pinned, model), note: { ...last.pack, name: pinned.name } };
    }
    const { pack, note } = this.choiceFor(model);
    return { use: usePack(pack, model), note };
  }

  /** Where a message of a conversation would go now, or why it cannot go. */
  async #target(run: Run | undefined): Promise<
    | {
        readonly endpoint: Endpoint | FakeEndpoint;
        readonly key: () => Promise<string | undefined>;
        readonly model: string;
      }
    | ChatHold
  > {
    const fake = this.#options.fake?.();
    if (fake) return { endpoint: fake, key: async () => undefined, model: fake.model ?? "fake" };
    const { ai } = this.#options;
    const now = this.#modelOf(run);
    if (!now) {
      const settings = ai.getSnapshot();
      if (settings.services.length === 0) return "noService";
      return settings.services.some((each) => lacksKey(settings, each)) ? "noKey" : "noModel";
    }
    if (now.state === "gone") return "modelGone";
    if (now.state === "off") return "modelOff";
    const service = now.service as ServiceConfig;
    const { model } = now.ref;
    if (lacksKey(ai.getSnapshot(), service)) return "noKey";
    const endpoint = ai.endpointOf(service, model);
    if (endpoint === undefined) return "noService";
    if (endpoint === "badUrl") return "badUrl";
    return { endpoint, key: () => ai.keyOf(service.id), model };
  }

  /**
   * Sends a message in the conversation shown, which starts a task. Resolves once the task is over,
   * whichever conversation is shown by then. Words that do not go out, or that the service refused
   * before it said anything, go back to the input box of the conversation. The message keeps what
   * the editor shows as it is called, unless `selection` says what it showed when people sent it
   * (a queued message).
   */
  send(
    text: string,
    images: readonly AttachedImage[] = [],
    selection?: SelectionFacts,
    marks?: Pick<UserEntry, "plan" | "fromPlan" | "rewrites">,
  ): Promise<TaskOutcome | undefined> {
    const run = this.#shown;
    return run ? this.#send(run, text, images, selection, marks) : Promise.resolve(undefined);
  }

  async #send(
    run: Run,
    text: string,
    images: readonly AttachedImage[] = [],
    selection?: SelectionFacts,
    marks?: Pick<UserEntry, "plan" | "fromPlan" | "rewrites" | "from" | "seal">,
    ticket?: string,
  ): Promise<TaskOutcome | undefined> {
    if (ticket === undefined) return this.#sendNow(run, text, images, selection, marks);
    // Sent beside an object: whoever follows it hears which task it became, or that it did not go.
    this.#asks.set(ticket, { chat: run.id, starting: true });
    const settle = (task: string | undefined) => {
      if (this.#asks.get(ticket)?.task !== undefined) return;
      this.#asks.set(ticket, { chat: run.id, ...(task !== undefined && { task }) });
      this.#emitter.emit();
    };
    try {
      return await this.#sendNow(run, text, images, selection, marks, settle);
    } finally {
      settle(undefined);
    }
  }

  async #sendNow(
    run: Run,
    text: string,
    images: readonly AttachedImage[] = [],
    selection?: SelectionFacts,
    marks?: Pick<UserEntry, "plan" | "fromPlan" | "rewrites" | "from" | "seal">,
    started?: (task: string) => void,
  ): Promise<TaskOutcome | undefined> {
    // Before anything waits: people may select something else meanwhile, or switch "先出方案".
    const shown = selection ?? this.#shownFacts();
    const marked = marks ?? (run.fields.planFirst ? { plan: true as const } : {});
    const { conversation, id, project } = run;
    if (conversation.running || (!text.trim() && images.length === 0)) return undefined;
    const putBack = () => {
      // Words of another wait where they waited: never in people's box.
      if (marked.from) {
        run.inbox = [
          {
            id: newChatId(),
            from: marked.from,
            text,
            at: Date.now(),
            seal: marked.seal ?? newSeal(text),
          },
          ...run.inbox,
        ];
        return;
      }
      if (project === undefined) return;
      this.drafts.restore(project, id, text);
      this.attachments.restore(project, id, images);
    };
    // Another tab has it: nothing of it goes on here, and what people wrote stays in the box.
    if (run.elsewhere) {
      putBack();
      return undefined;
    }
    // It goes to another tab once its turn is over: what people say waits, and goes along.
    if (run.handing) {
      if (marked.from) putBack();
      else {
        this.#update(run, {
          queued: [
            ...run.fields.queued,
            {
              text,
              ...(images.length > 0 && { images }),
              selection: shown,
              ...(marked.plan && { plan: true as const }),
            },
          ],
        });
      }
      return undefined;
    }
    // Pictures do not go to a model said not to take them: people choose another, or go without.
    if (images.length > 0 && this.#seesPictures(run) === false) {
      this.#update(run, { hold: "noPictures" });
      putBack();
      return undefined;
    }
    const target = await this.#taskTarget(run);
    if (!target) {
      putBack();
      return undefined;
    }
    // People said something: the turns in a row that others started count from here, in all.
    if (!marked.from) {
      run.goOn = 0;
      this.#peopleSpoke();
    }
    run.turnChars = marked.from ? text.length : 0;
    // The first message settles the model of the conversation: another default later is not it.
    if (!run.fields.model) {
      const now = this.#modelOf(run);
      if (now) this.#update(run, { model: now.ref });
    }
    // Worked out as it goes, a queued one too: what people changed while the task before it ran.
    const since = conversation.running ? undefined : this.#tellSince(run);
    const free = !conversation.running;
    const sending = conversation.send(text, target, images, shown, {
      ...marked,
      ...(since !== undefined && { since }),
    });
    const task = conversation.getSnapshot().running?.task;
    if (free && task) started?.(task);
    const outcome = await sending;
    // It did not start, as another task started first: words of another wait again.
    if (outcome === undefined && marked.from) putBack();
    if (outcome?.end === "failed" && project !== undefined) {
      const entries = conversation.getSnapshot().entries;
      const turn = entries.slice(entries.findLastIndex((entry) => entry.role === "user") + 1);
      const silent = turn.every(
        (entry) => entry.role === "assistant" && entry.text === "" && entry.calls.length === 0,
      );
      if (silent) putBack();
    }
    this.#after(run, outcome);
    return outcome;
  }

  /** A queued message, as it was when people sent it: also whether it asked for a plan first. */
  sendQueued(queued: Queued): Promise<TaskOutcome | undefined> {
    const run = this.#shown;
    return run ? this.#sendQueued(run, queued) : Promise.resolve(undefined);
  }

  /** Sends one of the queue, which has `rest` then. */
  #sendNext(run: Run, queued: Queued, rest: readonly Queued[]): void {
    // Out of the queue and not lost: whoever follows it hears of the queue first.
    if (queued.ask !== undefined) this.#asks.set(queued.ask, { chat: run.id, starting: true });
    this.#update(run, { queued: rest });
    void this.#sendQueued(run, queued);
  }

  #sendQueued(run: Run, queued: Queued): Promise<TaskOutcome | undefined> {
    const marks = queued.plan ? { plan: true as const } : {};
    return this.#send(run, queued.text, queued.images, queued.selection, marks, queued.ask);
  }

  /**
   * A turn of the conversation shown once more, as a new turn at the end: the last one unless
   * `task` says which. With the same words, or with the words (and pictures) people edited it to,
   * which marks the new message as rewriting the old one (`UserEntry.rewrites`), so that the old
   * turn folds away under it. What the editor showed goes as it went; what it changed stays,
   * unless people took it back first (`undoTask`). It asks for a plan first as it did.
   */
  async resend(
    edited?: { readonly text: string; readonly images?: readonly AttachedImage[] },
    task?: string,
  ): Promise<TaskOutcome | undefined> {
    const run = this.#shown;
    const last = run?.conversation
      .getSnapshot()
      .entries.findLast(
        (entry) => entry.role === "user" && (task === undefined || entry.task === task),
      );
    if (!run || last?.role !== "user") return undefined;
    const text = edited?.text ?? last.text;
    const images = edited?.images ?? last.images ?? [];
    const same = (a: readonly AttachedImage[], b: readonly AttachedImage[]) =>
      a.length === b.length && a.every((image, index) => image.image === b[index]?.image);
    const rewritten =
      edited !== undefined && (text !== last.text || !same(images, last.images ?? []));
    return this.#send(run, text, images, last.selection, {
      ...(last.plan && { plan: true }),
      ...(rewritten && { rewrites: last.task }),
    });
  }

  /**
   * Why a message with these pictures could not go now in the conversation shown (or in `chat`), as
   * `send` would find before it goes; or nothing, where it would go. Nothing changes by asking.
   */
  async holdFor(images: readonly AttachedImage[], chat?: string): Promise<ChatHold | undefined> {
    const run = this.#runOf(chat) ?? this.#shown;
    if (images.length > 0 && this.#seesPictures(run) === false) return "noPictures";
    if (!this.#project) return "noProject";
    const target = await this.#target(run);
    return typeof target === "string" ? target : undefined;
  }

  /** The last turn once more without its pictures, where its model or service took none. */
  async resendWithoutPictures(): Promise<TaskOutcome | undefined> {
    const run = this.#shown;
    const last = run?.conversation.getSnapshot().entries.findLast((entry) => entry.role === "user");
    return run && last?.role === "user"
      ? this.#send(run, last.text, [], last.selection, { ...(last.plan && { plan: true }) })
      : undefined;
  }

  /**
   * Whether the model of the conversation shown takes pictures, as its settings say (a catalog
   * filled in, or people): nothing where nobody said, and then pictures go and the service answers.
   */
  seesPictures(): boolean | undefined {
    return this.#seesPictures(this.#shown);
  }

  #seesPictures(run: Run | undefined): boolean | undefined {
    if (this.#options.fake?.()) return true;
    const now = this.#modelOf(run);
    if (!now?.service) return undefined;
    return this.#options.ai.modelOf(now.ref.service, now.ref.model)?.image;
  }

  /** The largest picture the model of the conversation shown takes, in bytes. */
  imageBytes(): number {
    const now = this.modelNow();
    const values = now?.service && this.#options.ai.modelOf(now.ref.service, now.ref.model)?.values;
    return values?.imageMaxBytes ?? DEFAULT_IMAGE_BYTES;
  }

  /**
   * Tries the last task of the conversation shown again after it failed, as the same task: what it
   * changed so far stays, and the task goes on from there. See `Conversation.retry`.
   */
  async retry(): Promise<TaskOutcome | undefined> {
    const run = this.#shown;
    const conversation = run?.conversation;
    if (
      !run ||
      run.elsewhere ||
      run.handing ||
      !conversation ||
      conversation.running ||
      !conversation.failedTask()
    )
      return undefined;
    const target = await this.#taskTarget(run);
    if (!target) return undefined;
    const outcome = await conversation.retry(target);
    this.#after(run, outcome);
    return outcome;
  }

  /**
   * Where the next task of a conversation goes, and what goes with it; or why it cannot go. The
   * conversation counts as busy meanwhile, so that it stays with the window: the task starts right
   * after.
   */
  async #taskTarget(run: Run): Promise<TaskTarget | undefined> {
    run.starting += 1;
    try {
      return await this.#targetOfTask(run);
    } finally {
      run.starting -= 1;
    }
  }

  async #targetOfTask(run: Run): Promise<TaskTarget | undefined> {
    if (!this.#project) {
      this.#update(run, { hold: "noProject" });
      return undefined;
    }
    const target = await this.#target(run);
    if (typeof target === "string") {
      this.#update(run, { hold: target });
      return undefined;
    }
    if (run.fields.hold !== undefined) this.#update(run, { hold: undefined });
    const { maxToolCalls } = this.#options.ai.getSnapshot();
    const reasoning = this.#reasoningOf(run, target.model);
    // The window let go of it meanwhile, as another project opened.
    if (this.#runs.get(run.id) !== run) return undefined;
    const { conversation } = run;
    const { use, note } = this.#packFor(run, target.model, conversation.getSnapshot().entries);
    const sees = this.#seesPictures(run) !== false;
    const asked = this.#modelOf(run)?.ref;
    return {
      pictures: {
        sees,
        read: (ref) => this.attachments.base64Of(ref),
        refused: () => browserSystemPrompt(use.texts, false),
        blind: () => {
          if (asked) this.#options.ai.tookNoPictures(asked.service, asked.model);
        },
      },
      endpoint: target.endpoint,
      key: target.key,
      maxToolCalls,
      system: browserSystemPrompt(use.texts, sees),
      tools: (task, signal) => this.#toolsOf(task, run, use, signal),
      // How hard the model reasons: as people set it for the model, else as its pack says.
      call: reasoning === undefined ? use.call : { ...use.call, reasoning },
      stamp: { toolset: TOOLSET_VERSION, texts: use.used, pack: note },
      // The earlier conversation is summed up once the context is 80 % full, unless people said not.
      compact: this.#options.ai.getSnapshot().autoCompact !== false,
      inbox: run.mailbox,
    };
  }

  /**
   * Sums up the earlier conversation shown now, as people asked, with the model of the
   * conversation: what happens by itself once the context is 80 % full (see `Conversation.compact`).
   */
  async compact(): Promise<RoomMade | undefined> {
    const run = this.#shown;
    if (!run?.conversation.compactable || run.elsewhere || run.handing) return undefined;
    const target = await this.#taskTarget(run);
    if (!target || this.#runs.get(run.id) !== run) return undefined;
    const made = await run.conversation.compact(target);
    // What people wrote meanwhile waited for it, as for a task.
    const [next, ...rest] = run.fields.queued;
    if (next !== undefined && this.#runs.get(run.id) === run) {
      this.#sendNext(run, next, rest);
    }
    return made;
  }

  /**
   * A new conversation where the one shown no longer fits its model: it starts from the summary of
   * this one, where there is one, with the last words of people in its input box, not sent.
   */
  continueFresh(): void {
    const run = this.#shown;
    const project = this.#project?.key;
    if (!run || run.conversation.running || project === undefined) return;
    const { model, reasoning, repick } = run.fields;
    const entries = run.conversation.getSnapshot().entries;
    const last = entries.findLast((entry) => entry.role === "user");
    const summary = summaryInForce(entries);
    const turn = entries.filter((entry) => entry.role === "user").length;
    const title = run.fields.title || firstWords(entries, TITLE_LENGTH);
    void this.#flushRun(run);
    const copy = newChatId();
    const made = this.#start(summary ? [{ ...summary, through: 0 }] : [], copy, undefined, {
      ...(model && { model }),
      ...(reasoning !== undefined && { reasoning }),
      repick,
      forkedFrom: { title, turn },
    });
    if (last?.role === "user") {
      this.drafts.write(project, copy, last.text);
      this.attachments.restore(project, copy, last.images ?? []);
    }
    this.#keep(made);
  }

  /* Other conversations, and AI tools on this computer. */

  /** What the task that runs of a conversation reads messages of others from. */
  #mailboxOf(run: Run): Inbox {
    return {
      take: () => {
        // Stopped after too many turns with others, or all of them while nobody said anything:
        // nothing goes in until people speak.
        if (run.fields.paused !== undefined || run.gone || run.handing) return [];
        // Those taken before and not read yet count too.
        const { rounds } = roundsOf(run.conversation.getSnapshot().entries);
        let left = MAX_ROUNDS - (rounds - run.goOn) - run.steered;
        const taken: Mail[] = [];
        while (left > 0 && this.#budget.get() < MAX_UNATTENDED) {
          const [next] = run.inbox;
          if (!next) break;
          // So many words of others in one turn at most: the rest waits for the next.
          if (run.turnChars + next.text.length > MAX_TURN_CHARS && run.turnChars > 0) break;
          run.inbox = run.inbox.slice(1);
          run.turnChars += next.text.length;
          taken.push(next);
          left -= 1;
          run.steered += 1;
          this.#budget.add(1);
        }
        if (taken.length > 0) {
          this.#settle(taken, run);
          this.#refresh();
        }
        return taken;
      },
      subscribe: (listener) => {
        run.mailListeners.add(listener);
        return () => run.mailListeners.delete(listener);
      },
      putBack: (mails) => {
        run.inbox = [...mails, ...run.inbox];
        // Not read after all: kept as taken, not done with.
        for (const mail of mails) {
          const at = run.toSettle.indexOf(mail.id);
          if (at < 0) continue;
          run.toSettle.splice(at, 1);
          this.#claimed.add(mail.id);
          this.#room?.unread([mail.id]);
        }
        // Taken and not read: they did not count.
        this.#budget.add(-mails.length);
        run.steered = 0;
        // The task that did not get to read them is over: they start the next one.
        queueMicrotask(() => this.#wake(run));
      },
    };
  }

  /**
   * Who a conversation went on with, where it answered others so often in a row that it stops:
   * the turns their messages started and those it read on its way, since people last spoke to it.
   */
  #pausedOf(run: Run): MessageFrom | undefined {
    const { rounds, with: last } = roundsOf(run.conversation.getSnapshot().entries);
    return rounds - run.goOn >= MAX_ROUNDS ? last : undefined;
  }

  /**
   * Whether the conversations of the window read nothing more of each other until people say
   * something: so many turns, and messages read on the way, since anyone last did.
   */
  #held(): boolean {
    return this.#budget.get() >= MAX_UNATTENDED;
  }

  /** People said something, or let the others go on: what waits goes again. */
  #peopleSpoke(): void {
    this.#budget.reset();
    for (const run of this.#runs.values()) queueMicrotask(() => this.#wake(run));
    this.#refresh();
  }

  /**
   * "继续": the conversations of the window, which stopped reading each other as nobody said
   * anything for so long, go on with what waits for them, as if people had.
   */
  goOnAll(): void {
    this.#peopleSpoke();
  }

  /** Whether nothing keeps a conversation from a turn that a message of another starts. */
  #readyForMail(run: Run): boolean {
    const talk = run.conversation.getSnapshot();
    // It goes to another tab: what waits goes along.
    if (run.handing) return false;
    if (talk.running || run.starting > 0 || run.fields.queued.length > 0) return false;
    if (this.#approvals.some((each) => each.chat === run.id)) return false;
    // It asked people something, or stopped, failed or ran out of calls: people come first.
    if (askingIn(talk.entries)) return false;
    const end = talk.last?.end;
    return end !== "stopped" && end !== "failed" && end !== "limit";
  }

  /**
   * Gives a conversation what waits for it: to the task that runs, after its next call; else, where
   * nothing keeps it, a turn with the first of them, which reads the others at once. A turn of
   * theirs asks for a plan first as one of people would, where the switch is on.
   */
  #wake(run: Run): void {
    if (this.#runs.get(run.id) !== run || run.gone) return;
    for (const listener of run.mailListeners) listener();
    if (run.inbox.length === 0 || run.fields.paused !== undefined || this.#held()) return;
    if (!this.#readyForMail(run)) return;
    const [first, ...rest] = run.inbox;
    if (!first) return;
    run.inbox = rest;
    this.#budget.add(1);
    this.#settle([first], run);
    void this.#send(run, first.text, [], WITHHELD, {
      from: first.from,
      seal: first.seal,
      ...(run.fields.planFirst && { plan: true as const }),
    });
  }

  /**
   * A message of another for a conversation of the window, and what came of it: read in the task
   * that runs, a turn of its own, or it waits (for people to let it, for people to answer first).
   * One of an AI tool for a conversation it had to be opened for starts nothing: it waits for
   * people, as a card (`opened`). So does one that waited for its window to come again (`posted`),
   * where an AI tool left it, or where it waited so long that people would not remember it.
   */
  #deliver(
    run: Run,
    mail: Mail,
    posted?: { readonly left: boolean; readonly stale: boolean },
  ): SendOutcome {
    const now = Date.now();
    const recent = this.#recent.get(run.id) ?? new Map<string, number>();
    this.#recent.set(run.id, recent);
    for (const [key, at] of recent) if (now - at > REPEAT_MS) recent.delete(key);
    const key = `${mail.from.id}\n${mail.text}`;
    if (recent.has(key)) return { refused: "repeat" };
    if (run.inbox.length + run.fields.mail.length >= MAX_WAITING) return { refused: "full" };
    recent.set(key, now);
    // An AI tool wakes none that people have not opened since the window read it for it, nor one
    // it left a message for while none had it open.
    const left =
      (mail.from.kind === "tool" && (run.unopened || posted?.left === true)) ||
      posted?.stale === true;
    if (left || this.#options.ai.getSnapshot().fromAgents === "ask") {
      if (run !== this.#shown) run.unseen = true;
      this.#update(run, { mail: [...run.fields.mail, mail] });
      return { sent: "waits", until: left ? "left" : "asked" };
    }
    return this.#queueMail(run, mail);
  }

  /** A message a conversation may read now: what comes of it, see `#deliver`. */
  #queueMail(run: Run, mail: Mail): SendOutcome {
    run.inbox = [...run.inbox, mail];
    const outcome: SendOutcome =
      run.fields.paused !== undefined
        ? { sent: "waits", until: "paused" }
        : this.#held()
          ? { sent: "waits", until: "people" }
          : run.conversation.running
            ? { sent: "read" }
            : this.#readyForMail(run)
              ? { sent: "turn" }
              : { sent: "waits", until: "people" };
    this.#wake(run);
    this.#refresh();
    return outcome;
  }

  /**
   * People's answer to a message that waits for them ("先问我", or one an AI tool left), of the
   * conversation shown or any: read it, or not. Letting it is people's doing: what waited goes on.
   */
  answerMail(id: string, read: boolean): void {
    for (const run of this.#runs.values()) {
      const mail = run.fields.mail.find((each) => each.id === id);
      if (!mail) continue;
      this.#update(run, { mail: run.fields.mail.filter((each) => each !== mail) });
      if (read) {
        this.#budget.reset();
        this.#queueMail(run, mail);
      } else this.#settle([mail]);
      return;
    }
  }

  /**
   * "接着说": the conversation shown, which stopped after many turns with others, goes on, and
   * reads what waits for it: as many again before it stops next.
   */
  goOn(): void {
    const run = this.#shown;
    if (!run || run.fields.paused === undefined) return;
    run.goOn = roundsOf(run.conversation.getSnapshot().entries).rounds;
    this.#update(run, { paused: undefined });
    this.#peopleSpoke();
  }

  /** Who a conversation is to others: its id, and its name as people see it. */
  #fromOf(run: Run): MessageFrom {
    const entries = run.conversation.getSnapshot().entries;
    const name =
      run.fields.titleBy !== undefined && run.fields.title
        ? run.fields.title
        : firstWords(entries, TITLE_LENGTH) || run.fields.title;
    return { id: run.id, name: cleanName(name), kind: "chat" };
  }

  /** How a conversation shows to others, see `AgentCard`. */
  #cardOf(run: Run): AgentCard {
    const talk = run.conversation.getSnapshot();
    const waits =
      this.#approvals.some((each) => each.chat === run.id) ||
      run.fields.mail.length > 0 ||
      run.fields.paused !== undefined ||
      (!talk.running && askingIn(talk.entries));
    const doing = talk.running ? this.#options.doing?.(run.conversation) : undefined;
    // What its last turns changed, the latest first.
    const starts = talk.entries.flatMap((entry, at) => (entry.role === "user" ? [at] : []));
    const from = starts.at(-3) ?? 0;
    const changed = summaryOf(talk.entries.slice(from))
      .changes.toReversed()
      .slice(0, 10)
      .map(({ kind, id, name }) => `${kind} ${name ? JSON.stringify(name) : id}`);
    return {
      id: run.id,
      kind: "chat",
      name: this.#fromOf(run).name,
      state: waits ? "waiting" : talk.running ? "running" : "idle",
      ...(doing && { doing }),
      changed,
      accepts: this.#options.ai.getSnapshot().fromAgents ?? "yes",
    };
  }

  /**
   * What one of the project sees of the others and how it sends to them: an AI tool on this
   * computer by its id (`mcp:` and its session) and name.
   */
  agentsFor(me: string, name: () => string): AgentDirectory {
    return this.#directory(
      () => me,
      () => ({ id: me, name: name(), kind: "tool" }),
      undefined,
    );
  }

  #agentsOf(run: Run): AgentDirectory {
    return this.#directory(
      () => run.id,
      () => this.#fromOf(run),
      run,
    );
  }

  #directory(me: () => string, from: () => MessageFrom, sender: Run | undefined): AgentDirectory {
    const accepts = () => this.#options.ai.getSnapshot().fromAgents ?? "yes";
    const inRoom = () => this.#room !== undefined;
    return {
      get onlyThisBrowser() {
        return inRoom();
      },
      list: async () => {
        const self = me();
        const cards: AgentCard[] = [];
        const listed = new Set([self]);
        for (const run of this.#runs.values()) {
          if (run.id === self || run.gone) continue;
          if (run.conversation.getSnapshot().entries.length === 0) continue;
          cards.push(this.#cardOf(run));
          listed.add(run.id);
        }
        // Those the other windows have, or had until they went away.
        const room = this.#room;
        const project = this.#project?.key;
        if (room && project !== undefined) {
          // What they do now, as they said it last.
          const roster = await room.roster(true).catch(() => []);
          for (const entry of roster) {
            if (listed.has(entry.id)) continue;
            const card = cardOf(entry.id, entry.card, entry.live);
            if (!card) continue;
            cards.push(card);
            listed.add(entry.id);
          }
          // Other windows make and name conversations too.
          const saved = await this.#chats.list(project).catch(() => undefined);
          if (saved && this.#project?.key === project) this.#set({ saved });
        }
        for (const saved of this.#snapshot.saved) {
          if (listed.has(saved.id)) continue;
          cards.push({
            id: saved.id,
            kind: "chat",
            name: cleanName(saved.title),
            state: "closed",
            changed: [],
            accepts: accepts(),
          });
        }
        for (const card of this.#options.tools?.cards() ?? []) {
          if (!listed.has(card.id)) cards.push(card);
        }
        return distinctNames(cards);
      },
      send: async (to, text) => {
        if (to === me()) return { refused: "self" };
        // Too many turns in a row with others: people speak first.
        if (sender?.fields.paused !== undefined) return { refused: "paused" };
        // Taking none is sending none, also to AI tools on this computer.
        if (accepts() === "no") return { refused: to.startsWith("mcp:") ? "silent" : "declines" };
        const mail: Mail = {
          id: newChatId(),
          from: from(),
          text,
          at: Date.now(),
          seal: newSeal(text),
        };
        return this.#route(to, mail);
      },
      notifyWhenIdle: async (target) => {
        if (target === me()) return { refused: "self" };
        if (target.startsWith("mcp:")) return { refused: "cannotTell" };
        // Its last answer would come as a message: taking none is asking for none.
        if (accepts() === "no") return { refused: "declines" };
        // One another window has, or had until it went away: whichever window has it when it is
        // next idle tells.
        const room = this.#room;
        if (room) {
          const where = await this.#whereIs(room, target);
          if (where === "tab" || where === "away") {
            await room.watch(target, me(), Date.now() + WATCH_MS);
            return { watching: true };
          }
        }
        const run = this.#runs.get(target) ?? (await this.#host(target));
        if (!run) return { refused: "unknown" };
        const watchers = this.#watchers.get(run.id) ?? new Map<string, number>();
        watchers.set(me(), Date.now() + WATCH_MS);
        this.#watchers.set(run.id, watchers);
        return { watching: true };
      },
    };
  }

  /**
   * Where one of the project is for a message, as the windows of this browser have it: in this
   * window ("here"); in another (also where this one has it too, and that one had it first); in
   * none, as the window that had it went away lately ("away"), or as none had it lately ("none"),
   * where this window takes it now that none can meanwhile, or another window just did ("tab").
   */
  async #whereIs(room: AgentRoom, id: string): Promise<"here" | "tab" | "away" | "none"> {
    const had = this.#runs.get(id);
    if (had && room.owns(id)) return "here";
    if (await room.held(id).catch(() => false)) return "tab";
    // Nobody has it yet: this window asked first.
    if (had) return "here";
    if (id.startsWith("mcp:")) return "none";
    const roster = await room.roster().catch(() => []);
    if (roster.some((entry) => entry.id === id && !entry.live)) return "away";
    return (await room.tryServe(id)) ? "none" : "tab";
  }

  /**
   * Gives a message to one of the project, wherever it is: in this window, in another of this
   * browser, left for one whose window went away, or read here from where it is kept.
   */
  async #route(to: string, mail: Mail): Promise<SendOutcome> {
    const tools = this.#options.tools;
    const room = this.#room;
    if (to.startsWith("mcp:")) {
      if (!room || tools?.cards().some((card) => card.id === to)) {
        return tools?.deliver(to, mail) ?? { refused: "unknown" };
      }
      const where = await this.#whereIs(room, to);
      return where === "tab" ? this.#postTo(room, to, mail, false) : { refused: "unknown" };
    }
    if (room) {
      const where = await this.#whereIs(room, to);
      if (where === "tab") return this.#postTo(room, to, mail, false);
      if (where === "away") return this.#postTo(room, to, mail, true);
    }
    const run = this.#runs.get(to) ?? (await this.#host(to));
    if (!run) return { refused: "unknown" };
    const outcome = this.#deliver(run, mail);
    // What was left for it while none had it, now that this window has it.
    if (room) void this.#claimFor(room, to);
    return outcome;
  }

  /**
   * Leaves a message for one of the project for the window that has it, and what that window said
   * came of it; for one whose window went away (`left`), for whoever opens it next.
   */
  async #postTo(room: AgentRoom, to: string, mail: Mail, left: boolean): Promise<SendOutcome> {
    const answer = left ? undefined : room.outcome(mail.id, ANSWER_MS);
    const posted = await room
      .post(postedOf(to, mail, left), { most: MAX_WAITING, repeatMs: REPEAT_MS })
      .catch((error: unknown) => {
        console.warn("A message for another window could not be left", error);
        return undefined;
      });
    if (posted === "full" || posted === "repeat") return { refused: posted };
    if (posted === undefined) return { refused: "unknown" };
    if (!answer) return { sent: "waits", until: "away" };
    return outcomeOf(await answer) ?? { sent: "waits", until: "tab" };
  }

  /** The window that has the project open in another window of this browser too, see `AgentPost`. */
  #enter(post: AgentPost, project: string): void {
    const room: AgentRoom = post.enter(project, {
      owned: (id, waited) => void this.#owned(room, id, waited),
      mail: (to) => void this.#claimFor(room, to),
      budget: () => this.#budgetMoved(),
      queued: (id) => this.#queued(room, id),
      wanted: (id, take) => void this.#wanted(room, id, take),
      gone: (id) => this.#goneElsewhere(room, id),
      resumed: () => this.#resumed(room),
    });
    this.#room = room;
    // What a conversation does changes with each step, and AI tools come and go: said again as
    // it changes, at most every two seconds.
    this.#roomTimer = setInterval(() => {
      this.#serveSoon();
      void this.#publish(room);
      void this.#followOthers(room);
    }, CARDS_MS);
    this.#serveSoon();
  }

  /** The other windows hear which ones this window has, once what goes on now settled. */
  #serveSoon(): void {
    if (!this.#room || this.#serving) return;
    this.#serving = true;
    queueMicrotask(() => {
      this.#serving = false;
      const room = this.#room;
      if (!room) return;
      const ids = [...this.#runs.values()].filter((run) => !run.gone).map((run) => run.id);
      for (const card of this.#options.tools?.cards() ?? []) ids.push(card.id);
      room.serve(ids);
      // What changed goes to the others soon, a few changes at once.
      if (this.#publishTimer === undefined) {
        this.#publishTimer = setTimeout(() => {
          this.#publishTimer = undefined;
          void this.#publish(room);
        }, PUBLISH_DELAY_MS);
      }
    });
  }

  /**
   * The list of conversations, where another window has one this window does not know of: one it
   * made, or named for the first time.
   */
  async #followOthers(room: AgentRoom): Promise<void> {
    const project = this.#project?.key;
    if (this.#room !== room || project === undefined) return;
    const roster = await room.roster().catch(() => []);
    const known = new Set(this.#snapshot.saved.map((saved) => saved.id));
    const fresh = roster.some(
      (entry) =>
        entry.live &&
        !known.has(entry.id) &&
        !entry.id.startsWith("mcp:") &&
        !this.#runs.has(entry.id),
    );
    if (!fresh) return;
    const saved = await this.#chats.list(project).catch(() => undefined);
    if (saved && this.#room === room && this.#project?.key === project) this.#set({ saved });
  }

  /** What this window says of the conversations and AI tools it has, for the other windows. */
  async #publish(room: AgentRoom): Promise<void> {
    if (this.#room !== room) return;
    const cards: { id: string; card: AgentCard }[] = [];
    for (const run of this.#runs.values()) {
      if (run.gone || run.conversation.getSnapshot().entries.length === 0) continue;
      cards.push({ id: run.id, card: this.#cardOf(run) });
    }
    for (const card of this.#options.tools?.cards() ?? []) cards.push({ id: card.id, card });
    await room.publish(cards).catch((error: unknown) => {
      console.warn("The other windows could not be told what this one has", error);
    });
  }

  /**
   * This window has one for the others now. One it had while another window had it first is read
   * again where nothing goes on in it here, as that window may have gone on with it: what this
   * window has of it is older then, and would go over what that one wrote.
   */
  async #owned(room: AgentRoom, id: string, waited: boolean): Promise<void> {
    const run = this.#runs.get(id);
    const project = this.#project?.key;
    if (run?.elsewhere) {
      run.elsewhere = false;
      this.#refresh();
    }
    // Nothing of what this tab had is written first: the other tab's is newer. Where something of
    // it waits to be written here, this tab's is newer, and stays as it is.
    if (
      waited &&
      run &&
      project !== undefined &&
      !this.#busy(run) &&
      !run.unsaved &&
      run.pending === undefined
    ) {
      await run.writing?.catch(() => {});
      const saved = await this.#chats.load(project, id).catch(() => undefined);
      // Something started in it meanwhile, or it went: as it is, then.
      if (
        saved &&
        this.#room === room &&
        this.#runs.get(id) === run &&
        !this.#busy(run) &&
        run.pending === undefined
      ) {
        const made = this.#startSaved(id, saved, run === this.#shown);
        // What people said in the tab that had it, while it came here, goes now.
        const [next, ...rest] = queuedOf(saved.queued);
        if (next) {
          this.#sendNext(made, next, rest);
        }
      }
    }
    await this.#claimFor(room, id);
  }

  /** Takes what waits for one this window has, and gives it to it, telling who sent what came of it. */
  async #claimFor(room: AgentRoom, to: string): Promise<void> {
    if (this.#room !== room || !room.owns(to)) return;
    const isTool = to.startsWith("mcp:");
    if (
      isTool ? !this.#options.tools?.cards().some((card) => card.id === to) : !this.#runs.has(to)
    ) {
      // It went from this tab a moment ago: it lets go of it now, and what waits for it waits for
      // whoever has it next.
      this.#serveSoon();
      return;
    }
    const posted = await room.claim(to).catch((error: unknown) => {
      console.warn("What waits for a conversation could not be taken", error);
      return [];
    });
    for (const each of posted) {
      // Taken here before: read once.
      if (this.#taken.has(each.id)) {
        void room.done([each.id]).catch(() => {});
        room.answer(each.id, { sent: "read" });
        continue;
      }
      this.#taken.add(each.id);
      if (this.#taken.size > TOOK_KEPT) {
        const [oldest] = this.#taken;
        if (oldest !== undefined) this.#taken.delete(oldest);
      }
      const mail = mailOf(each);
      if (!mail) {
        void room.done([each.id]).catch(() => {});
        room.answer(each.id, { refused: "unknown" });
        continue;
      }
      this.#claimed.add(mail.id);
      room.answer(each.id, this.#take(room, to, mail, each.left));
    }
  }

  /** A message another window left for one this window has: what comes of it, see `#deliver`. */
  #take(room: AgentRoom, to: string, mail: Mail, left: boolean): SendOutcome {
    // Taking none is also of the other windows: what one sent before people set it stays unread.
    if (this.#options.ai.getSnapshot().fromAgents === "no") {
      this.#settle([mail]);
      return { refused: "declines" };
    }
    if (to.startsWith("mcp:")) {
      this.#settle([mail]);
      return this.#options.tools?.deliver(to, mail) ?? { refused: "unknown" };
    }
    const run = this.#runs.get(to);
    if (!run || run.gone || run.elsewhere || this.#room !== room) {
      // It went meanwhile: the message waits for whoever has it next, as it was kept.
      this.#claimed.delete(mail.id);
      // Given back: this window may take it again, then as it is.
      this.#taken.delete(mail.id);
      void room.back([mail.id]).catch(() => {});
      return { sent: "waits", until: "away" };
    }
    const outcome = this.#deliver(run, mail, {
      left,
      stale: Date.now() - mail.at > FRESH_LEFT_MS,
    });
    // Read already, or not taken: done with. One that waits in the conversation stays kept until
    // it is read or answered.
    if (!run.inbox.includes(mail) && !run.fields.mail.includes(mail)) this.#settle([mail], run);
    return outcome;
  }

  /** Messages taken from the other tabs that a conversation is done with now: read, or answered. */
  #settle(mails: readonly Mail[], read?: Run): void {
    const ids = mails.map((mail) => mail.id).filter((id) => this.#claimed.delete(id));
    if (ids.length === 0) return;
    // Read into a conversation: done with once that is written, see `toSettle`.
    if (read) {
      read.toSettle.push(...ids);
      this.#room?.read(ids);
    } else void this.#room?.done(ids).catch(() => {});
  }

  /**
   * What waits in a conversation the tab lets go of waits for whoever has it next: those taken
   * from the other tabs as they were kept, the others left for it.
   */
  #handBack(run: Run): void {
    const waiting = [...run.inbox, ...run.fields.mail];
    run.inbox = [];
    if (run.fields.mail.length > 0) run.fields = { ...run.fields, mail: [] };
    const room = this.#room;
    if (!room || waiting.length === 0) return;
    const claimed = waiting.filter((mail) => this.#claimed.delete(mail.id));
    for (const mail of claimed) this.#taken.delete(mail.id);
    if (claimed.length > 0) void room.back(claimed.map((mail) => mail.id)).catch(() => {});
    for (const mail of waiting) {
      if (claimed.includes(mail)) continue;
      void room
        .post(postedOf(run.id, mail, true), { most: MAX_WAITING, repeatMs: 0 })
        .then((result) => {
          if (result === "full") console.warn("A message was dropped: 50 wait for it already");
        })
        .catch(() => {});
    }
  }

  /**
   * Another tab has one this tab has too, which it had first: here it is only to read. Where that
   * tab keeps it only for messages, it lets go of it for this one (`#wanted`).
   */
  #queued(room: AgentRoom, id: string): void {
    const run = this.#runs.get(id);
    if (!run || this.#room !== room) return;
    run.elsewhere = true;
    // What this tab would write of it is older than what that one writes.
    clearTimeout(run.saving);
    run.pending = undefined;
    room.want(id, false);
    this.#refresh();
  }

  /**
   * "在这里接着": the conversation shown, which another tab has, comes here once its turn there is
   * over; that tab keeps it only to read.
   */
  takeHere(): void {
    const run = this.#shown;
    if (run?.elsewhere) this.#room?.want(run.id, true);
  }

  /**
   * Another tab wants one this tab has: where this tab keeps it only for messages, or people there
   * asked for it (`take`), this tab lets go of it once its turn is over, and what waits for it
   * goes along. Where it is shown here, it stays here to read.
   */
  async #wanted(room: AgentRoom, id: string, take: boolean): Promise<void> {
    const run = this.#runs.get(id);
    // Held only a moment, to read it for a message: it goes.
    if (!run) {
      this.#serveSoon();
      return;
    }
    if ((run === this.#shown && !take) || run.handing || run.elsewhere) return;
    run.handing = true;
    // No turn starts here meanwhile (`#readyForMail`, `#after`, `#send`): once the one that runs is
    // over, and what it wrote is written, nothing goes on in it.
    const settled = () => !run.conversation.running && run.starting === 0;
    const gone = () => this.#room !== room || this.#runs.get(id) !== run || run.gone;
    for (;;) {
      if (!settled()) {
        await new Promise<void>((resolve) => {
          const stop = run.conversation.subscribe(() => {
            if (!settled()) return;
            stop();
            resolve();
          });
        });
      }
      if (gone()) {
        run.handing = false;
        return;
      }
      // What people queued meanwhile goes along, written with it: also what they queue while it is
      // written, written again then.
      const written = run.fields.queued;
      this.#saveSoon(run);
      await this.#flushRun(run);
      if (gone()) {
        run.handing = false;
        return;
      }
      if (settled() && run.fields.queued === written) break;
    }
    run.handing = false;
    if (run === this.#shown) {
      this.#handBack(run);
      if (run.fields.queued.length > 0) this.#update(run, { queued: [] });
      run.elsewhere = true;
      room.yieldTo(id);
      this.#refresh();
    } else {
      this.#retire(run);
      this.#refresh();
    }
  }

  /**
   * The page came back from the browser's cache after it went: what it had taken of the other tabs
   * went back as it went, and may be another tab's now. It keeps none of it, and takes again what
   * still waits.
   */
  #resumed(room: AgentRoom): void {
    if (this.#room !== room) return;
    const read: string[] = [];
    for (const run of this.#runs.values()) {
      const given = (mail: Mail) => this.#claimed.has(mail.id);
      // Taken again in a moment: not as the same words again.
      const recent = this.#recent.get(run.id);
      for (const mail of [...run.inbox, ...run.fields.mail]) {
        if (!given(mail)) continue;
        recent?.delete(`${mail.from.id}\n${mail.text}`);
        // Given back as the page went: taken again in a moment, then as it is.
        this.#taken.delete(mail.id);
      }
      run.inbox = run.inbox.filter((mail) => !given(mail));
      if (run.fields.mail.some(given)) {
        this.#update(run, { mail: run.fields.mail.filter((mail) => !given(mail)) });
      }
      // Read here already: nobody gets them again.
      read.push(...run.toSettle.splice(0));
    }
    this.#claimed.clear();
    if (read.length > 0) void room.done(read).catch(() => {});
    this.#serveSoon();
    for (const id of this.#runs.keys()) void this.#claimFor(room, id);
    this.#refresh();
  }

  /** Another tab deleted one this tab has: it stops, and nothing more of it is written or read. */
  #goneElsewhere(room: AgentRoom, id: string): void {
    const run = this.#runs.get(id);
    if (this.#room !== room) return;
    this.#forgetSince(id);
    if (run) {
      this.#runs.delete(id);
      run.gone = true;
      run.conversation.stop();
      clearTimeout(run.saving);
      run.pending = undefined;
      run.unwatch();
      for (const mail of [...run.inbox, ...run.fields.mail]) this.#claimed.delete(mail.id);
      if (run === this.#shown) {
        this.#shown = undefined;
        this.#start([], undefined, undefined);
      }
    }
    this.#set({ saved: this.#snapshot.saved.filter((saved) => saved.id !== id) });
    this.#refresh();
    this.#serveSoon();
  }

  /**
   * Another window counted a turn nobody was there for, or people said something there: what the
   * window shows follows, and what waited goes where that is so.
   */
  #budgetMoved(): void {
    if (!this.#held()) for (const run of this.#runs.values()) queueMicrotask(() => this.#wake(run));
    this.#refresh();
  }

  /**
   * A conversation of the project the window does not have, read from where it is kept and kept by
   * the window without being shown: for a message to it, or to be told when it is idle.
   */
  async #host(id: string): Promise<Run | undefined> {
    const project = this.#project?.key;
    if (project === undefined || !this.#snapshot.saved.some((each) => each.id === id)) {
      return undefined;
    }
    const saved = await this.#chats.load(project, id).catch(() => undefined);
    if (!saved || this.#project?.key !== project) return undefined;
    // Another call read it meanwhile.
    const had = this.#runs.get(id);
    if (had) return had;
    const run = this.#startSaved(id, saved, false);
    run.unopened = true;
    return run;
  }

  /**
   * Tells whoever asked that a conversation is idle now, with its last answer: each once, only
   * within the time they asked for, and as any message to them is (the settings, the same words,
   * how many wait).
   */
  async #toldIdle(run: Run): Promise<void> {
    const waiting = new Map(this.#watchers.get(run.id) ?? []);
    this.#watchers.delete(run.id);
    // Who asked in another window of this browser, or in one that went away since.
    const room = this.#room;
    if (room?.owns(run.id)) {
      for (const { watcher, until } of await room.watchers(run.id).catch(() => [])) {
        waiting.set(watcher, Math.max(until, waiting.get(watcher) ?? 0));
      }
    }
    if (waiting.size === 0) return;
    const now = Date.now();
    const watchers = [...waiting].filter(([, until]) => until > now).map(([id]) => id);
    if (this.#options.ai.getSnapshot().fromAgents === "no") return;
    const mail = (): Mail => {
      const text = lastAnswerOf(run.conversation.getSnapshot().entries);
      return {
        id: newChatId(),
        from: { ...this.#fromOf(run), idle: true },
        text,
        at: Date.now(),
        seal: newSeal(text),
      };
    };
    for (const id of watchers) await this.#route(id, mail());
  }

  /** Stops the task of a conversation: the one shown without an id. */
  stop(chat?: string): void {
    this.#runOf(chat)?.conversation.stop();
  }

  /** Stops the tasks of every conversation of the window. */
  stopAll(): void {
    for (const run of this.#runs.values()) run.conversation.stop();
  }

  /** Whether what a task changed can be taken back now, or done again. */
  undoState(task: string): "undo" | "redo" | undefined {
    const store = this.#project?.store;
    if (!store) return undefined;
    if (store.canUndoOrigin(aiTask(task))) return "undo";
    if (store.canRedoOrigin(aiTask(task))) return "redo";
    return undefined;
  }

  /** The tasks of the conversation of a task from that one on, the oldest first. */
  #tasksFrom(task: string): readonly string[] {
    const tasks = this.#runOfTask(task)?.conversation.tasks ?? [];
    const at = tasks.indexOf(task);
    return at < 0 ? [] : tasks.slice(at);
  }

  /**
   * Whether going back to before this turn would take something back: of this turn or a later
   * one of its conversation. Nothing else is ever taken back by it.
   */
  canGoBack(task: string): boolean {
    const store = this.#project?.store;
    return (
      store !== undefined && this.#tasksFrom(task).some((each) => store.canUndoOrigin(aiTask(each)))
    );
  }

  /**
   * What going back to before this turn would take back now: this turn and every later one of its
   * conversation, the AI's changes only. Turns that cannot go back are listed with why, where
   * they changed something; those already taken back, or that changed nothing, are not.
   */
  backPlan(task: string): BackPlan | undefined {
    const store = this.#project?.store;
    const tasks = this.#tasksFrom(task);
    if (!store || tasks.length === 0) return undefined;
    const plan = store.undoOrigins(tasks.map(aiTask), { dryRun: true });
    return this.#backPlanOf(task, tasks, plan);
  }

  #backPlanOf(from: string, tasks: readonly string[], plan: ManyUndoResult): BackPlan {
    const of = new Map(plan.ok ? plan.each.map(({ origin, result }) => [origin, result]) : []);
    const entries = this.#runOfTask(from)?.conversation.getSnapshot().entries ?? [];
    const rows: BackRow[] = [];
    for (const task of tasks) {
      const result = of.get(aiTask(task));
      const summary = this.#summaryOfTask(task, entries);
      if (result?.ok) {
        rows.push({
          task,
          places: placesOf(
            summary,
            result.patches.map(({ path }) => path),
          ),
          kept: placesOf(summary, result.kept),
        });
        continue;
      }
      const changed = placesOf(summary);
      if (result?.error.code === "undo-blocked") {
        rows.push({ task, places: changed, kept: 0, whyNot: result.error.obstacle ?? "changed" });
        continue;
      }
      // No log of it here: gone, or taken back already.
      const state = this.#options.undoStateOf?.(task);
      if (changed > 0 && state?.direction === undefined && state?.whyNot !== undefined) {
        rows.push({ task, places: changed, kept: 0, whyNot: state.whyNot });
      }
    }
    const going = rows.filter((row) => row.whyNot === undefined);
    return {
      from,
      rows,
      places: going.reduce((sum, row) => sum + row.places, 0),
      kept: going.reduce((sum, row) => sum + row.kept, 0),
      key: planKey(plan),
    };
  }

  /** What a turn did, as its card says. */
  #summaryOfTask(task: string, entries: readonly ChatEntry[]): TurnSummary {
    const group = groupsOf(entries).find(({ user }) => user.task === task);
    return summaryOf(group?.entries ?? []);
  }

  /**
   * Goes back to before a turn as `plan` said: takes back that turn and every later one of its
   * conversation, the newest first, each as its card would. Where what would go back now is not
   * what the plan said, nothing goes back and the outcome says what would now. The messages stay.
   */
  async backTo(plan: BackPlan): Promise<BackOutcome | undefined> {
    const store = this.#project?.store;
    const run = this.#runOfTask(plan.from);
    const tasks = this.#tasksFrom(plan.from);
    if (!store || tasks.length === 0) return undefined;
    const origins = tasks.map(aiTask);
    const many: ManyTakeBack | undefined = this.#options.takeBackMany
      ? await this.#options.takeBackMany(tasks, "undo", plan.key)
      : (() => {
          const now = store.undoOrigins(origins, { dryRun: true });
          if (planKey(now) !== plan.key) return { done: false, plan: now } as const;
          const going = now.ok
            ? now.each.filter(({ result }) => result.ok).map(({ origin }) => origin)
            : [];
          return { done: true, result: store.undoOrigins(going) } as const;
        })();
    this.#set({ undoTick: this.#snapshot.undoTick + 1 });
    if (!many) return undefined;
    if (!many.done) return { done: false, plan: this.#backPlanOf(plan.from, tasks, many.plan) };
    const each = many.result.ok ? many.result.each : [];
    const entries = run?.conversation.getSnapshot().entries ?? [];
    const all = run?.conversation.tasks ?? [];
    const failure = (task: string, error: CommandFailure) => ({
      task,
      turn: all.indexOf(task) + 1,
      error,
    });
    const taken: string[] = [];
    let places = 0;
    let failed: ReturnType<typeof failure> | undefined;
    for (const { origin, result } of each) {
      const task = origin.slice("ai:".length);
      if (result.ok) {
        taken.push(task);
        const paths = result.patches.map(({ path }) => path);
        places += placesOf(this.#summaryOfTask(task, entries), paths);
      } else {
        failed ??= failure(task, result.error);
      }
    }
    if (!many.result.ok) failed = failure(plan.from, many.result.error);
    return { done: true, places, taken, ...(failed && { failed }) };
  }

  /** Does again what going back to before a turn took back, the oldest first. */
  async redoBack(taken: readonly string[]): Promise<void> {
    const store = this.#project?.store;
    if (!store || taken.length === 0) return;
    if (this.#options.takeBackMany) await this.#options.takeBackMany(taken, "redo");
    else store.redoOrigins(taken.map(aiTask));
    this.#set({ undoTick: this.#snapshot.undoTick + 1 });
  }

  /** What was said and done in a task, where a conversation of the window has it. */
  entriesOf(task: string): readonly ChatEntry[] {
    const entries = this.#runOfTask(task)?.conversation.getSnapshot().entries;
    if (!entries) return NO_ENTRIES;
    let turns = this.#turns.get(entries);
    if (!turns) {
      turns = new Map(groupsOf(entries).map(({ user, entries: turn }) => [user.task, turn]));
      this.#turns.set(entries, turns);
    }
    return turns.get(task) ?? NO_ENTRIES;
  }

  /** What people asked for in a task of a conversation of the window, on one line. */
  labelOf(task: string): string | undefined {
    const entries = this.#runOfTask(task)?.conversation.getSnapshot().entries ?? [];
    const asked = entries.find((entry) => entry.role === "user" && entry.task === task);
    if (asked?.role !== "user") return undefined;
    const line = asked.text.replace(/\s+/g, " ").trim();
    return line.length > 40 ? `${line.slice(0, 39)}…` : line;
  }

  /**
   * The conversation of the window a task is of, by its id and title, where the window has one
   * that has it: for who changed something.
   */
  chatOfTask(task: string): { readonly id: string; readonly title: string } | undefined {
    for (const run of this.#runs.values()) {
      if (!run.conversation.tasks.includes(task)) continue;
      const summary = this.#snapshot.runs.find((each) => each.id === run.id);
      return { id: run.id, title: summary?.title ?? run.fields.title };
    }
    return undefined;
  }

  /** Takes back everything a task changed, in one step. What people changed since then stays. */
  async undoTask(task: string): Promise<void> {
    await this.#takeBack(task, "undo");
  }

  async redoTask(task: string): Promise<void> {
    await this.#takeBack(task, "redo");
  }

  /** Something of a task was taken back or done again, from its card or elsewhere, as with Ctrl+Z. */
  followUndo(): void {
    this.#set({ undoTick: this.#snapshot.undoTick + 1 });
  }

  async #takeBack(task: string, direction: "undo" | "redo"): Promise<void> {
    const store = this.#project?.store;
    if (!store) return;
    const { takeBack, undone } = this.#options;
    const origin = aiTask(task);
    if (takeBack) await takeBack(task, direction);
    else if (direction === "undo") undone(store.undoOrigin(origin));
    else while (store.canRedoOrigin(origin)) undone(store.redoOrigin(origin));
    this.followUndo();
  }
}

/** Resolves once no task runs in a conversation. */
function idleOf(conversation: Conversation): Promise<void> {
  return new Promise((resolve) => {
    if (!conversation.running) {
      resolve();
      return;
    }
    const stop = conversation.subscribe(() => {
      if (conversation.running) return;
      stop();
      resolve();
    });
  });
}

/** A turn in the list of "back to before this turn": what of it goes back, or why nothing can. */
export interface BackRow {
  readonly task: string;
  /** How many places go back, counted as its card does; for one that cannot, as many as it changed. */
  readonly places: number;
  /** How many places of it stay, because they were changed since. */
  readonly kept: number;
  readonly whyNot?: UndoWhyNot;
}

/** What "back to before this turn" would do now, see `ChatSession.backPlan`. */
export interface BackPlan {
  /** The turn it goes back to before. */
  readonly from: string;
  /** Each turn from that one on that has something to say, the oldest first. */
  readonly rows: readonly BackRow[];
  readonly places: number;
  readonly kept: number;
  /** What it was worked out from, see `planKey`. */
  readonly key: string;
}

/** What came of going back to before a turn, see `ChatSession.backTo`. */
export type BackOutcome =
  /** The project changed since the list was shown: nothing went back, and this is what would now. */
  | { readonly done: false; readonly plan: BackPlan }
  | {
      readonly done: true;
      /** How many places went back, counted as the cards do. */
      readonly places: number;
      /** The turns that went back, to do them again. */
      readonly taken: readonly string[];
      /** The first turn that did not go back although it should have, and why. */
      readonly failed?: {
        readonly task: string;
        /** Which turn of the conversation it is, from 1. */
        readonly turn: number;
        readonly error: CommandFailure;
      };
    };

const REASONING_LEVELS: ReadonlySet<string> = new Set(REASONING);

/** How many answers of the model a conversation has. */
const answersIn = (entries: readonly ChatEntry[]): number =>
  entries.reduce((count, entry) => count + (entry.role === "assistant" ? 1 : 0), 0);

/** A step of reasoning as kept, where it is one. */
function readReasoning(value: unknown): ReasoningLevel | undefined {
  return typeof value === "string" && REASONING_LEVELS.has(value)
    ? (value as ReasoningLevel)
    : undefined;
}

function isModelRef(value: unknown): value is ModelRef {
  const ref = value as Partial<ModelRef> | undefined;
  return typeof ref?.service === "string" && typeof ref.model === "string";
}

function isForkedFrom(value: unknown): value is ForkedFrom {
  const from = value as Partial<ForkedFrom> | undefined;
  return typeof from?.title === "string" && typeof from.turn === "number";
}

/** What an answer records of its pack, for people. */
export function noteOf(pack: ModelPack, by: PackNote["by"]): PackNote {
  return {
    name: pack.name,
    ...(pack.author && !pack.builtin && { author: pack.author.name }),
    ...(pack.builtin && { builtin: true }),
    by,
  };
}
