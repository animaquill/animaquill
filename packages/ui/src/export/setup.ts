import type { ProjectState, RenderPlan } from "@animaquill/core";
import type { LocalFolder } from "@animaquill/host";
import { containerOf } from "@animaquill/media";
import { StillFailed } from "@animaquill/render";
import type { TFunction } from "i18next";
import type { TimelineEditor } from "../timeline/editor.ts";
import { formatTimecode, type FrameRate } from "../timeline/frames.ts";
import { Emitter } from "../workbench/emitter.ts";
import { IN_PICTURE, captionedPlan } from "./captions.ts";
import {
  cardFor,
  cardsOf,
  changesShape,
  cleanFileName,
  estimatedBytes,
  formatOfChoice,
  planOfOutput,
  rateOf,
  resolutionsFor,
  type CoverChoice,
  type EncodedSamples,
  type ExportChoice,
  type Format,
  type OutputCard,
  type PlaceId,
} from "./choice.ts";
import type { VideoEncoding } from "./codecs.ts";
import type { ExportCompositor } from "./compositor.ts";
import { framesOf, KEY_FRAME_SECONDS } from "./frames.ts";
import { issueText } from "./issue-text.ts";
import { suggestedName } from "./names.ts";
import { smallPlan } from "./preview-plan.ts";
import type { CaptionsChoice, ExportRange, ExportRequest } from "./request.ts";
import { sampleEncoding } from "./sample.ts";
import { SceneTroubles, type SceneTrouble } from "./scene-troubles.ts";
import type { ExportSettings, KeptChoice, OwnPreset } from "./settings.ts";
import type { SoundEncoding } from "./sound.ts";
import { describeFailure } from "./words.ts";

/** One thing that is in the way of an export, or that people should know of it, in a line. */
export interface SetupIssue {
  readonly severity: "error" | "warning";
  readonly text: string;
  /** Goes to where it is, with the dialog closed. */
  readonly go?: () => void;
}

/** What the dialog shows. */
export interface SetupSnapshot {
  readonly choice: ExportChoice;
  /** The card or the preset of people that the choice is, if any. */
  readonly card: string | undefined;
  /** Something else than the cards and the presets have, so that people may want to keep it. */
  readonly canSave: boolean;
  readonly presets: readonly OwnPreset[];
  readonly range: ExportRange;
  readonly name: string;
  readonly place: PlaceId;
  /** The folder people chose for exports. */
  readonly folder: LocalFolder | undefined;
  readonly cover: CoverChoice | undefined;
  readonly coverFile: boolean;
  readonly captions: CaptionsChoice;
  readonly ownWindow: boolean;
  readonly retryCard: boolean;
  /** How it gets encoded, or nothing where this browser cannot, or while that is found out. */
  readonly encoding: VideoEncoding | undefined;
  readonly sound: SoundEncoding | undefined;
  readonly checking: boolean;
  /** About how large the file gets. `sampled` once some of it was encoded to tell. */
  readonly size: { readonly bytes: number; readonly sampled: boolean } | undefined;
  /** The worst that is in the way, and how much more there is. */
  readonly issue: SetupIssue | undefined;
  readonly moreIssues: number;
  /** The moment the preview shows. */
  readonly at: number;
  /** That moment, as the version of the project has it: small, and before any fit. */
  readonly picture: ImageBitmap | undefined;
  /** The frame people chose for the cover, the same way. */
  readonly coverPicture: ImageBitmap | undefined;
}

export interface ExportSetupOptions {
  readonly state: ProjectState;
  readonly timeline: string;
  /** Where the playhead is. */
  readonly seconds: number;
  readonly rate: FrameRate;
  /** What clips are called, for what is wrong with them. */
  readonly editor: Pick<TimelineEditor, "model">;
  /** The one suggested first. */
  readonly ranges: readonly ExportRange[];
  readonly choice: KeptChoice;
  /** Names that other exports of this project have, without their endings. */
  readonly taken: ReadonlySet<string>;
  readonly audible: boolean;
  /** Whether there are captions that show, so that people choose what becomes of them. */
  readonly captioned: boolean;
  /** The graphics card failed here before, so that the processor encodes. */
  readonly cardFailed: boolean;
  /** Its place in line, or 0 when it goes right away. */
  readonly waiting: number;
  /** Whether there can be a small window of its own. */
  readonly windows: boolean;
  readonly project: string;
  readonly settings: ExportSettings;
  readonly presets: readonly OwnPreset[];
  readonly encodingOf: (
    choice: ExportChoice,
    retryCard: boolean,
  ) => Promise<VideoEncoding | undefined>;
  readonly soundOf: (container: "mp4" | "webm") => Promise<SoundEncoding | undefined>;
  /** Draws a plan, out of sight. `use` says what for. */
  readonly compositor: (
    plan: RenderPlan,
    use: string,
    onTrouble: (layer: string, trouble: SceneTrouble) => void,
  ) => ExportCompositor;
  readonly projectFolder: LocalFolder | undefined;
  readonly folder: LocalFolder | undefined;
  readonly places: readonly PlaceId[];
  readonly chooseFolder: () => Promise<LocalFolder | undefined>;
  readonly chooseImage: (() => Promise<Blob | undefined>) | undefined;
  readonly issues: (range: ExportRange, format: string) => readonly SetupIssue[];
  /** The playhead goes to a moment. */
  readonly goTo: (seconds: number) => void;
  readonly t: TFunction;
}

