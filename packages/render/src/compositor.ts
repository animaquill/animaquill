// oxlint-disable-next-line typescript/triple-slash-reference -- packages that bundle this need it too
/// <reference path="./virtual.d.ts" />
import code from "virtual:animaquill-scene-runtime";
import soundCode from "virtual:animaquill-sound-runtime";
import { ALL_FORMATS, BlobSource, Input, type VideoSample, EncodedPacketSink } from "mediabunny";
import type { RenderLayer, RenderPlan } from "@animaquill/core";
import { pictureFormatIn } from "@animaquill/media/pictures";
import {
  TIME_TOLERANCE,
  boxOf,
  clockOf,
  effectValuesAt,
  effectWorksAt,
  fitIn,
  layerMatrix,
  mediaTimeOf,
  multiply,
  transformPoint,
  viewMatrix,
  type Matrix,
  filesOfLayer,
  type Rect,
  shownAt,
  showsAt as isOnAt,
} from "@animaquill/core/view";
import { pageTime } from "@animaquill/scene";
import { Composer, type Context2D } from "./compose.ts";
import { effectInputSize, fittingRoom } from "./effects/size.ts";
import { EffectRunner, type EffectStep } from "./effects/run.ts";
import {
  isGoodEnoughFor,
  isLowered,
  isSameCopy,
  keptCopyOf,
  leastScaleOf,
  sharpCopyOf,
  type KeptCopy,
} from "./copy-size.ts";
import { fileTimeOf, showsAt, type TimedFrame } from "./cursor.ts";
import { hasKeyBetween } from "./key-frames.ts";
import { EXPORT_FRAMES_BYTES, FrameBudget, PREVIEW_FRAMES_BYTES } from "./frame-budget.ts";
import {
  pictureBytesOf,
  previewCopyOf,
  rawBytesOf,
  rawCopyOf,
  type CopiedFrame,
} from "./frame-copy.ts";
import { ReverseReader, type Copying, type ReverseSource } from "./reverse-reader.ts";
import { reverseSourceOf } from "./reverse-source.ts";
import { isTurned, standsStill, TurnedReader, type TwoWaySource } from "./turned-reader.ts";
import { imagePicture, openImage, type OpenedImage } from "./images.ts";
import { FrameLoop, type PendingFrame, type WhatCanWait } from "./frame-loop.ts";
import { LastPicture } from "./last-picture.ts";
import { PlaybackHealth } from "./health.ts";
import type { Corners } from "./transitions/code.ts";
import { layerById, VideoReads, type SpecialReader } from "./reads.ts";
import { withChannels } from "./plan.ts";
import { videoPicture, type Picture, type VideoSampleLike } from "./picture.ts";
import { passing } from "./shrink.ts";
import { videoLayerFrame, type VideoLayerParts } from "./video-layer.ts";
import { placeholderPicture } from "./placeholder.ts";
import { SceneLayers } from "./scenes.ts";
import { SharpenedReader } from "./sharpened-reader.ts";
import { SlowVideos } from "./slow-videos.ts";
import { SoundJobs } from "./sounds.ts";
import {
  failureOf,
  FileArrivals,
  stillPictures,
  StillFailed,
  stillEffectFiles,
  type StillFailure,
} from "./still.ts";
import { SHEET_GAP, diffPicture, diffPixels, markRect, sheetSize, SHEET_BAR } from "./look.ts";
import type {
  ColdClip,
  FrameTiming,
  FrameToEncode,
  FromCompositor,
  FullPicture,
  LookLayerTexts,
  LookMarkSpec,
  ToCompositor,
  LookCheck,
  LookedCell,
  GlimpseAnswer,
} from "./index.ts";
import {
  inkShows,
  isFlat,
  layersOfIssues,
  markMoving,
  forgiveDim,
  hasDim,
  measuredContrast,
  pictureIssues,
  placeTexts,
  type PageText,
  type PlacedText,
  anyInk,
} from "@animaquill/core/look";
import { Shaders } from "./shaders.ts";
import { ReadFailures } from "./read-failures.ts";
import { parseCube, type Cube } from "@animaquill/core/cube";
import { putOnFrame } from "./frame.ts";
import { grayOf, placeText } from "./glimpse.ts";
import { drawsOnCard } from "./graphics-card.ts";
import { stillHears, stillSays } from "./ending.ts";
import { GraphicsWatch, isCardToBlame } from "./graphics-watch.ts";
import { whileItMoves } from "./encoding.ts";
import { outputSize } from "@animaquill/core/output";
import { NO_ROOM, type Room } from "./effects/code.ts";
import { TextFonts } from "./text/fonts.ts";
import type { LaidText } from "./text/layouts.ts";
import { KEPT_BYTES_EXPORT, TextPainter } from "./text/painter.ts";
import { FramesFromStart, startOf } from "@animaquill/media/from-start";

/**
 * The compositor. It runs in a sandbox on a site of its own, where it can decode, draw and later
 * encode without network or storage. Everything it gets comes from the editor as a message.
 */

/** What it still says and hears, see `Ending`. */
const ending = { isLost: false, isLeaving: false };

function send(message: FromCompositor, transfer: Transferable[] = []): void {
  if (stillSays(message.type, ending)) {
    parent.postMessage(message, "*", transfer);
    return;
  }
  for (const one of transfer) if (one instanceof ImageBitmap) one.close();
}

/** Whatever goes out as done, or as failed, only goes after a look at this. */
const graphics = new GraphicsWatch(() => {
  send({ type: "graphics-lost" });
  ending.isLost = true;
  // A browser paints a canvas that lost what it held white, with a broken picture on it.
  canvas.style.visibility = "hidden";
  playing = false;
  watchHealth(false);
  scenes.handle({ type: "pause" });
  if (encoding?.encoder.state !== "closed") encoding?.encoder.close();
});

/** For whoever looks into why something failed. What ends because nobody needs it did not fail. */
function warn(what: string, error: unknown): void {
  if (!ending.isLeaving) console.warn(what, error);
}

/** Says something that would be wrong if the graphics card went away meanwhile. */
function sendIfWhole(message: FromCompositor, transfer: Transferable[] = []): void {
  if (!graphics.isLost()) send(message, transfer);
}

/** Says why something failed, unless that is because the graphics card went away. */
async function sendFailure(
  error: unknown,
  message: (failure: StillFailure) => FromCompositor,
): Promise<void> {
  if (!(await isCardToBlame(() => graphics.isLost()))) send(message(failureOf(error)));
}

/**
 * Errors of the compositor itself go to the editor, which asks people whether to report them. The
 * code of projects runs on pages of its own, so nothing of it is in here. A few say it all.
 */
const MAX_FAILURES = 20;
let failures = 0;
function sayFailed(error: unknown): void {
  if (failures >= MAX_FAILURES || graphics.isLost()) return;
  failures += 1;
  const text = (value: unknown, limit: number) =>
    typeof value === "string" ? value.slice(0, limit) : undefined;
  const { name, message, stack } =
    error instanceof Error ? error : { name: undefined, message: String(error), stack: undefined };
  const failed: FromCompositor = {
    type: "failed",
    name: text(name, 100),
    message: text(message, 1000),
    stack: text(stack, 8000),
  };
  send(failed);
}
addEventListener("error", (event) => sayFailed(event.error ?? event.message));
addEventListener("unhandledrejection", (event) => sayFailed(event.reason));

const TIMINGS_EVERY_MS = 500;
/** Often enough that the editor can count the last second without waiting for the next word. */
const PAINTED_EVERY_MS = 250;

/** A frame of a video, or a copy of one that waited to be shown. */
type VideoPictureFrame = VideoSampleLike & TimedFrame;

type Size = Pick<RenderPlan, "width" | "height">;

/** The frames of a video, for reading both ways. */
interface VideoFrames extends TwoWaySource<VideoSample> {
  readonly backwards: () => ReverseSource<VideoSample>;
  /** The most frames that were seen from one key frame up to the next, so far. */
  readonly longest: number;
  /** Looks at that around a place, once. */
  measured(seconds: number): Promise<void>;
  /** As they are in the file, which for a smaller copy that stands in is less than what shows. */
  readonly width: number;
  readonly height: number;
  readonly standsFor?: StandsFor | undefined;
}

interface VideoFile {
  readonly source: VideoFrames;
  readonly input: Input;
  /** As it shows, for telling which videos are hard to decode. */
  readonly width: number;
  readonly height: number;
  /** How large the video shows that this file is a smaller copy of, see "file". */
  readonly standsFor?: StandsFor | undefined;
}

/**
 * Decoded pictures and opened videos that are not needed at the moment stay around for this many
 * files, for going back and forth: a picture takes its pixels in memory, whatever size the file is.
 */
const KEEP_FILES = 6;

const canvas = document.createElement("canvas");
const context = canvas.getContext("2d", { alpha: false });
if (!context) throw new Error("No 2D context");
const draw = context;

Object.assign(document.documentElement.style, { height: "100%", background: "transparent" });
Object.assign(document.body.style, { height: "100%", margin: "0", overflow: "hidden" });
// It fills the frame until the editor says where it goes, see "view". A picture with fewer pixels
// gets stretched into the same place.
Object.assign(canvas.style, {
  position: "absolute",
  left: "0",
  top: "0",
  width: "100%",
  height: "100%",
  display: "block",
});

/**
 * From the middle of the frame, which the browser keeps up with by itself: while people drag the edge
 * of the preview, the picture stays in the middle until the editor has said how large it is now.
 */
function placeCanvas({ picture, outside }: Extract<ToCompositor, { type: "view" }>): void {
  document.documentElement.style.background = outside;
  Object.assign(canvas.style, {
    left: `calc(50% + ${picture.x}px)`,
    top: `calc(50% + ${picture.y}px)`,
    width: `${picture.width}px`,
    height: `${picture.height}px`,
  });
}
document.body.append(canvas);

let plan: RenderPlan | undefined;
/** The plan without what somebody is only trying out. A scene does not start over for that. */
let settledPlan: RenderPlan | undefined;
/** What the plan is a smaller picture or a part of, if it is, see "plan". */
let full: FullPicture | undefined;
/** How large the picture gets once it stands still, where that is another size, see "plan". */
let stillSize: Size | undefined;
/** How large it gets while it moves, where that is another size, see "plan". */
let movingSize: Size | undefined;
const files = new Map<string, Blob>();
/** What a file that stands in for a video stands in for, see "file". */
interface StandsFor {
  readonly width: number;
  readonly height: number;
}

