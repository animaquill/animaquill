import {
  clipOffset,
  clipStart,
  entryOf,
  INSTRUCTIONS_FILE,
  INSTRUCTIONS_START,
  ProjectStore,
  aiTask,
  buildRenderPlan,
  clipEnd,
  sceneSourceOf,
  startingFiles,
  withId,
  type ClipState,
  type ObjectRef,
  type OperationCall,
  type Origin,
  type ProjectState,
  type UndoResult,
  placeOfNote,
  madeSoundsOf,
  revisionOfFiles,
  soundFilesOf,
  type ProblemSet,
  type ProjectProblem,
  usesOf,
  type ResourceUse,
  objectKey,
  objectOfPath,
  type LatestChange,
  type Path,
  isFileBatch,
  type UndoPart,
  withProjectNotes,
  type MixPlan,
  type ShortClip,
  type CommandFailure,
  fontPath,
  fontsBefore,
  type BringFonts,
  type Size,
  type StaticInputs,
} from "@animaquill/core";
import type { Conversation as ChatConversation, AttachedImage } from "@animaquill/agent";
import {
  aiRelayOf,
  memoryChatImages,
  memoryKeys,
  type ChatImageStore,
  type ChatStore,
  type CoverStore,
  type Host,
  type LocalFolder,
  type ProjectLibrary,
  type ProjectSummary,
  type SettingsStore,
  type StoragePersistence,
} from "@animaquill/host";
import { isSameHash } from "@animaquill/media";
import type { SceneStatus, SceneSetup } from "@animaquill/render";
import type { SceneProblem } from "@animaquill/scene";
import { compare, formatTime, newFormat, parseTime, toSeconds } from "@animaquill/schema";
import {
  TOOLSET_VERSION,
  createToolset,
  formatAddress,
  mcpListHash,
  parseAddress,
  type BridgeWaiting,
  type ToolHost,
  type AiName,
} from "@animaquill/tools";
import type { TFunction } from "i18next";
import { appearWithCaptions } from "../captions/appear.ts";
import { CaptionEditor } from "../captions/editor.ts";
import {
  CaptionFiles,
  SUBTITLE_FILES,
  isSubtitleFile,
  type SubtitleFile,
  type SubtitlePlace,
} from "../captions/files.ts";
import { captionMessages } from "../captions/messages.ts";
import type { FrameShot } from "../chat/attachments.ts";
import { proposedIn } from "../chat/conversations.ts";
import { namesIn as chatNamesIn } from "../chat/names.ts";
import { ModelPacks } from "../chat/packs.ts";
import { ChatPointing } from "../chat/pointing.ts";
import { shortName, type ChatRef } from "../chat/refs.ts";
import { ChatSession, WITHHELD, type ChatHold } from "../chat/session.ts";
import { AiSettingsStore } from "../chat/settings.ts";
import { placesOf, summaryOf } from "../chat/summary.ts";
import type { Say } from "../chat/toolSummary.ts";
import { phaseOf } from "../chat/turn/work.ts";
import { livePhase } from "../chat/useLive.ts";
import { CodeDocuments, type CodePlace } from "../code/documents.ts";
import { CodeDrafts } from "../code/drafts.ts";
import { FileActions } from "../code/files.ts";
import { copyText } from "../app/copy-text.ts";
import { loadParts } from "../app/part-loader.ts";
import { ErrorReports, type ErrorReport } from "../diagnostics/errors.ts";
import { namesIn } from "../diagnostics/privacy.ts";
import {
  DiagnosticsRecorder,
  deviceFacts,
  type DiagnosticsReport,
} from "../diagnostics/recorder.ts";
import { pageGraphics } from "../graphics/page-graphics.ts";
import { ExportCompositor, exportCompositorOptions, withoutHung } from "../export/compositor.ts";
import { CoverMaker, canvasEncoder, type CoverShot } from "../export/cover.ts";
import { madeSoundSource } from "../export/made-sounds.ts";
import { StillExport, type StillFormat } from "../export/still.ts";
import { VideoExport } from "../export/video.ts";
import { workerMixer } from "../export/worker-mixer.ts";
import type { FolderTiming } from "../folder/session.ts";
import { commandFailedText, withClipNames } from "../i18n/failures.ts";
import { registerKeyframeActions } from "../keyframes/actions.ts";
import { connectionsFor, type Connection } from "../keyframes/connect.ts";
import { KeyframeEditor } from "../keyframes/editor.ts";
import {
  ToolBridge,
  browserRelayTrust,
  loopbackPermission,
  type BridgePage,
} from "../local-ai/bridge/bridge.ts";
import { BridgeExecutor } from "../local-ai/bridge/executor.ts";
import { SoundListens } from "../look/listens.ts";
import { FrameLooks } from "../look/looks.ts";
import { DecodeWorker } from "../media/decoder.ts";
import { chooseFiles } from "../media/choose-files.ts";
import type { Hasher } from "../media/hasher.ts";
import {
  MEDIA_FILES,
  MediaLibrary,
  type FilesToImport,
  type SoundChoice,
} from "../media/library.ts";
import { MadeSounds, SoundMaker } from "../media/sounds.ts";
import { MixLevels } from "../mixer/levels.ts";
import { MASTER_CLIP } from "../mixer/track-clip.ts";
import { registerOverlayActions } from "../overlay/actions.ts";
import { OverlayEditor } from "../overlay/editor.ts";
import { PositionNudge } from "../overlay/nudge.ts";
import { SceneHandles } from "../overlay/scene-handles.ts";
import { PreviewFrameRate } from "../preview/frame-rate.ts";
import { describeProblem, sceneClipName } from "../preview/problems.ts";
import { playedShare, PreviewQuality } from "../preview/quality.ts";
import { PreviewStatus } from "../preview/status.ts";
import { ProblemList, sceneProblem, type ListedProblem } from "../problems/list.ts";
import { OutputDifferences } from "../problems/output.ts";
import { ProjectEdits } from "../project/edits.ts";
import { PropertySections } from "../properties/collapsed.ts";
import { SceneRegistrations } from "../properties/registrations.ts";
import { TrialSession } from "../properties/trial.ts";
import { PropertyWriter } from "../properties/writer.ts";
import type { ProxyMaker } from "../proxy/maker.ts";
import { ProxyFiles, type ProxyProject } from "../proxy/proxies.ts";
import { ResourceHabits } from "../resources/habits.ts";
import { MissingFileWatch } from "../resources/missing-files.ts";
import { ResourcePages } from "../resources/pages.ts";
import { parseProjectResourceId, projectResourceId } from "../resources/project-resources.ts";
import { chooseCover, restoreAutoCover } from "../start/cover-choice.ts";
import { StartCovers } from "../start/covers.ts";
import { StartHabits } from "../start/habits.ts";
import {
  isScript,
  messageOf,
  nameFor,
  StartAsk,
  type AskSnapshot,
  type AskWords,
  type Script,
} from "../start/ask.ts";
import { coverOfExample } from "../start/example-cover.ts";
import {
  ExampleUnreachable,
  folderOfExample,
  StartExamples,
  type Example,
} from "../start/examples.ts";
import { KeepReminders } from "../start/keep-reminders.ts";
import { StartOrganizer } from "../start/organize.ts";
import { renameUnopened, type RenameOutcome } from "../start/rename.ts";
import { StartList } from "../start/start-list.ts";
import { SceneTemplates } from "../templates/scene-templates.ts";
import { FieldFocus } from "../properties/field-focus.ts";
import { objectSectionId } from "../properties/sections.ts";
import { registerTimelineActions } from "../timeline/actions.ts";
import { TimelineEditor } from "../timeline/editor.ts";
import { formatTimecode, frameAt, frameSeconds, frameTime } from "../timeline/frames.ts";
import type { ImportReport } from "../transfer/import.ts";
import { ProjectTransfer, formatSize } from "../transfer/transfer.ts";
import { ActionRegistry, type Action } from "./actions.ts";
import { Appearance } from "./appearance.ts";
import { Dialogs } from "./dialogs.ts";
import { Flag } from "./flag.ts";
import { followSelection } from "./follow-selection.ts";
import { InputMode } from "./input-mode.ts";
import { KeybindingService, isTextEntry } from "./keybindings.ts";
import { type Platform, formatCombo } from "./keys.ts";
import { LayoutController, type LayoutChoice, type LayoutPreset } from "./layout.ts";
import { NewProjectDraft, type NewFormat } from "./new-project.ts";
import { Notifications } from "./notifications.ts";
import { ProjectOpening } from "./opening.ts";
import { OperationLog, type Operation } from "./operations.ts";
import { CommandPalette } from "./palette.ts";
import { ISSUES, RELEASES, REPOSITORY, USER_GUIDE } from "./places.ts";
import { PanelRegistry, type PanelDefinition } from "./panels.ts";
import { ProjectFolders } from "./project-folders.ts";
import { PROJECT_GROUPS, ProjectNav, type ProjectPlace } from "./project-nav.ts";
import { ProjectSession, projectKeyOf } from "./session.ts";
import { readSetting } from "./settings.ts";
import { SETTINGS_GROUPS, SettingsNav, type SettingsPlace } from "./settings-nav.ts";
import { SwitchSetting } from "./switch-setting.ts";
import { ToolActivity, toolName } from "./tool-activity.ts";
import { UndoKeeper, type UndoAbout, type UndoState } from "./undo-keeper.ts";
import { keptByOf, tellTakenBack, type KeptBy } from "./undo-text.ts";
import { linkOf } from "../chat/refs.ts";
import { heldScenes, pageOpeningRecord, placeOfScene } from "../preview/opening-record.ts";
import { DrawingNotes, hasFontHere } from "../media/drawings.ts";
import { Hands } from "./hands.ts";
import { ClipPictures } from "../media/clip-pictures.ts";
import { CurrentPictures } from "../resources/current-pictures.ts";
import { AuditionOrigins, pictureOrigin } from "../audition/origins.ts";
import { Audition } from "../audition/player.ts";
import { AuditionAudio } from "../audition/sound.ts";
import { SourceMarksState } from "../audition/source-marks.ts";
import { droppedFiles, pictureFrom, pictureOnPage } from "../media/dropped.ts";
import {
  canTakeFileOf,
  fileProblemText,
  importNews,
  type FailedFile,
  type ImportReport as MediaReport,
} from "../media/import-report.ts";
import { askAboutLostSounds } from "../resources/lost-sounds.ts";
import { LibraryState, placeOfResource } from "../resources/library-state.ts";
import { operationText } from "../app/operation-text.ts";
import { changeLine } from "../chat/change-line.ts";
import { AiChanges } from "./ai-changes.ts";
import { LatestSteps, type AiStep, type BackChange } from "./latest.ts";
import { directionOf, type ChangeRow } from "../chat/change-rows.ts";
import { changeName } from "../chat/objectName.ts";
import { ElementBoxes } from "../overlay/element-boxes.ts";
import { reducedMotion } from "../theme/watch.ts";
import { AiPresence, clipMarksOn, isToolWorker, toolWorker } from "./ai-presence.ts";
import { InlineAsks } from "../chat/inline/asks.ts";
import { RecentColors } from "../color/recent-colors.ts";
import { askAbout, goToAnswer, selectedNow, subjectNow } from "./ai-menu.ts";
import { registerVoiceActions } from "../voice/actions.ts";
import { voiceMessages } from "../voice/messages.ts";
import { microphones } from "../voice/microphone.ts";
import { VoiceRecorder } from "../voice/recorder.ts";
import { VoiceScript } from "../voice/script.ts";
import { VoicePreferences } from "../voice/settings.ts";
import { clipLabelOf } from "../chat/find.ts";
import { Readiness } from "../preview/readiness.ts";
import { Checkup } from "../export/checkup.ts";
import { problemsIn } from "../export/issues.ts";
import { rangesOf, type ExportResult } from "../export/request.ts";
import type { PieceMixer } from "../export/sound.ts";
import { describeFailure, failureOfAny } from "../export/words.ts";
import { AiExports } from "../export/ai-exports.ts";
import { earsFor } from "../export/scene-troubles.ts";
import { ToolPresence } from "../local-ai/presence.ts";
import { clipName } from "../properties/names.ts";
import { nameOfTrack } from "../mixer/names.ts";
import type { WriteResult } from "../folder/assets.ts";
import { bringFontsTo, editorFonts, type FontShelf } from "../text/font-shelf.ts";
import { runWithFonts } from "../text/with-fonts.ts";
import { DEFAULT_FONT, type CatalogFont } from "@animaquill/fonts";
import { withShown } from "../preview/link.ts";
import { fontFileOf } from "../preview/scene-fonts.ts";
import { TextSizes } from "../text/sizes.ts";
import { withTyped, withTypedValues } from "../text/typed.ts";
import { TextTyping } from "../text/typing.ts";
import type { Row } from "../timeline/model.ts";
import { TextActions, registerTextActions } from "../text/actions.ts";
import { RecentFonts } from "../text/recent-fonts.ts";
import { SoundTemplates, soundFollows } from "../templates/sound-templates.ts";

/** The layout that comes first, see `layouts`, and that people who had others were told of it. */
const CREATE_LAYOUT = "create";
const CREATE_OFFERED_KEY = "layout.createOffered";
/** Files this large, together, are offered to go into a folder rather than into this browser. */
const LARGE_IMPORT_BYTES = 200_000_000;
/** How long "新建项目" waits to know where the last project went before it shows without it. */
const LAST_PLACE_WAIT_MS = 300;

export interface WorkbenchOptions {
  readonly host: Host;
  readonly t: TFunction;
  readonly version: string;
  /** Where the source of this build is, a web address. The repository of the editor without it. */
  readonly source?: string;
  readonly platform: Platform;
  readonly panels: readonly PanelDefinition[];
  readonly layouts: readonly LayoutPreset[];
  readonly compositorUrl: string;
  readonly sceneOrigins?: readonly string[];
  readonly sceneStage?: "plain";
  /** For tests: how long code gets to make a sound. */
  readonly soundLimitMs?: number;
  /** For tests: how long a project folder waits, see `FolderTiming`. */
  readonly folderTiming?: Partial<FolderTiming>;
  /** What finds out hashes of files in project folders, in a worker where the page has one. */
  readonly hasher?: Hasher;
  /**
   * What makes proxies, smaller copies of large videos for the preview, in a worker. Without it
   * there are none, as in tests that are not about them.
   */
  readonly proxyMaker?: ProxyMaker;
}

const MAX_REPORTED_CLIPS = 500;
/** How long problems of properties wait for more changes, so that a burst of them is one look. */
const PROPERTY_PROBLEMS_DELAY_MS = 150;
/** What the origin of an AI task starts with, see `aiTask`. */
const AI_PREFIX = "ai:";
/** How much of what AI said of a step an undo names, in characters. */
const MOST_SAID = 24;

function saveReport(report: unknown, name: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, undefined, 2)]));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replaceAll(":", "-")}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** How long a font can take before people hear that it is on its way. */
const FONT_WAIT_SAID_MS = 600;