/** The preview of the dialog has no side longer than this, in pixels. */
const PREVIEW_SIDE = 720;
/** People change several things in a row: the size is worked out once they paused this long. */
const SAMPLE_AFTER_MS = 500;
const PLAIN = { interpolation: { escapeValue: false } };

/**
 * What people decide about an export while its dialog is open, and what follows from it: how it is
 * going to be encoded, about how large it gets, what is in the way, and what it looks like. The
 * dialog only shows it. Nothing here changes the project.
 */
export class ExportSetup {
  readonly #options: ExportSetupOptions;
  readonly #emitter = new Emitter();
  /** Over once the dialog is. */
  readonly #gone = new AbortController();
  #snapshot: SetupSnapshot;
  /** People typed a name, which stays as it is from then on. */
  #named = false;
  /** Which way of encoding was asked for last. */
  #asked: object | undefined;
  #samples: { readonly key: string; readonly samples: EncodedSamples } | undefined;
  #sampling: { readonly key: string; readonly stop: AbortController } | undefined;
  #sampleTimer: ReturnType<typeof setTimeout> | undefined;
  /** A frame that the samples showed cannot be drawn. */
  #broken: { readonly key: string; readonly issue: SetupIssue } | undefined;
  /** Of a version of the project, with its captions or without. */
  #preview: { readonly of: string; readonly compositor: ExportCompositor } | undefined;
  /** What scenes ran into while the samples and the preview were drawn. */
  readonly #troubles = new SceneTroubles({ from: 0, to: Number.POSITIVE_INFINITY });
  /** The preview draws, and goes on with the last moment asked for. */
  #drawing = false;
  /** The moment it draws now, and the frame of the cover it drew last. */
  #drawingAt = 0;
  #coverDrawn: string | undefined;
  #shown = false;

  /** With how it gets encoded, so that the dialog has nothing to fill in once it is there. */
  static async start(options: ExportSetupOptions): Promise<ExportSetup> {
    const setup = new ExportSetup(options);
    await setup.#check();
    return setup;
  }

  private constructor(options: ExportSetupOptions) {
    this.#options = options;
    const { choice: kept, ranges, seconds, presets, places, folder } = options;
    const { place: keptPlace, captions = IN_PICTURE, ...choice } = kept;
    const range = ranges[0] as ExportRange;
    const isThere = (place: PlaceId | undefined): place is PlaceId =>
      place !== undefined && places.includes(place) && (place !== "folder" || folder !== undefined);
    const place = isThere(keptPlace) ? keptPlace : (places.find(isThere) ?? "ask");
    this.#snapshot = {
      choice,
      card: undefined,
      canSave: false,
      presets,
      range,
      name: "",
      place,
      folder,
      cover: undefined,
      coverFile: false,
      captions: options.captioned ? captions : IN_PICTURE,
      ownWindow: options.windows,
      retryCard: false,
      encoding: undefined,
      sound: undefined,
      checking: true,
      size: undefined,
      issue: undefined,
      moreIssues: 0,
      at: Math.min(Math.max(seconds, range.from), this.#lastOf(range)),
      picture: undefined,
      coverPicture: undefined,
    };
    this.#settle();
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): SetupSnapshot => this.#snapshot;

  /** The project as the dialog has it. */
  get asked(): ProjectState {
    return this.#options.state;
  }

  get formats(): readonly Format[] {
    return this.#options.state.manifest.formats;
  }

  get cards(): readonly OutputCard[] {
    return cardsOf(this.formats);
  }