/** Files that stand in for a video, by id, with how large that video shows and which one each is. */
const standIns = new Map<string, StandsFor & { readonly serial: number }>();
/** Files the editor was asked for and does not have. */
const missingFiles = new Set<string>();
/** When the last file came. */
let fileCameAt = Number.NEGATIVE_INFINITY;
const readFailures = new ReadFailures({
  isLost: () => graphics.isLost(),
  fileOf: (id) => files.get(id),
  standInOf: (id) => standIns.get(id)?.serial,
  send: sendIfWhole,
});
const arrivals = new FileArrivals();
const images = new Map<string, Promise<OpenedImage | undefined>>();
/** The color tables that effects take, by file: undefined for one that is none. */
const cubes = new Map<string, Promise<Cube | undefined>>();
/** Those that were read, for painting, which waits for nothing. */
const readCubes = new Map<string, Cube>();
/** By id, with the file each was opened from: another file for the id is another video. */
const videos = new Map<
  string,
  { readonly file: Blob; readonly video: Promise<VideoFile | undefined> }
>();
const asked = new Set<string>();
const reads = new VideoReads<VideoPictureFrame, VideoFrames>(readerOf);

/** One at a time: they draw on the same canvas and read the same videos. */
let stills: Promise<void> = Promise.resolve();
let recording = false;
let timings: FrameTiming[] = [];
/** When frames of a new place on the timeline reached the canvas, since the editor last heard. */
let paintedAt: number[] = [];
/** Long tasks while recording, with when they started on this clock. */
let longTasks: { readonly ms: number; readonly at: number }[] = [];

function fileOf(id: string): Blob | undefined {
  const file = files.get(id);
  if (!file && !asked.has(id)) {
    asked.add(id);
    send({ type: "needs", id });
  }
  return file;
}

function imageOf(id: string, file: Blob): Promise<OpenedImage | undefined> {
  let image = images.get(id);
  if (!image) {
    image = openImage(file).catch(() => {
      readFailures.noImage(id, file);
      return undefined;
    });
    images.set(id, image);
  }
  return image;
}

/** What the image of a layer shows at a moment, which for one that moves goes by its media. */
async function imagePictureOf(
  layer: RenderLayer,
  id: string,
  file: Blob,
  seconds: number,
): Promise<Picture | undefined> {
  const opening = imageOf(id, file);
  const image = await opening;
  try {
    return await image?.at(mediaTimeOf(layer, seconds), isTurned(layer));
  } catch (error) {
    // Let go of meanwhile, for another file: the next frame has that one.
    if (images.get(id) !== opening) return undefined;
    console.warn("A frame of an image could not be read", error);
    // Once: from here on it is an image that cannot be read.
    images.set(id, Promise.resolve(undefined));
    image?.close();
    readFailures.noImage(id, file);
    return undefined;
  }
}

function cubeOf(id: string, file: Blob): Promise<Cube | undefined> {
  let cube = cubes.get(id);
  if (!cube) {
    cube = file.text().then(parseCube, () => undefined);
    cubes.set(id, cube);
    const reading = cube;
    void reading.then((read) => {
      if (cubes.get(id) !== reading) return;
      if (read) readCubes.set(id, read);
      else send({ type: "cannot-decode", id });
    });
  }
  return cube;
}

/** Reads the color tables that the effects of a layer take, as far as their files are here. */
async function readCubesOf({ effects: used = [] }: RenderLayer): Promise<void> {
  const ids = used.flatMap(({ files: taken }) => Object.values(taken ?? {}));
  await Promise.all(
    ids.map((id) => {
      const file = fileOf(id);
      return file && cubeOf(id, file);
    }),
  );
}

async function openVideo(
  id: string,
  file: Blob,
  standsFor: VideoFile["standsFor"],
): Promise<VideoFile | undefined> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (track && (await track.canDecode())) {
    const { displayWidth: width, displayHeight: height } = track;
    const start = await startOf(input);
    const sink = new FramesFromStart(track, start);
    const packets = new EncodedPacketSink(track);
    let longest = 0;
    let reversed: ReverseSource<VideoSample> | undefined;
    const backwards = () =>
      (reversed ??= reverseSourceOf(track, start, (frames) => {
        longest = Math.max(longest, frames);
      }));
    let measuring: Promise<void> | undefined;
    const measure = async (seconds: number) => {
      const [from] = (await backwards().stretchBefore(seconds)) ?? [];
      // The last one of a file is often cut short, so the one before it counts as well.
      if (from !== undefined) await backwards().stretchBefore(from);
    };
    const source: VideoFrames = {
      width,
      height,
      standsFor,
      backwards,
      get longest() {
        return longest;
      },
      // What is wrong with the file shows where a frame of it is read.
      measured: (seconds) => (measuring ??= measure(seconds).catch(() => {})),
      samples: (seconds) => sink.samples(seconds),
      hasKeyframeBetween: (after, until) => hasKeyBetween(packets, after + start, until + start),
    };
    return { source, input, width, height, standsFor };
  }
  input.dispose();
  readFailures.noVideo(id, file, standsFor !== undefined);
  return undefined;
}

/** What frames that wait for being shown backwards may take, once there are any. */
let frameBudget: FrameBudget | undefined;
const budgetOf = () =>
  (frameBudget ??= new FrameBudget(loop.exporting ? EXPORT_FRAMES_BYTES : PREVIEW_FRAMES_BYTES));

/** How large the picture is once it stands still, while it moves, and as it would be exported. */
const sizesOf = (shown: RenderPlan) => ({
  still: stillSize ?? shown,
  moving: movingSize ?? shown,
  full: full ?? shown,
});

/** What a clip that plays backwards gets its frames from in an export: they stay as they are. */
function exportReaderOf(source: VideoFrames) {
  const copying: Copying<VideoSample, CopiedFrame> = {
    bytes: rawBytesOf(source.width, source.height),
    copy: rawCopyOf,
    isGoodEnough: () => true,
  };
  return new ReverseReader(source.backwards(), () => copying, budgetOf());
}

/** What it gets them from in the preview, where they are as large as they show. */
function previewReaderOf(id: string, source: VideoFrames) {
  /** The clip as it is now: it can get larger while the same frames are kept. */
  const current = () => plan && layerById(plan.layers, id);
  const copyingAt = (size: KeptCopy): Copying<VideoSample, CopiedFrame> => ({
    bytes: Math.min(
      pictureBytesOf(size.width, size.height),
      rawBytesOf(source.width, source.height),
    ),
    copy: (sample) => previewCopyOf(sample, size, size),
    isGoodEnough(frame) {
      if (isGoodEnoughFor(frame, size)) return true;
      // To read them again would stop the picture, which is worse than one that is less sharp.
      if (playing) isLessSharp = true;
      return playing;
    },
  });
  let size: KeptCopy = { width: source.width, height: source.height, quick: false };
  let copying = copyingAt(size);
  /** Another quality or a panel of another size changes how large they have to be. */
  const copyingNow = () => {
    const layer = current();
    if (!plan || !layer) return copying;
    const now = keptCopyOf(layer, source, plan, { ...sizesOf(plan), limit: PREVIEW_FRAMES_BYTES });
    if (!isSameCopy(now, size)) {
      size = now;
      copying = copyingAt(size);
    }
    return copying;
  };
  const reader = new ReverseReader(source.backwards(), copyingNow, budgetOf());
  /** How large the frame it stops at has to be, where the ones that are kept may not do. */
  const sharpNow = (): Size | undefined => {
    const layer = current();
    if (!plan || !layer || stillSize || !movingSize) return undefined;
    return sharpCopyOf(layer, source, plan, plan);
  };
  return new SharpenedReader<VideoSample, CopiedFrame>(reader, {
    isSeen() {
      const layer = current();
      return layer !== undefined && showsAt(layer, loop.wanted);
    },
    wanted(frame) {
      const sharp = sharpNow();
      if (!sharp || isGoodEnoughFor(frame, { width: sharp.width, quick: false })) return undefined;
      return `${sharp.width}x${sharp.height}`;
    },
    source: source.backwards(),
    copy: (sample) => previewCopyOf(sample, sharpNow() ?? size),
    ready: refresh,
  });
}

/** What reads a clip that plays backwards, see `VideoReads`. */
function readerOf(
  layer: RenderLayer,
  source: VideoFrames,
): SpecialReader<VideoPictureFrame> | undefined {
  if (!isTurned(layer)) return undefined;
  const still = standsStill(layer);
  const { exporting } = loop;
  return {
    key: still ? "still" : exporting ? "back for an export" : "back",
    open: () =>
      new TurnedReader<VideoPictureFrame>(
        source,
        () => (exporting ? exportReaderOf(source) : previewReaderOf(layer.id, source)),
        still,
      ),
  };
}

function videoOf(id: string, file: Blob): Promise<VideoFile | undefined> {
  // What a frame on its way asks for after another file took the place of this one, as a stand-in
  // does: nothing, or it would stay what the id reads. The next frame reads the new file.
  if (files.get(id) !== file) return Promise.resolve(undefined);
  const known = videos.get(id);
  if (known?.file === file) return known.video;
  // One of a file before this one, which nothing reads any more.
  void known?.video.then((video) => video?.input.dispose());
  // Along with the file it came with: the next file for the id comes with its own.
  const standIn = standIns.get(id);
  const standsFor = standIn && { width: standIn.width, height: standIn.height };
  const video = openVideo(id, file, standsFor).catch((error: unknown) => {
    readFailures.noVideo(id, file, standsFor !== undefined, error);
    return undefined;
  });
  videos.set(id, { file, video });
  return video;
}

/** Which clip had to start decoding, by id and size only. */
const coldClipOf = (layer: RenderLayer, video: VideoFile): ColdClip => ({
  layer: layer.id,
  kind: "video",
  width: video.width,
  height: video.height,
  ...(video.standsFor && { standIn: true }),
});