/** The editor's frame, without any rendering, so that it can be tested on its own. */
export class Workbench {
  readonly t: TFunction;
  readonly version: string;
  readonly source: string;
  readonly panels = new PanelRegistry();
  readonly actions = new ActionRegistry();
  readonly notifications = new Notifications();
  readonly layout: LayoutController;
  readonly keybindings: KeybindingService;
  readonly palette: CommandPalette;
  /** What people used of the resources lately, and how they like each tab of them grouped. */
  readonly resourceHabits: ResourceHabits;
  /** What the clip people are at shows, for the small pictures of transitions and effects. */
  readonly currentPictures: CurrentPictures;
  /** Which groups of the properties tab people folded up, by the kind of clip. */
  readonly propertySections: PropertySections;
  readonly recentColors: RecentColors;
  /** The fonts people chose last. */
  readonly recentFonts: RecentFonts;
  /** Where people are in the assets tab, and whose details show in the properties. */
  readonly library = new LibraryState();
  /** What people marked of the files of the project to use, see `SourceMarksState`. */
  readonly sourceMarks = new SourceMarksState();
  /** Playing something of the project on its own, off the timeline. */
  readonly audition: Audition;
  /** Decodes what plays, on the timeline and on its own. */
  readonly decoder = new DecodeWorker();
  /** The files of the fonts that come with the editor. */
  readonly fonts: FontShelf = editorFonts;
  /** How large the boxes of texts are, for handles, the properties tab and AI. */
  readonly textSizes = new TextSizes((hash) =>
    fontFileOf(
      hash,
      async (own) => this.projects.media(this.session.getSnapshot().key ?? "").get(own),
      this.fonts,
    ),
  );
  /** The same by clip of the open timeline, with what is being tried or dragged on top. */
  readonly textBoxes = {
    of: (clip: string): Size | undefined => {
      const state = this.session.store?.getState();
      const { model } = this.timeline;
      const plan = state && model && buildRenderPlan(state, model.id);
      if (!plan) return undefined;
      const typed = this.typing.getTyped();
      const shown = withTypedValues(this.properties.getPreviewed(), typed);
      const { layers } = withShown(state, withTyped(state, plan, typed), shown);
      const layer = layers.find(({ id }) => id === clip);
      return layer && this.textSizes.sizeOf(layer);
    },
    subscribe: this.textSizes.subscribe,
    getVersion: this.textSizes.getVersion,
  };
  /** Typing into texts right on the picture. */
  readonly typing: TextTyping;
  /** Which characters the fonts have, once a project with texts asked for it. */
  #characters: StaticInputs["characters"];
  #charactersComing = false;
  /** They go where the files of the open project go, for a change that starts to use them. */
  readonly #bringFonts: BringFonts = bringFontsTo(this.fonts, {
    project: () => this.session.store,
    write: (font, file) => this.#writeFont(font, file),
  });
  #gotAhead = false;
  /** Which assets of the open project have no file, for the assets tab. */
  readonly missingFiles: MissingFileWatch;
  readonly dialogs = new Dialogs();
  readonly session: ProjectSession;
  readonly timeline: TimelineEditor;
  /** New scenes from templates, and the panel to pick one from. */
  readonly sceneTemplates: SceneTemplates;
  /** Music and sound effects that come with the editor. */
  readonly soundTemplates: SoundTemplates;
  /** The field of the properties the keyboard goes to next, for what was just made. */
  readonly fieldFocus = new FieldFocus();
  readonly captions: CaptionEditor;
  readonly captionFiles: CaptionFiles;
  /** Adding texts and giving them another look. */
  readonly text: TextActions;
  readonly trials: TrialSession;
  /** What changed the project lately, for the status bar, and taking it back from there. */
  readonly operations: OperationLog;
  /** Undo logs of AI tasks and batches of files, which last across reloads on this device. */
  readonly undo: UndoKeeper;
  /** What AI tasks and batches changed, thing by thing, and where that is now. */
  readonly changes: AiChanges;
  /** What Ctrl+Z takes back next, of people here and of AI in this window. */
  readonly latest: LatestSteps;
  /** The notice about what was taken back of an origin, which goes once it is in the project again. */
  readonly #undoNotices = new Map<Origin, number>();
  /**
   * What the notice about AI's work that undo took back stands for, while it is there: more of the
   * same task joins it, and what brings it back gives all of that back.
   */
  #aiUndone:
    | { readonly notice: number; readonly origin: Origin; readonly steps: readonly LatestChange[] }
    | undefined;
  readonly properties: PropertyWriter;
  readonly keyframes: KeyframeEditor;
  /** What scenes say about where the objects of their code are, for the handles on the picture. */
  readonly sceneHandles: SceneHandles;
  /** Where the elements of scenes are that AI is at. */
  readonly elementBoxes = new ElementBoxes();
  /** Where AI is in the project, and what it changed last: see `AiPresence`. */
  readonly presence: AiPresence;
  /** The handles on the picture of the preview. */
  readonly overlay: OverlayEditor;
  /** Moving what is selected on the picture with keys. */
  readonly nudge: PositionNudge;
  readonly #nudgeActions: ReadonlySet<string>;
  /** What people hold right now, which AI waits for. */
  readonly hands: Hands;
  readonly input: InputMode;
  readonly media: MediaLibrary;
  /** What scenes and images show on the timeline, see `ClipPictures`. */
  readonly clipPictures: ClipPictures;
  readonly sounds: MadeSounds;
  /** The revision of each scene whose code last ran in the preview, by scene. */
  readonly #ranScenes = new Map<string, string>();
  /** The scenes a check ran from their first frame to their last, by scene and revision. */
  readonly #checkedScenes = new Set<string>();
  readonly transfer: ProjectTransfer;
  readonly stills: StillExport;
  readonly videos: VideoExport;
  /**
   * Projects that are folders on this computer, where the browser can write folders: Chrome and
   * Edge. Elsewhere projects stay in the browser.
   */
  readonly projectFolders: ProjectFolders | undefined;
  /**
   * Smaller copies of large videos in a project folder, which the preview plays unless its quality
   * is full. Only where projects are folders.
   */
  readonly proxies: ProxyFiles | undefined;
  readonly diagnostics: DiagnosticsRecorder;
  /** Errors of the editor while this page is open, and whether people want to report them. */
  readonly errors: ErrorReports;
  readonly projects: ProjectLibrary;
  /** What the start page lists: the projects on this computer, see `StartList`. */
  readonly start: StartList;
  /** How people organise their projects on the start page, see `StartOrganizer`. */
  readonly organizer: StartOrganizer;
  /** How each view of the start page is sorted and shown, see `StartHabits`. */
  readonly startHabits: StartHabits;
  /** What people write on the start page to have a video made. */
  readonly ask: StartAsk;
  /** The projects that come with the editor, to look at and to start from. */
  readonly examples = new StartExamples();
  /** When people hear that their project is only in this browser. */
  readonly reminders: KeepReminders;
  /** The covers on the cards of the start page, see `StartCovers`. */
  readonly startCovers: StartCovers;
  /** Makes the cover of the open project while people leave it alone, see `CoverMaker`. */
  readonly covers: CoverMaker | undefined;
  readonly #address: Host["address"];
  /** The guide to the AI tools on this computer is open, see `openLocalAiGuide`. */
  readonly localAiGuide = new Flag();
  /** Whether the browser keeps what the editor stores, see `Host.persistence`. */
  readonly persistence: StoragePersistence | undefined;
  readonly #settings: Host["settings"];
  /** When the last export began, see `exporting` in the constructor. */
  #exportSince = 0;
  /** Where the page with the compositor is. A site of its own keeps it apart from the editor. */
  readonly compositorUrl: string;
  /** Where scenes run, which is never where the compositor is. */
  readonly sceneOrigins: readonly string[];
  /** Which of those are for scenes that play on their own. */
  readonly auditionOrigins: AuditionOrigins;
  readonly sceneStage: "plain" | undefined;
  readonly preview: PreviewStatus;
  /** How many frames the preview really shows while it plays. */
  readonly frameRate: PreviewFrameRate;
  /** How sharp the preview is drawn. Never what gets exported. */
  readonly previewQuality: PreviewQuality;
  /** Which stretches of the timeline do not play well, and what is to blame. */
  readonly readiness: Readiness;
  /** Everything that renders frames for AI, which takes from what plays meanwhile. */
  readonly #allLooks: FrameLooks[] = [];
  readonly problems: ProblemList;
  /** What the code of scenes registered when it ran, which is not in the project. */
  readonly registrations: SceneRegistrations;
  readonly code: CodeDocuments;
  /** What is open in the code tab: files, and two versions of one side by side. */
  readonly resourcePages: ResourcePages;
  readonly files: FileActions;
  readonly drafts: CodeDrafts;
  /** The AI services people set up, with their keys, which only this browser has. */
  readonly ai: AiSettingsStore;
  /** The model packs installed in this browser, see `ModelPacks`. */
  readonly packs: ModelPacks;
  /** The chat with AI in the browser, about the open project. */
  readonly chat: ChatSession;
  /** The frames AI looks at, which give way to people playing and exporting. */
  readonly looks: FrameLooks;
  /** The sound AI hears: mixed as the export mixes it, and measured. */
  readonly listens: SoundListens;
  /** Looks a video over before it is exported, see `Checkup`. */
  readonly checkup: Checkup;
  /** What the meters of the mixer show, as the preview plays. */
  readonly levels = new MixLevels();
  /** What AI tools on this computer do to the open project, through `animaquill mcp`. */
  readonly tools: ToolActivity;
  /** How those AI tools are getting on, as the status bar shows it. */
  readonly toolPresence = new ToolPresence();
  /** The editor's end of the AI tools on this computer, see `ToolBridge`. */
  readonly bridge: ToolBridge;
  /** Whether the editor connects to the AI tools on this computer by itself. */
  readonly autoConnect: SwitchSetting;
  /** People pressed 断开: nothing connects by itself until they connect again. */
  readonly toolsPaused: SwitchSetting;
  /** The steps of opening a project, one after the other, see `ProjectOpening`. */
  readonly opening: ProjectOpening;
  /** Whether new projects start with AGENTS.md, the instructions for AI. */
  readonly agentsFile: SwitchSetting;
  /** What the chat points at: the playhead, what is selected, and where its blocks go. */
  readonly pointing: ChatPointing;
  /** Asking AI beside what it is about, see `InlineAsks`; the menus have it from `ai-menu.ts`. */
  readonly asks: InlineAsks;
  /** The boxes of the chat that take the commands, the one people were in last at the end. */
  #composers: Partial<ComposeHandlers>[] = [];
  /** The browser was asked in this page whether the chat may tell people. */
  #askedToNotify = false;
  /** What runs the calls of AI tools on this computer, once there is one. */
  #toolSessions: BridgeExecutor | undefined;
  /** Whether the settings are open in this window, and where in them, see `SettingsNav`. */
  readonly settingsNav: SettingsNav;
  /** Where this browser keeps the covers of projects, for the project properties to show one. */
  readonly coverStore: CoverStore | undefined;
  /** Whether the project properties are open in this window, and where, see `ProjectNav`. */
  readonly projectNav: ProjectNav;
  /** What the project properties change, asked about first where it changes the picture. */
  readonly projectEdits: ProjectEdits;
  /** Records people's voice onto the timeline. */
  readonly voice: VoiceRecorder;
  readonly voicePreferences: VoicePreferences;
  /** What people read out while they record, which this window keeps for each project. */
  readonly voiceScript: VoiceScript;
  /** Whether the preview offers to make a proxy of a video that plays too slowly. */
  readonly proxyOffer: SwitchSetting;
  /** Whether a change that leaves a track without clips takes the track along, see `Tidying`. */
  readonly emptyTracks: SwitchSetting;
  /** The theme and the size of words of the editor. */
  readonly appearance: Appearance;
  /** The conversations this browser keeps, for the settings to say what they take. */
  readonly chatStore: ChatStore | undefined;
  /** Where the pictures of conversations are kept, for what they take and clearing them. */
  readonly chatImages: ChatImageStore | undefined;
  #changingProject = false;

  constructor(options: WorkbenchOptions) {
    const { host, t, version, platform, panels, layouts, compositorUrl } = options;
    this.t = t;
    this.version = version;
    this.source = options.source ?? REPOSITORY;
    const library = host.projects;
    this.projects = {
      list: () => library.list(),
      create: (project, state) => library.create(project, state),
      receive: (project) => library.receive(project),
      open: (id) => library.open(id),
      remove: (id, removing) => library.remove(id, removing),
      // The files of a project that is a folder are in the folder, see `FolderAssets`.
      media: (id) => this.projectFolders?.mediaFor(id) ?? library.media(id),
      toFolder: (id) => library.toFolder(id),
      copies: (id) => library.copies(id),
      dropCopies: (id, names) => library.dropCopies(id, names),
    };
    // An export reads each file of a project folder all through again: what goes out is what the
    // project says, whatever a kept hash says.
    const exporting: ProjectLibrary = {
      ...this.projects,
      media: (id) => this.projectFolders?.mediaFor(id, this.#exportSince) ?? library.media(id),
    };
    this.diagnostics = new DiagnosticsRecorder(version);
    this.ai = new AiSettingsStore(
      host.settings,
      host.keys ?? memoryKeys(),
      {
        saveFailed: () => this.notifications.push(t("ai.saveFailed")),
        keyFailed: () => this.notifications.push(t("ai.keyFailed")),
        headersLeftOut: () => this.notifications.push(t("ai.headersLeftOut")),
      },
      {
        cache: host.caches,
        relay: typeof document === "undefined" ? undefined : aiRelayOf(document, location.origin),
      },
    );
    this.packs = new ModelPacks(
      host.settings,
      { saveFailed: () => this.notifications.push(t("ai.packs.saveFailed")) },
      { memory: host.windowMemory },
    );
    let names: { state: unknown; keys: ReadonlySet<string>; found: Set<string> } | undefined;
    this.errors = new ErrorReports({
      version,
      recorder: this.diagnostics,
      origins: () =>
        typeof location === "undefined"
          ? []
          : [location.origin, new URL(compositorUrl, location.href).origin],
      secrets: () => {
        // An error can come every frame, and the project rarely changes that often.
        const state = this.session.store?.getState();
        const keys = this.ai.knownKeys;
        if (!names || names.state !== state || names.keys !== keys) {
          // Keys of AI services must never leave, whatever an error says.
          names = { state, keys, found: new Set([...namesIn(state), ...keys]) };
        }
        return names.found;
      },
      device: deviceFacts,
    });
    this.compositorUrl = compositorUrl;
    this.sceneOrigins = options.sceneOrigins ?? [];
    this.auditionOrigins = new AuditionOrigins(this.sceneOrigins);
    this.sceneStage = options.sceneStage;
    this.problems = new ProblemList({
      t,
      state: () => this.session.store?.getState(),
      describe: (clip) => this.keyframes.describe(clip),
      registered: (revision) => this.registrations.problemsOf(revision),
      characters: () => this.#characters,
      fix: (call) => this.#fix(call),
    });
    this.preview = new PreviewStatus(
      {
        problem: (clip, revision, problem, first) =>
          this.#noteSceneProblem(clip, revision, problem, first),
        stopped: (clip, status) => this.#noteStoppedScene(clip, status),
        revisions: (revisions) => this.problems.keepRevisions(revisions),
        arrived: (revision, lacked) => this.problems.noteArrived(revision, lacked),
        ran: (scene, revision) => this.#ranScenes.set(scene, revision),
        scene: (clip, status) => this.readiness.scene(clip, status),
        restarted: () => this.notifications.push(t("preview.restarted")),
      },
      pageOpeningRecord(),
    );
    this.layout = new LayoutController(
      host.settings,
      host.windowMemory,
      layouts,
      () => this.panels.types(),
      {
        restoreFailed: () => this.notifications.push(t("notice.layoutRestoreFailed")),
        saveFailed: () => this.notifications.push(t("notice.layoutSaveFailed")),
      },
    );
    this.keybindings = new KeybindingService(host.settings, this.actions, platform, {
      restoreFailed: () => this.notifications.push(t("notice.keybindingsRestoreFailed")),
      saveFailed: () => this.notifications.push(t("notice.keybindingsSaveFailed")),
    });
    let { layouts: choices, layout: current } = this.layout.getSnapshot();
    this.layout.subscribe(() => {
      const { active, layouts: now, layout } = this.layout.getSnapshot();
      this.keybindings.notePanel(active);
      if (layout !== current) {
        current = layout;
        // Once the timeline has the room it gets there: in the frame after the next.
        if (layout === "audio")
          requestAnimationFrame(() => requestAnimationFrame(() => this.timeline.showSoundRows()));
      }
      // The keys of layouts go by their place in the list.
      if (now !== choices) {
        choices = now;
        this.keybindings.refresh();
      }
    });
    this.settingsNav = new SettingsNav(host.windowMemory);
    // A service only looked at in the settings does not stay.
    const leave = () => {
      const { group } = this.settingsNav.getSnapshot();
      const there = this.settingsNav.isOpen && (group === "models" || group === "packs");
      if (!there) this.ai.dropUntouched();
    };
    this.settingsNav.subscribe(leave);
    this.settingsNav.shown.subscribe(leave);
    this.projectNav = new ProjectNav(host.windowMemory);
    this.proxyOffer = new SwitchSetting(host.settings, "proxyOffer", true);
    this.emptyTracks = new SwitchSetting(host.settings, "removeEmptyTracks", true);
    this.appearance = new Appearance(host.settings);
    this.agentsFile = new SwitchSetting(host.settings, "agentsFile", true);
    this.autoConnect = new SwitchSetting(host.settings, "localAi.autoConnect", false);
    this.toolsPaused = new SwitchSetting(host.settings, "localAi.paused", false);
    this.palette = new CommandPalette(host.settings, this.actions);
    this.resourceHabits = new ResourceHabits(host.settings);
    this.propertySections = new PropertySections(host.settings);
    this.recentColors = new RecentColors(host.settings);
    this.recentFonts = new RecentFonts(host.settings);
    this.startHabits = new StartHabits(host.settings);
    this.#address = host.address;
    this.persistence = host.persistence;
    this.#settings = host.settings;
    this.session = new ProjectSession(
      host.projects,
      host.address,
      {
        createFailed: () => this.notifications.push(t("notice.projectCreateFailed")),
        notFound: () => this.notifications.push(t("notice.projectNotFound")),
        openFailed: () => this.notifications.push(t("notice.projectOpenFailed")),
        tooNew: () => this.notifications.push(t("notice.projectTooNew")),
        damaged: () => this.notifications.push(t("notice.projectDamaged")),
        saveFailed: () => this.notifications.push(t("notice.projectSaveFailed")),
        saveRecovered: () => this.notifications.push(t("notice.projectSaveRecovered")),
      },
      {
        beforeOpen: (key) => this.#beforeOpen(key),
        startingFiles: () => this.startingFiles(),
        // For the other windows, which know neither the conversations nor the AI tools of this one.
        authorOf: (origin) => {
          const by = this.#aiNamed(origin);
          return by && { name: by.name, ...(by.kind && { kind: by.kind }) };
        },
      },
    );
    this.registrations = new SceneRegistrations(host.caches);
    let open = this.session.store;
    this.registrations.open(open && projectKeyOf(open));
    this.session.subscribe(() => {
      if (this.session.store !== open) {
        this.problems.clear();
        this.#ranScenes.clear();
        this.#checkedScenes.clear();
        this.library.forget();
        this.sourceMarks.forget();
      }
      open = this.session.store;
      this.registrations.open(open && projectKeyOf(open));
    });
    this.code = new CodeDocuments(
      this.session,
      {
        commandFailed: (failure) => this.notifications.push(commandFailedText(t, failure)),
        closedRemoved: (path) => this.notifications.push(t("code.closedRemoved", { path })),
      },
      {
        unsaved: (path) => this.#askAboutUnsaved(path),
        overwrite: (path) => this.#askAboutOverwriting(path),
      },
      runWithFonts(this.#bringFontsSaying(), (store) => this.session.store === store),
    );
    this.resourcePages = new ResourcePages(this.session, this.code);
    this.drafts = new CodeDrafts(this.session, this.code, host.drafts, {
      restored: (count) => this.notifications.push(t("code.draftsRestored", { count })),
      dropped: (count) => this.notifications.push(t("code.draftsDropped", { count })),
      readFailed: () => this.notifications.push(t("code.draftsReadFailed")),
      keepFailed: () => this.notifications.push(t("code.draftsKeepFailed")),
      keepRecovered: () => this.notifications.push(t("code.draftsKeepRecovered")),
    });
    this.files = new FileActions(
      this.session,
      this.code,
      (path, edit) => this.#showFile(path, edit),
      this.dialogs,
      this.notifications,
      t,
    );
    this.input = new InputMode(host.settings);
    this.media = new MediaLibrary(
      this.session,
      this.projects,
      {
        imported: (report) => this.#tellImport(report),
        failed: (file) => this.#tellFailedFile(file),
        confirmCopy: (name, bytes) =>
          this.dialogs.confirm({
            title: t("folder.copy.title", { name }),
            message: t("folder.copy.message", { size: formatSize(bytes) }),
            confirm: t("folder.copy.confirm"),
          }),
        otherKind: (name) => this.notifications.push(t("folder.asset.otherKind", { name })),
        losesSound: (asset, uses, canKeep) => this.askAboutLostSounds(asset, uses, canKeep),
      },
      compositorUrl,
      () => this.projectFolders?.assets(),
      (files) => this.#mayImport(files),
      this.preview.process,
    );
    const soundMaker = new SoundMaker({
      url: compositorUrl,
      setup: () => ({
        origins: this.sceneOrigins,
        retired: this.preview.retiredOrigins,
        last: pictureOrigin(this.sceneOrigins, this.preview.retiredOrigins),
        compositor: new URL(compositorUrl, location.href).origin,
        run: false,
        ...pageGraphics.forSetup(),
      }),
      onRetired: (origin) => this.preview.noteRetired(origin),
      process: this.preview.process,
    });
    this.sounds = new MadeSounds({
      session: this.session,
      projects: this.projects,
      run: soundMaker.run,
      messages: {
        problem: (sound, problem) => this.#noteSoundProblem(sound, problem),
        failed: (sound, reason) => {
          this.diagnostics.mark("sound.failed", { reason });
          this.notifications.push(
            t(`sound.failed.${reason}`, {
              name: this.#soundName(sound),
              interpolation: { escapeValue: false },
            }),
          );
        },
      },
      arrived: (file) => this.media.soundArrived(file),
      ...(options.soundLimitMs !== undefined && { limitMs: options.soundLimitMs }),
    });
    this.audition = new Audition({
      state: () => this.session.store?.getState(),
      sound: new AuditionAudio({
        project: () => {
          const { store } = this.session;
          return store && projectKeyOf(store);
        },
        media: async (hash) => {
          const { store } = this.session;
          return store && this.projects.media(projectKeyOf(store)).get(hash);
        },
        sounds: this.sounds,
        decoder: this.decoder,
        onProblem: () => this.diagnostics.mark("audition.sound"),
      }),
      quiet: () => this.timeline.pause(),
    });
    this.transfer = new ProjectTransfer({
      folders: host.folders,
      projects: exporting,
      session: this.session,
      dialogs: this.dialogs,
      notifications: this.notifications,
      t,
    });
    this.timeline = new TimelineEditor(this.session, host.windowMemory, host.settings, {
      commandFailed: (failure) => this.notifications.push(this.#timelineFailed(failure)),
      joinsRemoved: (count) => this.notifications.push(t("timeline.joinsRemoved", { count })),
      captionsRemoved: (count) => this.notifications.push(t("timeline.captionsRemoved", { count })),
      lockedLeft: (count) => this.notifications.push(t("timeline.lockedLeft", { count })),
      cannotSplit: (why) => this.notifications.push(t(`timeline.cannotSplit.${why}`)),
      lockedTracks: (rows) => {
        const [first] = rows;
        if (!first) return;
        const said = {
          name: nameOfTrack(t, first),
          count: rows.length,
          interpolation: { escapeValue: false },
        };
        this.notifications.push(
          t(rows.length > 1 ? "timeline.speed.lockedMore" : "timeline.speed.locked", said),
        );
      },
      noRoom: (_, goAlong) =>
        this.notifications.push(t("timeline.speed.noRoom"), {
          actions: [{ label: t("timeline.speed.goAlong"), run: goAlong }],
        }),
      clipsShort: (clips) => this.#sayShort(clips),
      rippleBlocked: (failure, onlyThese) =>
        this.notifications.push(this.#timelineFailed(failure), {
          actions: [{ label: t("timeline.rippleOnlyThese"), run: onlyThese }],
        }),
      soundName: (number) => t("sound.newName", { number }),
      soundWords: () => ({ duration: t("sound.param.duration"), seed: t("sound.param.seed") }),
      runTexts: (calls, then) => this.text.runTexts(calls, then),
    });
    this.text = new TextActions({
      timeline: this.timeline,
      store: () => this.session.store,
      run: runWithFonts(this.#bringFontsSaying(), (store) => this.session.store === store),
      failed: (failure) => this.notifications.push(commandFailedText(t, failure)),
      type: (clip) => this.typing.start(clip, { select: "all" }, { isNew: true }),
      watch: () => {
        const at = document.activeElement;
        return () => {
          const now = document.activeElement;
          // A text that came just before this one, with nothing typed in it, is not somewhere else.
          const isAtNew = this.typing.getSnapshot() !== undefined && !this.typing.isChanged;
          return now !== at && isTextEntry(now) && !isAtNew;
        };
      },
      captionTrack: () => this.captions.getSnapshot().track,
      locked: (unlock) =>
        this.notifications.push(t("text.captions.locked"), {
          actions: [{ label: t("captions.unlock"), run: unlock }],
        }),
    });
    this.sceneTemplates = new SceneTemplates({
      session: this.session,
      timeline: this.timeline,
      layout: this.layout,
      sections: this.propertySections,
      fields: this.fieldFocus,
      dialogs: this.dialogs,
      notifications: this.notifications,
      bringFonts: this.#bringFontsSaying(),
      t,
    });
    const runCaptions = runWithFonts(
      this.#bringFontsSaying(),
      (store) => this.session.store === store,
    );
    this.captions = new CaptionEditor({
      session: this.session,
      timeline: this.timeline,
      run: runCaptions,
      messages: captionMessages(t, this.notifications),
    });
    this.captionFiles = new CaptionFiles({
      t,
      session: this.session,
      timeline: this.timeline,
      captions: this.captions,
      run: runCaptions,
      notifications: this.notifications,
      saveFile: (file, name) => host.folders.saveFile(file, name),
      show: () => this.openCaptions(),
    });
    this.soundTemplates = new SoundTemplates({
      session: this.session,
      timeline: this.timeline,
      audition: this.audition,
      notifications: this.notifications,
      t,
    });
    this.voicePreferences = new VoicePreferences(host.settings);
    this.voiceScript = new VoiceScript(host.windowMemory, this.session);
    this.voice = new VoiceRecorder({
      session: this.session,
      timeline: this.timeline,
      media: this.media,
      takes: host.takes,
      preferences: this.voicePreferences,
      messages: voiceMessages(t, this.notifications),
      projectKeyOf,
      devices: microphones,
    });
    this.projectEdits = new ProjectEdits({
      t,
      dialogs: this.dialogs,
      notifications: this.notifications,
      store: () => this.session.store,
      playhead: () => {
        const model = this.timeline.getSnapshot().model;
        return (
          model && {
            timeline: model.id,
            seconds: frameSeconds(this.timeline.shownFrame, model.rate),
          }
        );
      },
      proxies: () =>
        [...(this.proxies?.getSnapshot().states.values() ?? [])].filter(
          ({ kind }) => kind === "ready" || kind === "making" || kind === "waiting",
        ).length,
      picture: (state, timeline, seconds) => this.#framePicture(state, timeline, seconds),
    });
    this.chatStore = host.chats;
    this.chatImages = host.chatImages;
    const readFile = () => this.#readFile();
    this.chat = new ChatSession({
      get readFile() {
        return readFile();
      },
      chats: host.chats,
      ai: this.ai,
      packs: this.packs,
      project: () => {
        const { store, key } = this.session.getSnapshot();
        return store && key !== undefined ? { store, key } : undefined;
      },
      subscribeProject: this.session.subscribe,
      selection: () => {
        const { model, selection, transition } = this.timeline.getSnapshot();
        if (!model) return undefined;
        return {
          timeline: model.id,
          playhead: formatTime(frameTime(this.timeline.frame, model.rate)),
          clips: [...selection],
          ...(transition && { transition }),
        };
      },
      problems: () => this.#problemsNow(),
      describe: (clip) => this.keyframes.describe(clip),
      trying: () => this.trials.getTried(),
      ranNow: (object, state) => this.#ranNow(object, state),
      scenesOff: (state) => this.#scenesOff(state),
      checkedNow: (object, state) => this.#checkedNow(object, state),
      found: (problems, seen) => this.problems.noteFound(problems, seen),
      playback: () => this.readiness.facts(),
      bringFonts: this.#bringFonts,
      textSizes: ({ layers }) => this.textSizes.ready(layers),
      problemInputs: () => this.#problemInputs(),
      undone: (result) => this.tellUndo(result),
      takeBack: (task, direction) => this.takeBackOrigin(aiTask(task), direction),
      takeBackMany: (tasks, direction, expected) =>
        this.undo.takeBackMany(tasks.map(aiTask), direction, expected),
      undoStateOf: (task) => this.undo.stateOf(aiTask(task)),
      // AI tools on this computer, as others the conversations see and send to.
      tools: {
        cards: () => this.#toolSessions?.cards() ?? [],
        deliver: (id, mail) => this.#toolSessions?.deliver(id, mail) ?? { refused: "unknown" },
      },
      // What a conversation does now, as the line of its work says it.
      doing: (conversation) => this.#doingOf(conversation),
      wentOn: (chat, conversation) => this.#followTurn(chat, conversation),
      // The other tabs of this browser that have the project open.
      ...(host.agentPost && { post: host.agentPost }),
      // An AI tool on this computer, by its name, for what others changed.
      whoIs: (origin) => this.#aiNamed(origin),
      held: () => this.hands.held(),
      memory: host.windowMemory,
      unsent: host.unsent,
      images: host.chatImages,
      shoot: (signal) => this.#shootFrame(signal),
      shotSize: () => this.ai.getSnapshot().shotSize ?? 1568,
      look: (request, sees, signal) => this.looks.look(request, sees, signal),
      run: (request, signal) => this.looks.run(request, signal),
      listen: (request, signal) => this.listens.listen(request, signal),
      exports: () => this.#aiExports(),
    });
    this.opening = new ProjectOpening({
      session: this.session,
      undoLoaded: (store) => this.undo.loaded(store),
      isFolder: (key) => this.projectFolders?.holds(key) === true,
    });
    this.opening.subscribe(() => {
      if (this.opening.getSnapshot().step !== "live") return;
      this.#getAhead();
      this.typing.restore();
    });
    this.tools = new ToolActivity({
      t,
      notifications: this.notifications,
      dialogs: this.dialogs,
      undo: (origin) => void this.takeBackOrigin(origin, "undo"),
      tallyOf: (origin) => this.changes.tallyOf(origin),
      projectKey: () => this.session.getSnapshot().key,
      describe: (clip) => this.keyframes.describe(clip),
    });
    this.presence = new AiPresence({
      view: () => {
        const { model } = this.timeline.getSnapshot();
        return {
          timeline: model?.id,
          seconds: model ? frameSeconds(this.timeline.frame, model.rate) : 0,
        };
      },
      labelOf: (worker, alone) => this.#aiName(worker, alone),
    });
    this.frameRate = new PreviewFrameRate(this.timeline);
    this.previewQuality = new PreviewQuality(host.settings, this.frameRate);
    this.readiness = new Readiness({
      project: () => this.session.store,
      state: () => this.session.store?.getState(),
      model: () => this.timeline.model,
      missing: () => this.missingFiles.getSnapshot(),
      // Full quality is the one that never plays a proxy.
      standsIn: (file) =>
        this.previewQuality.getSnapshot().choice !== "full" &&
        this.proxies?.standInFor(file) !== undefined,
      scale: () => playedShare(this.previewQuality.getSnapshot()),
      disturbed: () => {
        const { count, comparing } = this.trials.getSnapshot();
        const isRendering = (looks: FrameLooks) => looks.getSnapshot().kind === "rendering";
        return count > 0 || comparing || this.videos.busy || this.#allLooks.some(isRendering);
      },
    });
    const differences = new OutputDifferences({
      dialogs: this.dialogs,
      t,
      goTo: (problem) => this.goToProblem({ problem }),
      characters: () => this.#characters,
      clipsOf: async (state, query) => {
        const from = query.from ?? 0;
        const to = query.to ?? this.timeline.model?.duration ?? from;
        const controller = new AbortController();
        const answer = await this.listens.listen(
          { state, timeline: query.timeline, from, to, envelope: false, buckets: 1 },
          controller.signal,
        );
        return answer.ok ? answer.heard.clips.map((clip) => ({ from: from + clip.from })) : [];
      },
      seek: (timeline, seconds) => {
        const model = this.timeline.model;
        if (model?.id === timeline) this.timeline.goTo(frameAt(seconds, model.rate));
      },
    });
    this.stills = new StillExport({
      session: this.session,
      timeline: this.timeline,
      projects: exporting,
      folders: host.folders,
      projectFolder: () => this.projectFolders?.folderOpen,
      preview: this.preview,
      dialogs: this.dialogs,
      notifications: this.notifications,
      t,
      compositorUrl,
      sceneOrigins: this.sceneOrigins,
      sceneStage: this.sceneStage,
      differences,
    });
    const { localFolders } = host;
    this.videos = new VideoExport({
      session: this.session,
      timeline: this.timeline,
      projects: exporting,
      folders: host.folders,
      settings: host.settings,
      exports: host.exports,
      sounds: this.sounds,
      preview: this.preview,
      dialogs: this.dialogs,
      notifications: this.notifications,
      t,
      compositorUrl,
      sceneOrigins: this.sceneOrigins,
      sceneStage: this.sceneStage,
      differences,
      issues: (state, query) => {
        const listed = new Map(
          this.problems
            .getSnapshot()
            .problems.flatMap((each) => (each.problem ? [[each.problem, each] as const] : [])),
        );
        return problemsIn(state, [...listed.keys()], query).flatMap((problem) => {
          const { severity, origin, text } = listed.get(problem) as ListedProblem;
          return {
            severity,
            text: t("problems.export.line", {
              origin,
              text,
              interpolation: { escapeValue: false },
            }),
            go: () => this.goToProblem({ problem }),
          };
        });
      },
      projectFolder: () => this.projectFolders?.folderOpen,
      ...(localFolders && { localFolders }),
      chooseImage: () => this.media.chooseFile("image"),
      onDone: (result) => this.#exported(result),
      onAsked: () => this.#askToNotify(),
    });
    // What nobody went on with for long goes, whichever project it is of.
    void this.videos.cleanUp();
    this.looks = this.#frameLooks(host.chatImages);
    this.clipPictures = this.#clipPictures();
    this.currentPictures = this.#currentPictures();
    this.listens = new SoundListens({ mixer: this.#mixerOf });
    this.checkup = this.#outputCheckup(exporting);
    this.bridge = this.#toolBridge();
    this.projectFolders = host.localFolders
      ? new ProjectFolders({
          folders: host.localFolders,
          projects: host.projects,
          session: this.session,
          address: host.address,
          dialogs: this.dialogs,
          notifications: this.notifications,
          problems: this.problems,
          t,
          takeBack: (origin, direction) => this.undo.takeBack(origin, direction),
          ...(host.newProjectPlace && { place: host.newProjectPlace }),
          startingFiles: () => this.startingFiles(),
          changeProject: (next) => this.#changeProject(next),
          warnAboutCode: (report) => this.transfer.warnAboutCode(report),
          noteArrival: (report) => this.#noteImport(report),
          letGo: (id) => this.videos.letGoOfProject(id),
          showProblems: () => this.layout.openPanel("problems"),
          registrations: this.registrations,
          assetFiles: {
            useNewFile: (asset) => this.media.useNewFile(asset),
            usePlace: (asset, path) => this.media.usePlace(asset, path),
            filesChanged: (paths) => this.media.filesChanged(paths),
          },
          ...(options.hasher && { hasher: options.hasher }),
          ...(options.folderTiming && { timing: options.folderTiming }),
          ...(host.presence && { presence: host.presence }),
          // What closed windows left on a folder, which goes with what this browser kept of it.
          leftBehind: async (key: string) => [
            ...((await host.trials.holds?.(key)) ? ["trial"] : []),
            ...((await host.drafts.holds?.(key)) ? ["drafts"] : []),
          ],
          organizer: host.organizer,
          opening: this.opening,
        })
      : undefined;
    this.session.subscribe(() => this.projectFolders?.followSession());
    let shown: ProjectStore | undefined;
    this.session.subscribe(() => {
      const { store } = this.session.getSnapshot();
      this.tools.follow(store);
      if (store !== shown) this.toolPresence.reset();
      shown = store;
    });
    // People, the assistant and local MCP all change the open project, the same as people set it.
    const tidy = () =>
      this.session.store?.setTidying({ emptyTracks: this.emptyTracks.getSnapshot() });
    this.session.subscribe(tidy);
    this.emptyTracks.subscribe(tidy);
    tidy();
    this.start = new StartList({
      projects: host.projects,
      ...(this.projectFolders && host.localFolders && { records: host.localFolders.records }),
    });
    this.ask = new StartAsk({
      memory: host.windowMemory,
      ...(host.unsent && { unsent: host.unsent }),
      ...(host.unsentFiles && { files: host.unsentFiles }),
    });
    this.#focusOnOpen();
    followSelection(this.timeline, this.layout);
    this.#keepStoredOnceSaved();
    this.reminders = this.#keepReminders(host.settings);
    this.missingFiles = new MissingFileWatch(this.session, this.media, this.projectFolders);
    this.#keepPresence(host);
    this.organizer = new StartOrganizer({ organizer: host.organizer });
    this.startCovers = new StartCovers({ ...(host.covers && { covers: host.covers }) });
    this.coverStore = host.covers;
    this.covers = host.covers && this.#coverMaker(host.covers, library);
    this.#noteOpened();
    this.proxies =
      this.projectFolders && options.proxyMaker
        ? this.#proxiesOf(this.projectFolders, options.proxyMaker)
        : undefined;
    // Reading a large video for its hash takes the disk and a core for a while, which a recording of
    // how playing goes should know about.
    this.diagnostics.watch("hashing", {
      get: () => this.#hashing(),
      subscribe: (listener) => {
        const stops = [
          this.media.subscribe(listener),
          this.projectFolders?.subscribeProgress(listener),
        ];
        return () => {
          for (const stop of stops) stop?.();
        };
      },
    });
    // Making a proxy decodes a large video too, which it stops doing while something plays.
    const proxies = this.proxies;
    if (proxies) {
      this.diagnostics.watch("proxies", {
        get: () => {
          const { making, paused } = proxies.getSnapshot();
          return making !== undefined && !paused;
        },
        subscribe: (listener) => proxies.subscribe(listener),
      });
    }
    this.trials = new TrialSession(this.session, this.timeline, host.trials, host.settings, {
      commandFailed: (failure) => this.notifications.push(commandFailedText(t, failure)),
      overwrote: (count) => this.notifications.push(t("notice.trialOverwrote", { count })),
      discarded: (count) => this.notifications.push(t("notice.trialDiscarded", { count })),
      setAside: (count) => this.notifications.push(t("notice.trialSetAside", { count })),
      back: (count) => this.notifications.push(t("notice.trialBack", { count })),
      asideDropped: (count) => this.notifications.push(t("notice.trialAsideDropped", { count })),
      unsure: () => this.notifications.push(t("notice.trialUnsure")),
      restored: (count) => this.notifications.push(t("notice.trialRestored", { count })),
      dropped: () => this.notifications.push(t("notice.trialDropped")),
      readFailed: () => this.notifications.push(t("notice.trialReadFailed")),
      keepFailed: () => this.notifications.push(t("notice.trialKeepFailed")),
      keepRecovered: () => this.notifications.push(t("notice.trialKeepRecovered")),
    });
    this.#followReadiness();
    this.undo = new UndoKeeper({
      host: host.undo,
      session: this.session,
      describe: (origin) => this.#describeUndo(origin),
    });
    this.changes = new AiChanges({
      store: () => this.session.store,
      entriesOf: (origin) =>
        this.tools.batchOf(origin)
          ? this.tools.entriesOf(origin)
          : origin.startsWith(AI_PREFIX)
            ? this.chat.entriesOf(origin.slice(AI_PREFIX.length))
            : [],
    });
    this.operations = new OperationLog(this.session, this.undo, (clip) =>
      this.keyframes.describe(clip),
    );
    this.latest = new LatestSteps({
      session: this.session,
      trials: this.trials,
      takeBack: (origins, direction) => this.undo.takeBackLatest(origins, direction),
      again: (origin) => this.undo.takeBack(origin, "redo"),
      followed: (origin) => {
        this.#followUndo(origin);
        // What it said was taken back is not so any more, or not by what it would do again.
        const notice = this.#undoNotices.get(origin);
        if (notice !== undefined) this.notifications.dismiss(notice);
      },
      toldOwn: (result) => this.tellUndo(result),
      toldAi: (step) => this.#tellAiStep(step),
    });
    this.properties = new PropertyWriter(
      this.session,
      this.timeline,
      this.trials,
      {
        commandFailed: (failure) => this.notifications.push(commandFailedText(t, failure)),
        comparing: () => this.notifications.push(t("notice.comparing")),
        runFonts: (calls) => this.text.runTexts(calls),
      },
      (clip) => this.keyframes.describe(clip),
      (clip) => this.textBoxes.of(clip),
      (timeline, edits) => soundFollows(this.session.store?.getState(), timeline, edits),
    );
    this.keyframes = new KeyframeEditor(
      this.session,
      this.timeline,
      this.trials,
      this.properties,
      host.windowMemory,
      host.settings,
      t,
      {
        pasteTooEarly: () => this.notifications.push(t("notice.keysPasteTooEarly")),
        pasteNowhere: () => this.notifications.push(t("notice.keysPasteNowhere")),
        comparing: () => this.notifications.push(t("notice.keysComparing")),
        locked: () => this.notifications.push(t("notice.keysLocked")),
        notShown: () => this.notifications.push(t("notice.keysNotShown")),
        gone: () => this.notifications.push(t("notice.keysGone")),
      },
      this.registrations,
    );
    this.sceneHandles = new SceneHandles({
      tooMany: (clip, revision) =>
        this.preview.noteProblem(clip, revision, {
          kind: "api",
          code: "handles-flood",
          frame: 0,
        }),
    });
    const runTyped = runWithFonts(
      this.#bringFontsSaying(),
      (store) => this.session.store === store,
    );
    this.typing = new TextTyping({
      session: this.session,
      timeline: this.timeline,
      comparing: () => this.trials.getSnapshot().comparing,
      run: (store, calls, fonts) => runTyped(store, calls, {}, fonts),
      show: () => this.layout.openPanel("preview"),
      memory: host.windowMemory,
      messages: {
        failed: (failure) => this.notifications.push(commandFailedText(t, failure)),
        gone: ({ use, drop }) => {
          const id = this.notifications.push(t("typing.gone"), {
            stays: true,
            actions: [{ label: t("typing.restore"), run: use }],
            onGone: drop,
          });
          return () => this.notifications.dismiss(id);
        },
        aside: (mine, { use, drop }) => {
          const id = this.notifications.push(
            t("typing.aside", { text: mine, interpolation: { escapeValue: false } }),
            { stays: true, actions: [{ label: t("typing.mine"), run: use }], onGone: drop },
          );
          return () => this.notifications.dismiss(id);
        },
      },
    });
    const showTyped = () => this.typing.showTyped(this.captions.typed);
    this.captions.subscribeTyped(showTyped);
    this.captions.subscribe(showTyped);
    this.hands = new Hands(
      [
        () => this.typing.heldObjects,
        () => this.timeline.heldObjects,
        () => this.properties.heldObjects,
        () => this.keyframes.heldObjects,
        () => this.keyframes.inTimeline.heldObjects,
        () => this.code.heldObjects,
      ],
      () => this.timeline.model?.id,
    );
    this.overlay = new OverlayEditor({
      textSizes: this.textSizes,
      typing: this.typing,
      session: this.session,
      timeline: this.timeline,
      properties: this.properties,
      trials: this.trials,
      quality: this.previewQuality,
      handles: this.sceneHandles,
      preview: this.preview,
      ai: this.presence,
      elements: this.elementBoxes,
      registrations: this.registrations,
      describe: this.keyframes.describe,
      nameOf: (clip) => clipName(t, this.session.store?.getState(), clip),
      show: (clip, object) => this.fieldFocus.ask({ clip, section: objectSectionId(object) }),
      messages: { gone: () => this.notifications.push(t("notice.overlayGone")) },
    });
    this.nudge = new PositionNudge({
      session: this.session,
      timeline: this.timeline,
      properties: this.properties,
      trials: this.trials,
      describe: this.keyframes.describe,
      focused: () => this.overlay.focused,
    });
    this.pointing = new ChatPointing({
      session: this.session,
      timeline: this.timeline,
      keyframes: this.keyframes,
      library: this.library,
      code: this.code,
      t,
      agentHere: (id) =>
        id.startsWith("mcp:") ||
        this.chat.getSnapshot().saved.some((each) => each.id === id) ||
        this.chat.conversationOf(id) !== undefined,
    });
    this.#followLibrary();
    const { chat, ai } = this;
    this.asks = new InlineAsks({
      chat: {
        subscribe: chat.subscribe,
        get projectKey() {
          return chat.projectKey;
        },
        drafts: chat.drafts,
        attachments: chat.attachments,
        ask: (text, images, where) => chat.ask(text, images, where),
        askState: (ticket) => chat.askState(ticket),
        unask: (ticket) => chat.unask(ticket),
        askNow: (ticket) => chat.askNow(ticket),
        holdFor: (images, id) => chat.holdFor(images, id),
        conversationOf: (id) => chat.conversationOf(id),
        waiting: (task) => chat.getSnapshot().allApprovals.some((each) => each.task === task),
      },
      watchSetup: (listener) => {
        const stops = [
          ai.subscribe(listener),
          chat.subscribe(listener),
          this.settingsNav.shown.subscribe(listener),
        ];
        return () => {
          for (const stop of stops) stop();
        };
      },
      setUp: (why) => this.#setUpFor(why),
      settingUp: () => this.settingsNav.isOpen,
      selection: () =>
        ai.getSnapshot().carrySelection === false ? WITHHELD : this.chat.shownNow(),
      gone: (href) => this.pointing.stateOf(href) === "gone",
      later: (run, ms) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
    });
    this.session.subscribe(() => this.asks.refresh());
    this.#keepTrail();
    this.#keepPropertyProblems();
    this.#followChatForNotices();
    this.#showPresence();
    for (const panel of panels) this.panels.register(panel);
    appearWithCaptions(this.timeline, this.layout, host.windowMemory);
    this.#registerProjectActions();
    this.#registerSettingsActions();
    this.#registerCodeActions();
    this.#registerChatActions();
    this.#registerEditActions();
    this.#registerViewActions();
    this.#registerHelpActions();
    registerTimelineActions(
      this.actions,
      this.timeline,
      this.keyframes.inTimeline,
      () => this.sceneTemplates.open(),
      (kind) => this.typeNewText(kind),
      this.overlay.focus,
    );
    registerTextActions(this.actions, this.text);
    if (this.voice.isAvailable)
      registerVoiceActions(this.actions, this.voice, this.timeline, this.layout);
    // The box for a speed of their own is in the properties.
    this.timeline.speed.subscribeAsks(() => this.layout.openPanel("properties"));
    registerKeyframeActions(this.actions, this.keyframes, this.timeline, this.properties);
    this.#nudgeActions = registerOverlayActions(
      this.actions,
      this.nudge,
      this.overlay.focus,
      () => this.timeline.model !== undefined,
    );
  }

  /** The proxies of whatever project folder is open, see `ProxyFiles`. */
  #proxiesOf(folders: ProjectFolders, maker: ProxyMaker): ProxyFiles {
    const project = (): ProxyProject | undefined => {
      const { open } = folders.getSnapshot();
      const session = folders.session;
      const assets = folders.assets();
      const store = this.session.store;
      if (!open || !session || !assets || !store) return undefined;
      return {
        key: open.record.id,
        store,
        folder: session.folder,
        writes: open.snapshot.role === "writing",
        elsewhere: open.snapshot.role === "waiting",
        // What the project says about its videos holds once the folder was compared with it.
        compared: open.snapshot.compared,
        // Where the project says the file of a video is, while it is that file. Nothing that
        // looks for it shows as waiting: the preview does not wait for a proxy.
        async file(hash) {
          for (const asset of Object.values(store.getState().assets ?? {})) {
            if (asset.hash === undefined || !isSameHash(asset.hash, hash)) continue;
            const found = await assets.fileAt(asset.path);
            if (found.kind === "there" && isSameHash(found.hash, hash)) return found.file;
          }
          return undefined;
        },
      };
    };
    return new ProxyFiles({
      project,
      subscribe: (listener) => {
        const stops = [folders.subscribe(listener), this.session.subscribe(listener)];
        return () => {
          for (const stop of stops) stop();
        };
      },
      maker,
      playing: () => this.timeline.getSnapshot().playing,
      subscribePlaying: (listener) => this.timeline.subscribe(listener),
    });
  }

  /**
   * What people do goes in the black box: actions, tabs, the playhead, commands. Names and numbers
   * only. What commands were given stays out, because that is what people make.
   */
  #keepTrail(): void {
    const { diagnostics } = this;
    this.actions.watch((action, way) => diagnostics.mark("action", { id: action.id, way }, true));
    let active = this.layout.getSnapshot().active;
    this.layout.subscribe(() => {
      const now = this.layout.getSnapshot().active;
      if (now !== active && now !== undefined) diagnostics.mark("panel", { id: now });
      active = now;
    });
    let compositor = this.preview.getSnapshot().compositor;
    this.preview.subscribe(() => {
      const now = this.preview.getSnapshot().compositor;
      if (now !== compositor) diagnostics.mark("compositor", { state: now });
      compositor = now;
    });
    let frame = this.timeline.frame;
    this.timeline.subscribe(() => {
      const now = this.timeline.frame;
      if (now !== frame && !this.timeline.getSnapshot().playing) {
        diagnostics.mark("seek", { frame: now }, true);
      }
      frame = now;
    });
    let store: ProjectStore | undefined;
    let stopWatching: (() => void) | undefined;
    const follow = () => {
      if (this.session.store === store) return;
      stopWatching?.();
      store = this.session.store;
      diagnostics.mark("project", { open: store !== undefined });
      stopWatching = store?.watchCommands(({ commands, by, ok, dryRun, code, error }) => {
        // What people drag gets tried for every picture, and it may not fit on the way.
        if (dryRun && (ok || by === "user")) return;
        const [name] = commands;
        diagnostics.mark(
          "command",
          {
            name,
            by,
            ok,
            ...(commands.length > 1 && { count: commands.length }),
            ...(code !== undefined && { code }),
            ...(dryRun && { dryRun }),
          },
          true,
        );
        if (code === "threw") this.errors.capture("command", error, { commands });
      });
    };
    this.session.subscribe(follow);
    follow();
  }

  /**
   * What the project alone tells of its problems changes with the project and with what the scenes
   * registered. It is worked out after a moment, once for all that changed in between.
   */
  #keepPropertyProblems(): void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const drawings = new DrawingNotes({
      state: () => this.session.store?.getState(),
      file: async (hash) => {
        const { store: open } = this.session;
        return open && this.projects.media(projectKeyOf(open)).get(hash);
      },
      hasFont: hasFontHere,
      report: (problems) => this.problems.set.report("runtime", "drawings", problems),
    });
    const note = () => {
      timer = undefined;
      this.problems.update();
      drawings.update();
      this.#getCharacters();
    };
    const soon = () => {
      timer ??= setTimeout(note, PROPERTY_PROBLEMS_DELAY_MS);
    };
    let store: ProjectStore | undefined;
    let stop: (() => void) | undefined;
    const follow = () => {
      if (this.session.store === store) return;
      stop?.();
      store = this.session.store;
      stop = store?.subscribe(soon);
      soon();
    };
    this.session.subscribe(follow);
    follow();
    this.registrations.subscribe(soon);
    this.media.onRestored(soon);
    this.timeline.subscribe(soon);
  }

  /** What the problems of the project alone go by here, for tools that work them out. */
  #problemInputs(): StaticInputs {
    return {
      describe: (clip) => this.keyframes.describe(clip),
      registered: (revision) => this.registrations.problemsOf(revision),
      ...(this.#characters && { characters: this.#characters }),
    };
  }

  /** Which characters the fonts have is large: it loads once the project has texts, on its own. */
  #getCharacters(): void {
    const state = this.session.store?.getState();
    if (this.#characters || this.#charactersComing || !state) return;
    const hasTexts = Object.values(state.timelines).some(({ clips }) =>
      Object.values(clips).some(({ source }) => source.kind === "text"),
    );
    if (!hasTexts) return;
    this.#charactersComing = true;
    import("@animaquill/fonts/characters")
      .then((coverage) => {
        this.#characters = coverage.rangesOf;
        this.problems.update();
      })
      // Without a network it comes with another change, later.
      .catch(() => {})
      .finally(() => {
        this.#charactersComing = false;
      });
  }

  /**
   * Runs what fixes a problem, as one step, which undo takes back. The file of a font that it puts
   * into the project comes along first.
   */
  #fix(call: OperationCall): void {
    const { store } = this.session;
    if (!store) return;
    const run = runWithFonts(this.#bringFontsSaying(), (open) => this.session.store === open);
    void run(store, [call]).then((result) => {
      if (result && !result.ok) {
        this.notifications.push(commandFailedText(this.t, result.error));
      }
    });
  }

  /**
   * Gives the keys of a property another path, which is how keys that lost their object find one
   * again. One step, which undo takes back.
   */
  renameProperty(clip: string, from: string, to: string): boolean {
    const store = this.session.store;
    const timeline = this.timeline.model?.id;
    if (!store || timeline === undefined) return false;
    const renames = [{ owner: { clip }, from, to }];
    const result = store.execute({ type: "property.rename", params: { timeline, renames } });
    if (!result.ok) {
      this.notifications.push(commandFailedText(this.t, result.error));
    }
    return result.ok;
  }

  /** Media that ends before it has to now: which, by how much, and a way to where it ends. */
  /** Clips have the names there that people see on the timeline, and never their ids. */
  #timelineFailed(failure: CommandFailure): string {
    const { t, session, timeline } = this;
    const nameOf = (id: string) => {
      const box = timeline.model?.boxes.get(id);
      return box && clipName(t, session.store?.getState(), box.clip);
    };
    return commandFailedText(t, withClipNames(failure, nameOf));
  }

  #sayShort(clips: readonly ShortClip[]): void {
    const { t, timeline } = this;
    const [first] = clips.toSorted((a, b) => compare(parseTime(b.by), parseTime(a.by)));
    const model = timeline.model;
    const box = first && model?.boxes.get(first.id);
    if (!first || !model || !box) return;
    const seconds = Math.max(Number(toSeconds(parseTime(first.by)).toFixed(1)), 0.1);
    const said = {
      name: clipName(t, this.session.store?.getState(), box.clip),
      seconds,
      count: clips.length,
      interpolation: { escapeValue: false },
    };
    this.notifications.push(
      t(clips.length > 1 ? "timeline.speed.shortMore" : "timeline.speed.short", said),
      {
        actions: [
          {
            label: t("timeline.speed.locate"),
            run: () => {
              const now = timeline.model?.boxes.get(first.id);
              if (!now || !timeline.revealClip(first.id)) return;
              timeline.goTo(frameAt(now.end, model.rate));
            },
          },
        ],
      },
    );
  }

  /**
   * Asks where keys that nothing describes should go, and takes them there. Only properties that
   * can take them are on offer.
   */
  async connectProperty(clip: string, path: string): Promise<void> {
    const box = this.timeline.model?.boxes.get(clip);
    if (!box) return;
    const { t, keyframes } = this;
    const found = connectionsFor(keyframes.nodeOf(box.clip), box.clip, path, (node) =>
      keyframes.nameOfNode(node),
    );
    const words = { name: path, interpolation: { escapeValue: false } };
    if (found.length === 0) {
      await this.dialogs.confirm({
        title: t("keyframes.connect.title", words),
        message: t("keyframes.connect.none"),
        confirm: t("dialog.close"),
        noticeOnly: true,
      });
      return;
    }
    const answer = await this.dialogs.form({
      title: t("keyframes.connect.title", words),
      fields: [
        {
          id: "to",
          label: t("keyframes.connect.field"),
          options: found.map(({ path: id, label }) => ({ id, label })),
          value: (found[0] as Connection).path,
        },
      ],
      confirm: t("keyframes.connect.confirm"),
    });
    const to = answer?.["to"];
    if (to !== undefined) this.renameProperty(clip, path, to);
  }

  #clipName(clip: string): string {
    const box = this.timeline.model?.boxes.get(clip);
    return sceneClipName(box?.clip, this.session.store?.getState(), this.t);
  }

  /**
   * It goes on the list, which has room for all of it. Only the first one of a state of a scene is
   * worth interrupting people for, and not while they are looking at the list.
   */
  #noteSceneProblem(clip: string, revision: string, problem: SceneProblem, first: boolean): void {
    this.#markCodeProblem("scene.problem", problem);
    const { t } = this;
    const name = this.#clipName(clip);
    const shown = this.timeline.model;
    const source = shown?.boxes.get(clip)?.clip.source;
    // The same code fails the same way in every clip that shows it.
    const subject =
      source?.kind === "scene" && typeof source.scene === "string"
        ? { kind: "scene" as const, id: source.scene }
        : { kind: "clip" as const, id: clip, ...(shown && { timeline: shown.id }) };
    this.problems.noteScene(clip, revision, sceneProblem(problem, subject), name);
    if (!first || this.layout.getSnapshot().visible.has("problems")) return;
    const text = describeProblem(t, problem);
    const words = { name, text, interpolation: { escapeValue: false } };
    this.notifications.push(t("scene.problem", words));
  }

  #noteStoppedScene(clip: string, status: SceneStatus | undefined): void {
    if (status) {
      const { reason, phase } = status;
      this.diagnostics.mark("scene.stopped", { reason, phase });
    }
    if (!status) {
      this.problems.noteStopped(clip, undefined);
      return;
    }
    const shown = this.timeline.model;
    const { state, reason, message } = status;
    this.problems.noteStopped(
      clip,
      withId({
        source: "runtime",
        severity: "error",
        code: "scene-stopped",
        params: { state, ...(reason !== undefined && { reason }) },
        subject: { kind: "clip", id: clip, ...(shown && { timeline: shown.id }) },
        ...(message !== undefined && { detail: message }),
      }),
    );
  }

  /**
   * Lets people choose another file for an asset, or the file of one that is missing: in a project
   * folder one in it is used where it is, any other gets copied in, see `MediaLibrary.replaceFile`.
   * Resolves to whether the asset has the file now.
   */
  async replaceAssetFile(assetId: string): Promise<boolean> {
    const asset = this.session.store?.getState().assets?.[assetId];
    if (!asset) return false;
    const folders = this.projectFolders;
    let source: { readonly file: File } | { readonly path: string } | undefined;
    const placed = folders?.assets() ? await folders.pickFiles() : undefined;
    if (placed) {
      for (const file of placed.failed) this.#tellFailedFile(file);
      const [path] = placed.inside;
      const [file] = placed.files;
      source = path !== undefined ? { path } : file && { file };
    } else {
      const file = await this.media.chooseFile(asset.kind);
      source = file && { file };
    }
    if (!source) return false;
    const done = await this.media.replaceFile(assetId, source);
    if (done) folders?.checkAssetsSoon();
    return done;
  }

  /** What people want for the places that would play an asset without sound, see `MediaMessages`. */
  async askAboutLostSounds(
    assetId: string,
    uses: readonly ResourceUse[],
    canKeep: boolean,
  ): Promise<SoundChoice | undefined> {
    const state = this.session.store?.getState();
    if (!state) return undefined;
    const asset = state.assets?.[assetId];
    const name = asset?.name ?? asset?.path ?? assetId;
    const goTo = (use: ResourceUse) => void this.goToUse(use);
    const { t, dialogs } = this;
    return askAboutLostSounds({ t, dialogs, state, goTo }, { name, uses, canKeep });
  }

  /** The file of a missing asset is somewhere else in the project folder: the asset goes there. */
  async moveAssetTo(assetId: string, path: string): Promise<boolean> {
    const done = await this.media.usePlace(assetId, path);
    if (done) this.projectFolders?.checkAssetsSoon();
    return done;
  }

  /** Whether the assets tab lists a resource, which is where `revealResource` goes. */
  canRevealResource(id: string): boolean {
    return placeOfResource(id) !== undefined && this.panels.get("assets") !== undefined;
  }

  /** Whether a scene plays on its card as soon as the pointer rests there. */
  runsByItself(scene: string): boolean {
    const state = this.session.store?.getState();
    const source = state && sceneSourceOf(state, scene);
    return source !== undefined && this.preview.runsByItself(source);
  }

  /**
   * What a compositor has to know first that shows something on its own, see `AuditionScreen`: what
   * hung or took the page down does not run again before people play it. A scene has its `origins`
   * from `auditionOrigins`, whose order ends with the one where the small pictures run.
   */
  sceneSetup(origins = this.sceneOrigins): SceneSetup {
    const { runScenes, skip } = this.preview.getSnapshot();
    return {
      origins,
      retired: this.preview.retiredOrigins,
      last: undefined,
      compositor: new URL(this.compositorUrl, location.href).origin,
      run: runScenes,
      skip,
      hung: this.preview.hungScenes,
      ...(this.sceneStage && { stage: this.sceneStage }),
    };
  }

  /**
   * Opens the settings, at a place such as a service of AI from the chat, or where they were last.
   * A menu or the palette that opened them has closed by then.
   */
  openSettings(place?: SettingsPlace): void {
    this.palette.close();
    this.projectNav.close();
    this.localAiGuide.set(false);
    this.settingsNav.open(place);
  }

  /**
   * Opens the guide to the AI tools on this computer, over whatever
   * the window shows: from the settings, the chat, the palette and the help menu.
   */
  openLocalAiGuide(): void {
    this.palette.close();
    this.projectNav.close();
    this.settingsNav.close();
    this.localAiGuide.set(true);
  }

  /** Adds AGENTS.md to the open project, as a new project has it. */
  addInstructions(): boolean {
    return (
      this.projectEdits.run({
        type: "file.write",
        params: { path: INSTRUCTIONS_FILE, text: INSTRUCTIONS_START },
      })?.ok === true
    );
  }

  /** Writes what AI is told of this very project into its AGENTS.md, which is made where it is not. */
  setProjectNotes(notes: string): boolean {
    const files = this.session.store?.getState().files;
    const text = withProjectNotes(files?.[INSTRUCTIONS_FILE], notes);
    return (
      this.projectEdits.run({ type: "file.write", params: { path: INSTRUCTIONS_FILE, text } })
        ?.ok === true
    );
  }

  /** Opens AGENTS.md of the open project in the code tab. */
  openInstructions(): void {
    this.localAiGuide.set(false);
    this.projectNav.close();
    this.showCode(INSTRUCTIONS_FILE);
  }

  /** The files a new project starts with: AGENTS.md too, unless people turned that off. */
  startingFiles(): Readonly<Record<string, string>> {
    return this.agentsFile.getSnapshot() ? startingFiles() : {};
  }

  /** Shows a resource in the assets tab, wherever in it that is. */
  revealResource(id: string): void {
    if (!this.library.reveal(id)) return;
    this.layout.openPanel("assets");
  }

  /** The same for an asset of the open project. */
  revealAsset(asset: string): void {
    const { key } = this.session.getSnapshot();
    if (key !== undefined) this.revealResource(projectResourceId(key, "asset", asset));
  }

  /** The first of the assets that just came in is the one that is chosen, and on show. */
  chooseAssets([first]: readonly string[]): void {
    const { key } = this.session.getSnapshot();
    if (first !== undefined) this.library.reveal(projectResourceId(key ?? "", "asset", first));
  }

  /** Shows the details of a resource in the properties. */
  inspectResource(id: string): void {
    this.library.select(id);
    this.library.inspect(id);
    this.layout.openPanel("properties");
  }

  /**
   * What people chose last is what the properties are about: something on the timeline takes the
   * place of a resource. And what just came into the project is at the top of the newest ones.
   */
  #followLibrary(): void {
    let seen = this.timeline.getSnapshot();
    this.timeline.subscribeChoices(() => {
      const now = this.timeline.getSnapshot();
      const chose =
        now.selection !== seen.selection ||
        now.transition !== seen.transition ||
        now.track !== seen.track ||
        // Chosen once more, it is what people go back to from a resource.
        now.selection.size > 0 ||
        now.transition !== undefined ||
        now.track !== undefined;
      seen = now;
      if (chose) this.library.inspect(undefined);
    });
    // What `,` and `.` put on the timeline is what is chosen, as far as it is marked.
    const offer = () => {
      const { selected } = this.library.getSnapshot();
      const item = selected === undefined ? undefined : parseProjectResourceId(selected);
      const info =
        item?.kind === "asset" ? this.session.store?.getState().assets?.[item.id]?.info : undefined;
      const length = info?.duration === undefined ? undefined : toSeconds(parseTime(info.duration));
      this.timeline.chooseMedia(
        item && this.sourceMarks.pickOf({ kind: item.kind, id: item.id }, length),
      );
    };
    this.library.subscribe(offer);
    this.sourceMarks.subscribe(offer);
    let playing = false;
    this.timeline.subscribe(() => {
      const now = this.timeline.getSnapshot().playing;
      if (now && !playing) this.audition.stop();
      playing = now;
    });
    let store: ProjectStore | undefined;
    let known: ProjectState | undefined;
    let stop: (() => void) | undefined;
    const look = () => {
      const state = store?.getState();
      const key = this.session.getSnapshot().key;
      if (!state || state === known) return;
      const before = known;
      known = state;
      if (!before || key === undefined) return;
      const fresh = [
        ["asset", state.assets, before.assets] as const,
        ["scene", state.scenes, before.scenes] as const,
        ["sound", state.sounds, before.sounds] as const,
      ].flatMap(([kind, now, was]) =>
        now === was
          ? []
          : Object.keys(now ?? {})
              .filter((id) => !was || !Object.hasOwn(was, id))
              .map((id) => projectResourceId(key, kind, id)),
      );
      if (fresh.length > 0) this.resourceHabits.noteAdded(fresh);
    };
    const follow = () => {
      if (this.session.store === store) return;
      this.audition.stop();
      stop?.();
      store = this.session.store;
      known = store?.getState();
      stop = store?.subscribe(look);
    };
    follow();
    this.session.subscribe(follow);
  }

  /**
   * Goes to where a resource is used, on the timeline: the clip, or the transition or join that is
   * it. Only the timeline that the editor shows can be gone to. Resolves to whether it could.
   */
  goToUse(use: {
    readonly timeline: string;
    readonly clip?: string;
    readonly join?: string;
    readonly edge?: "enter" | "exit";
    /** An effect of a track of sound, or of the master: that one is selected, as in the mixer. */
    readonly track?: string;
    readonly master?: true;
  }): boolean {
    if (this.timeline.model?.id !== use.timeline) return false;
    if (use.master || use.track !== undefined) {
      const track = use.master ? MASTER_CLIP : (use.track as string);
      this.timeline.selectTrack(track);
      if (this.timeline.getSnapshot().track !== track) return false;
      this.layout.openPanel("properties");
      return true;
    }
    const shown = this.timeline.revealClip(use.clip ?? "", {
      ...(use.edge && { edge: use.edge }),
      ...(use.join !== undefined && { join: use.join }),
    });
    if (shown) this.layout.openPanel("timeline");
    return shown;
  }

  /**
   * Goes to where a problem is: a file of the project, the keys of a property of a clip, or what it
   * is about on the timeline.
   */
  goToProblem({
    file,
    line,
    column,
    problem,
  }: Pick<ListedProblem, "file" | "line" | "column" | "problem">): void {
    const subject = problem?.subject;
    const timeline = this.timeline.model;
    if (problem?.source === "properties" && subject?.kind === "clip") {
      if (!timeline?.boxes.has(subject.id)) return;
      this.timeline.selectOnly(subject.id);
      this.layout.openPanel("keyframes");
      return;
    }
    if (file !== undefined) {
      const place = line === undefined ? undefined : { line, ...(column && { column }) };
      if (!this.showCode(file, place)) {
        this.notifications.push(this.t("problems.notInProject", { file }));
      }
      return;
    }
    if (subject) this.goToObject(subject);
  }

  /**
   * Goes to an object of the project, as people see it: a clip or a join on the timeline, a marker
   * at its time, a file or the code of a scene, the first clip of a track. Only the timeline that
   * the editor shows can be gone to. Resolves to whether there was somewhere to go.
   */
  goToObject(subject: ObjectRef): boolean {
    const state = this.session.store?.getState();
    const timeline = this.timeline.model;
    if (!state) return false;
    if (subject.kind === "file") return this.showCode(subject.id);
    if (subject.kind === "scene") {
      const manifest = state.scenes[subject.id];
      return manifest ? this.showCode(`scenes/${subject.id}/${manifest.entry}`) : false;
    }
    const at = subject.kind === "timeline" ? subject.id : subject.timeline;
    if (at === undefined || timeline?.id !== at) return false;
    if (subject.kind === "clip") return this.goToUse({ timeline: at, clip: subject.id });
    if (subject.kind === "join") {
      const join = state.timelines[at]?.joins?.[subject.id];
      return join?.from === undefined
        ? false
        : this.goToUse({ timeline: at, clip: join.from, join: subject.id });
    }
    if (subject.kind === "marker") {
      const marker = state.timelines[at]?.markers[subject.id];
      if (!marker) return false;
      this.timeline.goTo(frameAt(toSeconds(parseTime(marker.time)), timeline.rate));
      this.layout.openPanel("timeline");
      return true;
    }
    // A track, or the whole timeline: the first clip of the track, or the timeline itself.
    const first =
      subject.kind === "track"
        ? Object.values(state.timelines[at]?.clips ?? {})
            .filter((clip) => clip.track === subject.id)
            .toSorted((a, b) => compare(clipStart(a), clipStart(b)))[0]
        : undefined;
    if (!first || !this.goToUse({ timeline: at, clip: first.id })) {
      this.layout.openPanel("timeline");
    }
    return true;
  }

  /**
   * From the list of files. Keys go by the panel in use, so a file that only gets shown leaves the
   * list in use, for going on with it. A new file is there to be written in.
   */
  #showFile(path: string, edit: boolean): void {
    this.showCode(path, edit ? { line: 1 } : undefined);
    if (!edit && this.layout.getSnapshot().visible.has("files")) this.layout.openPanel("files");
  }

  /**
   * Whether the code of a scene or a sound, as it is in `state`, ran in this window: a scene in the
   * preview, a sound when it was made for its clips.
   */
  #ranNow(
    object: { readonly kind: "scene" | "sound"; readonly id: string },
    state: ProjectState,
  ): boolean {
    if (object.kind === "scene") {
      const ran = this.#ranScenes.get(object.id);
      return ran !== undefined && ran === sceneSourceOf(state, object.id)?.revision;
    }
    const clips = Object.values(state.timelines).flatMap((timeline) =>
      Object.values(timeline.clips),
    );
    return clips.some((clip) => {
      if (clip.source.kind !== "sound" || clip.source.sound !== object.id) return false;
      const made = this.sounds.stateOf(clip)?.state;
      return made === "ready" || made === "failed";
    });
  }

  /** Whether a check ran it to its end as it is in `state`; a sound is made whole anyway. */
  #checkedNow(
    object: { readonly kind: "scene" | "sound"; readonly id: string },
    state: ProjectState,
  ): boolean {
    if (object.kind === "sound") return this.#ranNow(object, state);
    const revision = sceneSourceOf(state, object.id)?.revision;
    return revision !== undefined && this.#checkedScenes.has(`${object.id}\n${revision}`);
  }

  /** The problems of the project as it is at this moment, for the tools of AI. */
  #problemsNow(): ProblemSet {
    this.problems.dropFound();
    return this.problems.set;
  }

  /** What code of a scene did when it ran for AI goes where all problems of the project are. */
  #heardScene(scene: string, revision: string, problem: ProjectProblem | undefined): void {
    this.#ranScenes.set(scene, revision);
    if (!problem) return;
    this.problems.noteFound([
      { problem, holds: (state) => sceneSourceOf(state, scene)?.revision === revision },
    ]);
  }

  /** Makes a sound for a check: resolves to why it could not be made, or to nothing. */
  async #makeSound(
    state: ProjectState,
    sound: string,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const project = this.session.getSnapshot().key ?? "";
    const made = Object.keys(state.timelines)
      .flatMap((timeline) => madeSoundsOf(state, timeline))
      .filter((each) => each.sound === sound);
    for (const each of made) {
      const outcome = await this.sounds.whenMade(each, state, project, signal);
      if (outcome.state === "failed") return outcome.reason;
    }
    return undefined;
  }

  /** Which scenes the editor does not run, for AI, see `ToolHost.scenesOff`. */
  #scenesOff(state: ProjectState): ReturnType<NonNullable<ToolHost["scenesOff"]>> {
    const { runScenes, skip } = this.preview.getSnapshot();
    if (!runScenes) return { all: true, held: [] };
    return { all: false, held: heldScenes(state, skip) };
  }

  /** Whether the project that opens runs its scenes, which goes for that one only. */
  #withoutScenes = false;

  async #beforeOpen(key: string): Promise<void> {
    pageGraphics.watch();
    await this.preview.opening(key, { runScenes: !this.#withoutScenes });
  }

  /** Opens a project, the way `open` does, and runs none of its scenes until people say so. */
  async withoutScenes(open: () => Promise<unknown>): Promise<void> {
    this.#withoutScenes = true;
    try {
      await open();
    } finally {
      this.#withoutScenes = false;
    }
  }

  /** Takes the playhead to where a scene shows, by its `sceneKey`, and returns the clip with it. */
  showScene(key: string): string | undefined {
    const { model, frame } = this.timeline;
    const state = this.session.getSnapshot().store?.getState();
    const plan = model && state && buildRenderPlan(state, model.id);
    const place = plan && placeOfScene(plan, key, { frame, fps: model.rate.fps });
    if (!place) return undefined;
    // Or it is gone again before anybody saw it.
    this.timeline.pause();
    this.timeline.goTo(place.frame);
    return place.clip;
  }

  /** Asks AI in the chat why scenes took the page down: it is in the box, and people send it. */
  askAboutScenes(scenes: readonly { readonly id: string; readonly name: string }[]): void {
    const project = this.chat.projectKey;
    const id = this.chat.getSnapshot().id;
    this.layout.openPanel("chat");
    if (project === undefined || id === undefined) return;
    const names = scenes
      .map((scene) => linkOf({ label: scene.name, href: `aq://object/${scene.id}` }))
      .join("、");
    const text = this.t("preview.held.ask", { names, interpolation: { escapeValue: false } });
    // Pressed again, it is there already.
    if (!this.chat.drafts.read(project, id).includes(text))
      this.chat.drafts.restore(project, id, text);
    requestAnimationFrame(() => this.#compose("focus")?.());
  }

  /** The resource of the project that a clip shows, by its id; a colour or a caption has none. */
  resourceOfClip(clip: ClipState): string | undefined {
    const state = this.session.store?.getState();
    if (!state) return undefined;
    const source = clip.source as {
      readonly scene?: string;
      readonly sound?: string;
      readonly media?: { readonly asset?: string };
    };
    const project = state.manifest.id;
    if (source.scene !== undefined && state.scenes[source.scene])
      return projectResourceId(project, "scene", source.scene);
    if (source.sound !== undefined && state.sounds[source.sound])
      return projectResourceId(project, "sound", source.sound);
    const asset = source.media?.asset;
    return asset !== undefined && state.assets?.[asset]
      ? projectResourceId(project, "asset", asset)
      : undefined;
  }

  /** The file with the code of a scene, or of a sound that code makes, that a clip shows. */
  codeOfClip(clip: ClipState): string | undefined {
    const state = this.session.store?.getState();
    const id = this.resourceOfClip(clip);
    const of = id === undefined ? undefined : parseProjectResourceId(id);
    if (!state || !of || of.kind === "asset") return undefined;
    const manifest = of.kind === "scene" ? state.scenes[of.id] : state.sounds[of.id];
    return manifest && `${of.kind === "scene" ? "scenes" : "sounds"}/${of.id}/${manifest.entry}`;
  }

  openClipCode(clip: ClipState): void {
    const path = this.codeOfClip(clip);
    if (path !== undefined) this.showCode(path);
  }

  /** Shows what a clip is of in the assets tab, chosen, where people use it again or replace it. */
  showClipInAssets(clip: ClipState): void {
    const id = this.resourceOfClip(clip);
    if (id !== undefined) this.revealResource(id);
  }

  /** Resolves to whether the project has that file. */
  showCode(path: string, place?: CodePlace): boolean {
    const opened = this.code.open(path, place);
    if (opened) {
      this.resourcePages.showCode();
      this.layout.openPanel("code");
    }
    return opened;
  }

  /**
   * Opens a resource: the code of a scene or a sound in the code tab, the details of anything else,
   * also of a scene whose code is not there.
   */
  openResource(id: string): void {
    const project = parseProjectResourceId(id);
    const state = this.session.store?.getState();
    if (project && project.kind !== "asset" && state) {
      const manifest =
        project.kind === "scene" ? state.scenes[project.id] : state.sounds[project.id];
      const folder = project.kind === "scene" ? "scenes" : "sounds";
      if (manifest && this.showCode(`${folder}/${project.id}/${manifest.entry}`)) return;
    }
    this.inspectResource(id);
  }

  /**
   * Two versions of a file side by side in the code tab, read only, such as before and after
   * AI changed it. The same `id` opens the same tab again, with what it is given now.
   */
  compareCode(id: string, path: string, before: string, after: string): void {
    this.resourcePages.compare(id, path, before, after);
    this.layout.openPanel("code");
  }

  /** An import says all of this once. The list is where it can still be found afterwards. */
  #noteImport({ missing, damaged, skipped, lost, warnings }: ImportReport): void {
    const { t } = this;
    const origin = t("problems.origin.import");
    const said = (kind: "missing" | "damaged" | "skipped", names: readonly string[]) =>
      names.map((name) => ({
        severity: "warning" as const,
        text: t(`problems.import.${kind}`, { name, interpolation: { escapeValue: false } }),
        origin,
      }));
    this.problems.noteImport([
      ...lost.map((text) => ({ severity: "warning" as const, text, origin })),
      ...said("missing", missing),
      ...said("damaged", damaged),
      ...said("skipped", skipped),
      ...warnings.map(({ severity, message, file, path, code }) => ({
        severity,
        text: message,
        code,
        file,
        ...(path && { place: path }),
        origin,
      })),
    ]);
  }

  #askAboutUnsaved(path: string): Promise<"save" | "discard" | undefined> {
    const { t } = this;
    return this.dialogs.choose({
      title: t("code.unsavedTitle", { path }),
      message: t("code.unsavedMessage"),
      choices: [
        { id: "discard", label: t("code.discard"), kind: "danger" },
        { id: "save", label: t("code.save"), kind: "primary" },
      ],
    }) as Promise<"save" | "discard" | undefined>;
  }

  #askAboutOverwriting(path: string): Promise<"overwrite" | "theirs" | undefined> {
    const { t } = this;
    return this.dialogs.choose({
      title: t("code.overwriteTitle", { path }),
      message: t("code.overwriteMessage"),
      choices: [
        { id: "theirs", label: t("code.takeTheirs") },
        { id: "overwrite", label: t("code.overwrite"), kind: "danger" },
      ],
    }) as Promise<"overwrite" | "theirs" | undefined>;
  }

  /** Resolves to false when people would rather stay with what they typed. */
  async #settleCode(): Promise<boolean> {
    const count = this.code.unsaved.length;
    if (count === 0) return true;
    const { t } = this;
    const answer = await this.dialogs.choose({
      title: t("code.leaveTitle", { count }),
      message: t("code.unsavedMessage"),
      choices: [
        { id: "discard", label: t("code.discard"), kind: "danger" },
        { id: "save", label: t("code.saveAll"), kind: "primary" },
      ],
    });
    if (answer === undefined) return false;
    if (answer === "save") return this.code.saveAll();
    this.code.discardAll();
    return true;
  }

  #soundName(sound: string): string {
    return this.session.store?.getState().sounds[sound]?.name ?? this.t("timeline.kind.sound");
  }

  /**
   * Something went wrong with the code of a project. Only its kind goes in the black box: what it
   * says and where comes from that code, which is what people make.
   */
  #markCodeProblem(
    kind: "scene.problem" | "sound.problem",
    { kind: type, code }: SceneProblem,
  ): void {
    this.diagnostics.mark(kind, { type, ...(code !== undefined && { code }) });
  }

  #noteSoundProblem(sound: string, problem: SceneProblem): void {
    this.#markCodeProblem("sound.problem", problem);
    const state = this.session.store?.getState();
    const codeOf = (now: ProjectState) => revisionOfFiles(now, soundFilesOf(now, sound)).join("\n");
    const code = state && codeOf(state);
    this.problems.noteFound([
      {
        problem: sceneProblem(problem, { kind: "sound", id: sound }),
        holds: (now) => codeOf(now) === code,
      },
    ]);
    const words = { name: this.#soundName(sound), interpolation: { escapeValue: false } };
    const text = describeProblem(this.t, problem);
    this.notifications.push(this.t("scene.problem", { ...words, text }));
  }

  async load(): Promise<void> {
    await Promise.all([
      this.appearance.load(),
      this.layout.load(),
      this.keybindings.load(),
      this.palette.load(),
      this.resourceHabits.load(),
      this.propertySections.load(),
      this.recentColors.load(),
      this.recentFonts.load(),
      this.startHabits.load(),
      this.ask.load(),
      this.reminders.load(),
      this.timeline.load(),
      this.keyframes.load(),
      this.voicePreferences.load(),
      this.input.load(),
      this.previewQuality.load(),
      this.proxyOffer.load(),
      this.emptyTracks.load(),
      this.agentsFile.load(),
      // 断开 first: it connects as soon as it hears that it may by itself.
      this.toolsPaused.load().then(() => this.autoConnect.load()),
      this.trials.load(),
      this.ai.load(),
      this.packs.load(),
    ]);
    void this.#offerCreateLayout(this.#settings);
    void this.bridge.start();
    // For the help menu, which has them wherever people are.
    void this.examples.load();
    // An address of a project folder opens as one once the page is there, see `resume`.
    if (!(await this.projectFolders?.restore())) await this.session.restore();
    this.#readExampleFromAddress();
    await this.#openForAiFromAddress();
  }

  /**
   * Asks the browser to keep what the editor stores until people clear it (`persistence`), once,
   * the first time something of a project was saved here: what people made is worth keeping by
   * then, and the browser asks people right after they did something (Firefox shows a question).
   * Where it said no, the settings say so ("存储和数据"), where people can ask again.
   */
  #keepStoredOnceSaved(): void {
    const persistence = this.persistence;
    if (!persistence || persistence.wasAsked()) return;
    let was = this.session.getSnapshot().save;
    const stop = this.session.subscribe(() => {
      const now = this.session.getSnapshot().save;
      const saved = was === "saving" && now === "saved";
      was = now;
      if (!saved) return;
      stop();
      void persistence
        .persisted()
        .then((kept) => kept || persistence.wasAsked() || persistence.persist())
        .catch(() => {});
    });
  }

  /**
   * Before large files come into a project that is only in this browser, which has only so much room:
   * people can put the project into a folder first, where the files go then. Resolves to whether
   * they come in.
   */
  async #mayImport(files: readonly File[]): Promise<boolean> {
    if (!this.projectFolders || !this.isOnlyHere) return true;
    const bytes = files.reduce((sum, { size }) => sum + size, 0);
    if (bytes <= LARGE_IMPORT_BYTES) return true;
    const { t } = this;
    for (;;) {
      const answer = await this.dialogs.choose({
        title: t("keep.large.title", { size: formatSize(bytes) }),
        message: t("keep.large.message"),
        choices: [
          { id: "here", label: t("keep.large.here") },
          { id: "folder", label: t("keep.large.folder"), kind: "primary" },
        ],
      });
      // Where they chose no folder after all, they can still say what to do with the files.
      if (answer !== "folder") return answer === "here";
      if (await this.moveToFolder()) return true;
    }
  }

  /** Whether there is anything in the video yet. */
  #hasClips(): boolean {
    const timelines = Object.values(this.session.store?.getState().timelines ?? {});
    return timelines.some(({ clips }) => Object.keys(clips).length > 0);
  }

  /** Says when a project that is only in this browser is worth putting somewhere safer. */
  #keepReminders(settings: SettingsStore): KeepReminders {
    const { t, notifications, session } = this;
    let shown: number | undefined;
    const reminders = new KeepReminders({
      settings,
      session,
      isOnlyHere: () => this.isOnlyHere,
      isShowing: () => notifications.getSnapshot().some(({ id }) => id === shown),
      remind: (moment) => {
        // It goes by itself: it can lie on the properties, and the title bar says it all the time.
        const id = notifications.push(t(`keep.remind.${moment}`), {
          actions: [
            {
              label: t(this.projectFolders ? "keep.toFolder" : "keep.download"),
              run: () => void this.keepOpenProject(),
            },
          ],
        });
        shown = id;
        return () => notifications.dismiss(id);
      },
    });
    this.projectFolders?.subscribe(() => {
      if (!this.isOnlyHere) reminders.settled();
    });
    return reminders;
  }

  /** Whether this browser can write folders: projects are folders then, see `projectFolders`. */
  get canFolders(): boolean {
    return this.projectFolders !== undefined;
  }

  /**
   * What starts once the page is there to ask people things: opening the project folder that the
   * address asks for, which can need people to say something, see `ProjectFolders.resume`; what AI
   * tools ask for; and an example. Where the address asks for no project, the example shows that it
   * is on its way before the page is painted at all.
   */
  async resume(): Promise<void> {
    await this.projectFolders?.resume();
    await this.#askToOpen();
    await this.#openAskedExample();
  }

  /** Reads files in the folder of the open project for AI, while it has one on this computer. */
  #readFile(): ((path: string) => Promise<Uint8Array | undefined>) | undefined {
    const { key } = this.session.getSnapshot();
    const folder = key === undefined ? undefined : this.#folderOf(key);
    if (!folder) return undefined;
    return async (path) => {
      try {
        return await folder.read(path);
      } catch (error) {
        if (error instanceof Error && "reason" in error && error.reason === "missing") return;
        throw error;
      }
    };
  }

  /** The folder of the open project, where it is one and its folder is there. */
  #folderOf(key: string): LocalFolder | undefined {
    const folders = this.projectFolders;
    const open = folders?.getSnapshot().open;
    return open?.record.id === key ? (folders?.session?.folder ?? open.record.folder) : undefined;
  }

  /**
   * "新建项目": in this browser, or in a folder people choose, see `NewProjectDraft`. The dialog stays
   * until the project is there: where people chose no folder after all, or it cannot go there, what
   * they filled in is still in it.
   */
  async newProject(): Promise<void> {
    const folders = this.projectFolders;
    // Where the last one went, unless finding out takes long, as on a network.
    const last = await Promise.race([
      folders?.lastPlace(),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), LAST_PLACE_WAIT_MS)),
    ]);
    const isOpen = () => this.dialogs.getSnapshot()?.kind === "newProject";
    const draft = new NewProjectDraft({
      name: this.t("project.defaultName"),
      ...(last && { folder: last }),
      make: async (name, format, folder) => {
        if (folder && folders) {
          const made = await folders.createNamed(name, folder, format);
          if (made === "made" && isOpen()) this.dialogs.answer(undefined);
          return made === "elsewhere" ? "elsewhere" : made === "made";
        }
        const made = (await this.#createHere(name, format)) !== "failed";
        if (made && isOpen()) this.dialogs.answer(undefined);
        return made;
      },
    });
    for (;;) {
      await this.dialogs.newProject({ draft });
      // Something else took its place, as a word on why it cannot go there: then it is asked again.
      if ((await draft.made()) !== false) return;
    }
  }

  /**
   * A project in this browser. The browser is asked to keep what it stores: the title bar says for
   * as long as it is so that the project is only here, see `KeepStatus`. "stayed" where people would
   * rather not leave the project they have open.
   */
  async #createHere(name: string, format?: NewFormat): Promise<"made" | "stayed" | "failed"> {
    const { persistence } = this;
    if (persistence && !persistence.wasAsked())
      void persistence
        .persisted()
        .then((kept) => kept || persistence.persist())
        .catch(() => {});
    let outcome: "made" | "stayed" | "failed" = "stayed";
    await this.#changeProject(async () => {
      outcome = (await this.session.create(name, format)) ? "made" : "failed";
    });
    return outcome;
  }

  /**
   * Moves a project of this browser into a folder that people choose, the open one unless said,
   * where the browser can write folders: see `ProjectFolders.moveToFolder`. Resolves to whether it
   * moved.
   */
  async moveToFolder(id = this.session.key): Promise<boolean> {
    if (id === undefined || !this.projectFolders) return false;
    return this.projectFolders.moveToFolder(id);
  }

  /**
   * Puts the open project, which is only in this browser, somewhere safer: into a folder people
   * choose, or where the browser cannot write folders, as a file to download. Has to be called right
   * after people did something: the browser asks for a folder only then.
   */
  async keepOpenProject(): Promise<void> {
    if (this.projectFolders) await this.moveToFolder();
    else await this.exportProject();
  }

  /**
   * Makes a project of what people wrote on the start page, in this browser, so that nothing stands
   * between them and it: no folder, no name, no AI that has to be set up first. Their words are in
   * the box of the chat from the moment the project is open, and go to AI by themselves where one is
   * there to take them, asked for a plan first. With `local`, an AI tool on this computer is to do
   * it: the words stay in the box, and the guide to those tools opens, which has them to copy.
   */
  async startFromAsk({ local = false } = {}): Promise<void> {
    const { t } = this;
    let handOver: ((send: boolean) => Promise<void>) | undefined;
    const { files } = this.ask.getSnapshot();
    const make = async (asked: AskSnapshot) => {
      let scripts: readonly Script[];
      try {
        scripts = await Promise.all(
          asked.files
            .filter(isScript)
            .map(async (file) => ({ name: file.name, text: await file.text() })),
        );
      } catch (error) {
        console.warn("A script could not be read", error);
        this.notifications.push(t("start.ask.unreadable"));
        return false;
      }
      const name = nameFor(asked.text, asked.files) ?? t("project.defaultName");
      if ((await this.#createHere(name, newFormat(asked.shape, "30"))) !== "made") return false;
      handOver = this.#putInChat(asked, scripts);
      return handOver !== undefined;
    };
    // A tool takes a project with nothing said yet: people say it there.
    await this.ask.start(make, { evenBlank: local });
    if (!handOver) return;
    if (local) this.openLocalAiGuide();
    await handOver(!local);
    this.ask.forgetFiles(files);
  }

  /**
   * Puts what people asked for in the box of the chat of the project that just opened. What comes
   * back brings the files in, and sends it where it is to: undefined where there is no chat to put
   * it in.
   */
  #putInChat(
    asked: AskSnapshot,
    scripts: readonly Script[],
  ): ((send: boolean) => Promise<void>) | undefined {
    const { chat, t } = this;
    const project = chat.projectKey;
    const { id } = chat.getSnapshot();
    if (project === undefined || id === undefined) return undefined;
    const plain = { interpolation: { escapeValue: false } } as const;
    const words: AskWords = {
      length: (seconds) =>
        t(seconds < 60 ? "start.ask.about.seconds" : "start.ask.about.minutes", {
          count: seconds < 60 ? seconds : seconds / 60,
        }),
      assets: (list) => t("start.ask.about.assets", { list, ...plain }),
      script: (name) => t("start.ask.about.script", { name, ...plain }),
    };
    const written = messageOf(asked, scripts, [], words);
    chat.drafts.write(project, id, written);
    // One that was kept with the words can be gone from the services since.
    const { model } = asked;
    if (model && this.ai.serviceOf(model.service)?.enabled.includes(model.model))
      chat.chooseModel(model);
    chat.setPlanFirst(true);
    this.layout.openPanel("chat", { focus: "unlessInUse" });
    return async (send) => {
      const files = asked.files.filter((file) => !isScript(file));
      const ids = await this.media.importFiles(files);
      const isMine = (text: string) =>
        chat.projectKey === project &&
        chat.getSnapshot().id === id &&
        chat.drafts.read(project, id) === text;
      // People went on with it meanwhile, or somewhere else: it is theirs to send.
      if (!isMine(written)) return;
      const assets = this.session.store?.getState().assets ?? {};
      const refs = ids.map((asset) => ({
        label: t("chat.refs.asset", { name: shortName(assets[asset]?.name ?? asset), ...plain }),
        href: formatAddress({ kind: "object", id: asset, timeline: undefined }),
      }));
      const message = messageOf(asked, scripts, refs, words);
      chat.drafts.write(project, id, message);
      if (!send) return;
      // A file that did not come in is said already: people see to that first.
      if (ids.length < files.length || (await chat.holdFor([])) !== undefined || !isMine(message))
        return;
      chat.drafts.clear(project, id);
      await chat.send(message);
    };
  }

  /** A copy of an example or a template, as a project of its own, which opens. */
  async openExample(example: Example): Promise<void> {
    const id = await this.#bringInExample(example);
    if (id !== undefined) await this.openProject(id);
  }

  /** Resolves to the project made of an example, or undefined where people heard why there is none. */
  async #bringInExample(example: Example): Promise<string | undefined> {
    // Along with the project: nothing shows that people wait once its files are in.
    const picture = this.coverStore && coverOfExample(example);
    let report: ImportReport | undefined;
    try {
      report = await this.transfer.importFrom(folderOfExample(example));
    } catch (error) {
      if (!(error instanceof ExampleUnreachable)) throw error;
      console.warn("The example could not be reached", error);
      this.#sayExampleUnreachable(() => this.openExample(example));
    }
    if (!report) return undefined;
    const cover = await picture;
    if (cover)
      await this.coverStore?.put(report.id, cover).catch((error: unknown) => {
        console.warn("The cover of the example could not be kept", error);
      });
    return report.id;
  }

  #sayExampleUnreachable(again: () => Promise<void>): void {
    this.notifications.push(this.t("start.example.unreachable"), {
      // The address is gone by then, and without the list the start page has no example to click.
      stays: true,
      actions: [{ label: this.t("start.example.again"), run: () => void again() }],
    });
  }

  /** The example the address asks for, by its id: see `resume`. */
  #askedExample: string | undefined;

  /** A link to an example, as the home page has them (`/?example=<id>`). What AI tools ask for goes first. */
  #readExampleFromAddress(): void {
    if (typeof location === "undefined") return;
    const { searchParams } = new URL(location.href);
    const id = searchParams.get("example");
    if (id === null) return;
    if (id !== "" && !searchParams.get("open")) this.#askedExample = id;
    else this.#forgetExampleInAddress();
  }

  #forgetExampleInAddress(): void {
    if (typeof location === "undefined") return;
    const url = new URL(location.href);
    if (!url.searchParams.has("example")) return;
    url.searchParams.delete("example");
    history.replaceState(history.state, "", url);
  }

  /**
   * Opens the example of the address as a click on it does. The address keeps it while it is on its
   * way, so that people who reload a slow page still get it, and forgets it once there is a project
   * of it or there will be none: reloading never makes a second one.
   */
  async #openAskedExample(): Promise<void> {
    const id = this.#askedExample;
    this.#askedExample = undefined;
    if (id === undefined) return;
    let project: string | undefined;
    try {
      const example = await this.#findExample(id);
      project = example && (await this.#bringInExample(example));
    } finally {
      this.#forgetExampleInAddress();
    }
    if (project !== undefined) await this.openProject(project);
  }

  /** An example by its id, with a dialog while the list of them comes, or why there is none. */
  async #findExample(id: string): Promise<Example | undefined> {
    const { t } = this;
    const waiting = this.dialogs.progress({
      title: t("start.example.opening"),
      cancel: t("dialog.cancel"),
      stopping: t("transfer.stopping"),
    });
    const { signal } = waiting;
    const stopped = new Promise<"stopped">((resolve) => {
      signal.addEventListener("abort", () => resolve("stopped"), { once: true });
    });
    const found = await Promise.race([this.examples.find(id), stopped]);
    // The dialog of the import takes its place, with no gap in which the start page shows.
    if (typeof found === "object") return found;
    waiting.close();
    if (found === "stopped") this.notifications.push(t("transfer.importCancelled"));
    else if (found === "missing") this.notifications.push(t("start.example.missing"));
    else
      this.#sayExampleUnreachable(async () => {
        const example = await this.#findExample(id);
        if (example) await this.openExample(example);
      });
    return undefined;
  }

  /** The keyboard is on the timeline as a project opens: playing and editing keys work at once. */
  #focusOnOpen(): void {
    let { store } = this.session;
    if (store) this.layout.focusPanel("timeline");
    this.session.subscribe(() => {
      if (this.session.store === store) return;
      store = this.session.store;
      if (store) this.layout.focusPanel("timeline");
    });
  }

  /**
   * Says once, to people who have arranged layouts before, that the first one is new: theirs stay
   * as they are, and the window in the one it was in.
   */
  async #offerCreateLayout(settings: SettingsStore): Promise<void> {
    const offered = await readSetting(settings, CREATE_OFFERED_KEY, (value) =>
      value === true ? value : undefined,
    );
    if (offered.kind !== "empty") return;
    const save = () =>
      settings.save(CREATE_OFFERED_KEY, true).catch((error: unknown) => {
        console.warn("That the layout was offered could not be kept", error);
      });
    if (!this.layout.hadLayouts) {
      void save();
      return;
    }
    // Once there are panels to see it with.
    const offer = () => {
      if (!this.session.store) return false;
      void save();
      const { layout } = this.layout.getSnapshot();
      if (layout === CREATE_LAYOUT) return true;
      this.notifications.push(this.t("layout.offer.text"), {
        stays: true,
        actions: [
          {
            label: this.t("layout.offer.use"),
            run: () => this.layout.switchLayout(CREATE_LAYOUT),
          },
        ],
      });
      return true;
    };
    if (offer()) return;
    const stop = this.session.subscribe(() => {
      if (offer()) stop();
    });
  }

  /** Whether the open project is only in this browser, and in no folder. */
  get isOnlyHere(): boolean {
    const { key } = this.session;
    return key !== undefined && this.projectFolders?.holds(key) !== true;
  }

  /**
   * A project of this browser, or one that moved into a folder since the list that has it was made:
   * that one opens as its folder.
   */
  async openProject(id: string): Promise<void> {
    const record = await this.projectFolders?.projects.records.get(id).catch(() => undefined);
    if (record) {
      await this.projectFolders?.openRecent(record);
      return;
    }
    await this.#changeProject(() => this.session.open(id));
  }

  /** Says to the windows of this browser which project this one has open. */
  #keepPresence(host: Host): void {
    const { presence } = host;
    if (!presence) return;
    let entered: { readonly key: string; readonly leave: () => void } | undefined;
    const follow = () => {
      const { key } = this.session;
      if (entered?.key === key) return;
      entered?.leave();
      entered = key === undefined ? undefined : { key, leave: presence.enter(key) };
    };
    this.session.subscribe(follow);
    follow();
    presence.onMoved((project) => void this.projectFolders?.followMove(project));
  }

  /** The cover of the open project, see `CoverMaker`: made while people leave it alone. */
  #coverMaker(covers: CoverStore, library: ProjectLibrary): CoverMaker {
    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
    const maker = new CoverMaker({
      session: this.session,
      covers,
      picture: (shot, signal) => this.#coverPicture(shot, signal, library),
      isBusy: () =>
        this.timeline.getSnapshot().playing ||
        this.videos.busy ||
        this.dialogs.getSnapshot() !== undefined ||
        this.preview.getSnapshot().compositor !== "running" ||
        isHidden(),
      mayLeave: () => !this.videos.busy && !isHidden(),
    });
    // An export, or the questions before one, or playing has the computer: a cover being made
    // gives way.
    const giveWay = () => {
      if (
        this.videos.busy ||
        this.dialogs.getSnapshot() !== undefined ||
        this.timeline.getSnapshot().playing
      )
        maker.yieldNow();
    };
    this.timeline.subscribe(giveWay);
    this.videos.subscribe(giveWay);
    this.videos.queue.subscribe(giveWay);
    this.dialogs.subscribe(giveWay);
    return maker;
  }

  /**
   * A frame of the project as it was, as the still export draws it, in a compositor of its own. The
   * files are reached before anything waits: the project may be closed while it draws.
   */
  async #coverPicture(
    { state, key, timeline, seconds }: CoverShot,
    signal: AbortSignal,
    library: ProjectLibrary,
  ): Promise<ImageBitmap> {
    const plan = buildRenderPlan(state, timeline);
    if (!plan) throw new Error("The timeline shows nothing");
    const projects: ProjectLibrary = {
      ...this.projects,
      media: (id) =>
        this.projectFolders?.mediaFor(id, undefined, () => state.assets) ?? library.media(id),
    };
    const site = {
      projects,
      preview: this.preview,
      compositorUrl: this.compositorUrl,
      sceneOrigins: this.sceneOrigins,
      sceneStage: this.sceneStage,
    };
    signal.throwIfAborted();
    const compositor = new ExportCompositor({
      ...withoutHung(this.preview, exportCompositorOptions(site, state, key, plan)),
      unseen: "cover",
    });
    const stop = () => compositor.dispose();
    signal.addEventListener("abort", stop, { once: true });
    try {
      return await compositor.still(seconds);
    } finally {
      signal.removeEventListener("abort", stop);
      compositor.dispose();
    }
  }

  /**
   * Runs the calls of AI tools on this computer, with the same tools and the same parts of the
   * editor as the assistant in the browser, on the project of this window, see `#toolBridge`.
   */
  #toolExecutor(): BridgeExecutor {
    // Pictures of looks go to the AI tool, and nowhere in this browser.
    const pictures = memoryChatImages();
    const looks = this.#frameLooks(pictures);
    const readFile = () => this.#readFile();
    return new BridgeExecutor({
      store: () => this.session.getSnapshot().store,
      project: () => {
        const { store, key } = this.session.getSnapshot();
        if (!store || key === undefined) return undefined;
        return { key, name: store.getState().manifest.name };
      },
      parts: {
        selection: () => {
          const { model, selection, transition } = this.timeline.getSnapshot();
          if (!model) return undefined;
          return {
            timeline: model.id,
            playhead: formatTime(frameTime(this.timeline.frame, model.rate)),
            clips: [...selection],
            ...(transition && { transition }),
          };
        },
        problems: () => this.#problemsNow(),
        get readFile() {
          return readFile();
        },
        describe: (clip) => this.keyframes.describe(clip),
        trying: () => this.trials.getTried(),
        ranNow: (object, state) => this.#ranNow(object, state),
        scenesOff: (state) => this.#scenesOff(state),
        checkedNow: (object, state) => this.#checkedNow(object, state),
        found: (problems, seen) => this.problems.noteFound(problems, seen),
        playback: () => this.readiness.facts(),
        bringFonts: this.#bringFonts,
        textSizes: ({ layers }) => this.textSizes.ready(layers),
        problemInputs: () => this.#problemInputs(),
        // A conversation of the chat by its name, for what others changed.
        whoIs: (origin) => this.#aiNamed(origin),
        held: () => this.hands.held(),
        look: (request, signal) => looks.look(request, true, signal),
        run: (request, signal) => looks.run(request, signal),
        listen: (request, signal) => this.listens.listen(request, signal),
        exports: () => this.#aiExports(),
      },
      hidden: () => typeof document !== "undefined" && document.visibilityState === "hidden",
      picture: async (image) => {
        const blob = await pictures.read(image);
        if (!blob) return undefined;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let text = "";
        for (let at = 0; at < bytes.length; at += 0x8000) {
          text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
        }
        return { type: blob.type || "image/jpeg", data: btoa(text) };
      },
      began: ({ origin, session, client, tool, args }) => {
        const worker = toolWorker(session);
        this.#toolNames.set(worker, toolName(this.t, client));
        this.presence.call(worker, origin, tool, args);
      },
      ended: (session, stopped) => {
        if (stopped) this.presence.end(toolWorker(session), true);
        else this.presence.rest(toolWorker(session));
      },
      sent: (images) => pictures.delete([...images]),
      wrote: (write) => this.tools.wrote(write),
      busy: (calls) => this.toolPresence.busy(calls),
      // The conversations of the chat, as others it sees and sends to.
      agents: (id, name) => this.chat.agentsFor(id, name),
    });
  }

  /**
   * The editor's end of the AI tools on this computer: their calls run here, see `#toolExecutor`.
   */
  #toolBridge(): ToolBridge {
    const executor = this.#toolExecutor();
    this.#toolSessions = executor;
    const page = (): BridgePage => {
      const { store, key } = this.session.getSnapshot();
      if (!store || key === undefined) return { project: undefined, eligible: false };
      const { id, name } = store.getState().manifest;
      const folder = this.projectFolders?.getSnapshot().open;
      const denied = folder?.snapshot.trouble?.reason === "denied";
      return {
        project: { key, id, name },
        // The window that writes the folder: the others are behind it.
        eligible: !denied && (folder === undefined || folder.snapshot.role === "writing"),
        ...(denied && { blocked: "needs-permission" as const }),
      };
    };
    const bridge = new ToolBridge({
      executor,
      page,
      subscribe: (listener) => {
        const stops = [
          this.session.subscribe(listener),
          ...(this.projectFolders ? [this.projectFolders.subscribe(listener)] : []),
        ];
        return () => {
          for (const stop of stops) stop();
        };
      },
      readFile: async (path) => this.projectFolders?.folderOpen?.readText(path),
      trust: browserRelayTrust(),
      autoConnect: () => (this.toolsPaused.getSnapshot() ? false : this.autoConnect.chosen),
      // People connected once, and the browser lets the page: from now on it does so by itself,
      // unless they turned that off.
      connected: () => {
        if (this.autoConnect.chosen === undefined) this.autoConnect.set(true);
      },
      version: this.version,
      confirm: () =>
        this.dialogs.confirm({
          title: this.t("localAi.bridge.askTitle"),
          message: this.t("localAi.bridge.askMessage"),
          confirm: this.t("localAi.bridge.allow"),
          cancel: this.t("localAi.bridge.deny"),
        }),
      toolset: TOOLSET_VERSION,
      list: mcpListHash(
        createToolset({
          store: () => undefined,
          origin: () => "nobody",
          problems: () => this.problems.set,
        }),
      ),
      browser: browserName(),
      origin: typeof location === "undefined" ? "" : location.origin,
      permission: loopbackPermission,
    });
    bridge.subscribe(() => {
      const before = this.tools.getSnapshot().connections;
      this.tools.connected(bridge.here);
      const here = new Set(this.tools.getSnapshot().connections.map(({ session }) => session));
      for (const { session } of before) {
        if (!here.has(session)) this.presence.end(toolWorker(session), true);
      }
    });
    bridge.subscribe(() => this.toolPresence.follow(bridge.getSnapshot(), bridge.here));
    bridge.subscribe(() => this.#tellWaiting(bridge.getSnapshot().waiting, bridge.pageId));
    const auto = () =>
      bridge.autoConnectChanged(this.autoConnect.getSnapshot() && !this.toolsPaused.getSnapshot());
    this.autoConnect.subscribe(auto);
    this.toolsPaused.subscribe(auto);
    return bridge;
  }

  /** "连接": the AI tools there are the ones people allow, and it connects by itself again. */
  connectTools(): void {
    // Asked first: what follows connecting by itself would otherwise look before the asking counts.
    this.bridge.connect();
    if (this.toolsPaused.getSnapshot()) this.toolsPaused.set(false);
  }

  /** "断开": also after the page loads again, until people connect or turn connecting itself on. */
  disconnectTools(): void {
    this.toolsPaused.set(true);
    this.bridge.disconnect();
  }

  /** 设置 › 自动连接电脑上的 AI 工具, which says all there is to say about it. */
  setAutoConnect(on: boolean): void {
    this.autoConnect.set(on);
    if (this.toolsPaused.getSnapshot()) this.toolsPaused.set(false);
  }

  /** The notice of each project AI tools wait for, by its key, and what it says. */
  readonly #waitNotices = new Map<string, { readonly id: number; readonly text: string }>();

  /**
   * Tells people which projects AI tools on this computer wait for an editor to open: one notice a
   * project, however many wait, with the one thing that helps. A notice people closed does not come
   * back unless what it says changes.
   */
  #tellWaiting(waiting: readonly BridgeWaiting[], page: string): void {
    const { t, notifications } = this;
    const open = this.session.getSnapshot();
    const here = open.store?.getState().manifest.id;
    const blocked = this.projectFolders?.getSnapshot().open?.snapshot.trouble?.reason === "denied";
    const seen = new Set<string>();
    for (const item of waiting) {
      seen.add(item.key);
      const [first] = item.clients;
      const tool =
        item.clients.length > 1
          ? t("localAi.waiting.several", { count: item.clients.length })
          : // A name of Latin letters, as most are, takes a space before the Chinese.
            `${toolName(this.t, first?.name ? first : undefined)} `;
      const isHere = item.id === here;
      const notHere = item.notHere?.includes(page) === true;
      const text = t(
        isHere && blocked
          ? "localAi.waiting.blocked"
          : notHere
            ? "localAi.waiting.otherFolder"
            : "localAi.waiting.waits",
        { tool, name: item.name, interpolation: { escapeValue: false } },
      );
      const known = this.#waitNotices.get(item.key);
      if (known?.text === text) continue;
      const action =
        isHere && blocked
          ? { label: t("localAi.waiting.allow"), run: () => void this.projectFolders?.allowAgain() }
          : {
              label: t(notHere ? "localAi.waiting.other" : "localAi.waiting.open"),
              run: () => this.#openWaitedFor(item),
            };
      const id = notifications.update(known?.id, text, { stays: true, actions: [action] });
      this.#waitNotices.set(item.key, { id, text });
    }
    for (const [key, { id }] of this.#waitNotices) {
      if (seen.has(key)) continue;
      notifications.dismiss(id);
      this.#waitNotices.delete(key);
    }
  }

  /** Opens what AI tools wait for, as people clicked. */
  #openWaitedFor({ id, name }: BridgeWaiting): void {
    if (this.projectFolders) void this.projectFolders.openForAi(id, true, name);
    // Another browser has the folder: this one can only say so.
    else this.notifications.push(this.t("folder.droppedNoFolders"));
  }

  /** What the address of this page asked to open, for people to say yes to: see `resume`. */
  #askedToOpen: { readonly id: string; readonly name: string | undefined } | undefined;

  /**
   * An editor opened for AI tools on a folder, as `animaquill mcp` opens it (`/?open=<id>`). Where
   * the browser lets it at the folder already and it connects by itself, the folder opens;
   * otherwise people are asked once the page is there, see `#askToOpen`. The address forgets it at
   * once, so that reloading the page does not open it again.
   */
  async #openForAiFromAddress(): Promise<void> {
    if (typeof location === "undefined") return;
    const url = new URL(location.href);
    const id = url.searchParams.get("open");
    if (id === null) return;
    const name = url.searchParams.get("name")?.slice(0, 200) || undefined;
    if (id !== "") this.#askedToOpen = { id, name };
    // Another browser has the folder: the address stays, for people to take it there.
    if (id !== "" && !this.projectFolders) return;
    url.searchParams.delete("open");
    url.searchParams.delete("name");
    history.replaceState(history.state, "", url);
    if (id === "" || !this.projectFolders || !(await this.bridge.connectsItself())) return;
    if ((await this.projectFolders.openForAi(id, false, name)) === "opened")
      this.#askedToOpen = undefined;
  }

  /**
   * "打开「名字」？": one press lets the editor at the folder, or chooses it where this browser never
   * had it, opens the project, and connects to the AI tools that wait for it. That press is the yes
   * to them, as "连接" in the guide is. Where nothing opened after all (they closed the dialog for
   * the folder, or the browser may not have it), it asks again: the address is gone by then, so this
   * is the only way back.
   */
  async #askToOpen(): Promise<void> {
    const asked = this.#askedToOpen;
    this.#askedToOpen = undefined;
    if (!asked) return;
    const { t, projectFolders: folders } = this;
    const [record] = folders ? await folders.projects.records.withProject(asked.id) : [];
    const name = asked.name ?? record?.name;
    const title = name
      ? t("localAi.waiting.askTitle", { name, interpolation: { escapeValue: false } })
      : t("localAi.waiting.askTitleUnnamed");
    const cancel = t("localAi.waiting.askLater");
    if (!folders) {
      const copy = await this.dialogs.choose({
        title,
        message: t("localAi.waiting.noBrowser"),
        cancel,
        choices: [{ id: "go", label: t("localAi.waiting.noBrowserCopy"), kind: "primary" }],
        focus: "go",
      });
      if (copy === "go") await copyText(location.href);
      return;
    }
    const before = this.session.getSnapshot().store;
    const isThere = () => {
      const { store } = this.session.getSnapshot();
      return store !== undefined && (store !== before || store.getState().manifest.id === asked.id);
    };
    do {
      const answer = await this.dialogs.choose({
        title,
        message: t(record ? "localAi.waiting.askMessage" : "localAi.waiting.askMessageFolder"),
        cancel,
        choices: [
          {
            id: "go",
            label: t(record ? "localAi.waiting.askOpen" : "localAi.waiting.askFolder"),
            kind: "primary",
          },
        ],
        focus: "go",
      });
      if (answer !== "go") return;
      await folders.openForAi(asked.id, true, asked.name);
    } while (!isThere());
    const { status } = this.bridge.getSnapshot();
    if (status !== "connected" && status !== "connecting") this.connectTools();
  }

  /**
   * Whether small pictures wait for the preview to come up. Not for one behind another tab: people
   * see the timeline then, and nothing of what they would wait for.
   */
  #awaitsPreview = (): boolean =>
    this.preview.isComingUp && this.layout.getSnapshot().visible.has("preview");

  /**
   * The small pictures follow what is selected, and wait while people play, drag or export, and for
   * the preview to come up.
   */
  #currentPictures(): CurrentPictures {
    const { timeline, session, videos, preview, layout } = this;
    return new CurrentPictures({
      subscribe: (changed) => {
        const stops = [
          timeline.subscribe(changed),
          timeline.subscribeView(changed),
          preview.subscribe(changed),
          layout.subscribe(changed),
        ];
        return () => stops.forEach((stop) => stop());
      },
      now: () => {
        const { model, selection, playing } = timeline.getSnapshot();
        const state = session.getSnapshot().store?.getState();
        const isBusy = playing || timeline.isDragging || videos.busy;
        if (!model || !state || isBusy) return undefined;
        const seconds = timeline.frame / model.rate.fps;
        return { state, timeline: model.id, selection, seconds, waits: this.#awaitsPreview() };
      },
      views: (...given) => this.looks.views(...given),
    });
  }

  /**
   * The pictures of scenes and images on the timeline. Scenes are rendered in compositors of their
   * own, and give way to everything people do that needs the computer.
   */
  #clipPictures(): ClipPictures {
    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
    const pictures = new ClipPictures({
      session: this.session,
      timeline: () => this.timeline.model?.id,
      media: (store, state) => {
        const key = projectKeyOf(store);
        const folder = state && this.projectFolders?.mediaFor(key, undefined, () => state.assets);
        return folder ?? this.projects.media(key);
      },
      compositor: (state, plan, files, hung) => {
        const key = this.session.getSnapshot().key ?? "";
        const options = withoutHung(this.preview, exportCompositorOptions(this, state, key, plan));
        const origin = pictureOrigin(this.sceneOrigins, this.preview.retiredOrigins);
        if (origin === undefined) return undefined;
        return new ExportCompositor({
          ...options,
          setup: { ...options.setup, origins: [origin] },
          media: files,
          onRetired: (retired) => {
            options.onRetired?.(retired);
            hung();
          },
          unseen: "clips",
        });
      },
      isBusy: () =>
        this.timeline.getSnapshot().playing ||
        this.timeline.isDragging ||
        this.videos.busy ||
        this.dialogs.getSnapshot() !== undefined ||
        !this.preview.getSnapshot().runScenes ||
        // A process that hung stays while anything is left in it, also what nobody sees.
        this.preview.getSnapshot().compositor !== "running" ||
        isHidden(),
      isComingUp: this.#awaitsPreview,
      scenes: () => this.preview.getSnapshot().scenes,
      runsByItself: (scene) => this.preview.runsByItself(scene),
      starting: (scene) => this.preview.noteStarting([scene]),
    });
    const giveWay = () => pictures.giveWay();
    this.timeline.subscribe(giveWay);
    this.videos.subscribe(giveWay);
    this.videos.queue.subscribe(giveWay);
    this.dialogs.subscribe(giveWay);
    this.preview.subscribe(giveWay);
    this.layout.subscribe(giveWay);
    // What waited while nobody saw the page.
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", giveWay);
    this.media.onRestored((hash) => pictures.fileCame(hash));
    return pictures;
  }

  /**
   * The frames AI renders, each look in compositors of its own for the project as the tool read it.
   * It gives way to an export always, to playing as the settings say, and waits for the page to show.
   */
  #frameLooks(images: ChatImageStore | undefined): FrameLooks {
    const isHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
    const looks = new FrameLooks({
      heard: (scene, revision, problem) => this.#heardScene(scene, revision, problem),
      stopped: (scene, status) => this.preview.noteOutcome(scene, status),
      checked: (scene, revision) => void this.#checkedScenes.add(`${scene}\n${revision}`),
      makeSound: (state, sound, signal) => this.#makeSound(state, sound, signal),
      compositor: (state, plan, full, heard) => {
        const key = this.session.getSnapshot().key ?? "";
        const projects: ProjectLibrary = {
          ...this.projects,
          media: (id) =>
            this.projectFolders?.mediaFor(id, undefined, () => state.assets) ??
            this.projects.media(id),
        };
        const site = {
          projects,
          preview: this.preview,
          compositorUrl: this.compositorUrl,
          sceneOrigins: this.sceneOrigins,
          sceneStage: this.sceneStage,
        };
        const options = withoutHung(this.preview, exportCompositorOptions(site, state, key, plan));
        return new ExportCompositor({
          ...options,
          setup: { ...options.setup, hasDeadline: true },
          full,
          unseen: "look",
          ...(heard && { heard }),
        });
      },
      images: images ?? memoryChatImages(),
      busy: () =>
        this.videos.busy
          ? "exporting"
          : this.timeline.getSnapshot().playing
            ? "playing"
            : undefined,
      waitsForPlayback: () => this.ai.getSnapshot().lookWhilePlaying !== true,
      size: () => this.ai.getSnapshot().lookSize ?? "medium",
      hidden: isHidden,
      watch: (changed) => {
        const stops = [
          this.timeline.subscribe(changed),
          this.videos.subscribe(changed),
          this.videos.queue.subscribe(changed),
          this.ai.subscribe(changed),
        ];
        document.addEventListener("visibilitychange", changed);
        return () => {
          for (const stop of stops) stop();
          document.removeEventListener("visibilitychange", changed);
        };
      },
      // Only where people allowed it already: a look is no reason to ask.
      notify: () => {
        if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
        try {
          const notice = new Notification(this.t("chat.notify.look"), {
            body: this.session.store?.getState().manifest.name ?? "AnimaQuill",
            tag: "animaquill-look",
          });
          notice.addEventListener("click", () => {
            window.focus();
            notice.close();
          });
        } catch {
          // Some browsers only make notices from a service worker: the chat says it still.
        }
      },
    });
    this.#allLooks.push(looks);
    looks.subscribe(() => this.readiness.sync());
    return looks;
  }

  /** The same for a change of people, who hear of it where it takes a while. */
  #bringFontsSaying(): BringFonts {
    return async (fonts) => {
      let said: number | undefined;
      const names = fonts.map(({ label }) => label).join("、");
      const timer = setTimeout(() => {
        said = this.notifications.push(this.t("fonts.coming", { names }), { stays: true });
      }, FONT_WAIT_SAID_MS);
      try {
        return await this.#bringFonts(fonts);
      } finally {
        clearTimeout(timer);
        if (said !== undefined) this.notifications.dismiss(said);
      }
    };
  }

  /**
   * Gets what most people use next while nothing else is going on: the code of what shows later,
   * then the default font, which most text needs, if only in part. All of it is here then when the
   * network goes.
   */
  #getAhead(): void {
    if (this.#gotAhead || typeof requestIdleCallback !== "function") return;
    this.#gotAhead = true;
    const steps = [loadParts, () => this.textSizes.getAhead(), () => this.fonts.file(DEFAULT_FONT)];
    requestIdleCallback(async () => {
      // One after the other, not to take the network from what people do. What does not come is
      // asked for again where it is wanted.
      for (const step of steps) await step().catch(() => {});
    });
  }

  /** Says that a part of the editor did not load, and what helps. */
  sayPartMissing(): void {
    const offline = navigator.onLine === false;
    this.notifications.push(this.t(offline ? "notice.partOffline" : "notice.partMissing"));
  }

  /**
   * Puts the file of a font where the files of the open project go: into its folder where it has
   * one, and into this browser where it is only here.
   */
  async #writeFont(font: CatalogFont, file: Blob): Promise<WriteResult> {
    const key = this.session.getSnapshot().key;
    if (key === undefined) throw new Error("no project is open");
    const folder = this.projectFolders?.assets();
    const open = this.projectFolders?.getSnapshot().open;
    if (!folder || !open) {
      await this.projects.media(key).put(font.hash, file);
      return "written";
    }
    const status = await open.record.folder.status().catch(() => "ask" as const);
    if (status !== "ready") return "access";
    const path = fontPath(font);
    const written = await folder.putFont(path, file, { hash: font.hash, size: file.size });
    if (written === "written") {
      this.media.filesChanged([path]);
      this.projectFolders?.checkAssetsSoon();
    }
    return written;
  }

  /**
   * The sound AI hears, mixed as the export mixes it: from the files of the project as the tool
   * read it, with the sounds made by code, which it waits for as the export does.
   */
  readonly #mixerOf = (
    plan: MixPlan,
    state: ProjectState,
    timeline: string,
    signal: AbortSignal,
  ): PieceMixer => {
    const project = this.session.getSnapshot().key ?? "";
    const media =
      this.projectFolders?.mediaFor(project, undefined, () => state.assets) ??
      this.projects.media(project);
    const source = madeSoundSource({
      state,
      timeline,
      project,
      media,
      sounds: this.sounds,
      signal,
    });
    return workerMixer(plan, { fileOf: (hash) => media.get(hash), source });
  };

  /** Looks the video over before it is exported, through what the export draws and mixes with. */
  #outputCheckup(projects: ProjectLibrary): Checkup {
    const { t } = this;
    const site = {
      projects,
      preview: this.preview,
      compositorUrl: this.compositorUrl,
      sceneOrigins: this.sceneOrigins,
      sceneStage: this.sceneStage,
    };
    const checkup = new Checkup({
      compositor: (state, plan, onTrouble) => {
        const { store } = this.session;
        const options = exportCompositorOptions(
          site,
          state,
          store ? projectKeyOf(store) : "",
          plan,
        );
        return new ExportCompositor({ ...options, unseen: "checkup", heard: earsFor(onTrouble) });
      },
      mixer: this.#mixerOf,
      words: (error, state) => describeFailure(t, failureOfAny(error), state, this.timeline),
    });
    let { store } = this.session;
    this.session.subscribe(() => {
      if (this.session.store !== store) checkup.clear();
      store = this.session.store;
    });
    return checkup;
  }

  /** The exports of one conversation or AI tool, in the line of all exports. */
  #aiExports(): AiExports {
    const { videos, checkup, t } = this;
    return new AiExports({ videos, checkup, store: () => this.session.store, t });
  }

  /** Looks over what the button for exporting would export, and shows what there is to look at. */
  async checkOutput(): Promise<void> {
    const { store } = this.session;
    const { model } = this.timeline;
    const [range] = rangesOf(this.timeline);
    if (!store || !model) return;
    this.layout.openPanel("exports");
    if (!range) {
      this.notifications.push(this.t("export.emptyTimeline"));
      return;
    }
    const choice = await this.videos.choiceFor(store);
    await this.checkup.start({
      state: store.getState(),
      timeline: model.id,
      range,
      ...(choice && { format: choice.format, levels: choice.loudness }),
    });
  }

  /** Whether people can choose the covers of projects here: this browser keeps covers. */
  get canChooseCovers(): boolean {
    return this.coverStore !== undefined;
  }

  /**
   * Lets people choose a picture as the cover of a project, see `chooseCover`, and says what went
   * wrong where something did.
   */
  async chooseCover(key: string): Promise<void> {
    const covers = this.coverStore;
    if (!covers) return;
    const file = await this.media.chooseFile("image");
    if (!file) return;
    const outcome = await chooseCover(key, file, { covers });
    if (outcome === "chosen") return;
    this.notifications.push(
      this.t(`start.cover.${outcome}`, {
        file: file.name,
        size: formatSize(file.size),
        interpolation: { escapeValue: false },
      }),
    );
  }

  /** Back to the cover the editor makes, see `restoreAutoCover`. */
  async restoreAutoCover(key: string): Promise<void> {
    const covers = this.coverStore;
    if (!covers) return;
    if (!(await restoreAutoCover(key, covers)))
      this.notifications.push(this.t("start.cover.restoreFailed"));
  }

  /** Back to the start page. */
  async closeProject(): Promise<void> {
    await this.#changeProject();
  }

  /** Notes when each project was opened, for "最近打开" of the start page. */
  #noteOpened(): void {
    let noted: string | undefined;
    const follow = () => {
      const { key } = this.session;
      if (key === noted) return;
      noted = key;
      if (key !== undefined) void this.organizer.noteOpened(key);
    };
    this.session.subscribe(follow);
    follow();
  }

  /**
   * The address of a window that opens what this browser keeps by `key`, for a link that opens it
   * in a new tab; undefined where the host has none.
   */
  linkTo(key: string): string | undefined {
    return this.#address.linkTo?.(key);
  }

  /**
   * Renames a project from the start page, without opening it, see `renameUnopened`. Whoever
   * asked says what came of it.
   */
  async renameUnopened(key: string, name: string): Promise<RenameOutcome> {
    const outcome = await renameUnopened(key, name, {
      projects: this.projects,
      ...(this.projectFolders && { records: this.projectFolders.projects.records }),
    });
    if (outcome === "renamed") await this.start.refresh();
    return outcome;
  }

  /**
   * Files people dropped on a panel: into the project folder where the project is a folder, those in
   * it already where they are, see `ProjectFolders.droppedFiles`. Has to run in the `drop` event.
   */
  async importDropped(
    transfer: DataTransfer,
    captionsAt?: SubtitlePlace,
  ): Promise<readonly string[]> {
    // The browser lets go of what was dropped once the event is over: all of it is read right now.
    const folders = this.projectFolders?.assets() ? this.projectFolders : undefined;
    const placing = folders ? folders.droppedFiles(transfer) : droppedFiles(transfer);
    const loose = [...transfer.files];
    const address = pictureOnPage(transfer);
    const found: FilesToImport = await placing;
    const { inside = [], files = [], failed = [] } = found;
    // A picture dragged from a page can come as a file that is nowhere on the disk.
    if (inside.length + files.length + failed.length === 0) {
      return this.media.importBatch(
        loose.length === 0 && address !== undefined
          ? await pictureFrom(address, this.t("mediaImport.picture"))
          : this.#withoutSubtitles({ files: loose }, captionsAt),
      );
    }
    return this.media.importBatch(this.#withoutSubtitles(found, captionsAt));
  }

  /** Files of subtitles are no assets: they become captions, and only the others are left. */
  #withoutSubtitles(found: FilesToImport, at?: SubtitlePlace): FilesToImport {
    const { inside = [], files = [] } = found;
    const folder = this.projectFolders?.session?.folder;
    const bytesOf = async (file: Promise<File> | File) =>
      new Uint8Array(await (await file).arrayBuffer());
    const subtitles: SubtitleFile[] = [
      ...files
        .filter(({ name }) => isSubtitleFile(name))
        .map((file) => ({ name: file.name, bytes: () => bytesOf(file) })),
      ...inside.filter(isSubtitleFile).map((path) => ({
        name: path.slice(path.lastIndexOf("/") + 1),
        bytes: async () => {
          if (!folder) throw new Error("The folder is closed");
          return bytesOf(folder.file(path));
        },
      })),
    ];
    if (subtitles.length === 0) return found;
    void this.captionFiles.import(subtitles, at);
    return {
      ...found,
      inside: inside.filter((path) => !isSubtitleFile(path)),
      files: files.filter(({ name }) => !isSubtitleFile(name)),
    };
  }

  /** Lets people choose files of subtitles to bring in. */
  async pickSubtitles(): Promise<void> {
    const files = await chooseFiles(SUBTITLE_FILES, true);
    await this.captionFiles.import(
      files.map((file) => ({
        name: file.name,
        bytes: async () => new Uint8Array(await file.arrayBuffer()),
      })),
    );
  }

  /** Shows the list of captions, with the keyboard in what one of them says where it is given. */
  openCaptions(clip?: string): void {
    if (clip !== undefined) this.captions.open(clip);
    this.layout.openPanel("captions");
  }

  /** Shows the list of captions, with a new one in it to type into. */
  writeCaption(): void {
    this.openCaptions();
    // Once the list is there: as it comes, it writes what was typed and drops what is empty.
    setTimeout(() => this.captions.add());
  }

  /**
   * Files people pasted, such as a screenshot or what they copied in the file manager. Every
   * screenshot is called the same by the browser, so it gets a name that says what it is.
   */
  importPasted(transfer: DataTransfer): Promise<readonly string[]> {
    const files = [...transfer.files].map((file) =>
      /^image\.\w+$/.test(file.name)
        ? new File([file], file.name.replace("image", this.t("mediaImport.pasted")), {
            type: file.type,
          })
        : file,
    );
    return this.media.importBatch(this.#withoutSubtitles({ files }));
  }

  /**
   * Lets people choose files to bring in, in the project folder where it is one: see
   * `importDropped`.
   */
  async pickFiles(): Promise<readonly string[]> {
    const folders = this.projectFolders;
    const placed = folders?.assets() ? await folders.pickFiles() : undefined;
    const found = placed ?? { files: await chooseFiles(`${MEDIA_FILES},${SUBTITLE_FILES}`, true) };
    return this.media.importBatch(this.#withoutSubtitles(found));
  }

  /** Says once what people should know about the files they brought in, by file if they look. */
  #tellImport(report: MediaReport): void {
    const news = importNews(this.t, report);
    if (!news) return;
    const { known, restored, sameName } = report;
    const [twin] = sameName;
    const [here] = [...known, ...restored];
    const only = news.details.length === 0;
    const state = this.session.store?.getState();
    this.notifications.push(news.message, {
      details: news.details,
      // What did not come in is nowhere else: people read it for as long as they need.
      stays: report.failed.length > 0,
      ...(only &&
        twin &&
        state &&
        canTakeFileOf(state, twin.other, twin.id) && {
          actions: [
            {
              label: this.t("mediaImport.replaceOther"),
              run: () => this.#replaceWith(twin.other, twin.id),
            },
          ],
        }),
      ...(only &&
        here && {
          actions: [{ label: this.t("mediaImport.show"), run: () => this.revealAsset(here.id) }],
        }),
    });
  }

  #tellFailedFile({ name, problem }: FailedFile): void {
    this.notifications.push(
      this.t("mediaImport.one", {
        name,
        text: fileProblemText(this.t, problem),
        interpolation: { escapeValue: false },
      }),
    );
  }

  /**
   * An asset takes the file of another that came in after it, which goes: what uses it stays as it
   * is, and it keeps its name and tags. One step.
   */
  #replaceWith(asset: string, by: string): void {
    const { store } = this.session;
    const assets = store?.getState().assets;
    const next = assets?.[by];
    if (!store || !next || !canTakeFileOf(store.getState(), asset, by)) return;
    const { path, hash, size, info } = next;
    const used = usesOf(store.getState(), { kind: "asset", id: by }).length > 0;
    const changes = { path, hash, size, info };
    const known = Object.entries(changes).filter(([, value]) => value !== undefined);
    const result = store.executeBatch([
      // What was made with the new one meanwhile goes on with the old one.
      ...(used
        ? [{ type: "source.replace", params: { kind: "asset", from: by, to: asset } } as const]
        : []),
      { type: "asset.remove", params: { asset: by } },
      { type: "asset.update", params: { asset, changes: Object.fromEntries(known) } },
    ]);
    if (!result.ok) this.notifications.push(commandFailedText(this.t, result.error));
    else this.media.filesChanged([path]);
  }

  /** Asks for a project folder, and opens it: see `ProjectFolders.open`. */
  async openFolder(): Promise<void> {
    await this.projectFolders?.open();
  }

  /**
   * A copy of a project folder as a new project of this browser, where it cannot write folders:
   * elsewhere a project folder opens as it is. The open project stays open until the new one is
   * there, so a failure costs nothing.
   */
  importProject(): Promise<void> {
    return this.#bringIn(() => this.transfer.importProject());
  }

  /** The same from a zip file, as people get one to keep where projects cannot be folders. */
  async importBackup(): Promise<void> {
    const [file] = await chooseFiles(".zip,application/zip");
    if (file) await this.#bringIn(() => this.transfer.importZip(file));
  }

  async #bringIn(work: () => Promise<ImportReport | undefined>): Promise<void> {
    this.diagnostics.mark("import", { step: "start" });
    const report = await work().finally(() => this.diagnostics.mark("import", { step: "end" }));
    if (!report) return;
    await this.transfer.warnAboutCode(report);
    await this.openProject(report.id);
    if (this.session.key === report.id) this.#noteImport(report);
    await this.transfer.announceImport(report);
  }

  /**
   * Opens the project properties of the open project, at a place such as the name, or where they
   * were last. The settings close: one dialog at a time.
   */
  openProjectProperties(place?: ProjectPlace): void {
    if (!this.session.store) return;
    this.palette.close();
    this.settingsNav.close();
    this.projectNav.open(place);
  }

  /** The name of the project, in the project properties, ready to type over. */
  renameProject(): void {
    this.openProjectProperties({ group: "general", depth: 1, item: "name" });
  }

  /**
   * A frame of a project as it would be, small: what the project properties show before and after
   * a change of the shape of the picture. As the cover is drawn, in a compositor of its own.
   */
  async #framePicture(
    state: ProjectState,
    timeline: string,
    seconds: number,
  ): Promise<Blob | undefined> {
    const key = this.session.key;
    if (key === undefined) return undefined;
    const image = await this.#coverPicture(
      { state, key, timeline, seconds },
      new AbortController().signal,
      this.projects,
    );
    try {
      return await pageGraphics.intact(() => canvasEncoder(image)("image/jpeg", 0.8));
    } finally {
      image.close();
    }
  }

  /**
   * Whether files of the project are being read for their hashes: those that come in, which this
   * browser reads whole, and those of a project folder, which get checked.
   */
  #hashing(): boolean {
    const progress = this.projectFolders?.getProgress();
    return (
      this.media.getProgress() !== undefined ||
      this.media.getCopying() !== undefined ||
      (progress !== undefined && (progress.reading.length > 0 || progress.checked !== undefined))
    );
  }

  /** Facts about the size of a project, never its names or content. */
  #projectFacts(): unknown {
    const state = this.session.store?.getState();
    if (!state) return undefined;
    const timelines = Object.values(state.timelines);
    return {
      // Where its files are read from: what this browser keeps, or a folder on the disk.
      storage: this.projectFolders?.getSnapshot().open ? "folder" : "browser",
      fps: state.manifest.fps,
      formats: state.manifest.formats.map(({ width, height, fps }) => ({ width, height, fps })),
      tracks: timelines.reduce((sum, { tracks }) => sum + Object.keys(tracks).length, 0),
      clips: timelines.reduce((sum, { clips }) => sum + Object.keys(clips).length, 0),
      // Where clips start and end, because that is where most trouble is.
      layout: timelines.flatMap(({ clips }) =>
        Object.values(clips)
          .slice(0, MAX_REPORTED_CLIPS)
          .map((clip) => ({
            // An id, which is no name, so that a slow frame of a clip can be found here.
            id: clip.id,
            kind: clip.source.kind,
            track: clip.track,
            start: toSeconds(clipStart(clip)),
            end: toSeconds(clipEnd(clip)),
            offset: toSeconds(clipOffset(clip)),
            ...(clip.time && { time: clip.time }),
          })),
      ),
      assets: Object.entries(state.assets ?? {}).map(([id, { kind, size, info }]) => {
        // Whether the preview decodes a smaller copy of a video, or the video itself, and how
        // long making that took here: what it takes on this computer.
        const proxy = this.proxies?.stateOf(id)?.kind;
        const proxyMade = this.proxies?.madeOf(id);
        return {
          kind,
          size,
          info,
          ...(proxy !== undefined && { proxy }),
          ...(proxyMade && { proxyMade }),
        };
      }),
      // Which decides whether proxies are used: not at full quality.
      previewQuality: this.previewQuality.getSnapshot().choice,
    };
  }

  finishDiagnostics(): void {
    this.diagnostics.finish(this.#projectFacts());
  }

  saveDiagnostics(): void {
    const { report } = this.diagnostics.getSnapshot();
    if (report) saveReport(report, `animaquill-diagnostics-${report.startedAt}`);
  }

  /** Puts a report on the clipboard, for people to pass on themselves. */
  async copyReport(report: DiagnosticsReport | ErrorReport): Promise<void> {
    const done = await copyText(JSON.stringify(report, undefined, 2));
    this.notifications.push(this.t(done ? "diagnostics.copied" : "diagnostics.copyFailed"));
  }

  /** Saves the report of an error as a file. */
  saveErrorReport(id: number): void {
    const caught = this.errors.getSnapshot().errors.find((error) => error.id === id);
    if (caught) saveReport(caught.report, `animaquill-error-${caught.report.at}`);
  }

  /** What there is to know about the editor: the group "关于" of the settings. */
  showAbout(): void {
    this.openSettings({ group: "about", depth: 1 });
  }

  /** Resolves to whether the project was removed. */
  async removeProject(project: Pick<ProjectSummary, "id" | "name">): Promise<boolean> {
    const { t } = this;
    // A list made before the project moved into a folder: what the folder relies on stays, and the
    // folder goes off its own list, see `ProjectFolders.remove`.
    if (await this.#isFolder(project.id)) {
      this.notifications.push(t("folder.move.removeIsFolder", { name: project.name }));
      return false;
    }
    const confirmed = await this.dialogs.confirm({
      title: t("project.removeTitle", { name: project.name }),
      message: t("project.removeWarning"),
      confirm: t("project.remove"),
      danger: true,
    });
    if (!confirmed) return false;
    try {
      // What its exports kept goes with it, which only happens once this window lets go of them.
      await this.videos.letGoOfProject(project.id);
      await this.session.remove(project.id);
      await this.organizer.forget(project.id);
      // What another window is at stays with it, which people should know.
      const left = (await this.videos.unfinished()).filter((each) => each.project === project.id);
      if (left.length > 0) {
        this.notifications.push(t("export.queue.leftElsewhere", { count: left.length }));
      }
      return true;
    } catch (error) {
      console.warn("Project could not be removed", error);
      this.notifications.push(t("notice.projectRemoveFailed"));
      return false;
    }
  }

  /** Whether a project is a folder now, by its record or by what the list of projects says. */
  async #isFolder(id: string): Promise<boolean> {
    if (await this.projectFolders?.projects.records.get(id).catch(() => undefined)) return true;
    const summaries = await this.projects.list().catch(() => []);
    return summaries.some((summary) => summary.id === id && summary.folder === true);
  }

  /**
   * Leaves the open project, then does the next thing. Whatever comes next can fail, and then the
   * start page is a clear place to be. One at a time, because a double click must not open a
   * project twice.
   */
  async #changeProject(next?: () => Promise<unknown>): Promise<void> {
    if (this.#changingProject) {
      // A project folder that waits before it is compared, see `ProjectOpening`: people need not
      // wait for that to go elsewhere. It is let go of, which ends its opening, and what they asked
      // for comes once that is over.
      const changing = this.#changing;
      if (!changing || !this.#waitsToOpen()) return;
      if (!(await this.#leaveProject())) return;
      await changing;
      return this.#changeProject(next);
    }
    this.#changingProject = true;
    let over = () => {};
    this.#changing = new Promise<void>((resolve) => {
      over = resolve;
    });
    try {
      if (await this.#leaveProject()) await next?.();
    } finally {
      this.#changingProject = false;
      this.#changing = undefined;
      over();
    }
  }

  /** Changing the project, while it does, see `#changeProject`. */
  #changing: Promise<void> | undefined;

  /**
   * Whether the open project is a folder whose opening waits, with the folder there and not yet
   * compared, see `ProjectOpening`: leaving it then leaves nothing half done.
   */
  #waitsToOpen(): boolean {
    const { key, step } = this.opening.getSnapshot();
    return (
      key !== undefined &&
      key === this.session.key &&
      step === "log" &&
      this.projectFolders?.getSnapshot().open?.record.id === key
    );
  }

  /**
   * Saves what is being tried. Without that every change is saved already, and people only press this
   * out of habit, so there is nothing to do but try again what could not be saved, and to keep the
   * browser from answering with its dialog for saving the web page.
   */
  /** Adds a title or a caption at the playhead, or at a place of a track, and types into it. */
  typeNewText(
    kind: "title" | "caption",
    place?: { readonly row: Row; readonly seconds: number },
  ): void {
    if (!this.typing.leaveNow()) return;
    const text = this.t(`typing.new.${kind}`);
    if (kind === "title") {
      void this.text.add(text);
      return;
    }
    const { model } = this.timeline;
    const at = place && model && frameTime(frameAt(place.seconds, model.rate), model.rate);
    void this.text.addCaption(text, { place: at && { track: place.row.id, at } });
  }

  /**
   * Saves what is being tried, with the fonts it starts to use. Without the network those stay out,
   * which changes no picture: what people tried is not held up. Says whether it is in the project.
   */
  async #saveTrial(): Promise<boolean> {
    const { store } = this.session;
    const call = this.trials.toSave;
    if (!store || !call) return this.trials.save();
    const fonts = await fontsBefore(store, [call], this.#bringFontsSaying());
    if (this.session.store !== store) return false;
    return this.trials.save(fonts.ok ? fonts.calls : []);
  }

  /** Writes what keys moved on the picture, unless this is a key that moves it further. */
  finishNudge(event: Event): void {
    const moves =
      event.type === "keydown" &&
      this.keybindings.isFor(event as KeyboardEvent, this.#nudgeActions);
    if (!moves) this.nudge.finish();
  }

  async save(): Promise<void> {
    if (!(await this.typing.settle())) return;
    this.captions.commit({ leaving: false });
    // A number that is still being typed is part of what people mean to save.
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLInputElement) {
      if (document.activeElement.matches('[role="spinbutton"]')) document.activeElement.blur();
    }
    if (this.trials.getSnapshot().count > 0) await this.#saveTrial();
    else await this.session.trySave();
    // What is saved goes into the project folder right away, not once people stop.
    await this.projectFolders?.flush();
  }

  /** An export is what is saved, which is not what people have been looking at while trying. */
  async #readyToExport(): Promise<boolean> {
    const { t } = this;
    // From now on, what the export reads of a project folder is read again, see `exporting`.
    this.#exportSince = Date.now();
    const { count } = this.trials.getSnapshot();
    if (count === 0) return true;
    const answer = await this.dialogs.choose({
      title: t("trial.exportTitle", { count }),
      message: t("trial.exportMessage"),
      choices: [
        { id: "saved", label: t("trial.exportSaved") },
        { id: "save", label: t("trial.exportWithTrial"), kind: "primary" },
      ],
    });
    return answer !== undefined && (answer !== "save" || (await this.#saveTrial()));
  }

  async exportProject(): Promise<void> {
    if (!(await this.#readyToExport())) return;
    this.diagnostics.mark("export", { step: "start" });
    try {
      await this.transfer.exportProject();
    } finally {
      this.diagnostics.mark("export", { step: "end" });
    }
  }

  /**
   * The frame at the playhead of the timeline shown, as the export renders it (the files themselves,
   * no proxies, no selection or guides), for the chat. Nothing where no timeline shows.
   */
  async #shootFrame(signal: AbortSignal): Promise<FrameShot | undefined> {
    const store = this.session.store;
    const model = this.timeline.model;
    if (!store || !model) return undefined;
    const state = store.getState();
    const plan = buildRenderPlan(state, model.id);
    if (!plan) return undefined;
    const frame = this.timeline.shownFrame;
    const seconds = frame / model.rate.fps;
    const key = this.session.getSnapshot().key ?? "";
    const projects: ProjectLibrary = {
      ...this.projects,
      media: (id) =>
        this.projectFolders?.mediaFor(id, undefined, () => state.assets) ?? this.projects.media(id),
    };
    const compositor = new ExportCompositor({
      ...exportCompositorOptions(
        {
          projects,
          preview: this.preview,
          compositorUrl: this.compositorUrl,
          sceneOrigins: this.sceneOrigins,
          sceneStage: this.sceneStage,
        },
        state,
        key,
        plan,
      ),
      unseen: "cover",
    });
    const stop = () => compositor.dispose();
    signal.addEventListener("abort", stop, { once: true });
    try {
      const image = await compositor.still(seconds);
      return {
        image,
        frame: {
          timeline: model.id,
          ...(state.timelines[model.id]?.name !== undefined && {
            timelineName: state.timelines[model.id]?.name as string,
          }),
          t: formatTime(frameTime(frame, model.rate)),
          timecode: formatTimecode(frame, model.rate),
        },
      };
    } finally {
      signal.removeEventListener("abort", stop);
      compositor.dispose();
    }
  }

  /**
   * A box of the chat says what it does with the commands; resolves to taking that back. Said again,
   * as the box gets the focus, it is the one the commands go to, until another one is: a box that
   * lost the focus keeps them, so that a key pressed on the timeline still reaches it. A box that
   * does only some of them (the one a message is edited in) leaves the others to the one before.
   */
  composeWith(handlers: Partial<ComposeHandlers>): () => void {
    this.#composers = [...this.#composers.filter((each) => each !== handlers), handlers];
    return () => {
      this.#composers = this.#composers.filter((each) => each !== handlers);
    };
  }

  /** What a command of the box does, in the box people were in last that does it. */
  #compose(which: Exclude<keyof ComposeHandlers, "insert">): (() => void) | undefined {
    return this.#composers.findLast((each) => each[which] !== undefined)?.[which];
  }

  /** "让 AI 做第一版": to the chat, which says what is left to do. What sets AI to work is there. */
  beginWithAi(): void {
    this.layout.openPanel("chat", { focus: true });
    // Once the panel is there and has the focus.
    requestAnimationFrame(() => this.#compose("begin")?.());
  }

  /** The keys of a command as people have them, as they are written; nothing where it has none. */
  keysOf(action: string): string | undefined {
    const [combo] = this.keybindings.keysFor(action);
    return combo === undefined ? undefined : formatCombo(combo, this.keybindings.platform);
  }

  /**
   * Opens the box to ask AI beside what people are on now; where it is open already, what is
   * selected meanwhile goes in it too.
   */
  askHere(): void {
    if (this.asks.getSnapshot().box) {
      const more = selectedNow(this);
      if (more) this.asks.add(more.about);
      return;
    }
    const subject = subjectNow(this);
    if (subject) askAbout(this, subject);
  }

  /** Puts blocks in the box of the chat, where the caret is, and shows it; nothing goes yet. */
  addToChat(refs: readonly ChatRef[]): void {
    this.writeToChat(refs.map(linkOf).join(" "), refs);
  }

  /**
   * Puts words with their blocks in the box of the chat, and shows it. Where the box is not there
   * now, they go to the end of the draft it opens with.
   */
  writeToChat(text: string, refs?: readonly ChatRef[]): void {
    const project = this.chat.projectKey;
    const id = this.chat.getSnapshot().id;
    if (text === "" || project === undefined || id === undefined) return;
    const insert = this.#composers.findLast((each) => each.insert)?.insert;
    if (refs && insert?.(refs)) return;
    const before = this.chat.drafts.read(project, id);
    const space = before === "" || /\s$/.test(before) ? "" : " ";
    this.chat.drafts.write(project, id, `${before}${space}${text}${refs ? " " : ""}`);
    this.#showComposer();
  }

  /** What the open box beside an object has goes on in the box of the chat. */
  askInChat(): void {
    const { box } = this.asks.getSnapshot();
    const project = this.chat.projectKey;
    const taken = this.asks.take();
    if (!taken || project === undefined) return;
    if (box?.chat !== undefined && box.chat !== this.chat.getSnapshot().id) {
      void this.chat.open(box.chat).then(() => this.#writeOn(project, taken));
    } else this.#writeOn(project, taken);
  }

  #writeOn(
    project: string,
    { message, images }: { readonly message: string; readonly images: readonly AttachedImage[] },
  ): void {
    const id = this.chat.getSnapshot().id;
    if (id !== undefined) this.chat.attachments.restore(project, id, images);
    if (message === "") this.layout.openPanel("chat");
    else this.writeToChat(message);
  }

  /** Shows a conversation in the chat, as from the line of a message sent beside an object. */
  showChat(id: string | undefined): void {
    if (id === undefined) this.layout.openPanel("chat");
    else this.#showChat(id);
  }

  /** What is missing before a message can go, opened where people can add it. */
  #setUpFor(why: ChatHold): void {
    if (why === "noService" || why === "noModel" || why === "badUrl") {
      const service = why === "badUrl" ? this.chat.modelNow()?.ref.service : undefined;
      this.openSettings({
        group: "models",
        depth: service === undefined ? 1 : 2,
        ...(service !== undefined && { service }),
      });
      return;
    }
    // Another model for the conversation: its bubble, in the chat.
    this.layout.openPanel("chat");
    requestAnimationFrame(() => this.#compose("models")?.());
  }

  /** Has `readiness` look again whenever something it asks for may be another. */
  #followReadiness(): void {
    const { sync } = this.readiness;
    let store: ProjectStore | undefined;
    let stop: (() => void) | undefined;
    this.session.subscribe(() => {
      if (this.session.store === store) return;
      stop?.();
      store = this.session.store;
      stop = store?.subscribe(sync);
      sync();
    });
    for (const part of [
      this.timeline,
      this.missingFiles,
      this.previewQuality,
      this.trials,
      this.videos,
      ...(this.proxies ? [this.proxies] : []),
    ]) {
      part.subscribe(sync);
    }
  }

  /**
   * Asks AI to do something about a clip: words with a link to it go in the box of the chat, after
   * what is there, for people to look over and send.
   */
  askAiAbout(clip: string, words: (link: string) => string): void {
    const project = this.chat.projectKey;
    const id = this.chat.getSnapshot().id;
    const state = this.session.store?.getState();
    const timeline = this.timeline.model?.id;
    if (project === undefined || id === undefined || !state || timeline === undefined) return;
    const link = linkOf({
      label: clipLabelOf(this.t, state, timeline, clip),
      href: formatAddress({ kind: "object", id: clip, timeline }),
    });
    const text = words(link);
    // Asked twice, it is there already.
    if (this.chat.drafts.read(project, id).includes(text)) this.#showComposer();
    else this.writeToChat(text);
  }

  /**
   * Shows the chat with the focus in its box, which takes a few frames where the panel was closed
   * or behind another tab.
   */
  #showComposer(): void {
    this.layout.openPanel("chat");
    const focus = (tries: number) => {
      this.#compose("focus")?.();
      if (tries === 0 || document.activeElement?.closest('[data-panel="chat"]')) return;
      requestAnimationFrame(() => focus(tries - 1));
    };
    requestAnimationFrame(() => focus(30));
  }

  /** The frame at the playhead goes with the next message of the chat, which opens for it. */
  sendFrameToChat(): void {
    const project = this.chat.projectKey;
    const id = this.chat.getSnapshot().id;
    if (project === undefined || id === undefined) return;
    this.layout.openPanel("chat");
    void this.chat.attachments.shoot(project, id, this.t("chat.pictures.frame")).then((refused) => {
      if (refused) this.notifications.push(this.t(`chat.pictures.${refused}`));
    });
    if (!this.#compose("focus")) requestAnimationFrame(() => this.#compose("focus")?.());
  }

  /**
   * Something in the chat points at what a block points to: clips light up on the timeline and in
   * the preview, a moment gets a line on the timeline, a resource lights up in the assets tab, lines
   * of code in the code editor. Nothing stops all of it.
   */
  pointAt(href: string | undefined): void {
    const address = href === undefined ? undefined : parseAddress(href);
    const clips = href === undefined ? [] : this.pointing.clipsOf(href);
    this.overlay.point(new Set(clips));
    if (clips.length > 0) this.timeline.flash({ clips: new Set(clips) });
    const model = this.timeline.model;
    this.timeline.pointAt(
      address?.kind === "time" && (address.timeline ?? model?.id) === model?.id
        ? toSeconds(parseTime(address.t))
        : undefined,
    );
    const state = this.session.store?.getState();
    const key = this.session.getSnapshot().key;
    const resource =
      address?.kind === "object" && state && key !== undefined
        ? (["asset", "scene", "sound"] as const).find((kind) =>
            kind === "asset"
              ? entryOf(state.assets, address.id)
              : kind === "scene"
                ? entryOf(state.scenes, address.id)
                : entryOf(state.sounds, address.id),
          )
        : undefined;
    this.library.point(
      resource && address?.kind === "object" && key !== undefined
        ? projectResourceId(key, resource, address.id)
        : undefined,
    );
    this.code.pointLines(
      address?.kind === "file" && address.from !== undefined
        ? { path: address.path, from: address.from, to: address.to ?? address.from }
        : undefined,
    );
  }

  /** What was said last about a moment past the end, see `#sayPastEnd`. */
  #pastEnd: number | undefined;

  /** Goes to what a block of the chat points at: a moment, a clip, a key, a resource, lines. */
  goToRef(href: string): boolean {
    const address = parseAddress(href);
    const state = this.session.store?.getState();
    const model = this.timeline.model;
    if (!address || !state) return false;
    switch (address.kind) {
      case "time": {
        if (!model) return false;
        if (address.timeline !== undefined && address.timeline !== model.id)
          return this.#elsewhere(address.timeline);
        const frame = frameAt(toSeconds(parseTime(address.t)), model.rate);
        this.timeline.goTo(frame);
        this.layout.openPanel("timeline");
        if (frame > this.timeline.frame) this.#sayPastEnd(formatTimecode(frame, model.rate));
        return true;
      }
      case "keyframe": {
        if (address.timeline !== undefined && address.timeline !== model?.id)
          return this.#elsewhere(address.timeline);
        if (!this.goToUse({ timeline: address.timeline ?? model?.id ?? "", clip: address.id }))
          return false;
        this.layout.openPanel("keyframes");
        return true;
      }
      case "object": {
        for (const kind of ["asset", "scene", "sound"] as const) {
          const found =
            kind === "asset"
              ? entryOf(state.assets, address.id)
              : kind === "scene"
                ? entryOf(state.scenes, address.id)
                : entryOf(state.sounds, address.id);
          if (!found) continue;
          const key = this.session.getSnapshot().key ?? "";
          const id = projectResourceId(key, kind, address.id);
          if (this.canRevealResource(id)) this.revealResource(id);
          return true;
        }
        const timeline = address.timeline ?? model?.id;
        if (timeline === undefined) return false;
        if (timeline !== model?.id) return this.#elsewhere(timeline);
        const on = state.timelines[timeline];
        if (on?.markers[address.id])
          return this.goToObject({ kind: "marker", id: address.id, timeline });
        if (on?.tracks[address.id])
          return this.goToObject({ kind: "track", id: address.id, timeline });
        const section = model?.sections.find(({ id }) => id === address.id);
        if (section && model) {
          this.timeline.goTo(frameAt(section.start, model.rate));
          this.layout.openPanel("timeline");
          return true;
        }
        return this.goToUse({ timeline, clip: address.id });
      }
      case "objects": {
        const timeline = address.timeline ?? model?.id;
        if (timeline === undefined || !model) return false;
        if (model.id !== timeline) return this.#elsewhere(timeline);
        const clips = address.ids.filter((id) => model.boxes.has(id));
        if (clips.length === 0) return false;
        this.goToUse({ timeline, clip: clips[0] as string });
        for (const clip of clips.slice(1)) this.timeline.addToSelection(clip);
        return true;
      }
      case "file":
        return this.showCode(
          address.path,
          address.from === undefined ? undefined : { line: address.from },
        );
      case "note": {
        const note = entryOf(state.notes, address.id);
        const place = note && placeOfNote(state, note);
        if (!note || !place || !model) return false;
        if (note.timeline !== model.id) return this.#elsewhere(note.timeline);
        this.timeline.goTo(frameAt(toSeconds(place.time), model.rate));
        this.layout.openPanel("timeline");
        return true;
      }
      case "agent":
        // Another conversation: the chat shows it; an AI tool has nothing to show.
        if (address.id.startsWith("mcp:")) return false;
        this.#showChat(address.id);
        return true;
    }
  }

  /**
   * A block points at another timeline than the one the editor shows, which is always the first of
   * the project for now: people hear so, rather than nothing happening.
   */
  #elsewhere(timeline: string): boolean {
    const name = this.session.store?.getState().timelines[timeline]?.name ?? timeline;
    this.notifications.push(
      this.t("chat.refs.otherTimeline", { name, interpolation: { escapeValue: false } }),
    );
    return false;
  }

  /** A moment the video does not reach yet: the playhead goes to the end, and people hear why. */
  #sayPastEnd(time: string): void {
    const isEmpty = (this.timeline.model?.duration ?? 0) === 0;
    this.#pastEnd = this.notifications.update(
      this.#pastEnd,
      this.t(isEmpty ? "chat.refs.nothingYet" : "chat.refs.pastEnd", { time }),
    );
  }

  /**
   * Tells people when a task of any conversation of the chat ends or AI asks them while the page is
   * in the background: a notice of the browser where they allowed it, which says which
   * conversation, and "●" before the title of the tab until they come back. While the page is in
   * front, a conversation that is not shown and wants to change the project says so in the corner;
   * the rest only shows as a dot in the chat.
   */
  #followChatForNotices(): void {
    if (typeof document === "undefined") return;
    const watched = new Map<string, { conversation: unknown; stop: () => void }>();
    const titleOf = (chat: string) =>
      this.chat.getSnapshot().runs.find((run) => run.id === chat)?.title || this.t("chat.untitled");
    const follow = () => {
      const ids = new Set(this.chat.getSnapshot().runs.map((run) => run.id));
      for (const [chat, { conversation, stop }] of watched) {
        if (ids.has(chat) && this.chat.conversationOf(chat) === conversation) continue;
        stop();
        watched.delete(chat);
      }
      for (const chat of ids) {
        const conversation = this.chat.conversationOf(chat);
        if (!conversation || watched.has(chat)) continue;
        let last = conversation.getSnapshot().last;
        const stop = conversation.subscribe(() => {
          const now = conversation.getSnapshot().last;
          if (now === last) return;
          last = now;
          if (now?.end === "done" && this.#hasClips()) this.reminders.note("ai");
          // People who stopped it know it is over.
          if (!now || now.end === "stopped" || document.visibilityState !== "hidden") return;
          const entries = conversation.getSnapshot().entries;
          const handed = proposedIn(entries);
          this.#notice(
            handed === "plan"
              ? "plan"
              : handed
                ? "asking"
                : now.end === "failed"
                  ? "failed"
                  : "done",
            chat,
          );
        });
        watched.set(chat, { conversation, stop });
      }
    };
    this.chat.subscribe(follow);
    follow();
    // A change that waits for people to allow it: each new one is told, as a question is.
    let waiting = new Set(this.chat.getSnapshot().allApprovals.map(({ id }) => id));
    this.chat.subscribe(() => {
      const snapshot = this.chat.getSnapshot();
      const now = snapshot.allApprovals;
      const added = now.filter(({ id }) => !waiting.has(id));
      waiting = new Set(now.map(({ id }) => id));
      if (added.length === 0) return;
      if (document.visibilityState === "hidden") {
        this.#notice("approve", added[0]?.chat);
        return;
      }
      for (const chat of new Set(added.map((each) => each.chat))) {
        if (chat === snapshot.id) continue;
        const changes = added
          .filter((each) => each.chat === chat)
          .flatMap((each) => each.request.changes);
        const count = placesOf(
          summaryOf([
            {
              role: "tool",
              call: chat,
              name: "aq_edit",
              ok: true,
              text: "",
              at: 0,
              data: { changes },
            },
          ]),
        );
        this.notifications.push(
          this.t("chat.notify.approveIn", {
            title: titleOf(chat),
            count: Math.max(1, count),
            interpolation: { escapeValue: false },
          }),
          {
            actions: [
              {
                label: this.t("chat.notify.approveGo"),
                run: () => this.#showChat(chat),
              },
            ],
          },
        );
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") this.attention.set(false);
    });
  }

  /** The conversation of the chat, or the AI tool on this computer, that an origin of AI is of. */
  #aiNamed(origin: string): AiName | undefined {
    if (!origin.startsWith("ai:")) return undefined;
    const chat = this.chat.chatOfTask(origin.slice("ai:".length));
    if (chat) return chat.title ? { id: chat.id, name: chat.title, kind: "chat" } : undefined;
    const tool = this.#toolSessions?.whoIs(origin);
    if (tool) return tool;
    // One of before a reload, as the record of its changes has it.
    const batch = this.tools.batchOf(origin);
    return batch && { id: origin, name: toolName(this.t, batch.client), kind: "tool" };
  }

  /** What tags call the AI tools that called anything here, by their worker. */
  readonly #toolNames = new Map<string, string>();
  /** The call each conversation runs, so that each one is told once. */
  readonly #calls = new Map<string, string>();

  /** Who an AI at work is: a tool by its name, and a conversation by its own where several run. */
  #aiName(worker: string, alone: boolean): string {
    if (isToolWorker(worker)) return this.#toolNames.get(worker) ?? toolName(this.t, undefined);
    if (alone) return this.t("ai.presence.name");
    const run = this.chat.getSnapshot().runs.find(({ id }) => id === worker);
    return run?.title || this.t("ai.presence.name");
  }

  /** What a conversation calls now, and that its turn began or is over. */
  #followTurn(chat: string, conversation: ChatConversation): void {
    const { running, last } = conversation.getSnapshot();
    if (!running?.task) {
      this.#calls.delete(chat);
      // An error or its limit ends it as well, and what it did stays to be seen for a moment.
      this.presence.end(chat, last?.end === "stopped");
      return;
    }
    const origin = aiTask(running.task);
    this.presence.start(chat, origin);
    const { tool } = running;
    if (!tool || this.#calls.get(chat) === tool.id) return;
    this.#calls.set(chat, tool.id);
    this.presence.call(chat, origin, tool.name, tool.args);
  }

  /** Has the timeline show where AI is, and what it changed last. */
  #showPresence(): void {
    const { presence, timeline } = this;
    let shown: string | undefined;
    let lit = 0;
    const show = () => {
      const { marks, places, written } = presence.getSnapshot();
      shown = timeline.model?.id;
      timeline.setAi(clipMarksOn(marks, shown), places);
      const { clips, serial } = written;
      if (serial === lit) return;
      lit = serial;
      if (clips.size > 0 && !reducedMotion()) timeline.flashAi(clips);
    };
    presence.subscribe(show);
    let { selection } = timeline.getSnapshot();
    timeline.subscribe(() => {
      if (timeline.model?.id !== shown) show();
      const now = timeline.getSnapshot().selection;
      if (now === selection) return;
      selection = now;
      if (now.size > 0) presence.goOn();
    });
    // The titles of conversations, which come after their first words.
    this.chat.subscribe(() => presence.refresh());
    const follow = () => {
      const { store } = this.session;
      presence.follow(store);
      if (store) void this.undo.loaded(store).then(() => this.#restorePresence(store));
    };
    let open: ProjectStore | undefined;
    this.session.subscribe(() => {
      if (this.session.store === open) return;
      open = this.session.store;
      follow();
    });
    open = this.session.store;
    follow();
  }

  /** What AI changed last before the page was loaded again shows as it did. */
  #restorePresence(store: ProjectStore): void {
    if (this.session.store !== store) return;
    const last = this.undo
      .getSnapshot()
      .restored.filter(({ about }) => about.kind === "ai")
      .toSorted((a, b) => a.about.to - b.about.to)
      .at(-1);
    if (!last) return;
    const { origin, about } = last;
    // A batch of an AI tool goes by the name of the tool, and its session is over.
    const worker = about.tool === undefined ? origin : `mcp:${origin}`;
    if (about.tool !== undefined) this.#toolNames.set(worker, about.tool);
    this.presence.restore(origin, worker);
  }

  /** The parts of what an origin did that are at a place of the project, or inside of it. */
  #partsAt(origin: Origin, place: Path): readonly UndoPart[] {
    return (this.session.store?.partsOf(origin) ?? []).filter(
      ({ state, paths }) =>
        state === "done" &&
        paths.some((path) => place.every((each, index) => path[index] === each)),
    );
  }

  /** Why what AI changed at a place cannot go back on its own, if nothing of it can. */
  partBlocked(origin: Origin, place: Path): UndoPart["blocked"] {
    const parts = this.#partsAt(origin, place);
    return parts.some(({ blocked }) => blocked === undefined)
      ? undefined
      : (parts[0]?.blocked ?? "changed");
  }

  /** Takes back what AI changed at one place, such as a property, with what has to go along. */
  async takeBackPlace(origin: Origin, place: Path): Promise<void> {
    const which = this.#partsAt(origin, place)
      .filter(({ blocked }) => blocked === undefined)
      .flatMap(({ paths }) => paths.slice(0, 1));
    if (which.length > 0) await this.takeBackPart(origin, which, "undo");
  }

  /** What a task of a conversation does now, as the line of its work says it. */
  #doingOf(conversation: ChatConversation): string | undefined {
    const running = conversation.getSnapshot().running;
    if (!running) return undefined;
    const live = conversation.live.getState();
    return phaseOf(this.t as unknown as Say, {
      running,
      live: livePhase(live),
      heardAt: live.heardAt,
      look: this.looks.getSnapshot(),
      approving: undefined,
      now: Date.now(),
      names: chatNamesIn(this.session.store?.getState()),
    }).text;
  }

  /** Shows a conversation in the chat, with the chat open, at what waits for people in it. */
  #showChat(chat: string): void {
    this.layout.openPanel("chat");
    void this.chat.open(chat);
  }

  /** Whether the chat has something for people that they have not seen: "●" before the title. */
  readonly attention = new Flag();

  #notice(what: "done" | "asking" | "plan" | "failed" | "approve", chat?: string): void {
    this.attention.set(true);
    if (typeof Notification === "undefined" || Notification.permission === "denied") return;
    // The browser is asked the first time there is something to tell, not before.
    if (Notification.permission === "default") {
      if (this.#askedToNotify) return;
      this.#askedToNotify = true;
      void Notification.requestPermission().then(
        (answer) => answer === "granted" && this.#showNotice(what, chat),
        () => {},
      );
      return;
    }
    this.#showNotice(what, chat);
  }

  #showNotice(what: "done" | "asking" | "plan" | "failed" | "approve", chat?: string): void {
    const name = this.session.store?.getState().manifest.name ?? "AnimaQuill";
    // Which conversation, where the window has more than one: the title of each says.
    const runs = this.chat.getSnapshot().runs;
    const title = runs.length > 1 ? runs.find((run) => run.id === chat)?.title : undefined;
    try {
      const notice = new Notification(this.t(`chat.notify.${what}`), {
        body: title
          ? this.t("chat.notify.in", {
              title,
              project: name,
              interpolation: { escapeValue: false },
            })
          : name,
        tag: chat === undefined ? "animaquill-chat" : `animaquill-chat-${chat}`,
      });
      notice.addEventListener("click", () => {
        window.focus();
        if (chat === undefined) this.layout.openPanel("chat");
        else this.#showChat(chat);
        notice.close();
      });
    } catch {
      // Some browsers only make notices from a service worker: the title says it still.
    }
  }

  /**
   * As people start an export, not once it is done: they are elsewhere by then, and some browsers
   * only take the question right after a press.
   */
  #askToNotify(): void {
    if (typeof Notification === "undefined" || Notification.permission !== "default") return;
    if (this.#askedToNotify) return;
    this.#askedToNotify = true;
    void Notification.requestPermission().catch(() => {});
  }

  /**
   * An export is done: people may be in another program by then, so the browser says it, where they
   * let it. In front of them the button of the title bar does.
   */
  #exported({ file, path }: ExportResult): void {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    if (document.visibilityState === "visible" && document.hasFocus()) return;
    try {
      const notice = new Notification(
        this.t("export.done.notice", { file, interpolation: { escapeValue: false } }),
        { body: path, tag: "animaquill-export" },
      );
      notice.addEventListener("click", () => {
        window.focus();
        notice.close();
      });
    } catch {
      // Some browsers only make notices from a service worker: the button says it still.
    }
  }

  async exportFrame(format?: StillFormat): Promise<void> {
    if (await this.#readyToExport()) await this.stills.run(format);
  }

  async exportVideo(): Promise<void> {
    if (await this.#readyToExport()) await this.videos.start();
  }

  /** Resolves to false when people would rather stay with what they are trying out. */
  async #settleTrial(): Promise<boolean> {
    await this.trials.settle();
    const { count } = this.trials.getSnapshot();
    if (count === 0) return !this.trials.notKept || this.#leaveWithoutKeeping();
    const { t } = this;
    const answer = await this.dialogs.choose({
      title: t("trial.leaveTitle", { count }),
      message: t("trial.leaveMessage"),
      choices: [
        { id: "discard", label: t("trial.discard"), kind: "danger" },
        { id: "keep", label: t("trial.keep") },
        { id: "save", label: t("trial.save"), kind: "primary" },
      ],
    });
    if (answer === undefined) return false;
    if (answer === "save") return this.#saveTrial();
    if (answer === "discard") {
      this.trials.discard();
      return true;
    }
    return (await this.trials.settle()) || this.#leaveWithoutKeeping();
  }

  #leaveWithoutKeeping(): Promise<boolean> {
    const { t } = this;
    return this.dialogs.confirm({
      title: t("trial.notKeptTitle"),
      message: t("trial.notKeptMessage"),
      confirm: t("project.leaveAnyway"),
      danger: true,
    });
  }

  /** Resolves to false when people would rather stay with what could not be saved. */
  async #leaveProject(): Promise<boolean> {
    if (!this.session.store) return true;
    this.nudge.finish();
    if (!(await this.typing.settle())) return false;
    if (!(await this.#settleCode())) return false;
    if (!(await this.#settleTrial())) return false;
    if (!(await this.session.trySave())) {
      const { t } = this;
      const leave = await this.dialogs.confirm({
        title: t("project.unsavedTitle"),
        message: t("project.unsavedWarning"),
        confirm: t("project.leaveAnyway"),
        danger: true,
      });
      if (!leave) return false;
    }
    // Its opening is over: what is not compared yet is not, as the parts close one by one.
    this.opening.giveUp();
    // A cover of the project as people leave it, while its files can still be read.
    this.covers?.leaving();
    await this.layout.detach();
    this.projectNav.close();
    // The folder gets what is waiting first, and the next window gets to write it.
    await this.projectFolders?.close();
    await this.session.close();
    return true;
  }

  #registerProjectActions(): void {
    const isOpen = () => this.session.store !== undefined;
    this.actions.register({
      id: "project.new",
      title: (t) => t("project.new"),
      run: () => void this.newProject(),
      // Browsers keep Ctrl+N for themselves.
      keys: ["mod+alt+n"],
      menu: { name: "file", group: "open" },
    });
    if (this.projectFolders) {
      this.actions.register({
        id: "project.openFolder",
        title: (t) => t("folder.openAction"),
        run: () => void this.openFolder(),
        keys: ["mod+o"],
        menu: { name: "file", group: "open" },
      });
    }
    this.actions.register({
      id: "project.close",
      title: (t) => t("project.close"),
      run: () => void this.closeProject(),
      menu: { name: "file", group: "open" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "project.save",
      title: (t) => t("project.save"),
      run: () => void this.save(),
      keys: ["mod+s"],
      menu: { name: "file", group: "project" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "project.properties",
      title: (t) => t("projectProps.action"),
      run: () => this.openProjectProperties(),
      keys: ["mod+alt+,"],
      menu: { name: "file", group: "project" },
      enabled: isOpen,
      visible: isOpen,
    });
    for (const group of PROJECT_GROUPS) {
      this.actions.register({
        id: `project.properties.${group}`,
        palette: "search",
        title: (t) => t("projectProps.openGroup", { group: t(`projectProps.groups.${group}`) }),
        run: () => this.openProjectProperties({ group, depth: 1 }),
        enabled: isOpen,
        visible: isOpen,
      });
    }
    this.actions.register({
      id: "project.rename",
      title: (t) => t("project.renameAction"),
      run: () => this.renameProject(),
      menu: { name: "file", group: "project" },
      enabled: isOpen,
      visible: isOpen,
    });
    this.actions.register({
      id: "project.importMedia",
      title: (t) => t("assets.importAction"),
      run: () => void this.pickFiles(),
      menu: { name: "file", group: "project" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "project.frameRate",
      title: (t) => t("project.frameRate"),
      run: () => this.openProjectProperties({ group: "picture", depth: 1, item: "fps" }),
      menu: { name: "file", group: "project" },
      enabled: isOpen,
      visible: isOpen,
    });
    if (this.projectFolders) {
      const isOnlyHere = () => this.isOnlyHere;
      this.actions.register({
        id: "project.moveToFolder",
        title: (t) => t("folder.move.action"),
        run: () => void this.moveToFolder(),
        menu: { name: "file", group: "folder" },
        enabled: isOnlyHere,
        visible: isOnlyHere,
      });
    }
    // Where projects are folders, opening one takes the place of bringing one into the browser.
    if (!this.projectFolders) {
      this.actions.register({
        id: "project.importFolder",
        title: (t) => t("transfer.importAction"),
        run: () => void this.importProject(),
        menu: { name: "file", group: "folder" },
      });
    }
    this.actions.register({
      id: "project.exportFolder",
      title: (t) => t("transfer.exportAction"),
      run: () => void this.exportProject(),
      menu: { name: "file", group: "folder" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "project.exportVideo",
      title: (t) => t("export.video.action"),
      // As in Premiere; on a Mac that puts the window away, and Final Cut has this one.
      keys: [this.keybindings.platform === "mac" ? "mod+e" : "mod+m"],
      run: () => void this.exportVideo(),
      menu: { name: "file", group: "export" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "project.checkOutput",
      title: (t) => t("export.checkup.action"),
      run: () => void this.checkOutput(),
      menu: { name: "file", group: "export" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "project.exportFrame",
      title: (t) => t("export.frameAction"),
      run: () => void this.exportFrame("png"),
      menu: { name: "file", group: "export" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "project.exportFrameJpg",
      title: (t) => t("export.frameActionJpg"),
      run: () => void this.exportFrame("jpg"),
      menu: { name: "file", group: "export" },
      enabled: isOpen,
    });
  }

  /** The buttons of the box of the chat as commands, and sending the frame from the preview. */
  #registerChatActions(): void {
    const hasProject = () => this.session.store !== undefined && this.timeline.model !== undefined;
    const viaBox = (which: Exclude<keyof ComposeHandlers, "insert">) => () => {
      // The box takes it right away where it is there, else once the chat shows.
      const run = this.#compose(which);
      if (run) {
        run();
        return;
      }
      this.layout.openPanel("chat");
      requestAnimationFrame(() => this.#compose(which)?.());
    };
    // Option and a letter types a character on a Mac: there it is with Control as well.
    const keys = (letter: string) => [
      this.keybindings.platform === "mac" ? `ctrl+alt+${letter}` : `alt+${letter}`,
    ];
    this.actions.register({
      id: "chat.askHere",
      title: (t) => t("chat.action.askHere"),
      run: () => this.askHere(),
      keys: ["mod+i"],
      enabled: () => this.session.store !== undefined,
    });
    this.actions.register({
      id: "chat.goToAnswer",
      title: (t) => t("chat.action.goToAnswer"),
      run: () => goToAnswer(this),
      keys: keys("i"),
      enabled: () => this.asks.getSnapshot().asks.length > 0,
    });
    this.actions.register({
      id: "chat.addSelection",
      title: (t) => t("chat.action.addSelection"),
      run: () => {
        const target = selectedNow(this);
        if (target) this.addToChat(target.about.flatMap(({ ref }) => (ref ? [ref] : [])));
      },
      enabled: () => this.session.store !== undefined && selectedNow(this) !== undefined,
    });
    this.actions.register({
      id: "chat.insertTime",
      title: (t) => t("chat.action.insertTime"),
      run: viaBox("time"),
      keys: keys("t"),
      scope: "chat",
      enabled: hasProject,
    });
    this.actions.register({
      id: "chat.insertSelection",
      title: (t) => t("chat.action.insertSelection"),
      run: viaBox("selection"),
      keys: keys("o"),
      scope: "chat",
      enabled: () => hasProject() && this.pointing.getSnapshot().count > 0,
    });
    this.actions.register({
      id: "chat.sendFrame",
      title: (t) => t("chat.action.sendFrame"),
      run: () => this.sendFrameToChat(),
      keys: keys("s"),
      scope: "chat",
      enabled: hasProject,
    });
    this.actions.register({
      id: "chat.addPicture",
      title: (t) => t("chat.action.addPicture"),
      run: viaBox("picture"),
      enabled: () => this.session.store !== undefined,
    });
    this.actions.register({
      id: "chat.openModels",
      title: (t) => t("chat.action.openModels"),
      run: viaBox("models"),
      keys: keys("m"),
      scope: "chat",
      enabled: () => this.session.store !== undefined,
    });
    this.actions.register({
      id: "chat.cycleReasoning",
      title: (t) => t("chat.action.cycleReasoning"),
      run: viaBox("effort"),
      keys: keys("r"),
      scope: "chat",
      enabled: () => this.session.store !== undefined,
    });
    this.actions.register({
      id: "chat.newConversation",
      title: (t) => t("chat.action.newConversation"),
      run: () => {
        this.layout.openPanel("chat");
        // One that runs goes on where it is.
        this.chat.newConversation();
        requestAnimationFrame(() => this.#compose("focus")?.());
      },
      // Ctrl+Alt+N, ⌘⌥N: not what AltGr types (`comboOf`).
      keys: ["mod+alt+n"],
      scope: "chat",
      enabled: () => this.session.store !== undefined,
    });
    this.actions.register({
      id: "chat.openPlus",
      title: (t) => t("chat.action.openPlus"),
      run: viaBox("plus"),
      keys: keys("a"),
      scope: "chat",
      enabled: () => this.session.store !== undefined,
    });
  }

  #registerCodeActions(): void {
    const hasSelection = () => this.files.getSnapshot().selected !== undefined;
    this.actions.register({
      id: "code.save",
      title: (t) => t("code.saveFile"),
      // Saved code is a change of the project like any other: the folder gets it right away.
      run: () => void this.code.save().then(() => this.projectFolders?.flush()),
      keys: ["mod+s"],
      scope: "code",
      // What shows may be the details of a resource, with the file behind them.
      enabled: () => this.code.getSnapshot().active !== undefined && this.resourcePages.showsCode,
    });
    this.actions.register({
      id: "files.rename",
      title: (t) => t("files.renameAction"),
      run: () => void this.files.rename(),
      keys: ["f2"],
      scope: "files",
      enabled: hasSelection,
    });
    this.actions.register({
      id: "files.remove",
      title: (t) => t("files.removeAction"),
      run: () => void this.files.remove(),
      keys: ["delete"],
      scope: "files",
      enabled: hasSelection,
    });
  }

  /**
   * The settings, with or without a project: from the file menu, `Ctrl+,` and the palette, which
   * also goes to each group by its name.
   */
  #registerSettingsActions(): void {
    this.actions.register({
      id: "settings.open",
      title: (t) => t("settings.title"),
      run: () => this.openSettings(),
      keys: ["mod+,"],
      menu: [
        { name: "file", group: "settings", title: (t) => t("settings.menu") },
        // The settings and their keys were panels once: the end of the view menu, as they were.
        { name: "view", group: "settings", title: (t) => t("settings.menu"), last: true },
      ],
    });
    for (const group of SETTINGS_GROUPS) {
      this.actions.register({
        id: `settings.open.${group}`,
        palette: "search",
        title: (t) => t("settings.openGroup", { group: t(`settings.groups.${group}`) }),
        run: () => this.openSettings({ group, depth: group === "packs" ? 2 : 1 }),
        ...(group === "keys" && {
          menu: {
            name: "view",
            group: "settings",
            title: (t) => t("settings.keysMenu"),
            last: true,
          },
        }),
      });
    }
  }

  #registerHelpActions(): void {
    const opens = (url: string) => () => window.open(url, "_blank", "noopener,noreferrer");
    this.actions.register({
      id: "help.guide",
      title: (t) => t("help.guide"),
      run: opens(USER_GUIDE),
      menu: { name: "help", group: "guide" },
    });
    this.actions.register({
      id: "help.keys",
      title: (t) => t("settings.groups.keys"),
      run: () => this.openSettings({ group: "keys", depth: 1 }),
      menu: { name: "help", group: "guide" },
      // The palette and the list of shortcuts have it as the group of the settings that it is.
      palette: false,
    });
    this.actions.provide(() =>
      this.examples
        .getSnapshot()
        .toSorted((a, b) => Number(a.kind === "template") - Number(b.kind === "template"))
        .map((example) => ({
          id: `help.example.${example.id}`,
          title: (t) => t("help.openExample", { name: example.name }),
          run: () => void this.openExample(example),
          palette: "search",
          menu: {
            name: "help",
            group: "guide",
            title: () => example.name,
            submenu: { id: "examples", title: (t) => t("help.examples") },
          },
        })),
    );
    this.actions.register({
      id: "help.localAi",
      title: (t) => t("localAi.action"),
      run: () => this.openLocalAiGuide(),
      menu: { name: "help", group: "localAi" },
    });
    this.actions.register({
      id: "help.releases",
      title: (t) => t("settings.about.changelog"),
      run: opens(RELEASES),
      menu: { name: "help", group: "editor" },
    });
    this.actions.register({
      id: "help.feedback",
      title: (t) => t("help.feedback"),
      run: opens(ISSUES),
      menu: { name: "help", group: "editor" },
    });
    this.actions.register({
      id: "help.diagnostics",
      title: (t) => t("panel.performance.title"),
      run: () => this.layout.openPanel("performance"),
      // It is a panel beside a project, which the palette has as every panel.
      visible: () => this.session.store !== undefined,
      palette: false,
      menu: { name: "help", group: "editor" },
    });
    this.actions.register({
      id: "help.about",
      title: (t) => t("about.title"),
      run: () => this.showAbout(),
      menu: { name: "help", group: "about" },
    });
  }

  /** What taking back or doing again came to, when there is something to say about it. */
  tellUndo(result: UndoResult): void {
    const message = this.#undoMessage(result);
    if (message !== undefined) this.notifications.push(message);
  }

  #undoMessage(result: UndoResult): string | undefined {
    if (result.ok) {
      return result.obstacle ? this.t(`notice.undoPartly.${result.obstacle}`) : undefined;
    }
    if (result.error.obstacle) return this.t(`notice.undoBlocked.${result.error.obstacle}`);
    return commandFailedText(this.t, result.error);
  }

  /**
   * Goes back to before `operation`, one step after the other as undo does: what people did here
   * since then, what AI did in between, and what is tried out where it came in. Stops at the first
   * step of their own that is kept from going back, and says why.
   */
  async undoTo(operation: Operation): Promise<string | undefined> {
    const { store } = this.session;
    if (!store || !this.operations.canUndoTo(operation)) return undefined;
    // Each round takes one step, of the project or of what is tried out, and there are so many.
    for (let round = 0; round < 2000 && store.lastStep >= operation.step; round++) {
      const before = this.latest.next("undo");
      if (!before) break;
      if (before.kind !== "own") {
        await this.latest.go("undo");
        const after = this.latest.next("undo");
        const isStuck =
          before.kind !== "trial" &&
          after?.kind === before.kind &&
          after.change.step === before.change.step;
        if (this.session.store !== store || isStuck) break;
        continue;
      }
      const { lastStep } = store;
      const message = this.#undoMessage(store.undo());
      if (message !== undefined) return message;
      if (store.lastStep === lastStep) break;
    }
    return undefined;
  }

  /** Does again what people here took back last, as redo does. */
  redoLast(): string | undefined {
    const { store } = this.session;
    if (!store) return undefined;
    if (this.trials.redoesFirst) {
      this.trials.redo();
      return undefined;
    }
    return this.#undoMessage(store.redo());
  }

  /** Takes back an AI task or a batch of files as a whole, or does it again. */
  async undoOperation(operation: Operation, direction: "undo" | "redo"): Promise<void> {
    if (operation.origin === undefined) return;
    await this.takeBackOrigin(operation.origin, direction);
  }

  /**
   * Takes back all of an AI task or a batch of files, or does it again, one window at a time, and
   * says what came of it. What came from the folder goes back the way its notice takes it, which
   * keeps the folder's version first.
   */
  async takeBackOrigin(
    origin: Origin,
    direction: "undo" | "redo",
  ): Promise<UndoResult | undefined> {
    const { store } = this.session;
    if (!store) return undefined;
    // What came from the folder goes back the way its notice takes it, which says itself how it went.
    if (direction === "undo") {
      const folder = this.projectFolders?.undoBatch(origin, this.undo.aboutOf(origin)?.files);
      if (folder) return folder;
    }
    const isRest = this.changes.rowsOf(origin).some(({ place }) => place && place.state !== "in");
    const result = isFileBatch(origin)
      ? await this.undo.takeBack(origin, direction)
      : await this.latest.acting(origin, direction, () => this.undo.takeBackAll(origin, direction));
    if (!result) return undefined;
    this.#followUndo(origin);
    if (!result.ok) {
      this.tellUndo(result);
      return result;
    }
    const paths = result.patches.map(({ path }) => path);
    this.#tellTakenBack(origin, direction, store, result, { isRest }, () =>
      // The rest comes back as the rest: what had gone before on its own stays gone.
      isRest ? this.takeBackPart(origin, paths, "redo") : this.takeBackOrigin(origin, "redo"),
    );
    return result;
  }

  /**
   * Takes back one thing of an AI task or a batch, or does it again, as the row of its card says.
   * That shows in the row itself: people only hear of what did not go.
   */
  async takeBackPart(
    origin: Origin,
    which: readonly Path[],
    direction: "undo" | "redo",
  ): Promise<void> {
    const result = await this.latest.acting(origin, direction, () =>
      this.undo.takeBackPart(origin, which, direction),
    );
    if (!result) return;
    this.#followUndo(origin);
    if (!result.ok) this.tellUndo(result);
  }

  /**
   * What the button for all of an AI task or a batch does now, on its card and in the list of what
   * happened: it takes back as long as any of its places can go, which its rows know best.
   */
  undoStateOf(origin: Origin, rows?: readonly ChangeRow[]): UndoState {
    const state = this.undo.stateOf(origin);
    if (isFileBatch(origin) || (state.direction === "undo" && !state.whyNot)) return state;
    const direction = directionOf(rows ?? this.changes.rowsOf(origin));
    return direction ? { direction } : state;
  }

  /** The marks, notices and numbers of a task follow what was taken back of it, or came again. */
  #followUndo(origin: Origin): void {
    if (this.tools.batchOf(origin)) this.tools.followUndo(origin);
    else if (origin.startsWith(AI_PREFIX)) {
      this.chat.followUndo();
    }
    const notice = this.#undoNotices.get(origin);
    const isBack = this.changes.rowsOf(origin).every(({ place }) => place?.state === "in");
    if (notice !== undefined && isBack) this.notifications.dismiss(notice);
  }

  /** What an AI step is called: "AI 的「标题上移」", in the words AI had for it. */
  #aiStepText({ origin, changes }: LatestChange, direction: "undo" | "redo", more = 0): string {
    const { t } = this;
    const written = changes.map(({ patch, inverse }) => (direction === "undo" ? patch : inverse));
    const state = this.session.store?.getState();
    const [first, ...others] = this.changes.rowsAt(
      origin,
      written.map(({ path }) => path),
    );
    const row = this.changes.rowsOf(origin).find(({ key }) => key === first);
    const said =
      this.changes.saidOf(origin, written) ??
      (row && changeLine(t, row.change, state, true, row.pieces.length, this.keyframes.describe));
    const batch = this.tools.batchOf(origin);
    const who = batch ? toolName(t, batch.client) : t("edit.ai");
    if (said === undefined) return t("edit.aiSome", { who });
    const letters = [...said.replace(/[。.]$/, "")];
    const what =
      letters.length > MOST_SAID
        ? `${letters.slice(0, MOST_SAID - 1).join("")}…`
        : letters.join("");
    const isTold = this.changes.saidOf(origin, written) !== undefined;
    const count = more > 0 ? more + 1 : isTold ? 1 : others.length + 1;
    return t(more > 0 ? "edit.aiSteps" : count > 1 ? "edit.aiPlaces" : "edit.aiStep", {
      who,
      what,
      count,
      interpolation: { escapeValue: false },
    });
  }

  /** What people took back of AI's work is called: "撤掉 AI 改的「Logo」". */
  #backStepText({ origin, paths }: BackChange): string {
    const { t } = this;
    const [first, ...others] = this.changes.rowsAt(origin, paths);
    const row = this.changes.rowsOf(origin).find(({ key }) => key === first);
    const batch = this.tools.batchOf(origin);
    const who = batch ? toolName(t, batch.client) : t("edit.ai");
    const what = row && changeName(t, row.change, this.session.store?.getState());
    if (what === undefined || others.length > 0) {
      return t("edit.backSome", { who, count: Math.max(others.length + 1, 1) });
    }
    return t("edit.backOne", { who, what, interpolation: { escapeValue: false } });
  }

  /** What undo or redo is about now, for the menu, the buttons and the command palette. */
  #nextStepText(direction: "undo" | "redo"): string | undefined {
    const next = this.latest.next(direction);
    if (!next) return undefined;
    if (next.kind === "trial") return this.t("edit.trial");
    if (next.kind === "ai") return this.#aiStepText(next.change, direction);
    if (next.kind === "back") return this.#backStepText(next.change);
    const operation = this.operations.ofStep(next.change.step);
    return operation && operationText(this.t, operation);
  }

  /** Undo took back what AI did last, or redo did it again: people hear what that was. */
  #tellAiStep({ direction, change, result }: AiStep): void {
    const { store } = this.session;
    if (!store) return;
    const { origin } = change;
    this.#followUndo(origin);
    const said = this.#aiUndone;
    const shown = said && this.notifications.has(said.notice) ? said : undefined;
    if (direction === "redo") this.#aiUndone = undefined;
    if (!result.ok) {
      const { obstacle } = result.error;
      if (!obstacle) this.tellUndo(result);
      else {
        this.notifications.push(
          this.t(obstacle === "inUse" ? "notice.undoBlocked.aiInUse" : "notice.undoBlocked.ai", {
            what: this.#aiStepText(change, direction),
            interpolation: { escapeValue: false },
          }),
        );
      }
      return;
    }
    const before = direction === "undo" && shown?.origin === origin ? shown.steps : [];
    const steps = [change, ...before];
    const what = this.#aiStepText(change, direction, before.length);
    const paths = steps.flatMap(({ changes }) => changes.map(({ patch }) => patch.path));
    const notice = this.#tellTakenBack(origin, direction, store, result, { what }, () =>
      this.takeBackPart(origin, paths, "redo"),
    );
    this.#aiUndone = notice === undefined ? undefined : { notice, origin, steps };
  }

  /**
   * What taking back came to: what or how many places went back, and how many stayed because they
   * were changed since, with the way to see which, and to do it again.
   */
  #tellTakenBack(
    origin: Origin,
    direction: "undo" | "redo",
    store: ProjectStore,
    result: UndoResult & { readonly ok: true },
    { what: step, isRest }: { readonly what?: string; readonly isRest?: boolean },
    again: () => Promise<unknown>,
  ): number | undefined {
    const rowsAt = (paths: readonly Path[]) => {
      const rows = this.changes.rowsAt(origin, paths);
      // A batch of files, or a task nobody told the changes of: its objects.
      return rows.length > 0 ? rows : paths.map((path) => objectKey(objectOfPath(path)));
    };
    const kept = new Set(rowsAt(result.kept));
    const went = new Set(rowsAt(result.patches.map(({ path }) => path)));
    const said = this.#undoNotices.get(origin);
    const goesOn = step !== undefined && said !== undefined && said === this.#aiUndone?.notice;
    if (said !== undefined && !goesOn) this.notifications.dismiss(said);
    this.#undoNotices.delete(origin);
    const { t, notifications, dialogs } = this;
    const notice = tellTakenBack(
      { t, notifications, dialogs, describe: this.keyframes.describe },
      store.getState(),
      {
        direction,
        ...(step !== undefined && { what: step }),
        ...(isRest && { isRest }),
        count: [...went].filter((key) => !kept.has(key)).length,
        kept: result.kept,
        keptCount: kept.size,
        obstacle: result.obstacle,
        keptBy: this.keptByOf(origin, result.kept),
      },
      () => void again(),
      goesOn ? said : undefined,
    );
    if (direction === "undo" && notice !== undefined) this.#undoNotices.set(origin, notice);
    return notice;
  }

  /** Who changed places of an origin since, by their name where that is known, see `keptByOf`. */
  keptByOf(origin: Origin, paths: readonly Path[]): KeptBy | undefined {
    return keptByOf(this.session.store?.keptChanges() ?? [], origin, paths, (by) => {
      if (!by.startsWith(AI_PREFIX)) return undefined;
      const batch = this.tools.batchOf(by);
      if (batch) return toolName(this.t, batch.client);
      const chat = this.chat.chatOfTask(by.slice(AI_PREFIX.length));
      return chat ? chat.title || this.t("chat.untitled") : undefined;
    });
  }

  /** What lists show of an AI task or a batch, as far as this window knows it now. */
  #describeUndo(origin: Origin): Partial<UndoAbout> {
    const operation = this.operations?.getSnapshot().find((each) => each.origin === origin);
    const about: { -readonly [K in keyof UndoAbout]?: UndoAbout[K] } = {};
    const tally = this.changes.tallyOf(origin);
    if (tally) about.count = tally.count;
    else if (operation) about.count = operation.count;
    // A batch of an AI tool on this computer, see `BridgeExecutor`.
    const batch = this.tools.batchOf(origin);
    if (batch) {
      about.tool = toolName(this.t, batch.client);
      about.from = batch.startedAt;
    } else if (origin.startsWith("ai:")) {
      const label = this.chat.labelOf(origin.slice("ai:".length));
      if (label !== undefined) about.label = label;
    } else {
      const files = this.projectFolders?.filesOf(origin);
      if (files) about.files = files;
    }
    return about;
  }

  #registerEditActions(): void {
    this.actions.register({
      id: "edit.undo",
      title: (t) => t("edit.undo"),
      detail: () => (this.voice.undoesFirst ? this.t("voice.bar") : this.#nextStepText("undo")),
      run: () => {
        if (this.voice.undo() || this.overlay.undo()) return;
        // One of AI takes a moment.
        const stepped = this.latest.go("undo");
        if (stepped) void stepped.then(() => this.voice.undone());
        else this.voice.undone();
      },
      keys: ["mod+z"],
      menu: { name: "edit", group: "history" },
      enabled: () => this.voice.undoesFirst || this.overlay.undoesFirst || this.latest.can("undo"),
    });
    this.actions.register({
      id: "edit.redo",
      title: (t) => t("edit.redo"),
      detail: () => this.#nextStepText("redo"),
      run: () => void this.latest.go("redo"),
      keys: ["mod+shift+z", "mod+y"],
      menu: { name: "edit", group: "history" },
      enabled: () => this.latest.can("redo"),
    });
    // Nobody hears of trying things out before they turned it on, or while there is nothing left of it.
    const hasTrial = () => {
      const { enabled, count, setAside } = this.trials.getSnapshot();
      return enabled || count + setAside > 0;
    };
    this.actions.register({
      id: "trial.compare",
      visible: hasTrial,
      title: (t) => t("trial.action.compare"),
      run: () => this.trials.toggleCompare(),
      menu: { name: "edit", group: "trial" },
      enabled: () => this.trials.getSnapshot().count > 0,
    });
    this.actions.register({
      id: "trial.discard",
      visible: hasTrial,
      title: (t) => t("trial.action.discard"),
      run: () => this.trials.discard(),
      menu: { name: "edit", group: "trial" },
      enabled: () => {
        const { count, setAside } = this.trials.getSnapshot();
        return count + setAside > 0;
      },
    });
  }

  /** The layout menu: every layout, then what can be done with the current one. */
  #registerLayoutActions(isOpen: () => boolean): void {
    let made: { from: readonly LayoutChoice[]; actions: readonly Action[] } | undefined;
    this.actions.provide(() => {
      const { layouts } = this.layout.getSnapshot();
      if (made?.from !== layouts) {
        made = { from: layouts, actions: this.#layoutActions(layouts, isOpen) };
      }
      return made.actions;
    });
    const isCustom = () => isOpen() && this.layout.isCustom(this.layout.getSnapshot().layout);
    this.actions.register({
      id: "layout.saveAs",
      title: (t) => t("layout.saveAs"),
      run: () => void this.#saveLayoutAs(),
      menu: { name: "layout", group: "manage" },
      enabled: isOpen,
    });
    this.actions.register({
      id: "layout.rename",
      title: (t) => t("layout.renameAction"),
      run: () => void this.#renameLayout(),
      menu: { name: "layout", group: "manage", title: (t) => t("layout.rename") },
      enabled: isCustom,
    });
    this.actions.register({
      id: "layout.delete",
      title: (t) => t("layout.deleteAction"),
      run: () => void this.#deleteLayout(),
      menu: { name: "layout", group: "manage", title: (t) => t("layout.delete") },
      enabled: isCustom,
    });
    this.actions.register({
      id: "layout.reset",
      title: (t) => t("layout.reset"),
      run: () => this.layout.resetLayout(),
      menu: { name: "layout", group: "reset" },
      enabled: isOpen,
    });
  }

  /** One for each layout. The first nine have keys, by their place in the list. */
  #layoutActions(layouts: readonly LayoutChoice[], isOpen: () => boolean): readonly Action[] {
    return layouts.map((choice, index) => ({
      id: `layout.switch.${choice.id}`,
      title: (t) => t("action.switchLayout", { layout: choice.title(t) }),
      run: () => this.layout.switchLayout(choice.id),
      ...(index < 9 && { keys: [`alt+shift+${index + 1}`] }),
      menu: { name: "layout", group: choice.custom ? "custom" : "presets", title: choice.title },
      selected: () => this.layout.getSnapshot().layout === choice.id,
      enabled: isOpen,
    }));
  }

  #layoutTitle(): string {
    const { layout, layouts } = this.layout.getSnapshot();
    return layouts.find((choice) => choice.id === layout)?.title(this.t) ?? "";
  }

  async #saveLayoutAs(): Promise<void> {
    const { t } = this;
    const count = this.layout.getSnapshot().layouts.filter((choice) => choice.custom).length;
    const name = await this.dialogs.prompt({
      title: t("layout.saveAsTitle"),
      value: t("layout.newName", { number: count + 1 }),
      hint: t("layout.saveAsHint"),
      confirm: t("layout.saveAsConfirm"),
    });
    if (name !== undefined) this.layout.saveAs(name);
  }

  async #renameLayout(): Promise<void> {
    const { t } = this;
    const { layout } = this.layout.getSnapshot();
    if (!this.layout.isCustom(layout)) return;
    const name = await this.dialogs.prompt({
      title: t("layout.renameTitle"),
      value: this.#layoutTitle(),
      confirm: t("layout.renameConfirm"),
    });
    if (name !== undefined) this.layout.rename(layout, name);
  }

  async #deleteLayout(): Promise<void> {
    const { t } = this;
    const { layout, layouts } = this.layout.getSnapshot();
    if (!this.layout.isCustom(layout)) return;
    const first = layouts[0]?.title(t) ?? "";
    const confirmed = await this.dialogs.confirm({
      title: t("layout.deleteTitle", { name: this.#layoutTitle() }),
      message: t("layout.deleteMessage", { first }),
      confirm: t("layout.deleteConfirm"),
      danger: true,
    });
    if (confirmed) this.layout.remove(layout);
  }

  #registerViewActions(): void {
    const isOpen = () => this.session.store !== undefined;
    this.#registerLayoutActions(isOpen);
    this.actions.register({
      id: "view.commandPalette",
      title: (t) => t("palette.title"),
      run: () => this.palette.toggle(),
      keys: ["mod+shift+p", "f1"],
      menu: { name: "view", group: "commands" },
      palette: false,
    });
    /** What comes with the editor, of one kind, which is in the assets and no panel of its own. */
    const openBuiltIn = (category: (typeof BUILT_IN_PLACES)[number]) => {
      const title = (t: TFunction) => t(`panel.${category}.title`);
      this.actions.register({
        id: `view.open.${category}`,
        title: (t) => t("action.openPanel", { panel: title(t) }),
        run: () => {
          this.library.show("built-in", category);
          this.layout.openPanel("assets", { focus: true });
        },
        menu: { name: "view", group: "panels.left", title },
        ticked: () => {
          const { side, category: shown } = this.library.getSnapshot();
          const { visible } = this.layout.getSnapshot();
          return isOpen() && visible.has("assets") && side === "built-in" && shown === category;
        },
        enabled: isOpen,
      });
    };
    for (const panel of this.panels.list()) {
      this.actions.register({
        id: `view.open.${panel.type}`,
        title: (t) => t("action.openPanel", { panel: panel.title(t) }),
        // Always shows it, also when it is open behind another tab: closing is for the tab.
        run: () => this.layout.openPanel(panel.type, { focus: true }),
        ...(panel.keys ? { keys: panel.keys } : {}),
        menu: { name: "view", group: `panels.${panel.area}`, title: panel.title },
        ticked: () => isOpen() && this.layout.getSnapshot().open.has(panel.type),
        enabled: isOpen,
      });
      // Right after the text, with what else there is to add.
      if (panel.type === "text") for (const category of BUILT_IN_PLACES) openBuiltIn(category);
    }
  }
}