  get ranges(): readonly ExportRange[] {
    return this.#options.ranges;
  }

  get rate(): FrameRate {
    return this.#options.rate;
  }

  get places(): readonly PlaceId[] {
    return this.#options.places;
  }

  get projectFolder(): LocalFolder | undefined {
    return this.#options.projectFolder;
  }

  get audible(): boolean {
    return this.#options.audible;
  }

  get captioned(): boolean {
    return this.#options.captioned;
  }

  get cardFailed(): boolean {
    return this.#options.cardFailed;
  }

  get waiting(): number {
    return this.#options.waiting;
  }

  get windows(): boolean {
    return this.#options.windows;
  }

  get canChooseImage(): boolean {
    return this.#options.chooseImage !== undefined;
  }

  /** The version of the project it is of. */
  get format(): Format {
    return formatOfChoice(this.formats, this.#snapshot.choice) as Format;
  }

  /** Whether the output has another shape than the version, so that a fit is to be chosen. */
  get changesShape(): boolean {
    return changesShape(this.format, this.#snapshot.choice);
  }

  get resolutions() {
    return resolutionsFor(this.#snapshot.choice);
  }

  get seconds(): number {
    const { from, to } = this.#snapshot.range;
    return to - from;
  }

  /** The last moment of a range that has a picture. */
  #lastOf({ from, to }: ExportRange): number {
    return Math.max(from, to - 1 / this.#options.rate.fps);
  }

  /** The first and the last moment the preview goes to. */
  get reach(): { readonly from: number; readonly to: number } {
    const { range } = this.#snapshot;
    return { from: range.from, to: this.#lastOf(range) };
  }

  /* What people do. */

  choose(changes: Partial<ExportChoice>): void {
    const choice = { ...this.#snapshot.choice, ...changes };
    // Another size at the same megabits is another quality, which nobody asked for.
    const resized =
      choice.width !== this.#snapshot.choice.width ||
      choice.height !== this.#snapshot.choice.height;
    if (resized && changes.quality === undefined && typeof choice.quality === "number") {
      choice.quality = "standard";
    }
    this.#change({ choice });
    void this.#check();
    if (this.#shown) this.#draw();
  }

  chooseCard({ format, width, height }: OutputCard): void {
    const { card, presets } = this.#snapshot;
    const fps = this.formats.find(({ id }) => id === format)?.fps;
    this.choose({
      format,
      width,
      height,
      ...(fps !== undefined && { fps }),
      // From a preset of people nothing of it stays: else it would still be that one.
      ...(presets.some(({ id }) => id === card) && {
        quality: "standard",
        loudness: true,
        fit: "crop",
      }),
    });
  }

  choosePreset({ width, height, fps, fit, quality, loudness }: OwnPreset): void {
    this.choose({
      width,
      height,
      fps: fps ?? this.format.fps,
      fit,
      quality,
      loudness,
    });
  }

  chooseRange(id: string): void {
    const range = this.#options.ranges.find((each) => each.id === id);
    if (!range) return;
    const at = Math.min(Math.max(this.#snapshot.at, range.from), this.#lastOf(range));
    this.#change({ range, at });
    this.#sampleSoon();
    if (this.#shown) this.#draw();
  }

  rename(name: string): void {
    this.#named = true;
    this.#change({ name });
  }

  async choosePlace(place: PlaceId): Promise<void> {
    if (place === "folder" && !this.#snapshot.folder) {
      await this.chooseFolder();
      return;
    }
    this.#change({ place });
  }

  /** Another folder for exports. Without one, everything stays as it is. */
  async chooseFolder(): Promise<void> {
    const folder = await this.#options.chooseFolder();
    if (folder && !this.#gone.signal.aborted) this.#change({ folder, place: "folder" });
  }

  /** The moment the preview shows becomes the cover. */
  coverFromFrame(): void {
    this.#change({ cover: { kind: "frame", seconds: this.#snapshot.at } });
    if (this.#shown) this.#draw();
  }

  async coverFromImage(): Promise<void> {
    const image = await this.#options.chooseImage?.();
    if (image && !this.#gone.signal.aborted) this.#change({ cover: { kind: "image", image } });
  }

  dropCover(): void {
    const before = this.#snapshot.coverPicture;
    this.#coverDrawn = undefined;
    this.#change({ cover: undefined, coverFile: false, coverPicture: undefined });
    before?.close();
  }

  set(changes: Partial<Pick<SetupSnapshot, "coverFile" | "ownWindow">>): void {
    this.#change(changes);
  }

  chooseCaptions(changes: Partial<CaptionsChoice>): void {
    this.#change({ captions: { ...this.#snapshot.captions, ...changes } });
    if (changes.inPicture === undefined) return;
    this.#sampleSoon();
    if (this.#shown) this.#draw();
  }

  retryCard(retryCard: boolean): void {
    this.#change({ retryCard });
    void this.#check();
  }

  /** The preview goes to a moment. It shows the last one asked for, however many there were. */
  seek(seconds: number): void {
    const { from, to } = this.reach;
    this.#change({ at: Math.min(Math.max(seconds, from), to) });
    if (this.#shown) this.#draw();
  }

  async addPreset(name: string): Promise<void> {
    const { choice } = this.#snapshot;
    const { width, height, fps, fit, quality, loudness } = choice;
    const presets = await this.#options.settings.addPreset({
      name,
      width,
      height,
      ...(fps !== this.format.fps && { fps }),
      fit,
      quality,
      loudness,
    });
    this.#change({ presets });
  }

  async removePreset(id: string): Promise<void> {
    this.#change({ presets: await this.#options.settings.removePreset(id) });
  }

  /** What people decided, once they press the button. Undefined while it cannot go. */
  request(): ExportRequest | undefined {
    const { choice, range, name, place, folder, cover, coverFile, captions } = this.#snapshot;
    const { ownWindow, retryCard } = this.#snapshot;
    if (!this.#snapshot.encoding) return undefined;
    return {
      timeline: this.#options.timeline,
      choice,
      range,
      name: cleanFileName(name) || this.#suggested(),
      place,
      folder: place === "project" ? this.#options.projectFolder : folder,
      ...(cover && { cover, coverFile }),
      ...(this.captioned && { captions }),
      ownWindow,
      retryCard,
    };
  }

  /** The next export of this project starts from this one. */
  keep({ choice, place, captions }: ExportRequest): Promise<void> {
    const kept = { ...choice, place, ...(captions && { captions }) };
    return this.#options.settings.keep(this.#options.project, kept);
  }

  /** The dialog is there: the preview draws, and samples of it say how large it gets. */
  show(): void {
    if (this.#shown || this.#gone.signal.aborted) return;
    this.#shown = true;
    this.#draw();
    this.#sampleSoon();
  }

  dispose(): void {
    this.#gone.abort();
    clearTimeout(this.#sampleTimer);
    this.#sampling?.stop.abort();
    this.#preview?.compositor.dispose();
    this.#preview = undefined;
    this.#snapshot.picture?.close();
    this.#snapshot.coverPicture?.close();
    this.#snapshot = { ...this.#snapshot, picture: undefined, coverPicture: undefined };
  }

  /* What follows. */

  #change(changes: Partial<SetupSnapshot>): void {
    this.#snapshot = { ...this.#snapshot, ...changes };
    this.#settle();
    this.#emitter.emit();
  }

  #suggested(): string {
    const { state, taken, t } = this.#options;
    const { choice, card, presets } = this.#snapshot;
    return suggestedName(t, state, choice, taken, presets.find(({ id }) => id === card)?.name);
  }

  /** Works out what is not a matter of waiting: the card, the name, the size, what is in the way. */
  #settle(): void {
    const { choice, presets } = this.#snapshot;
    const same = (preset: OwnPreset) =>
      preset.width === choice.width &&
      preset.height === choice.height &&
      (preset.fps ?? this.format.fps) === choice.fps &&
      preset.fit === choice.fit &&
      preset.quality === choice.quality &&
      preset.loudness === choice.loudness;
    // A card is a size, with everything else as it starts.
    const isPlain =
      choice.fps === this.format.fps &&
      choice.quality === "standard" &&
      choice.loudness &&
      (choice.fit === "crop" || !this.changesShape);
    const own = presets.find(same)?.id;
    const known = cardFor(this.cards, choice)?.id;
    const card = isPlain ? (known ?? own) : (own ?? known);
    const canSave = own === undefined && !(isPlain && known !== undefined);
    this.#snapshot = { ...this.#snapshot, card, canSave };
    if (!this.#named) this.#snapshot = { ...this.#snapshot, name: this.#suggested() };
    const [issue, ...others] = this.#issues();
    this.#snapshot = {
      ...this.#snapshot,
      size: this.#size(),
      issue,
      moreIssues: others.length,
    };
  }

  /** What is in the way, the worst first. */
  #issues(): readonly SetupIssue[] {
    const { t, audible } = this.#options;
    const { encoding, sound, checking, range, choice } = this.#snapshot;
    const found: SetupIssue[] = [];
    if (!checking && !encoding) {
      found.push({ severity: "error", text: t("export.setup.cannotEncode") });
    }
    const inProject = this.#options.issues(range, choice.format);
    const errors = inProject.filter(({ severity }) => severity === "error");
    // What the samples ran into is most likely one of those, which say it better.
    if (errors.length === 0 && this.#broken?.key === this.#key()) found.push(this.#broken.issue);
    found.push(...errors);
    // What the preview saw already says the same of the scenes it showed.
    if (errors.length === 0) found.push(...this.#sceneIssues());
    // What the project has comes before what this browser is like, which is the same every time.
    found.push(...inProject.filter(({ severity }) => severity === "warning"));
    if (encoding && !checking) {
      if (encoding.codec !== "avc") {
        found.push({
          severity: "warning",
          text: t("export.setup.noAvc", { codec: t(`export.video.codecName.${encoding.codec}`) }),
        });
      }
      if (audible && !sound) {
        found.push({ severity: "warning", text: t("export.setup.noSound") });
      } else if (sound?.codec === "opus" && containerOf(encoding.codec) === "mp4") {
        found.push({ severity: "warning", text: t("export.setup.noAac") });
      }
    }
    return found;
  }

  #noteTrouble(plan: RenderPlan, layer: string, trouble: SceneTrouble, seconds: number): void {
    const isNew = this.#troubles.note(plan, layer, trouble, seconds);
    if (isNew && !this.#gone.signal.aborted) this.#change({});
  }

  #sceneIssues(): readonly SetupIssue[] {
    const { t, goTo } = this.#options;
    const { range } = this.#snapshot;
    return this.#troubles.issues
      .filter(({ from, to }) => from < range.to && to > range.from)
      .map((issue) => ({
        severity: "error" as const,
        text: t("export.setup.sceneTrouble", {
          at: this.#timecode(issue.from),
          what: issueText(t, issue),
          ...PLAIN,
        }),
        go: () => goTo(issue.from),
      }));
  }

  #timecode(seconds: number): string {
    const { rate } = this.#options;
    return formatTimecode(Math.round(seconds * rate.fps), rate);
  }

  /** What makes the samples of one export not those of another. */
  #key(): string {
    const { choice, range, encoding, captions } = this.#snapshot;
    const { format, width, height, fps, fit } = choice;
    const { inPicture } = captions;
    const bitrate = encoding?.config.bitrate;
    const codec = encoding?.config.codec;
    return [format, width, height, fps, fit, bitrate, codec, range.from, range.to, inPicture].join(
      "/",
    );
  }

  #size(): SetupSnapshot["size"] {
    const { choice, encoding, sound } = this.#snapshot;
    if (!encoding) return undefined;
    const samples = this.#samples?.key === this.#key() ? this.#samples.samples : undefined;
    const bytes = estimatedBytes({
      seconds: this.seconds,
      fps: rateOf(choice.fps),
      bitrate: encoding.config.bitrate ?? 0,
      soundBitrate: sound?.config.bitrate ?? 0,
      samples,
      keyEverySeconds: KEY_FRAME_SECONDS,
    });
    return { bytes, sampled: samples !== undefined };
  }

  /** How it gets encoded, as this browser says. */
  async #check(): Promise<void> {
    const asked = {};
    this.#asked = asked;
    const { choice, retryCard } = this.#snapshot;
    const encoding = await this.#options.encodingOf(choice, retryCard);
    const sound =
      encoding && this.#options.audible
        ? await this.#options.soundOf(containerOf(encoding.codec))
        : undefined;
    // Something else was chosen meanwhile.
    if (this.#asked !== asked || this.#gone.signal.aborted) return;
    this.#change({ encoding, sound, checking: false });
    this.#sampleSoon();
  }

  #planOf(format: string): RenderPlan | undefined {
    const { state, timeline } = this.#options;
    return captionedPlan(state, timeline, format, this.#snapshot.captions);
  }

  /* About how large it gets. */

  #sampleSoon(): void {
    clearTimeout(this.#sampleTimer);
    const key = this.#key();
    if (this.#sampling && this.#sampling.key !== key) {
      this.#sampling.stop.abort();
      this.#sampling = undefined;
    }
    if (!this.#shown || this.#gone.signal.aborted) return;
    if (this.#sampling || this.#samples?.key === key || this.#broken?.key === key) return;
    this.#sampleTimer = setTimeout(() => void this.#sample(), SAMPLE_AFTER_MS);
  }

  async #sample(): Promise<void> {
    const { choice, encoding, range } = this.#snapshot;
    const base = this.#planOf(choice.format);
    if (!encoding || !base) return;
    const key = this.#key();
    const stop = new AbortController();
    const run = { key, stop };
    this.#sampling = run;
    const plan = planOfOutput(base, choice);
    const frames = framesOf(range, plan.scenes.fps);
    let last = range.from;
    const compositor = this.#options.compositor(plan, "export-size", (layer, trouble) =>
      this.#noteTrouble(plan, layer, trouble, last),
    );
    const { signal } = stop;
    signal.addEventListener("abort", () => compositor.dispose(), { once: true });
    try {
      const samples = await sampleEncoding(
        compositor,
        encoding.config,
        {
          total: frames.total,
          at: (index) => {
            const frame = frames.at(index);
            last = frame.seconds;
            return frame;
          },
        },
        signal,
      );
      if (samples && !signal.aborted) this.#samples = { key, samples };
    } catch (error) {
      // The export would stop there too, so people see it now. An encoder may do better then.
      if (!signal.aborted && error instanceof StillFailed && error.failure.reason !== "encoder") {
        this.#broken = { key, issue: this.#issueAt(last, error) };
      }
    } finally {
      compositor.dispose();
      if (this.#sampling === run) this.#sampling = undefined;
    }
    if (!signal.aborted && !this.#gone.signal.aborted) this.#change({});
  }

  #issueAt(seconds: number, { failure }: StillFailed): SetupIssue {
    const { t, state } = this.#options;
    const at = this.#timecode(seconds);
    const reason = describeFailure(t, failure, state, this.#options.editor);
    return {
      severity: "error",
      text: t("export.setup.broken", { at, reason, ...PLAIN }),
      go: () => this.#options.goTo(seconds),
    };
  }

  /* The preview. */

  #versionOf({ id }: Format): string {
    return `${id}/${this.#snapshot.captions.inPicture ? "captions" : ""}`;
  }

  #compositorOf(format: Format): ExportCompositor | undefined {
    const of = this.#versionOf(format);
    if (this.#preview?.of === of) return this.#preview.compositor;
    this.#preview?.compositor.dispose();
    this.#preview = undefined;
    const base = this.#planOf(format.id);
    if (!base) return undefined;
    const plan = smallPlan(base, PREVIEW_SIDE);
    const compositor = this.#options.compositor(plan, "export-preview", (layer, trouble) =>
      this.#noteTrouble(plan, layer, trouble, this.#drawingAt),
    );
    this.#preview = { of, compositor };
    return compositor;
  }

  /** Draws the moment asked for last, and the frame of the cover, one at a time. */
  #draw(): void {
    if (this.#drawing) return;
    this.#drawing = true;
    void (async () => {
      let done: string | undefined;
      while (!this.#gone.signal.aborted) {
        const { at, cover } = this.#snapshot;
        const { format } = this;
        const version = this.#versionOf(format);
        const wanted = `${version}/${at}`;
        const ofCover = cover?.kind === "frame" ? `${version}/${cover.seconds}` : undefined;
        if (done !== wanted) {
          done = wanted;
          this.#show("picture", await this.#stillOf(format, at));
        } else if (cover?.kind === "frame" && this.#coverDrawn !== ofCover) {
          this.#coverDrawn = ofCover;
          const picture = await this.#stillOf(format, cover.seconds);
          // Another one was chosen meanwhile, or none.
          if (this.#coverDrawn === ofCover) this.#show("coverPicture", picture);
          else picture?.close();
        } else return;
      }
    })().finally(() => {
      this.#drawing = false;
    });
  }

  /** A moment that has no picture leaves the one before: what is wrong is said by the samples. */
  async #stillOf(format: Format, seconds: number): Promise<ImageBitmap | undefined> {
    this.#drawingAt = seconds;
    return this.#compositorOf(format)
      ?.still(seconds)
      .catch(() => undefined);
  }

  #show(what: "picture" | "coverPicture", picture: ImageBitmap | undefined): void {
    if (!picture) return;
    if (this.#gone.signal.aborted) {
      picture.close();
      return;
    }
    const before = this.#snapshot[what];
    this.#change({ [what]: picture });
    before?.close();
  }
}