/** Whatever a scene has last. It runs at its own pace, and frames in between just do not show. */
function scenePictureOf({ id }: RenderLayer): Picture | undefined {
  const held = scenes.pictureOf(id);
  if (held) return imagePicture(held.image, held.release);
  return scenes.showsPlaceholder(id) ? imagePicture(placeholderPicture()) : undefined;
}

/** The fonts of texts, and what draws them: see `TextPainter`. */
const fonts = new TextFonts(document.fonts);
const textPainter = new TextPainter(fonts);

/** A file that is here, or that the editor sends, or says that it has not. */
const fileThatComes = (id: string): Promise<Blob | undefined> => {
  const file = fileOf(id);
  return file ? Promise.resolve(file) : arrivals.wait(id);
};

/** Gets the fonts of a text, and draws the picture again once one is there. */
function askForFonts({ source }: RenderLayer): void {
  if (source.kind !== "text") return;
  for (const font of source.fonts) {
    if (fonts.isReady(font) || !fonts.mayAsk(font, performance.now())) continue;
    void fonts.load(font, fileThatComes).then((isHere) => {
      if (isHere && !loop.exporting) void loop.refresh();
    });
  }
}

/** A text as something to draw: as large as its box. It is drawn by `textPainter`, wherever it goes. */
function textPicture(laid: LaidText): PictureOfLayer {
  const { width, height } = laid.layout;
  return { width, height, text: laid, draw() {}, close() {} };
}

/** A text in the fonts that are there: until its own is, that is the default one. */
function textPictureOf(layer: RenderLayer): PictureOfLayer | undefined {
  askForFonts(layer);
  const laid = textPainter.layoutOf(layer);
  return laid && textPicture(laid);
}

/** A text in its own fonts, or a failure that says which of them is not there. */
async function strictTextPicture(layer: RenderLayer): Promise<PictureOfLayer> {
  const planned = layer.source.kind === "text" ? layer.source.fonts : [];
  const here = await Promise.all(planned.map((font) => fonts.load(font, fileThatComes)));
  const missing = planned[here.indexOf(false)];
  if (missing) throw new StillFailed({ reason: "font", layer: layer.id, font: missing.family });
  const laid = textPainter.layoutOf(layer);
  if (!laid) throw new StillFailed({ reason: "failed", message: "No layout" });
  return textPicture(laid);
}

/** What a layer shows, with the layout for a text. */
interface PictureOfLayer extends Picture {
  readonly text?: LaidText;
}

async function pictureOf(
  layer: RenderLayer,
  frame: PendingFrame,
): Promise<PictureOfLayer | undefined> {
  const { source } = layer;
  if (source.kind === "color") return undefined;
  if (source.kind === "text") return textPictureOf(layer);
  if (source.kind === "scene") return scenePictureOf(layer);
  const file = fileOf(source.file);
  if (!file) return undefined;
  if (source.kind === "image") {
    const picture = await imagePictureOf(layer, source.file, file, frame.seconds);
    // Another file took the place of this one, see `videoLayerFrame`.
    if (files.get(source.file) !== file) frame.givenUp = true;
    return picture && photoNow(picture);
  }
  const startedAt = performance.now();
  const read = await videoLayerFrame(videoParts, layer, source.file, file, frame);
  if (!read) return undefined;
  const standIn = read.video.standsFor !== undefined;
  const ms = performance.now() - startedAt;
  frame.videos.push({ layer: layer.id, file: source.file, ms, standIn });
  if (read.cold) frame.cold.push(coldClipOf(layer, read.video));
  const quick = isQuick(source.file);
  return read.sample && videoPicture(read.sample, { standsFor: read.video.standsFor, quick });
}

/**
 * An image as the preview draws it. While it plays, a large photo that is not as small yet as it
 * shows is drawn from what there is, and gets ready while it shows, see `getReady`. All of the rest
 * at once stops the picture, for a second and more on a slow computer. Only a graphics card does that
 * in no time.
 */
function photoNow(picture: Picture): Picture {
  if (!playing || !picture.soFar || drawsOnCard()) return picture;
  isLessSharp = true;
  return picture.soFar;
}

/**
 * How far apart the key frames of a video are has to be known before the first of its frames is read
 * backwards: how large those are kept goes by it, see `keptCopyOf`.
 */
async function measureKeyFrames(
  layer: RenderLayer,
  source: VideoFrames,
  seconds: number,
): Promise<void> {
  if (loop.exporting || !isTurned(layer) || standsStill(layer)) return;
  await source.measured(fileTimeOf(layer, seconds));
}

/**
 * Whether being in time matters more for a video than how even it looks, see `VideoPictureOptions`:
 * where the picture moves and its quality is lowered, see `isLowered`, and where
 * decoding the video does not keep up while it plays, which only gets worse by halving its frames.
 */
const isQuick = (file: string): boolean =>
  (stillSize !== undefined && plan !== undefined && isLowered(sizesOf(plan))) ||
  (playing && slowVideos.isSlow(file));

/** What reading the frame of a video layer needs, see `videoLayerFrame`. */
const videoParts: VideoLayerParts<VideoFile, VideoPictureFrame> = {
  fileOf: (id) => files.get(id),
  videoOf,
  async frameAt(layer, id, video, seconds) {
    await measureKeyFrames(layer, video.source, seconds);
    return reads.frameAt(layer, id, video.source, seconds);
  },
  readFailed(id, file, video, error) {
    // A stand-in that cannot be read, such as one that went away, gives way to the video.
    if (video.standsFor) readFailures.noVideo(id, file, true, error);
  },
};

/** Gets a clip that starts soon ready, or the photo of one that shows already, see `FrameLoop`. */
async function getReady(layer: RenderLayer, seconds: number): Promise<WhatCanWait | undefined> {
  const { source } = layer;
  if (source.kind !== "image" && showsAt(layer, seconds)) return undefined;
  await readCubesOf(layer);
  if (source.kind === "color" || source.kind === "scene") return undefined;
  if (source.kind === "text") {
    askForFonts(layer);
    return undefined;
  }
  const file = fileOf(source.file);
  if (!file) return undefined;
  if (source.kind === "image") {
    const picture = await imagePictureOf(layer, source.file, file, seconds);
    picture?.close();
    return picture?.getReady && ((isWanted) => shrinkAhead(layer, picture, isWanted));
  }
  const video = await videoOf(source.file, file);
  if (!video) return undefined;
  await measureKeyFrames(layer, video.source, seconds);
  await reads.prepare(layer, source.file, video.source, seconds);
  return undefined;
}

/** Has a photo as small as its clip needs it, for the picture that stands and for the one that moves. */
async function shrinkAhead(
  layer: RenderLayer,
  photo: Picture,
  isWanted: () => Promise<boolean>,
): Promise<void> {
  if (!plan) return;
  const { still, moving } = sizesOf(plan);
  const scale = leastScaleOf(layer, photo, plan, [still, moving]);
  await photo.getReady?.(scale, async () => {
    await refreshed();
    return isWanted();
  });
}

/** When each file was last needed, for letting go of the ones that have not been for longest. */
const lastNeeded = new Map<string, number>();
let needs = 0;

/** Lets go of pictures and videos no clip around this moment uses, but for the latest few. */
function releaseFilesExcept(keep: readonly RenderLayer[]): void {
  needs += 1;
  for (const id of keep.flatMap(filesOfLayer)) lastNeeded.set(id, needs);
  // A cursor may still read a file while a frame that went before it gets drawn.
  const reading = reads.files();
  const stale = [...lastNeeded]
    .filter(([id, at]) => at !== needs && !reading.has(id))
    .toSorted(([, a], [, b]) => b - a)
    .slice(KEEP_FILES);
  for (const [id] of stale) {
    lastNeeded.delete(id);
    void images.get(id)?.then((image) => image?.close());
    images.delete(id);
    void videos.get(id)?.video.then((video) => video?.input.dispose());
    videos.delete(id);
    cubes.delete(id);
    readCubes.delete(id);
  }
  // For seeing how much is held, also from a test.
  document.documentElement.dataset["pictures"] = String(images.size);
  document.documentElement.dataset["videos"] = String(videos.size);
}

/** For seeing what stands in for videos, also from a test. */
function showStandIns(): void {
  document.documentElement.dataset["standIns"] = String(standIns.size);
}

/** Whether two files are one file of a disk as it was, which reads the same either way. */
const isSameFile = (a: Blob, b: Blob): boolean =>
  a === b ||
  (a instanceof File &&
    b instanceof File &&
    a.name === b.name &&
    a.size === b.size &&
    a.lastModified === b.lastModified);

/**
 * Lets go of what was read of a file, which the picture then reads again from what is there now. A
 * frame that was being drawn from it may not get there, so the picture is drawn again after.
 */
async function forgetRead(id: string): Promise<void> {
  const image = images.get(id);
  images.delete(id);
  cubes.delete(id);
  readCubes.delete(id);
  const video = videos.get(id)?.video;
  videos.delete(id);
  try {
    await reads.forget(id);
    await image?.then((opened) => opened?.close());
    await video?.then((opened) => opened?.input.dispose());
  } finally {
    void loop.refresh();
  }
}

/** A decoder is a scarce thing, so a clip that left the picture gives its own back. */
const closeCursorsExcept = (keep: readonly RenderLayer[]): Promise<void> =>
  reads.closeExcept(new Set(keep.map(({ id }) => id)));

/** Canvas ignores a matrix it cannot use and would draw with the one before. */
const canUse = (matrix: Matrix) => matrix.every((number) => Number.isFinite(number));

/** Where a clip box is on the picture, by its corners in pixels. */
function cornersOf(toPicture: Matrix, box: { width: number; height: number }): Corners {
  const at = (x: number, y: number) => transformPoint(toPicture, { x, y });
  return [at(0, 0), at(box.width, 0), at(box.width, box.height), at(0, box.height)];
}

/**
 * Colors and pictures are one kind of thing here: a box in the world, with something in it. Says
 * where the box ended up on the picture, for transitions that want to know.
 */