/** The kinds of what comes with the editor that the view menu leads to, in the order it has them. */
const BUILT_IN_PLACES = ["transitions", "fades", "effects", "soundEffects"] as const;

/** What the box of the chat does with the commands of the palette, see `Workbench.composeWith`. */
export interface ComposeHandlers {
  readonly time: () => void;
  readonly selection: () => void;
  readonly picture: () => void;
  /** Opens the "+" menu of the box, from the keyboard. */
  readonly plus: () => void;
  /** Opens the bubble of the model and how hard it reasons. */
  readonly models: () => void;
  /** How hard the model reasons, one step up. */
  readonly effort: () => void;
  readonly focus: () => void;
  /** Leads people who want a first version to what is left to do for it, see `beginWithAi`. */
  readonly begin: () => void;
  /** Puts blocks where the caret is, or at the end; false where the box does not show. */
  readonly insert: (refs: readonly ChatRef[]) => boolean;
}

/** The browser, as people call it: for who takes the calls of AI tools. */
function browserName(): string {
  if (typeof navigator === "undefined") return "";
  const brands =
    (navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } }).userAgentData
      ?.brands ?? [];
  const named = brands.map(({ brand }) => brand);
  if (named.some((brand) => brand.includes("Edge"))) return "Edge";
  if (named.some((brand) => brand.includes("Chrome"))) return "Chrome";
  if (/Firefox\//.test(navigator.userAgent)) return "Firefox";
  if (/Edg\//.test(navigator.userAgent)) return "Edge";
  if (/Chrome\//.test(navigator.userAgent)) return "Chrome";
  return "";
}