function paint(
  target: Context2D,
  layer: RenderLayer,
  picture: PictureOfLayer | undefined,
  view: Matrix,
  seconds: number,
  stage: RenderPlan["stage"],
  opacity: number,
  operation: GlobalCompositeOperation = "source-over",
): Corners | undefined {
  const { source } = layer;
  if (opacity <= 0 || (source.kind !== "color" && !picture)) return undefined;
  // A scene is laid out for its box, so its picture says nothing about what that box is.
  const box = boxOf(layer, seconds, source.kind === "scene" ? undefined : picture, stage);
  if (box.width <= 0 || box.height <= 0) return undefined;
  const toPicture = multiply(view, layerMatrix(layer, seconds, box));
  const steps = effectStepsAt(layer, seconds);
  if (steps.length > 0) {
    if (!canUse(toPicture)) return undefined;
    paintWithEffects(target, layer, picture, toPicture, box, steps, seconds, opacity, operation);
    return cornersOf(toPicture, box);
  }
  if (picture?.text) {
    if (!canUse(toPicture)) return undefined;
    textPainter.paint(target, layer, picture.text, toPicture, seconds, opacity, operation);
    return cornersOf(toPicture, box);
  }
  target.globalCompositeOperation = operation;
  target.globalAlpha = Math.min(opacity, 1);
  if (picture) {
    const { source: part, matrix } = fitIn(layer.fit, picture, box);
    const fromMedia = multiply(toPicture, matrix);
    if (!canUse(fromMedia)) return undefined;
    target.setTransform(...fromMedia);
    picture.draw(target, part.x, part.y, part.width, part.height);
  } else if (source.kind === "color" && canUse(toPicture)) {
    target.setTransform(...toPicture);
    target.fillStyle = source.color;
    target.fillRect(0, 0, box.width, box.height);
  }
  target.globalAlpha = 1;
  target.globalCompositeOperation = "source-over";
  return canUse(toPicture) ? cornersOf(toPicture, box) : undefined;
}

/** The shaders of effects and transitions, which share one canvas for them. */
const shaders = new Shaders({
  onThere: () => {
    if (!loop.exporting) void loop.refresh();
  },
});
/** Draws transitions, which takes pictures of their own for the layers they are about. */
const composer = new Composer(shaders);
/** Runs effects, which take pictures of their own for the clips they are on. */
const effects = new EffectRunner(shaders);

/** The effects of a layer that change something at a moment, in their order. */
function effectStepsAt(layer: RenderLayer, seconds: number): readonly EffectStep[] {
  if (!layer.effects) return [];
  return layer.effects.flatMap((effect): EffectStep[] => {
    if (effect.missing || !effectWorksAt(effect, seconds)) return [];
    const { values, idle } = effectValuesAt(layer, effect, seconds);
    if (idle) return [];
    // A file as what is in it. One that is not here yet is as good as none, until it is.
    const read = Object.entries(effect.files ?? {}).map(([name, id]) => [name, readCubes.get(id)]);
    return [{ effect, values: { ...values, ...Object.fromEntries(read) } }];
  });
}

/**
 * A clip with effects: what it shows goes into a picture as large as its box is on the picture,
 * the effects work on that one after the other, and what they made goes where the box goes, see
 * `effectInputSize`. Its clock and how many pixels a unit of its box takes go along. The outline
 * and the shadow of a text go past its box, so they take room around it like those of an effect.
 */
function paintWithEffects(
  target: Context2D,
  layer: RenderLayer,
  picture: PictureOfLayer | undefined,
  toPicture: Matrix,
  box: { readonly width: number; readonly height: number },
  steps: readonly EffectStep[],
  seconds: number,
  opacity: number,
  operation: GlobalCompositeOperation,
): void {
  const text = picture?.text;
  const size = effectInputSize(toPicture, box, canvas);
  const scaleX = size.width / box.width;
  const scaleY = size.height / box.height;
  const pixelRatio = Math.sqrt(scaleX * scaleY);
  // Around the box as much as the clip and its effects paint there, such as a shadow.
  const own = text
    ? roomAround(textPainter.extentOf(layer, text, seconds), box, scaleX, scaleY)
    : NO_ROOM;
  const room = fittingRoom(effects.roomOf(steps, { ...size, pixelRatio }, own), size, own);
  const input = effects.input(
    size.width + room.left + room.right,
    size.height + room.top + room.bottom,
  );
  const fromBox: Matrix = [scaleX, 0, 0, scaleY, room.left, room.top];
  const { source } = layer;
  if (text) {
    textPainter.paint(input.context, layer, text, fromBox, seconds, 1, "source-over");
  } else if (picture) {
    const { source: part, matrix } = fitIn(layer.fit, picture, box);
    input.context.setTransform(...multiply(fromBox, matrix));
    picture.draw(input.context, part.x, part.y, part.width, part.height);
  } else if (source.kind === "color") {
    input.context.setTransform(...fromBox);
    input.context.fillStyle = source.color;
    input.context.fillRect(0, 0, box.width, box.height);
  }
  input.context.setTransform(1, 0, 0, 1, 0, 0);
  const made = effects.run(steps, input.canvas, {
    time: clockOf(layer, seconds),
    pixelRatio,
    room: own,
    box: { x: room.left, y: room.top, ...size },
  });
  try {
    target.setTransform(
      ...multiply(toPicture, [
        1 / scaleX,
        0,
        0,
        1 / scaleY,
        -room.left / scaleX,
        -room.top / scaleY,
      ]),
    );
    target.globalCompositeOperation = operation;
    target.globalAlpha = Math.min(opacity, 1);
    target.drawImage(made.canvas, 0, 0);
  } finally {
    target.globalAlpha = 1;
    target.globalCompositeOperation = "source-over";
    made.done();
    effects.giveBack(input);
  }
}

/**
 * What a text puts outside its box, in pixels. At least one on every side, so that its effects know
 * that what is next to its box is the text's own: a blur goes past the box then.
 */
const roomAround = (
  { x, y, width, height }: Rect,
  box: { readonly width: number; readonly height: number },
  scaleX: number,
  scaleY: number,
): Room => ({
  left: Math.max(1, -x * scaleX),
  top: Math.max(1, -y * scaleY),
  right: Math.max(1, (x + width - box.width) * scaleX),
  bottom: Math.max(1, (y + height - box.height) * scaleY),
});

/** A transition at this moment that this editor cannot do, which a picture that goes out must not have. */
function missingJoinAt(shown: RenderPlan, seconds: number): string | undefined {
  const join = shown.joins.find(
    ({ missing, start, end }) =>
      missing === true && seconds >= start - TIME_TOLERANCE && seconds < end - TIME_TOLERANCE,
  );
  return join?.from;
}

/** What playing goes on showing while the scene that comes next is not there yet. */
const lastPicture = new LastPicture();
const joinsAt = ({ joins }: RenderPlan, seconds: number) =>
  joins.filter((join) => isOnAt(join, seconds));
const openingOf = (showing: readonly RenderLayer[]): ReadonlySet<string> =>
  new Set(showing.flatMap(({ id }) => (scenes.isOpening(id) ? [id] : [])));

/** Everything is decoded first, so that a frame appears whole and never half drawn. */
async function drawFrame(frame: PendingFrame): Promise<boolean> {
  const shown = plan;
  if (!shown) return false;
  const { seconds } = frame;
  const showing = loop.showing(seconds);
  const needed = loop.needed(seconds);
  await closeCursorsExcept(needed);
  releaseFilesExcept(needed);
  const askedAt = performance.now();
  // A picture of a scene is held until it is drawn, so one that fails must not keep the others.
  const results = await Promise.allSettled(
    showing.map(async (layer) => {
      await readCubesOf(layer);
      return pictureOf(layer, frame);
    }),
  );
  const pictures = results.map((result) =>
    result.status === "fulfilled" ? result.value : undefined,
  );
  frame.decodeMs = performance.now() - askedAt;
  try {
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
    if (frame.givenUp) return false;
    if (
      playing &&
      lastPicture.stays(showing, joinsAt(shown, seconds), openingOf(showing), loop.jumps)
    )
      return false;
    lastPicture.painted(showing, loop.jumps);
    frame.textMs = paintAll(shown, showing, pictures, seconds, frame.paints);
    return true;
  } finally {
    for (const picture of pictures) picture?.close();
  }
}

/** The picture of a plan that goes onto a larger frame, before it does, see `RenderPlan.onto`. */
let beside: CanvasRenderingContext2D | undefined;

/** Has the canvas hold a frame of the plan, and gives what its picture is painted on. */
function pictureFor(shown: RenderPlan): CanvasRenderingContext2D {
  const frame = outputSize(shown);
  if (canvas.width !== frame.width) canvas.width = frame.width;
  if (canvas.height !== frame.height) canvas.height = frame.height;
  if (!shown.onto) {
    beside = undefined;
    return draw;
  }
  beside ??= document.createElement("canvas").getContext("2d", { alpha: false }) ?? undefined;
  if (!beside) throw new Error("No 2D context");
  if (beside.canvas.width !== shown.width) beside.canvas.width = shown.width;
  if (beside.canvas.height !== shown.height) beside.canvas.height = shown.height;
  return beside;
}

/** Draws a moment, and says how long the texts on it took. */
function paintAll(
  shown: RenderPlan,
  showing: readonly RenderLayer[],
  pictures: readonly (PictureOfLayer | undefined)[],
  seconds: number,
  /** Gets how long each clip took. */
  paints?: Map<string, number>,
): number {
  const picture = pictureFor(shown);
  picture.resetTransform();
  picture.globalAlpha = 1;
  picture.globalCompositeOperation = "source-over";
  picture.fillStyle = shown.background;
  picture.fillRect(0, 0, shown.width, shown.height);
  const view = viewMatrix(shown, seconds);
  let textMs = 0;
  const pictureOfLayer = new Map(showing.map((layer, index) => [layer, pictures[index]]));
  try {
    composer.compose(picture, shown, showing, seconds, (target, layer, opacity, operation) => {
      const startedAt = performance.now();
      const corners = paint(
        target,
        layer,
        pictureOfLayer.get(layer),
        view,
        seconds,
        shown.stage,
        opacity,
        operation,
      );
      const took = performance.now() - startedAt;
      paints?.set(layer.id, (paints.get(layer.id) ?? 0) + took);
      return corners;
    });
  } finally {
    effects.end();
    shaders.end();
    passing.end();
    textMs = textPainter.end();
    // For seeing how much is held, also from a test.
    document.documentElement.dataset["textBytes"] = String(textPainter.bytes);
  }
  if (shown.onto) putOnFrame(draw, picture.canvas, shown);
  return textMs;
}

/** Whether time goes on by itself, from what the editor says, see "play". */
let playing = false;
/** Something was drawn less sharp than it can be to be in time, until it stands still. */
let isLessSharp = false;
/** How the preview keeps up, which the editor hears of a second of the timeline at a time. */
const health = new PlaybackHealth((second) => send({ type: "health", second }));
/** Set while it goes on at normal speed: at any other, how it keeps up says nothing about that. */
let screenFrame: number | undefined;

function watchHealth(on: boolean): void {
  if (on === (screenFrame !== undefined)) return;
  if (screenFrame !== undefined) cancelAnimationFrame(screenFrame);
  screenFrame = undefined;
  if (!on) {
    health.stop();
    return;
  }
  health.startOver();
  const next = (at: number) => {
    health.screenFrame(at);
    screenFrame = requestAnimationFrame(next);
  };
  screenFrame = requestAnimationFrame(next);
}

/** Videos that decode too slowly while playing, which the editor hears of once each. */
const slowVideos = new SlowVideos();
/**
 * Frames asked for while time went on. One that took so long that playing stopped meanwhile, as at
 * the end of the timeline, says the most about how the preview keeps up.
 */
const askedWhilePlaying = new WeakSet<PendingFrame>();

/** How long a frame of the project lasts. */
function frameMsOf(shown: RenderPlan | undefined): number {
  const fps = shown?.scenes.fps;
  return fps && fps.num > 0 && fps.den > 0 ? (1000 * fps.den) / fps.num : 1000 / 30;
}

/** Whether a frame has all there is to it: no file and no first picture of a scene is on its way. */
function isWhole({ seconds, ms }: FrameTiming): boolean {
  // What came while it was drawn may not be on it.
  if (!plan || fileCameAt > performance.now() - ms) return false;
  const showing = loop.showing(seconds);
  const isHere = (id: string) => files.has(id) || missingFiles.has(id);
  return openingOf(showing).size === 0 && showing.flatMap(filesOfLayer).every(isHere);
}

/** Behind every message that is waiting already. A timer would wait longer, most of all hidden. */
const queue = new MessageChannel();
const waiting: (() => void)[] = [];
queue.port1.addEventListener("message", () => waiting.shift()?.());
queue.port1.start();
const heard = () =>
  new Promise<void>((resolve) => {
    waiting.push(resolve);
    queue.port2.postMessage(null);
  });

/** Longer than a screen takes to be drawn again, unless nobody looks at this page. */
const REFRESHED_AFTER_MS = 100;
/**
 * Right after the screen was drawn again. The next frame is furthest away then, so a little work
 * fits in and makes none of them late.
 */
const refreshed = () =>
  new Promise<void>((resolve) => {
    const go = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      void heard().then(resolve);
    };
    const frame = requestAnimationFrame(go);
    const timer = setTimeout(go, REFRESHED_AFTER_MS);
  });

/** One frame at a time, see `FrameLoop`. */
const loop = new FrameLoop({
  layers: () => plan?.layers ?? [],
  draw(frame) {
    if (playing) askedWhilePlaying.add(frame);
    return drawFrame(frame);
  },
  prepare: getReady,
  giveUpFor: (seconds) => reads.giveUpFor(plan?.layers ?? [], seconds),
  drew(timing, newPlace, frame) {
    if (!health.isOpen && isWhole(timing)) health.opened();
    if (newPlace) paintedAt.push(performance.now());
    if (recording) timings.push(timing);
    if (!askedWhilePlaying.has(frame)) {
      if (!playing) health.settle();
      return;
    }
    if (!frame.jumped) {
      health.drew({
        ms: timing.ms,
        decodeMs: timing.decodeMs,
        frameMs: frameMsOf(plan),
        newPlace,
        reads: frame.videos,
        paints: frame.paints,
      });
    }
    // Moving the playhead starts decoding over anyway: only time going on says how it keeps up.
    if (frame.jumped) {
      slowVideos.startOver();
      return;
    }
    const played = {
      at: performance.now(),
      frameMs: frameMsOf(plan),
      behindMs: timing.behindMs,
      videos: frame.videos,
    };
    for (const id of slowVideos.note(played)) send({ type: "slow-video", id });
  },
  heard,
  wait(milliseconds, run) {
    const timer = setTimeout(run, milliseconds);
    return () => clearTimeout(timer);
  },
  now: () => performance.now(),
});
const refresh = () => loop.refresh();

/** The same painting as the preview, after waiting for everything that the preview goes without. */
async function paintStill(seconds: number): Promise<void> {
  const shown = plan;
  if (!shown) throw new StillFailed({ reason: "failed", message: "No plan" });
  loop.wanted = seconds;
  scenes.follow(settledPlan, seconds, shown, full);
  const showing = shown.layers.filter((layer) => showsAt(layer, seconds));
  await closeCursorsExcept(showing);
  releaseFilesExcept(showing);
  const missing = missingJoinAt(shown, seconds);
  if (missing !== undefined) throw new StillFailed({ reason: "transition", layer: missing });
  await stillEffectFiles(showing, seconds, async (id) => {
    const file = await fileThatComes(id);
    if (!file) return "missing-file";
    return (await cubeOf(id, file)) ? "read" : "cannot-decode";
  });
  const pictures = await stillPictures<PictureOfLayer>(showing, seconds, {
    file: fileThatComes,
    text: strictTextPicture,
    image: (layer, id, file) => imagePictureOf(layer, id, file, seconds),
    video: async (layer, id, file) => {
      const video = await videoOf(id, file);
      if (!video) return undefined;
      const read = await reads.frameAt(layer, id, video.source, seconds);
      return read.frame && videoPicture(read.frame, { standsFor: video.standsFor });
    },
    scene: async ({ id }) => {
      const held = await scenes.exactPicture(id);
      return imagePicture(held.image, held.release);
    },
  });
  try {
    shaders.takeMissed();
    paintAll(shown, showing, pictures, seconds);
    // The preview goes on without what needs a graphics card, and a picture that goes out does not.
    if (shaders.takeMissed()) throw new StillFailed({ reason: "graphics" });
  } finally {
    for (const picture of pictures) picture?.close();
  }
}

async function makeStill(seconds: number): Promise<ImageBitmap> {
  await paintStill(seconds);
  return createImageBitmap(canvas);
}

/** What the picture that was just painted looks like, small, and where the text on it is. */
async function glimpseNow(shown: RenderPlan, seconds: number): Promise<GlimpseAnswer> {
  const gray = grayOf(canvas);
  const said = await textsOn(shown, seconds);
  const texts = said.texts.flatMap(({ layer, texts: found }) =>
    found.flatMap((text) => placeText(shown, layer, text, seconds) ?? []),
  );
  return { gray, ...(texts.length > 0 && { texts }) };
}

async function answerStill(request: number, seconds: number): Promise<void> {
  try {
    const image = await makeStill(seconds);
    sendIfWhole({ type: "still", request, image }, [image]);
  } catch (error) {
    warn("No still", error);
    await sendFailure(error, (failure) => ({ type: "still", request, failure }));
  }
}

/** The colors of the boxes on a picture for AI: blue, and red for what goes past an edge. */
const MARK_COLOR = "#3b9eff";
const MARK_PROBLEM = "#ff4d4f";
/** A picture for AI fits in this many bytes, see `FRAME_MOST_BYTES` of the chat. */
const LOOK_MOST_BYTES = 1024 * 1024;

/** As JPEG, at the best quality that fits. */
async function encodeLook(picture: OffscreenCanvas): Promise<Blob> {
  let blob = await picture.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  if (blob.size > LOOK_MOST_BYTES)
    blob = await picture.convertToBlob({ type: "image/jpeg", quality: 0.7 });
  return blob;
}

/** A word on a dark or colored patch, so that it reads on any picture. */
function drawTag(
  painter: OffscreenCanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  background: string,
): void {
  painter.font = `600 ${size}px system-ui, sans-serif`;
  painter.textBaseline = "top";
  const pad = Math.round(size * 0.3);
  const width = painter.measureText(text).width + pad * 2;
  const height = size + pad * 2;
  painter.fillStyle = background;
  painter.fillRect(x, y, width, height);
  painter.fillStyle = "#fff";
  painter.fillText(text, x + pad, y + pad);
}

/** The boxes and names of clips on one cell of a picture, where `view` puts the world. */
function drawMarks(
  painter: OffscreenCanvasRenderingContext2D,
  marks: readonly LookMarkSpec[],
  view: Matrix,
  cell: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): void {
  const scale = Math.max(1, Math.min(cell.width, cell.height) / 540);
  const size = Math.round(12 * scale);
  painter.save();
  painter.beginPath();
  painter.rect(cell.x, cell.y, cell.width, cell.height);
  painter.clip();
  for (const mark of marks) {
    const color = mark.problem ? MARK_PROBLEM : MARK_COLOR;
    const box = markRect(view, mark.box);
    const x = cell.x + Math.max(box.x, 1);
    const y = cell.y + Math.max(box.y, 1);
    const right = cell.x + Math.min(box.x + box.width, cell.width - 1);
    const bottom = cell.y + Math.min(box.y + box.height, cell.height - 1);
    if (right <= x || bottom <= y) continue;
    painter.lineWidth = 2 * scale;
    painter.strokeStyle = color;
    painter.strokeRect(x, y, right - x, bottom - y);
    const above = y - size - Math.round(size * 0.6) >= cell.y;
    drawTag(painter, mark.label, x, above ? y - size - Math.round(size * 0.6) : y, size, color);
  }
  painter.restore();
}

/** Where the lines of a text are in its box, as it was painted. */
function linesOf(layer: RenderLayer): LookLayerTexts | undefined {
  const laid = textPainter.layoutOf(layer);
  if (!laid) return undefined;
  const { source, layout } = laid;
  const found = layout.lines.flatMap(({ second, start, end, ...line }) => {
    const text = (second ? (source.second ?? "") : source.text).slice(start, end).trim();
    if (text === "") return [];
    return [{ text, x: line.x, y: line.y, width: line.width, height: line.height }];
  });
  return { layer: layer.id, texts: found, more: false };
}

/**
 * Where the text on the picture is, of texts and of the pages of scenes, right after it was painted,
 * and whether every scene that shows said so.
 */
async function textsOn(
  shown: RenderPlan,
  seconds: number,
  boxes = false,
): Promise<{ readonly texts: LookLayerTexts[]; readonly all: boolean }> {
  const found: LookLayerTexts[] = [];
  let all = true;
  for (const layer of shown.layers) {
    if (!showsAt(layer, seconds)) continue;
    if (layer.source.kind === "text") {
      const lines = linesOf(layer);
      if (lines) found.push(lines);
    }
    if (layer.source.kind !== "scene") continue;
    const said = await scenes.textsOf(layer.id, boxes);
    if (said && (said.texts.length > 0 || said.boxes)) found.push({ layer: layer.id, ...said });
    // One that is transparent now is not waited for, and may not even be open yet.
    if (!said && shownAt(layer, seconds) > 0) all = false;
  }
  return { texts: found, all };
}

/** Whether a layer of its own lies over a part of the picture of another one. */
function isUnderAnother(shown: RenderPlan, id: string, seconds: number): boolean {
  const at = shown.layers.findIndex((layer) => layer.id === id);
  return shown.layers.slice(at + 1).some((layer) => showsAt(layer, seconds));
}

/** The pixels of one moment of a look. */
interface CellPixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

/** The text of the scenes of a moment with how it stands out from what is behind it. */
function withContrast(
  shown: RenderPlan,
  seconds: number,
  found: readonly LookLayerTexts[],
  { data, width, height }: CellPixels,
): LookLayerTexts[] {
  const view = viewMatrix(shown, seconds);
  const placed = placeTexts(shown, seconds, found);
  return found.map((each) => {
    if (isUnderAnother(shown, each.layer, seconds)) return each;
    const texts = each.texts.map((text, index): PageText => {
      const place = placed.find((one) => one.layer === each.layer && one.index === index);
      if (!place || place.unsure) return text;
      const boxes = place.lines.map((line) => markRect(view, line));
      const left = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box.x))));
      const top = Math.max(0, Math.floor(Math.min(...boxes.map((box) => box.y))));
      const right = Math.min(width, Math.ceil(Math.max(...boxes.map((box) => box.x + box.width))));
      const bottom = Math.min(
        height,
        Math.ceil(Math.max(...boxes.map((box) => box.y + box.height))),
      );
      if (right - left < 4 || bottom - top < 4) return text;
      const part = new Uint8ClampedArray((right - left) * (bottom - top) * 4);
      for (let y = top; y < bottom; y += 1) {
        const from = (y * width + left) * 4;
        part.set(data.subarray(from, from + (right - left) * 4), (y - top) * (right - left) * 4);
      }
      if (text.underCanvas && anyInk(part, text.color, place.opacity) === false)
        return { ...text, behindCanvas: true };
      const contrast = measuredContrast(part, text.color, place.opacity);
      return contrast === undefined ? text : { ...text, contrast };
    });
    return { ...each, texts };
  });
}

/** Two texts on each other, of which one does not show, as under a card, are nothing wrong. */
function withHidden(
  shown: RenderPlan,
  seconds: number,
  found: readonly LookLayerTexts[],
  { data, width, height }: CellPixels,
): LookLayerTexts[] {
  const view = viewMatrix(shown, seconds);
  const hidden = new Set<string>();
  const key = ({ layer, index }: PlacedText) => `${index}\n${layer}`;
  const inPixels = (text: PlacedText) => ({
    lines: text.lines.map((line) => markRect(view, line)),
    color: text.said.color,
  });
  for (const issue of pictureIssues(placeTexts(shown, seconds, found), shown.stage)) {
    if (issue.kind !== "overlap") continue;
    const { text, other } = issue;
    const one = inPixels(text);
    const two = inPixels(other);
    const shows = inkShows(data, width, height, one, two.lines);
    const otherShows = inkShows(data, width, height, two, one.lines);
    // The one behind, in another clip, has to be seen: the one before it can cover all of it.
    if (shows === false || (text.layer !== other.layer && shows !== true)) hidden.add(key(text));
    if (otherShows === false) hidden.add(key(other));
    if (shows === undefined && otherShows === undefined) hidden.add(key(text));
  }
  if (hidden.size === 0) return [...found];
  return found.map((each) => ({
    ...each,
    texts: each.texts.map((text, index) =>
      hidden.has(`${index}\n${each.layer}`) ? { ...text, covered: true } : text,
    ),
  }));
}

/** How much later a look sees whether a text that looks wrong stays that way, in seconds. */
const LATER = 0.2;

/** What the pages of some layers say of their text at another moment of the look. */
async function textsAt(
  shown: RenderPlan,
  seconds: number,
  ids: readonly string[],
): Promise<ReadonlyMap<string, readonly PageText[]>> {
  const found = new Map<string, readonly PageText[]>();
  loop.wanted = seconds;
  // With all that `paintStill` says: for another `pixelRatio` every scene would start over, and the
  // page that was just asked would be gone before it answers.
  scenes.follow(settledPlan, seconds, shown, full);
  for (const id of ids) {
    try {
      (await scenes.exactPicture(id)).release();
      const said = await scenes.textsOf(id);
      if (said) found.set(id, said.texts);
    } catch {
      // It does not say, so nothing is sure of it.
    }
  }
  return found;
}

/**
 * Of so many clips a look finds out whether text outside of them, or hard to see, ever shows. A
 * check of the code runs each scene by itself, and so finds it out of every one.
 */
const MOST_OUTSIDE = 2;

/**
 * Text outside of its page may wait there. Only what is there in the middle and at the end of its
 * clip too, in the same place, is a mistake; of anything else it is taken back that it is outside.
 */
async function settleOutside(
  shown: RenderPlan,
  moments: readonly { readonly seconds: number }[],
  cells: LookedCell[],
): Promise<void> {
  const frame = shown.scenes.fps.den / shown.scenes.fps.num;
  let settled = 0;
  for (const { id, start, end } of shown.layers) {
    const seen = cells.flatMap(({ texts }, index) => {
      const said = texts.find(({ layer }) => layer === id);
      return said ? [{ seconds: moments[index]?.seconds ?? 0, texts: said.texts }] : [];
    });
    if (!seen.some(({ texts }) => texts.some(({ outside }) => outside))) continue;
    const others: (readonly PageText[] | undefined)[] = seen.map(({ texts }) => texts);
    const isAsked = settled < MOST_OUTSIDE;
    for (const at of [(start + end) / 2, end - TIME_TOLERANCE * 2]) {
      if (seen.some(({ seconds }) => Math.abs(seconds - at) <= frame * 1.5)) continue;
      others.push(isAsked ? (await textsAt(shown, at, [id])).get(id) : undefined);
    }
    const isSilent = isAsked && others.includes(undefined);
    settled += 1;
    const stays = (text: PageText) =>
      others.every((texts) => {
        if (!texts) return false;
        const same = texts.find((each) => each.name === text.name && each.text === text.text);
        return (
          !same ||
          (same.outside === true &&
            Math.abs(same.x - text.x) <= 1 &&
            Math.abs(same.y - text.y) <= 1)
        );
      });
    for (const [index, cell] of cells.entries()) {
      const said = cell.texts.find(({ layer }) => layer === id);
      const isUnsure = isSilent && said?.texts.some(({ outside }) => outside) === true;
      cells[index] = {
        ...cell,
        ...(isUnsure && { unsettled: true }),
        texts: cell.texts.map((each) =>
          each.layer === id
            ? {
                ...each,
                texts: each.texts.map((text) =>
                  text.outside && !stays(text) ? { ...text, outside: false } : text,
                ),
              }
            : each,
        ),
      };
    }
  }
}

/** Where in a clip a look finds out whether text that is hard to see gets its turn, as shares. */
const TURNS = [0.5, 0.75, 1] as const;

/** Text that is dim only until its turn comes, as a step not taken yet, is that on purpose. */
async function settleDim(
  shown: RenderPlan,
  moments: readonly { readonly seconds: number }[],
  cells: LookedCell[],
): Promise<void> {
  const textsIn = (cell: LookedCell, id: string) =>
    cell.texts.find(({ layer }) => layer === id)?.texts ?? [];
  let settled = 0;
  for (const { id, start, end } of shown.layers) {
    const forgive = (others: readonly (readonly PageText[])[]) => {
      for (const [index, cell] of cells.entries()) {
        const texts = cell.texts.map((each) =>
          each.layer === id ? { ...each, texts: forgiveDim(each.texts, others) } : each,
        );
        cells[index] = { ...cell, texts };
      }
      return cells.some((cell) => hasDim(textsIn(cell, id)));
    };
    if (!cells.some((cell) => hasDim(textsIn(cell, id)))) continue;
    if (!forgive(cells.map((cell) => textsIn(cell, id))) || settled >= MOST_OUTSIDE) continue;
    settled += 1;
    for (const share of TURNS) {
      const at = Math.min(start + (end - start) * share, end - TIME_TOLERANCE * 2);
      if (moments.some(({ seconds }) => Math.abs(seconds - at) <= LATER / 2)) continue;
      const there = (await textsAt(shown, at, [id])).get(id);
      if (there && !forgive([there])) break;
    }
  }
}

/**
 * Looks again, a moment later, at the scenes with something wrong with their text: what is on its
 * way in or out says so by being elsewhere then. Only what stays is worth a word.
 */
async function lookAgain(
  shown: RenderPlan,
  moments: readonly { readonly seconds: number }[],
  cells: LookedCell[],
  check: LookCheck,
): Promise<void> {
  for (const [index, { seconds }] of moments.entries()) {
    const { texts } = cells[index] as LookedCell;
    if (texts.length === 0) continue;
    const layers = layersOfIssues(
      pictureIssues(placeTexts(shown, seconds, texts), shown.stage, check),
    );
    if (layers.size === 0) continue;
    const wanted = shown.layers.filter(({ id }) => layers.has(id));
    const later = Math.min(...wanted.map(({ end }) => end)) - TIME_TOLERANCE * 2;
    const at = seconds + LATER < later ? seconds + LATER : Math.max(0, seconds - LATER);
    const after = await textsAt(
      shown,
      at,
      wanted.map(({ id }) => id),
    );
    // What is wrong here gets no word below without an answer, and may be wrong all the same.
    const isUnsure = wanted.some(({ id }) => !after.has(id));
    cells[index] = {
      ...(cells[index] as LookedCell),
      ...(isUnsure && { unsettled: true }),
      texts: texts.map((each) =>
        layers.has(each.layer)
          ? { ...each, texts: markMoving(each.texts, after.get(each.layer)) }
          : each,
      ),
    };
  }
}

/**
 * A picture for AI, see `LookSpec`: every moment painted as a still is, side by side, compared with
 * the picture before where there is one, the boxes drawn on it and the times under it, and encoded.
 * A moment without a picture fails all of it.
 */
async function answerLook(data: Extract<ToCompositor, { type: "look" }>): Promise<void> {
  const { request } = data;
  let cell = 0;
  try {
    const shown = plan;
    if (!shown) throw new StillFailed({ reason: "failed", message: "No plan" });
    const size = outputSize(shown);
    const across = Math.max(1, Math.min(data.columns, data.cells.length));
    const bar = data.cells.some(({ label }) => label !== undefined) ? SHEET_BAR : 0;
    const sheet = sheetSize(data.cells.length, across, size, bar);
    const out = new OffscreenCanvas(sheet.width, sheet.height);
    const painter = out.getContext("2d", { willReadFrequently: true });
    if (!painter) throw new StillFailed({ reason: "failed", message: "No 2D context" });
    painter.fillStyle = "#000";
    painter.fillRect(0, 0, sheet.width, sheet.height);
    const places = data.cells.map((_, index) => ({
      x: (index % across) * (size.width + SHEET_GAP),
      y: Math.floor(index / across) * (size.height + bar + SHEET_GAP),
      ...size,
    }));
    const { check, motion = false } = data;
    const cells: LookedCell[] = [];
    let last: Uint8ClampedArray | undefined;
    for (const [index, { seconds }] of data.cells.entries()) {
      cell = index;
      await paintStill(seconds);
      const place = places[index] as (typeof places)[number];
      painter.drawImage(canvas, place.x, place.y, place.width, place.height);
      const said = data.texts || motion ? await textsOn(shown, seconds, motion) : undefined;
      let texts = said?.texts ?? [];
      if (!check && !motion) {
        cells.push({ texts });
        continue;
      }
      const pixels = painter.getImageData(place.x, place.y, size.width, size.height);
      if (check && texts.length > 0) {
        texts = withContrast(shown, seconds, texts, pixels);
        texts = withHidden(shown, seconds, texts, pixels);
      }
      const changed = last && diffPixels(last, pixels.data, size.width, size.height).ratio;
      last = pixels.data;
      cells.push({
        texts,
        ...(check && isFlat(pixels.data, size.width, size.height) && { flat: true }),
        ...(check && said?.all === false && { unsettled: true }),
        ...(changed !== undefined && { changed }),
      });
    }
    if (check) {
      await settleOutside(shown, data.cells, cells);
      await settleDim(shown, data.cells, cells);
      await lookAgain(shown, data.cells, cells, check);
    }
    cell = 0;
    const clean = data.clean ? await encodeLook(out) : undefined;
    const lossless = data.lossless ? await out.convertToBlob({ type: "image/png" }) : undefined;
    let diff: Extract<FromCompositor, { type: "look"; image: Blob }>["diff"];
    if (data.base) {
      const base = await createImageBitmap(data.base);
      const was = new OffscreenCanvas(sheet.width, sheet.height);
      const wasPainter = was.getContext("2d", { willReadFrequently: true });
      if (!wasPainter) throw new StillFailed({ reason: "failed", message: "No 2D context" });
      wasPainter.drawImage(base, 0, 0, sheet.width, sheet.height);
      base.close();
      const now = painter.getImageData(0, 0, sheet.width, sheet.height);
      const before = wasPainter.getImageData(0, 0, sheet.width, sheet.height);
      const found = diffPixels(before.data, now.data, sheet.width, sheet.height);
      const shownDiff = new OffscreenCanvas(sheet.width, sheet.height);
      shownDiff
        .getContext("2d")
        ?.putImageData(
          new ImageData(diffPicture(now.data, found.changed), sheet.width, sheet.height),
          0,
          0,
        );
      diff = {
        image: await encodeLook(shownDiff),
        ratio: found.ratio,
        ...(found.box && { box: found.box }),
      };
    }
    for (const [index, each] of data.cells.entries()) {
      const place = places[index] as (typeof places)[number];
      drawMarks(painter, each.marks, viewMatrix(shown, each.seconds), place);
      if (each.label !== undefined) {
        painter.fillStyle = "#fff";
        painter.font = "600 15px system-ui, sans-serif";
        painter.textBaseline = "middle";
        painter.fillText(each.label, place.x + 6, place.y + place.height + bar / 2);
      }
    }
    const image = await encodeLook(out);
    sendIfWhole({
      type: "look",
      request,
      image,
      width: sheet.width,
      height: sheet.height,
      ...(clean && { clean }),
      ...(lossless && { lossless }),
      ...(diff && { diff }),
      cells,
    });
  } catch (error) {
    warn("No look", error);
    await sendFailure(error, (failure) => ({ type: "look", request, cell, failure }));
  }
}

const notExporting = () => {
  throw new StillFailed({ reason: "failed", message: "Not a compositor for exports" });
};

/** Frames waiting in the encoder. More only take memory, and the encoder works through them anyway. */
const ENCODER_QUEUE = 4;

interface Encoding {
  readonly encoder: VideoEncoder;
  /** What the encoder said went wrong. It says so once, and nothing after that works. */
  failed: unknown;
  /** How many frames came out of it. */
  given: number;
}

let encoding: Encoding | undefined;

/** Bytes of their own, whatever they were part of. */
function copyOf(bytes: AllowSharedBufferSource): ArrayBuffer {
  const view = ArrayBuffer.isView(bytes)
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : new Uint8Array(bytes);
  return view.slice().buffer;
}

/** What the encoder says about decoding, as it can cross: it may come as objects of this page. */
function decoderConfigOf(
  meta: EncodedVideoChunkMetadata | undefined,
): VideoDecoderConfig | undefined {
  const config = meta?.decoderConfig;
  if (!config) return undefined;
  const { description, colorSpace } = config;
  const copied = description && copyOf(description);
  const space =
    colorSpace && ("toJSON" in colorSpace ? (colorSpace as VideoColorSpace).toJSON() : colorSpace);
  return {
    codec: config.codec,
    ...(config.codedWidth !== undefined && { codedWidth: config.codedWidth }),
    ...(config.codedHeight !== undefined && { codedHeight: config.codedHeight }),
    ...(copied && { description: copied }),
    ...(space && { colorSpace: space }),
  };
}

function startEncoding(config: VideoEncoderConfig): void {
  // One that failed closed itself already.
  if (encoding?.encoder.state !== "closed") encoding?.encoder.close();
  const current: Encoding = {
    failed: undefined,
    given: 0,
    encoder: new VideoEncoder({
      output(chunk, meta) {
        current.given += 1;
        const data = new ArrayBuffer(chunk.byteLength);
        chunk.copyTo(data);
        const decoderConfig = decoderConfigOf(meta);
        const encoded = {
          type: "encoded" as const,
          data,
          key: chunk.type === "key",
          timestamp: chunk.timestamp,
          duration: chunk.duration ?? 0,
          ...(decoderConfig && { decoderConfig }),
        };
        send(encoded, [data]);
      },
      error(error) {
        current.failed ??= encoderFailed(error);
      },
    }),
  };
  encoding = current;
  try {
    current.encoder.configure(config);
  } catch (error) {
    throw encoderFailed(error);
  }
}

/** What the encoder says when it fails, as a failure of the encoder and not of the picture. */
const encoderFailed = (error: unknown) =>
  error instanceof StillFailed
    ? error
    : new StillFailed({
        reason: "encoder",
        message: error instanceof Error ? error.message : String(error),
      });

const encoderOf = (): Encoding => {
  if (!encoding) throw new StillFailed({ reason: "failed", message: "No encoder" });
  if (encoding.failed !== undefined) throw encoding.failed;
  return encoding;
};

/** Waits for something of the encoder, which fails when it is stuck. */
async function untilEncoder(current: Encoding, work: Promise<void>): Promise<void> {
  const progress = () => ({ given: current.given, queued: current.encoder.encodeQueueSize });
  await whileItMoves(work, progress).catch((error: unknown) => {
    current.failed ??= encoderFailed(error);
  });
  if (current.failed !== undefined) throw current.failed;
}

/** Until the encoder has room. It says so with an event, which it may not send while it fails. */
async function roomInEncoder(current: Encoding): Promise<void> {
  const { encoder } = current;
  while (encoder.encodeQueueSize > ENCODER_QUEUE && current.failed === undefined) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 50);
      encoder.addEventListener(
        "dequeue",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}

async function encodeFrame({
  seconds,
  timestamp,
  duration,
  keyFrame,
  glimpse,
}: FrameToEncode): Promise<GlimpseAnswer | undefined> {
  const current = encoderOf();
  await paintStill(seconds);
  const frame = new VideoFrame(canvas, { timestamp, duration });
  try {
    current.encoder.encode(frame, { keyFrame });
  } catch (error) {
    throw current.failed ?? encoderFailed(error);
  } finally {
    frame.close();
  }
  const seen = glimpse && plan ? await glimpseNow(plan, seconds) : undefined;
  await untilEncoder(current, roomInEncoder(current));
  return seen;
}

async function flushEncoding(): Promise<void> {
  const current = encoderOf();
  await untilEncoder(current, current.encoder.flush());
}

async function finishEncoding(): Promise<void> {
  const current = encoderOf();
  encoding = undefined;
  // Everything it has comes out before this is over, so the answer comes after all of it.
  try {
    await untilEncoder(current, current.encoder.flush());
  } finally {
    // One that failed closed itself already.
    if (current.encoder.state !== "closed") current.encoder.close();
  }
}

async function answerEncoding(
  request: number,
  work: () => Promise<GlimpseAnswer | undefined | void> | void,
  /** A frame on its way is not looked at: what comes after it, before anything is kept, is. */
  isFrame: boolean,
): Promise<void> {
  try {
    const glimpse = await work();
    const answer = { type: "encode-answer", request, ...(glimpse && { glimpse }) } as const;
    if (isFrame) send(answer);
    else sendIfWhole(answer);
  } catch (error) {
    warn("Not encoded", error);
    await sendFailure(error, (failure) => ({ type: "encode-answer", request, failure }));
  }
}

/** Moments evenly spread over a length, each in the middle of its part. */
const momentsOf = (duration: number, count: number): readonly number[] =>
  Array.from({ length: count }, (_, slot) => (duration * (slot + 0.5)) / count);

/** The frames of an image that moves, side by side. */
async function makeImageStrip(image: OpenedImage, count: number, height: number) {
  let strip: OffscreenCanvas | undefined;
  for (const [slot, moment] of momentsOf(image.duration ?? 0, count).entries()) {
    const picture = await image.at(moment);
    try {
      const width = Math.max(Math.round((height * picture.width) / picture.height), 1);
      strip ??= new OffscreenCanvas(width * count, height);
      const painter = strip.getContext("2d");
      painter?.setTransform(width / picture.width, 0, 0, height / picture.height, slot * width, 0);
      picture.draw(
        painter as OffscreenCanvasRenderingContext2D,
        0,
        0,
        picture.width,
        picture.height,
      );
    } finally {
      picture.close();
    }
  }
  return strip?.transferToImageBitmap();
}

async function makeStrip(file: Blob, count: number, height: number) {
  if (await pictureFormatIn(file)) {
    const image = await openImage(file);
    try {
      return await makeImageStrip(image, count, height);
    } finally {
      image.close();
    }
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return undefined;
    const start = await startOf(input);
    const duration = (await track.computeDuration()) - start;
    const width = Math.max(Math.round((height * track.displayWidth) / track.displayHeight), 1);
    const strip = new OffscreenCanvas(width * count, height);
    const painter = strip.getContext("2d");
    const moments = momentsOf(duration, count);
    let slot = 0;
    for await (const sample of new FramesFromStart(track, start).samplesAtTimestamps(moments)) {
      if (sample) {
        try {
          painter?.drawImage(sample.toCanvasImageSource(), slot * width, 0, width, height);
        } finally {
          sample.close();
        }
      }
      slot += 1;
    }
    return strip.transferToImageBitmap();
  } finally {
    input.dispose();
  }
}

let sceneRuntime: Blob | undefined;

const scenes = new SceneLayers({
  mount: document.body,
  runtime: () => (sceneRuntime ??= new Blob([code], { type: "text/javascript" })),
  send,
  redraw: () => void refresh(),
  budget: budgetOf,
  inOrder: () => loop.exporting,
});

let soundRuntime: Blob | undefined;

const sounds = new SoundJobs({
  mount: document.body,
  runtime: () => (soundRuntime ??= new Blob([soundCode], { type: "text/javascript" })),
  send,
});

addEventListener("message", (event: MessageEvent<ToCompositor>) => {
  // A scene can write here too, and only reading `data` builds a message: that comes after this.
  if (event.source !== parent) return;
  handle(event.data);
});

/**
 * The line from whoever hears `ready`, which is the page this is in. A window of its own is not
 * the page that writes to it: what the editor writes there comes from the editor, which this page
 * cannot tell from a stranger. What comes through this port can only come from whoever got it.
 */
const line = new MessageChannel();
line.port1.addEventListener("message", (event: MessageEvent<ToCompositor>) => handle(event.data));
line.port1.start();

function handle(data: ToCompositor): void {
  if (!stillHears(data.type, ending)) return;
  if (data.type === "ping") {
    send({ type: "pong", nonce: data.nonce, clock: pageTime() });
    return;
  }
  if (data.type === "focus-taken") {
    scenes.focusTaken();
    send({ type: "focus-checked", request: data.request });
    return;
  }
  if (data.type === "leave") {
    void leave(data.nonce);
    return;
  }
  // Scenes follow time with these too.
  if (data.type === "play") {
    // Playing again after a pause: what came before says nothing about now.
    if (!playing) slowVideos.startOver();
    playing = true;
    watchHealth(data.rate === 1);
  } else if (data.type === "pause") {
    const played = playing;
    playing = false;
    // What stays there is not drawn quickly any more, see `isQuick`, and as sharp as it can be.
    if (played && (slowVideos.hasAny || isLessSharp)) void refresh();
    isLessSharp = false;
    watchHealth(false);
  }
  if (sounds.handle(data)) return;
  if (scenes.handle(data)) return;
  if (data.type === "strip") {
    const { request, file, count, height } = data;
    void readFailures.answerStrip(request, makeStrip(file, count, height));
    return;
  }
  if (data.type === "view") {
    placeCanvas(data);
    return;
  }
  if (data.type === "record") {
    recording = data.on;
    watchLongTasks(data.on);
    return;
  }
  if (data.type === "exporting") {
    loop.exporting = true;
    textPainter.most = KEPT_BYTES_EXPORT;
    return;
  }
  if (data.type === "still") {
    stills = stills.then(() => answerStill(data.request, data.seconds));
    return;
  }
  if (data.type === "look") {
    stills = stills.then(() => answerLook(data));
    return;
  }
  if (
    data.type === "glimpse" ||
    data.type === "encode-start" ||
    data.type === "encode-frame" ||
    data.type === "encode-flush" ||
    data.type === "encode-end"
  ) {
    const { request } = data;
    const work =
      data.type === "glimpse"
        ? async () => {
            await paintStill(data.seconds);
            return plan && glimpseNow(plan, data.seconds);
          }
        : data.type === "encode-start"
          ? () => startEncoding(data.config)
          : data.type === "encode-frame"
            ? () => encodeFrame(data)
            : data.type === "encode-flush"
              ? flushEncoding
              : finishEncoding;
    const isFrame = data.type === "encode-frame";
    stills = stills.then(() =>
      answerEncoding(request, loop.exporting ? work : notExporting, isFrame),
    );
    return;
  }
  if (data.type === "no-file") {
    // Somebody may bring it back, so that the next one gets to ask again. Where the editor sends it
    // by itself then, asking for each frame would only have it look through what it stores.
    if (!data.sendsLater) asked.delete(data.id);
    missingFiles.add(data.id);
    // It went away after it came, as a file of a project folder can: what was read of it goes too.
    standIns.delete(data.id);
    if (files.delete(data.id)) void forgetRead(data.id);
    showStandIns();
    arrivals.settle(data.id, undefined);
    return;
  }
  if (data.type === "plan") {
    plan = data.plan;
    full = data.full;
    stillSize = data.still;
    movingSize = data.moving;
    settledPlan = data.settled ?? data.plan;
    health.spoil();
  } else if (data.type === "channels") {
    health.spoil();
    if (plan) plan = withChannels(plan, data.layer, data);
  } else if (data.type === "seek") {
    if (data.jump) slowVideos.startOver();
    loop.seek(data.seconds, data.jump);
    if (screenFrame !== undefined) {
      if (data.jump) health.startOver();
      else health.asked(data.seconds, frameMsOf(plan), scenes.paces(data.seconds));
    }
  } else {
    missingFiles.delete(data.id);
    fileCameAt = performance.now();
    const before = files.get(data.id);
    const wasStandIn = standIns.get(data.id);
    const { standIn } = data;
    const isOtherSize =
      wasStandIn?.width !== standIn?.width || wasStandIn?.height !== standIn?.height;
    if (standIn) {
      const { width, height, serial } = standIn;
      standIns.set(data.id, { width, height, serial });
    } else standIns.delete(data.id);
    // The same content in another file, as after the file changed on the disk: the old one cannot
    // be read any more. The same file of a disk again, as when it is sent twice, is nothing new.
    // A stand-in and its video are other files, and the picture goes on at the same moment.
    if (before && (!isSameFile(before, data.file) || isOtherSize)) {
      files.set(data.id, data.file);
      void forgetRead(data.id);
    } else if (!before) {
      files.set(data.id, data.file);
    }
    arrivals.settle(data.id, data.file);
    showStandIns();
  }
  // It goes where `still` says, and a scene at the start of the plan is not worth opening for nothing.
  if (loop.exporting) return;
  try {
    scenes.follow(settledPlan, loop.wanted, plan, full);
  } finally {
    // Whatever went wrong with a scene, the rest of the picture goes on.
    void refresh();
  }
}

/** Everything here ends, scenes first of all, and nothing starts any more. */
async function leave(nonce: number): Promise<void> {
  ending.isLeaving = true;
  // Whatever was asked for and has not begun finds no plan and ends there.
  plan = undefined;
  settledPlan = undefined;
  playing = false;
  watchHealth(false);
  watchLongTasks(false);
  sounds.leave();
  if (encoding?.encoder.state !== "closed") encoding?.encoder.close();
  await scenes.leave();
  send({ type: "left", nonce });
}

/** The editor sees long tasks of its own page only, and this one runs on a site of its own. */
let longTaskObserver: PerformanceObserver | undefined;
function watchLongTasks(on: boolean): void {
  longTaskObserver?.disconnect();
  longTaskObserver = undefined;
  longTasks = [];
  if (!on || !PerformanceObserver.supportedEntryTypes.includes("longtask")) return;
  longTaskObserver = new PerformanceObserver((list) => {
    for (const { duration, startTime } of list.getEntries()) {
      longTasks.push({ ms: Math.round(duration), at: startTime });
    }
  });
  longTaskObserver.observe({ type: "longtask" });
}

setInterval(() => {
  if (timings.length > 0) {
    send({ type: "frames", frames: timings });
    timings = [];
  }
  if (longTasks.length > 0) {
    const now = performance.now();
    send({ type: "long-tasks", tasks: longTasks.map(({ ms, at }) => ({ ms, ago: now - at })) });
    longTasks = [];
  }
}, TIMINGS_EVERY_MS);

setInterval(() => {
  if (paintedAt.length === 0) return;
  // Each side has a clock of its own, so this says how long ago, and the editor counts back from when it heard.
  const now = performance.now();
  send({ type: "painted", ago: paintedAt.map((at) => now - at) });
  paintedAt = [];
}, PAINTED_EVERY_MS);

send({ type: "ready", clock: pageTime() }, [line.port2]);
