import { PEAKS_PER_SECOND } from "@animaquill/audio";
import { bezierProgress, type ClipState, mediaAt, seamsOf, stretchesOf } from "@animaquill/core";
import {
  parseTime,
  toSeconds,
  type Transition,
  type TransitionRef,
  type TransitionUse,
} from "@animaquill/schema";
import {
  EXPANDER_SIZE,
  MARKER_BAND,
  MARKER_HALF,
  MARKER_TOP,
  RULER_HEIGHT,
  TRANSITION_BAND,
  isJoinChoice,
  type TimelineEditor,
} from "./editor.ts";
import { MARKER_COLORS, markerColorOf, type MarkerBox } from "./markers.ts";
import {
  EDGES,
  ROW_INSET,
  edgeWorks,
  edgesOf,
  forEachBetween,
  signedFrames,
  type ClipBox,
  type Edge,
  type JoinBox,
  type Row,
  type TimelineModel,
  soundAreaOf,
} from "./model.ts";
import { effectBandOf } from "./effect-band.ts";
import { RULER_LABEL_Y, paintRuler, rulerLabels } from "./ruler.ts";
import type { BesideTrack, Preview, PreviewDelta } from "./gestures.ts";
import type { Side } from "./new-track.ts";
import { StagePainter, type Theme } from "./stage-painter.ts";
import type { ClipStrip } from "../media/clip-pictures.ts";
import { GLYPH_BOX, glyphOf } from "./clip-glyphs.ts";
import { clipKindOf } from "./clip-kinds.ts";
import { isFrozen, speedMark } from "./speed.ts";
import { formatOffset, formatTimecode } from "./frames.ts";
import type { AiMark } from "../workbench/ai-presence.ts";

const CLIP_RADIUS = 2;
const NAME_BAND_MIN_CLIP = 40;
/** How far above and below its middle the name of a clip can be clicked. */
const NAME_REACH = 9;
/** The corners of what is behind the pictures, which has the band with the name on top of it. */
const BED_CORNERS = [0, 0, CLIP_RADIUS, CLIP_RADIUS];
/** How close the places where a clip starts over can be and still show, and the notch of each. */
const SEAM_LEAST = 5;
const SEAM_NOTCH = 3;
const PICTURES_MIN_WIDTH = 16;
/** The small mark of what kind of clip it is, before its name. */
const GLYPH_MIN_WIDTH = 56;
const GLYPH_GAP = 4;
/** Half the size of the key on the button for the rows of keys. */
const EXPANDER_KEY = 4;
/** What is turned off, a clip or its whole track. */
const OFF_ALPHA = 0.45;
const OFF_LABEL_ALPHA = 0.85;
/** Narrower than this a clip only has the mark of its kind, and even narrower not that either. */
const LABEL_MIN_WIDTH = 28;
const MARK_MIN_WIDTH = 16;
/** The height of a clip that has room for two lines. */
const TWO_LINES_MIN = 24;
const LABEL_PADDING = 6;
/** What a name leaves free at the end of its clip. */
const LABEL_EDGE = 2;
const LABEL_PLATE_PADDING = 3;

/** Clips that touch differ by this much as floats, and that is not across a moment. */
const TOUCHING = 1e-9;
/** How wide the line is where time goes in while inserting. */
const INSERT_LINE = 2;
/** Room around the frames that a clip out of step with its partner says. */
const SYNC_PADDING = 3;
/** Between those and the name. */
const SYNC_GAP = 6;
/** What a drag says next to the pointer: room at its sides, between its parts, and to the pointer. */
const DELTA_PADDING = 8;
const DELTA_GAP = 10;
const DELTA_AWAY = 14;
const EDGE_HANDLE = 6;
const EDGE_ALPHA = 0.6;
/** The mark of a clip with effects. */
/** The band of effects along the bottom of a clip, and a thin one on a low track. */
const EFFECT_BAND_HEIGHT = 13;
const EFFECT_BAND_THIN = 4;
const EFFECT_BAND_MIN_CLIP = 34;
const EFFECT_BAND_LABEL_MIN = 20;
const TRANSITION_HANDLE = 8;
/** How tall a track that a drop would make shows, before it is there: as rows of its kind are. */
const NEW_TRACK_HEIGHT = { video: 52, audio: 48, caption: 32 } as const;
/**
 * How tall a new track next to a row shows while clips are dragged onto another clip: a slot over
 * the line between two rows, which stay where they are under the pointer. It is a slot to go in,
 * not a track that covers the rows, so it is low and what is under it shows through.
 */
const BESIDE_HEIGHT = 16;
/**
 * What goes on clips, whose colours are what they are in either theme, so these are too: words and
 * marks, and a transition that does not work, on the dark plate of its block.
 */
const ON_CLIP = "#ffffff";
const ON_CLIP_WARNING = "#cca700";
/** Over what fades, darker the less of the clip shows, as the line says. */
const FADE_SHADE = "#00000066";
const FADE_LINE = "#ffffffd9";
const BLOCK_FILL = "#000000a6";
const BLOCK_HOVERED = "#000000d0";
const BLOCK_LINE = "#ffffff59";
const BLOCK_LABEL_MIN_WIDTH = 24;
/** Stripes over where a frame stands still, as far apart as this. */
const STILL_STRIPES = 5;
const STILL_LINE = "#ffffffa6";
const CUT_LINE = "#ffffff80";
/** Points along a speed curve, enough for it to look smooth at the size of a clip. */
const CURVE_STEPS = 24;
const END_HANDLE = 6;
/** The band of what is marked along the bottom of the ruler, and the handles at its ends. */
const MARK_BAND = 9;
const MARK_BAR = 3;
const MARK_FOOT = 7;
/** How far the handles reach down past the ruler. */
const MARK_OVERHANG = 4;
/** Names of markers: how far from the flag, the least room they take, and where they sit. */
const MARKER_NAME_GAP = 3;
const MARKER_NAME_MIN = 18;
/** The line of a marker with a duration, along the bottom of the ruler. */
const MARKER_BAR = 2;
/** The handle at the end of a marker with a duration. */
const MARKER_END_BAR = 2;
/** Zoomed far out a pixel covers minutes. A few samples of them look the same and cost far less. */
const MAX_SLOTS_PER_BAR = 8;

/** How high the line is along the top of a clip that AI changed last. */
const AI_LINE = 3;
/** The tag on what AI changes: its height, the room beside its words, and the most of a name. */
const AI_TAG = 15;
const AI_TAG_PADDING = 5;
const AI_TAG_MOST = 132;

/**
 * Dark text on light colours, light text on dark ones, whichever stands out more, as WCAG measures
 * contrast: white on the green of sound reads at 3:1, black at 6:1. Words and waveforms of clips.
 */
export function readableOn(color: string): string {
  // The build writes `#ffffff` of the theme as `#fff`.
  const hex = color.length < 7 ? color.slice(1, 4).replaceAll(/./g, "$&$&") : color.slice(1, 7);
  const value = Number.parseInt(hex, 16);
  const linear = (channel: number) => {
    const part = channel / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * linear(value >> 16) +
    0.7152 * linear((value >> 8) & 255) +
    0.0722 * linear(value & 255);
  // Where black and white stand out as much: (1 + 0.05) / (L + 0.05) = (L + 0.05) / 0.05.
  return luminance > Math.sqrt(1.05 * 0.05) - 0.05 ? "#000000" : "#ffffff";
}

/** Text cut short with an ellipsis to fit a width, as the canvas measures it. */
function fitText(context: CanvasRenderingContext2D, text: string, width: number): string {
  if (context.measureText(text).width <= width) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (context.measureText(`${text.slice(0, middle)}…`).width <= width) low = middle;
    else high = middle - 1;
  }
  return low > 0 ? `${text.slice(0, low)}…` : "";
}

/** Letters that fit where a name is cut with an ellipsis: fewer have no room to spare for one. */
const ELLIPSIS_FROM = 4;
/** How much of a name has to fit to say anything. */
const LETTERS_MIN = 2;

/**
 * The name of a clip, as much of it as fits in whole letters: with an ellipsis where a few fit,
 * without where there is hardly room, and nothing where not even two do.
 */
export function fitName(
  measure: (text: string) => number,
  text: string,
  width: number,
): { readonly text: string; readonly width: number } {
  const whole = measure(text);
  if (whole <= width) return { text, width: whole };
  // Whole characters, also those of two units, such as emoji.
  const letters = [...text];
  const fits = (end: string) => {
    let low = 0;
    let high = letters.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (measure(letters.slice(0, middle).join("") + end) <= width) low = middle;
      else high = middle - 1;
    }
    return low;
  };
  const plain = fits("");
  if (plain < LETTERS_MIN) return { text: "", width: 0 };
  const cut =
    plain < ELLIPSIS_FROM
      ? letters.slice(0, plain).join("")
      : `${letters.slice(0, fits("…")).join("")}…`;
  return { text: cut, width: measure(cut) };
}

export type ClipLabel = (box: ClipBox) => string;

/** What people call a transition, where it is. */
export type TransitionLabel = (transition: TransitionRef, use: TransitionUse, row: Row) => string;

/** Draws over the lanes, in the area under the ruler. */
export type BelowPainter = (
  context: CanvasRenderingContext2D,
  theme: Theme,
  sharp: (value: number) => number,
) => void;

/** Where a new track next to a row shows, see `#paintBesides`, in pixels of the canvas. */
interface Band {
  readonly beside: BesideTrack;
  readonly row: Row;
  readonly top: number;
  readonly height: number;
}

/** Where a clip is on the canvas, in pixels. */
interface Area {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly height: number;
  readonly width: number;
}

/** What shows as pictures: frames of a video or a scene, or an image. */
const hasPictures = (kind: string) => kind === "video" || kind === "scene" || kind === "image";
const isSound = (kind: string) => kind === "audio" || kind === "sound";

/**
 * How high the band with the name of a clip is over its pictures or its waveform, as high as the blocks of its
 * transitions, in the colour of its kind. A low track has none: its pictures take all of it.
 */
const nameBand = (kind: string, height: number) =>
  hasPictures(kind)
    ? height >= NAME_BAND_MIN_CLIP
      ? TRANSITION_BAND
      : 0
    : isSound(kind)
      ? height - soundAreaOf({ top: 0, height }).height
      : 0;

interface ClipLook {
  readonly row: Row;
  readonly start: number;
  readonly end: number;
  readonly selected: boolean;
  readonly edge?: "start" | "end" | undefined;
  /** The pointer is over the clip, which shows the handles of its transitions. */
  readonly hovered?: boolean;
  /** The handle of a transition under the pointer. */
  readonly handle?: Edge | undefined;
  /** The block of a transition under the pointer. */
  readonly transition?: Edge | undefined;
}

/**
 * Draws the timeline. Nothing here decides anything: it shows what the editor says, once per frame
 * at most, and only what is on screen.
 */
/** How high the line is under what could not be made. */
const FAILED_BAR = 3;

/** A clip that AI is at now, or just wrote, where it shows. */
interface AiClip {
  readonly mark: AiMark | undefined;
  readonly lit: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** What the painter shows that the timeline itself does not know, and the words it writes. */
export interface PainterSources {
  readonly labelOf: ClipLabel;
  /** What a caption says in its second language, on one line. */
  readonly secondOf: (box: ClipBox) => string | undefined;
  readonly peaksOf: (clip: ClipState) => Uint8Array | undefined;
  /** Pictures of what a clip shows: frames of a video or a scene, or its image. */
  readonly stripOf: (clip: ClipState) => ClipStrip | undefined;
  readonly hasFailed: (clip: ClipState) => boolean;
  readonly transitionLabelOf: TransitionLabel;
  /** What people call effects of these types, together, as the band of a clip says it. */
  readonly effectNamesOf: (types: readonly string[]) => string;
  /** What a track that a drop would make is called, as a new track of its kind. */
  readonly newTrackName: (kind: "video" | "audio", number: number) => string;
  /** What a new track next to a row is called, as "「视频 1」上面的新轨道". */
  readonly besideName: (row: Row, side: Side) => string;
  /** What a drag makes, in words, around a timecode, as "时长 0:02/10". */
  readonly deltaText: (of: PreviewDelta["of"], time: string) => string;
  /** Draws what is under the clips of a track, over the rest. */
  readonly below?: BelowPainter;
}

export class TimelinePainter extends StagePainter {
  readonly #editor: TimelineEditor;
  readonly #sources: PainterSources;
  /** The clips `#paintAi` goes over, as they were painted. */
  readonly #aiClips: AiClip[] = [];

  constructor(canvas: HTMLCanvasElement, editor: TimelineEditor, sources: PainterSources) {
    super(canvas);
    this.#editor = editor;
    this.#sources = sources;
  }

  /** Where the names of clips are now, by clip: from left to right, and their middle. */
  readonly #names = new Map<
    string,
    { readonly from: number; readonly to: number; readonly y: number }
  >();

  /** The clip whose name is at a place, the words themselves and not the rest of the clip. */
  nameAt({ x, y }: { readonly x: number; readonly y: number }): string | undefined {
    for (const [id, name] of this.#names) {
      if (x >= name.from && x <= name.to && Math.abs(y - name.y) <= NAME_REACH) return id;
    }
    return undefined;
  }

  protected paint(): void {
    const { shownModel: model, width, height, pixelsPerSecond } = this.#editor;
    // Behind another tab there is nothing to paint on, and no scale to work out positions with.
    if (width === 0 || height === 0 || pixelsPerSecond === 0 || !this.canvas.isConnected) return;
    const { context, ratio } = this;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = this.theme.background;
    context.fillRect(0, 0, width, height);
    this.#names.clear();
    if (!model) return;
    context.font = `${12 * this.theme.fontScale}px ${this.theme.font}`;
    context.textBaseline = "middle";

    context.save();
    context.beginPath();
    context.rect(0, RULER_HEIGHT, width, height - RULER_HEIGHT);
    context.clip();
    this.#paintLanes(model);
    this.#paintGap(model);
    this.#aiClips.length = 0;
    this.#paintClips(model);
    this.#paintJoins(model);
    this.#paintAi();
    this.#paintMarkedLanes();
    // What a drag puts past the end is not outside where the end moves along to it.
    const follows = this.#editor.followsContent;
    if (!follows) this.#paintPreview();
    this.#sources.below?.(context, this.theme, (value) => this.sharp(value));
    this.#paintOutside();
    if (follows) this.#paintPreview();
    this.#paintMarquee();
    context.restore();

    this.#paintRuler(model);
    this.#paintLines();
    // Over the line of what it snapped to, which is often the same moment.
    context.save();
    context.beginPath();
    context.rect(0, RULER_HEIGHT, width, height - RULER_HEIGHT);
    context.clip();
    this.#paintInsertLine(model);
    context.restore();
  }

  #rowTop(row: Row): number {
    return RULER_HEIGHT - this.#editor.scrollY + row.top;
  }

  /** The selected empty time between two clips: a light block where clips would be. */
  #paintGap(model: TimelineModel): void {
    const editor = this.#editor;
    const gap = editor.selectedGap;
    const row = gap && model.rows.find(({ id, gone }) => id === gap.track && !gone);
    if (!gap || !row) return;
    const left = editor.xAt(toSeconds(parseTime(gap.from)));
    const right = editor.xAt(toSeconds(parseTime(gap.to)));
    if (right < 0 || left > editor.width) return;
    const top = this.#rowTop(row) + ROW_INSET;
    const height = row.height - ROW_INSET * 2 - 1;
    const { context } = this;
    context.save();
    context.fillStyle = this.theme.selected;
    context.globalAlpha = 0.22;
    context.beginPath();
    context.roundRect(left, top, right - left, height, CLIP_RADIUS);
    context.fill();
    context.globalAlpha = 0.9;
    context.strokeStyle = this.theme.selected;
    context.lineWidth = 1;
    context.beginPath();
    context.roundRect(left + 0.5, top + 0.5, right - left - 1, height - 1, CLIP_RADIUS);
    context.stroke();
    context.restore();
  }

  #paintLanes(model: TimelineModel): void {
    const { width, height } = this.#editor;
    const { context } = this;
    for (const row of model.rows) {
      const top = this.#rowTop(row);
      if (top + row.height < RULER_HEIGHT || top > height) continue;
      context.fillStyle = row.track.locked ? this.theme.laneLocked : this.theme.lane;
      context.fillRect(0, top, width, row.height);
      context.fillStyle = this.theme.line;
      context.fillRect(0, this.sharp(top + row.height) - 1, width, 1);
    }
  }

  #paintClips(model: TimelineModel): void {
    const editor = this.#editor;
    const { selection } = editor.getSnapshot();
    const moved = editor.preview?.copying ? undefined : editor.preview?.clips;
    const { cut } = editor.getSnapshot();
    const from = editor.timeAt(0);
    const to = editor.timeAt(editor.width);
    const { hovered } = editor;
    for (const row of model.rows) {
      const top = this.#rowTop(row);
      if (top + row.height < RULER_HEIGHT || top > editor.height) continue;
      // What moves on or back with an insert or a ripple trim shows where it would be.
      const span = this.#shiftedSpan();
      forEachBetween(row, Math.min(from, from - span), Math.max(to, to + span), (box) => {
        const isMoved = moved?.has(box.id) === true;
        const over = hovered.kind === "clip" && hovered.box === box ? hovered : undefined;
        this.context.globalAlpha = isMoved || cut.has(box.id) ? 0.35 : 1;
        for (const part of (!isMoved && this.#shiftedParts(box, row)) || [box]) {
          this.#paintClip(box, {
            row,
            start: part.start,
            end: part.end,
            selected: !isMoved && selection.has(box.id),
            edge: over?.edge,
            hovered: over !== undefined && !isMoved,
            handle: over?.handle,
            transition: over?.transition,
          });
        }
        this.context.globalAlpha = 1;
      });
    }
  }

  /** How far what follows moves while it is dragged, in seconds either way. */
  #shiftedSpan(): number {
    return Math.abs(this.#editor.preview?.shift?.by ?? 0);
  }

  /**
   * Where a clip would be while an insert or a ripple trim is dragged: later or earlier from the
   * moment on, in two parts when time goes in across it, or as a caption goes, which can be
   * nowhere. Undefined when it stays.
   */
  #shiftedParts(
    box: ClipBox,
    row: Row,
  ): readonly { readonly start: number; readonly end: number }[] | undefined {
    const shift = this.#editor.preview?.shift;
    if (!shift || !shift.rows.has(row.id) || shift.aside.has(box.id)) return undefined;
    const { at, by, captions } = shift;
    if (captions.has(box.id)) {
      const caption = captions.get(box.id);
      return caption ? [caption] : [];
    }
    if (box.start >= at - TOUCHING) return [{ start: box.start + by, end: box.end + by }];
    if (by > 0 && box.end > at + TOUCHING) {
      return [
        { start: box.start, end: at },
        { start: at + by, end: box.end + by },
      ];
    }
    return undefined;
  }

  /**
   * Where time goes in: a line in the accent of the theme across the rows that make room, over the
   * clips and their outlines, and inside the view also at its very start.
   */
  #paintInsertLine(model: TimelineModel): void {
    const editor = this.#editor;
    const shift = editor.preview?.shift;
    if (!shift || shift.by <= 0) return;
    const at = this.sharp(editor.xAt(shift.at));
    if (at < -2 || at > editor.width + 2) return;
    const x = Math.min(Math.max(at - 1, 0), editor.width - INSERT_LINE);
    this.context.fillStyle = this.theme.insert;
    for (const row of model.rows) {
      if (!shift.rows.has(row.id)) continue;
      this.context.fillRect(x, this.#rowTop(row), INSERT_LINE, row.height);
    }
  }

  #paintPreview(): void {
    const editor = this.#editor;
    const { model, preview } = editor;
    if (!model || !preview) return;
    const { context } = this;
    const first = editor.timeAt(0);
    const last = editor.timeAt(editor.width);
    const bands = this.#paintBesides(model, preview.besides);
    for (const [id, { row, start, end, beside }] of preview.clips ?? []) {
      const box = model.boxes.get(id);
      if (!box || end <= first || start >= last) continue;
      const band = beside === undefined ? undefined : bands.get(beside);
      if (band) {
        const name = this.#sources.besideName(band.row, band.beside.side);
        const label = [name, this.#sources.labelOf(box)].filter((part) => part !== "").join(" · ");
        this.#paintGhost(start, end, band.top, band.height, band.beside.kind, label, true);
      } else {
        this.#paintClip(box, { row, start, end, selected: true });
      }
    }
    // Over the clip that moves, which is exactly where it would overwrite something.
    context.fillStyle = this.theme.covered;
    context.globalAlpha = 0.7;
    for (const { row, from, to } of preview.covered ?? []) {
      if (to <= first || from >= last) continue;
      const top = this.#rowTop(row) + ROW_INSET;
      const left = editor.xAt(from);
      context.fillRect(left, top, editor.xAt(to) - left, row.height - ROW_INSET * 2 - 1);
    }
    context.globalAlpha = 1;
    this.#paintAdding(model, preview.adding, bands);
    this.#paintTransitionDrop(model, preview.transitionDrop);
    this.#paintDelta(model, preview.delta);
  }

  /**
   * How far a drag went and what that makes, next to the pointer, as Premiere has it: above and to
   * the right, out of the way of what it is over, and inside the view near its edges.
   */
  #paintDelta(model: TimelineModel, delta: Preview["delta"]): void {
    if (!delta) return;
    const editor = this.#editor;
    const { context } = this;
    const offset = formatOffset(delta.frames, model.rate);
    const now = this.#sources.deltaText(delta.of, formatTimecode(delta.now, model.rate));
    const scale = this.theme.fontScale;
    context.save();
    context.font = `600 ${12 * scale}px ${this.theme.font}`;
    const first = context.measureText(offset).width;
    context.font = `${12 * scale}px ${this.theme.font}`;
    const width = first + DELTA_GAP + context.measureText(now).width + DELTA_PADDING * 2;
    const height = Math.round(22 * scale);
    const fits = delta.x + DELTA_AWAY + width <= editor.width - 2;
    const left = Math.max(fits ? delta.x + DELTA_AWAY : delta.x - DELTA_AWAY - width, 2);
    const above = delta.y - DELTA_AWAY - height;
    const top = above >= RULER_HEIGHT + 2 ? above : delta.y + DELTA_AWAY * 2;
    context.shadowColor = "#00000059";
    context.shadowBlur = 6;
    context.shadowOffsetY = 1;
    context.fillStyle = this.theme.tip;
    context.beginPath();
    context.roundRect(left, top, width, height, 4);
    context.fill();
    context.shadowColor = "transparent";
    context.strokeStyle = this.theme.tipLine;
    context.lineWidth = 1;
    context.stroke();
    const middle = top + height / 2 + 0.5;
    context.fillStyle = this.theme.tipText;
    context.font = `600 ${12 * scale}px ${this.theme.font}`;
    context.fillText(offset, left + DELTA_PADDING, middle);
    context.font = `${12 * scale}px ${this.theme.font}`;
    context.fillStyle = this.theme.tipMuted;
    context.fillText(now, left + DELTA_PADDING + first + DELTA_GAP, middle);
    context.restore();
  }

  /**
   * New tracks next to rows, as a band over the line between two rows with a line along it, where
   * what lands on them shows. By their keys, with where they are.
   */
  #paintBesides(
    model: TimelineModel,
    besides: readonly BesideTrack[] | undefined,
  ): ReadonlyMap<string, Band> {
    const bands = new Map<string, Band>();
    if (!besides) return bands;
    const editor = this.#editor;
    const { context } = this;
    for (const beside of besides) {
      const row = model.rows.find(({ id }) => id === beside.row);
      if (!row) continue;
      const boundary = beside.side === "above" ? row.top : row.top + row.height + row.below;
      const line = this.sharp(RULER_HEIGHT - editor.scrollY + boundary);
      const full = Math.round(BESIDE_HEIGHT * this.theme.fontScale);
      // Over the line; on top of the first row it starts right under the ruler instead, so that
      // nothing of it is hidden, and half as high, above the names of the clips of that row.
      const centered = Math.round(line - full / 2);
      const first = centered < RULER_HEIGHT;
      const top = first ? Math.max(line, RULER_HEIGHT) : centered;
      const height = first ? Math.round(full / 2) : full;
      bands.set(beside.key, { beside, row, top, height });
      context.save();
      // Faint, with a dashed edge: the clips of the rows show through, as they are.
      context.globalAlpha = 0.1;
      context.fillStyle = this.theme.selected;
      context.fillRect(0, top, editor.width, height);
      context.globalAlpha = 0.7;
      context.strokeStyle = this.theme.selected;
      context.lineWidth = 1;
      context.setLineDash([4, 3]);
      context.strokeRect(0.5, top + 0.5, editor.width - 1, height - 1);
      context.setLineDash([]);
      context.globalAlpha = 1;
      context.fillStyle = this.theme.selected;
      context.fillRect(0, line - 1, editor.width, 2);
      context.restore();
    }
    return bands;
  }

  /** A clip that is not there yet: in the colour of its kind, see through, with a dashed outline. */
  #paintGhost(
    start: number,
    end: number,
    top: number,
    height: number,
    kind: "video" | "audio" | "caption",
    label: string,
    /** In the slot of a new track over other rows: lighter, so that it reads as not there yet. */
    faint = false,
  ): void {
    const editor = this.#editor;
    const { context } = this;
    const left = this.sharp(editor.xAt(start));
    const width = Math.max(this.sharp(editor.xAt(end)) - left, 2);
    context.save();
    context.globalAlpha = faint ? 0.35 : 0.55;
    const fill =
      kind === "audio"
        ? this.theme.clips.music.fill
        : kind === "caption"
          ? this.theme.clips.text.fill
          : this.theme.clips.video.fill;
    context.fillStyle = fill;
    context.beginPath();
    context.roundRect(left, top, width, height, CLIP_RADIUS);
    context.fill();
    context.globalAlpha = 1;
    context.strokeStyle = this.theme.selected;
    context.lineWidth = 2;
    context.setLineDash([5, 3]);
    context.beginPath();
    context.roundRect(left + 1, top + 1, width - 2, height - 2, CLIP_RADIUS);
    context.stroke();
    context.setLineDash([]);
    // In a slot over other rows the words would run into those of the clips there: the header of
    // the slot and the status say where it goes.
    if (width >= LABEL_MIN_WIDTH && label && !faint) {
      context.beginPath();
      context.rect(left, top, width, height);
      context.clip();
      context.fillStyle = readableOn(fill);
      context.fillText(label, left + LABEL_PADDING, top + Math.min(height / 2, 12));
    }
    context.restore();
  }

  /**
   * Where what is dragged here from elsewhere would land: each clip it makes, as long as it is, on
   * its track, outlined. On a new track it shows where that track would come in, with its name.
   */
  #paintAdding(
    model: TimelineModel,
    adding: Preview["adding"],
    bands: ReadonlyMap<string, Band>,
  ): void {
    if (!adding) return;
    const editor = this.#editor;
    const { context } = this;
    for (const part of adding) {
      const row = part.row === undefined ? undefined : model.rows.find(({ id }) => id === part.row);
      const band = part.beside === undefined ? undefined : bands.get(part.beside);
      let top: number;
      let height: number;
      let label = part.label;
      if (band) {
        ({ top, height } = band);
        const name = this.#sources.besideName(band.row, band.beside.side);
        label = label ? `${name} · ${label}` : name;
      } else if (row) {
        top = this.#rowTop(row) + ROW_INSET;
        height = row.height - ROW_INSET * 2 - 1;
      } else {
        // A new track of pictures comes in on top of the others, one of sound under all.
        const first = model.rows.find(({ track }) => track.kind === part.kind);
        const lane = part.kind === "video" && first ? first.top : model.height;
        const line = this.sharp(RULER_HEIGHT - editor.scrollY + lane);
        height = Math.round(NEW_TRACK_HEIGHT[part.kind] * model.rowScale);
        top = part.kind === "video" && first ? line - height : line;
        context.fillStyle = this.theme.selected;
        context.fillRect(0, line - 1, editor.width, 2);
        const number = model.rows.filter(({ track, gone }) => track.kind === part.kind && !gone);
        const name = this.#sources.newTrackName(part.kind, number.length + 1);
        label = label ? `${name} · ${label}` : name;
      }
      this.#paintGhost(part.start, part.end, top, height, part.kind, label, band !== undefined);
    }
  }

  /** Where a transition dragged from its tab would go: what of the clips it would take, lit up. */
  #paintTransitionDrop(model: TimelineModel, drop: Preview["transitionDrop"]): void {
    const row = drop && model.rows.find(({ id }) => id === drop.row);
    if (!drop || !row) return;
    const editor = this.#editor;
    const { context } = this;
    const top = this.#rowTop(row) + ROW_INSET;
    const height = row.height - ROW_INSET * 2 - 1;
    const left = this.sharp(editor.xAt(drop.start));
    const width = Math.max(this.sharp(editor.xAt(drop.end)) - left, TRANSITION_HANDLE);
    context.globalAlpha = 0.35;
    context.fillStyle = this.theme.selected;
    context.fillRect(left, top, width, height);
    context.globalAlpha = 1;
    context.strokeStyle = this.theme.selected;
    context.lineWidth = 2;
    context.strokeRect(left + 1, top + 1, width - 2, height - 2);
  }

  #paintClip(box: ClipBox, look: ClipLook): void {
    const editor = this.#editor;
    const { context } = this;
    const { row } = look;
    const top = this.#rowTop(row) + ROW_INSET;
    const height = row.height - ROW_INSET * 2 - 1;
    const left = this.sharp(editor.xAt(look.start));
    const right = this.sharp(editor.xAt(look.end));
    const width = Math.max(right - left, 1 / this.ratio);
    const fill = this.#fillOf(box, row.track);
    const { track } = row;
    const hidden = track.kind === "audio" ? track.muted === true : track.hidden === true;
    const disabled = box.clip.hidden === true;
    const alpha = context.globalAlpha;
    if (hidden || disabled) context.globalAlpha = alpha * OFF_ALPHA;

    context.fillStyle = fill;
    if (width < CLIP_RADIUS * 3) {
      context.fillRect(left, top, width, height);
    } else {
      context.beginPath();
      context.roundRect(left, top, width, height, CLIP_RADIUS);
      context.fill();
    }

    this.#paintContent(box, look, { left, right, top, height, width });
    const expander = editor.showsExpander(box) ? editor.expanderAt(left, width) : undefined;
    const edges = this.#edgesOf(box);
    if (width >= MARK_MIN_WIDTH) {
      // The name of the clip starts after what comes in, which has a name of its own, and so does
      // a join at its start, where the clip has not moved.
      const join =
        look.start === box.start ? row.joins.find(({ to }) => to.id === box.id) : undefined;
      const intoClip = Math.max(edges.enter, join ? join.end - box.start : 0);
      const entering = intoClip > 0 ? editor.xAt(look.start + intoClip) - left : 0;
      // On a caption there is no room under the words for it: they begin after it.
      const beside =
        expander !== undefined && row.track.kind === "caption"
          ? expander + EXPANDER_SIZE - Math.max(left, 0)
          : 0;
      const room = Math.max(entering, beside);
      this.#paintLabel(box, left, top, width, height, fill, room, row.track.kind);
    }
    this.#paintTransitions(box, look, edges, { left, right, top, height, width });
    if (isSound(box.clip.source.kind)) {
      const on = readableOn(this.theme.clips[clipKindOf(box.clip, row.track)].bed);
      const wave = soundAreaOf({ left, top, height, width });
      editor.onClips?.paint(context, box, look, wave, on, this.theme);
    }
    this.#paintEffectsBand(box, look, { left, right, top, height, width }, expander);
    if (expander !== undefined) this.#paintExpander(box, expander, top + height, fill);
    this.#paintFlash(box, { left, top, height, width });
    // Too narrow for words it should still show, and on any clip it stays out of the way.
    if (this.#sources.hasFailed(box.clip)) {
      context.fillStyle = this.theme.failed;
      context.fillRect(left, top + height - FAILED_BAR, width, FAILED_BAR);
    }

    // What AI changed last: a line along its top, on a clip of any width, over whatever it shows.
    const ai = editor.ai.get(box.id);
    if (ai?.changed) {
      context.fillStyle = this.theme.ai;
      context.beginPath();
      // Inside of the outline of a clip that is selected.
      const y = look.selected ? top + 1.5 : top;
      if (width < CLIP_RADIUS * 3) context.rect(left, y, width, AI_LINE);
      else context.roundRect(left, y, width, AI_LINE, [CLIP_RADIUS, CLIP_RADIUS, 0, 0]);
      context.fill();
    }
    const lit = editor.aiFlashOf(box.id);
    if (ai?.doing || lit > 0) this.#aiClips.push({ mark: ai, lit, left, top, width, height });

    if (look.edge) {
      // In the hand of the person, over a clip of any colour.
      const before = context.globalAlpha;
      context.globalAlpha = before * EDGE_ALPHA;
      context.fillStyle = this.theme.selected;
      const x = look.edge === "start" ? left : right - EDGE_HANDLE;
      context.fillRect(x, top, EDGE_HANDLE, height);
      context.globalAlpha = before;
    }
    const choice = editor.getSnapshot().transition;
    const chosen = choice !== undefined && !isJoinChoice(choice) && choice.clip === box.id;
    if (look.selected || look.hovered || chosen) {
      this.#paintTransitionHandles(box, look, edges, { left, right, top });
    }
    if (look.selected) {
      if (disabled) context.globalAlpha = alpha;
      context.strokeStyle = this.theme.selected;
      context.lineWidth = 2;
      context.beginPath();
      context.roundRect(left + 1, top + 1, width - 2, height - 2, CLIP_RADIUS - 1);
      context.stroke();
    }
    context.globalAlpha = alpha;
  }

  /**
   * Where AI is now, over all clips, as its outline goes around the clip and not on it: what it
   * looks at has thin dashes around it, what it changes a bright line and its name, and what it
   * just wrote lights up once. One name for each on a track is enough, however many clips it
   * changes there.
   */
  #paintAi(): void {
    if (this.#aiClips.length === 0) return;
    const { context } = this;
    const { width: end } = this.#editor;
    const tags = new Map<string, { readonly clip: AiClip; readonly label: string }>();
    context.save();
    context.strokeStyle = this.theme.ai;
    for (const clip of this.#aiClips) {
      const { mark, lit, top, height } = clip;
      // Far past the edges there is nothing to see, and dashes along hours of a clip take time.
      const left = Math.max(clip.left, -CLIP_RADIUS * 2);
      const width = Math.min(clip.left + clip.width, end + CLIP_RADIUS * 2) - left;
      if (width <= 0) continue;
      const radius = width < CLIP_RADIUS * 3 ? 0 : CLIP_RADIUS;
      if (lit > 0) {
        context.globalAlpha = lit * 0.55;
        context.fillStyle = this.theme.aiFill;
        context.beginPath();
        context.roundRect(left, top, width, height, radius);
        context.fill();
        context.globalAlpha = 1;
      }
      if (!mark?.doing) continue;
      context.beginPath();
      if (mark.doing === "looking") {
        context.lineWidth = 1;
        context.setLineDash([3, 3]);
        context.roundRect(left + 1.5, top + 1.5, Math.max(width - 3, 0.5), height - 3, radius);
        context.stroke();
        context.setLineDash([]);
        continue;
      }
      context.lineWidth = 2;
      context.roundRect(left, top, width, height, radius);
      context.stroke();
      const key = `${mark.worker}\n${top}`;
      if (!tags.has(key)) tags.set(key, { clip, label: mark.label });
    }
    for (const { clip, label } of tags.values()) this.#paintAiTag(clip, label);
    context.restore();
  }

  /** Who changes a clip, on a tag that sits on its top edge; in its corner under the ruler. */
  #paintAiTag({ left, top, height }: AiClip, label: string): void {
    const { context } = this;
    const scale = this.theme.fontScale;
    const tall = Math.round(AI_TAG * scale);
    context.font = `600 ${10 * scale}px ${this.theme.font}`;
    const text = fitText(context, label, AI_TAG_MOST * scale);
    const width = Math.ceil(context.measureText(text).width) + AI_TAG_PADDING * 2;
    const x = Math.min(Math.max(left - 1, 0), Math.max(this.#editor.width - width, 0));
    const above = top - tall + 1 >= RULER_HEIGHT;
    const y = above ? top - tall + 1 : top + height - tall;
    context.fillStyle = this.theme.aiFill;
    context.beginPath();
    context.roundRect(x, y, width, tall, above ? [3, 3, 3, 0] : [0, 3, 0, CLIP_RADIUS]);
    context.fill();
    // In the light theme its fill alone is too faint next to the colours of clips.
    context.strokeStyle = this.theme.aiEdge;
    context.lineWidth = 1;
    context.stroke();
    context.fillStyle = this.theme.onAi;
    context.fillText(text, x + AI_TAG_PADDING, y + tall / 2 + 0.5);
  }

  /** How long the transitions at the edges of a clip are, while a handle is dragged as well. */
  #edgesOf(box: ClipBox): Readonly<Record<Edge, number>> {
    const dragged = this.#editor.preview?.transition;
    const edges = edgesOf(box.clip);
    return dragged?.clip === box.id ? { ...edges, [dragged.edge]: dragged.seconds } : edges;
  }

  /**
   * The transitions at the edges of a clip: a block at the top with its name, as long as it is.
   * Under it, its speed curve: how far it has got over its time, as the fades of most video editors
   * look, and what does not show yet is shaded. Every transition draws it, whatever it does with
   * its progress. One that does not do what it says is drawn as a warning.
   */
  #paintTransitions(
    box: ClipBox,
    look: ClipLook,
    edges: Readonly<Record<Edge, number>>,
    area: {
      readonly left: number;
      readonly right: number;
      readonly top: number;
      readonly height: number;
      readonly width: number;
    },
  ): void {
    if (edges.enter <= 0 && edges.exit <= 0) return;
    const editor = this.#editor;
    const { context } = this;
    const { left, right, top, height, width } = area;
    const { shownModel: model } = editor;
    const chosen = editor.getSnapshot().transition;
    context.save();
    context.beginPath();
    context.roundRect(left, top, width, height, CLIP_RADIUS);
    context.clip();
    for (const edge of EDGES) {
      const seconds = edges[edge];
      if (seconds <= 0) continue;
      const transition = box.clip[edge] ?? { type: "fade", duration: String(seconds) };
      const [from, to] =
        edge === "enter"
          ? [left, Math.min(editor.xAt(look.start + seconds), right)]
          : [Math.max(editor.xAt(look.end - seconds), left), right];
      this.#paintCurve(edge, transition, { from, to, top, bottom: top + height });
      const works = !box.clip[edge] || (model !== undefined && edgeWorks(model, box, edge));
      const isChosen =
        chosen !== undefined &&
        !isJoinChoice(chosen) &&
        chosen.clip === box.id &&
        chosen.edge === edge;
      this.#paintBlock({
        from,
        to,
        top,
        label: this.#sources.transitionLabelOf(transition, edge, look.row),
        hovered: look.transition === edge,
        chosen: isChosen,
        works,
      });
      const lit = editor.flashOf("edges", `${box.id}:${edge}`);
      if (lit > 0) this.#paintLit(lit, from, top, Math.max(to - from, 4), TRANSITION_BAND);
    }
    context.restore();
  }

  /**
   * The joins of each row, as blocks across their cuts with their names, over the clips on both
   * sides. Where a side stands still on a frame, stripes say so. One that does not do what it says
   * is drawn as a warning. While its clips are dragged somewhere else, it waits for where they land.
   */
  #paintJoins(model: TimelineModel): void {
    const editor = this.#editor;
    const { context } = this;
    const moved = editor.preview?.clips;
    const dragged = editor.preview?.join;
    const choice = editor.getSnapshot().transition;
    const { hovered } = editor;
    const first = editor.timeAt(0);
    const last = editor.timeAt(editor.width);
    for (const row of model.rows) {
      const top = this.#rowTop(row) + ROW_INSET;
      if (top + row.height < RULER_HEIGHT || top > editor.height || row.joins.length === 0)
        continue;
      for (const join of row.joins) {
        if (moved?.has(join.from.id) || moved?.has(join.to.id)) continue;
        // A join whose clips move on or back while a drag goes on shows again where they land.
        if (this.#shiftedParts(join.from, row) || this.#shiftedParts(join.to, row)) continue;
        const span = dragged?.id === join.id ? dragged : join;
        if (span.end < first || span.start > last) continue;
        const left = editor.xAt(span.start);
        const right = Math.max(editor.xAt(span.end), left + 1);
        const isChosen = isJoinChoice(choice) && choice.join === join.id;
        const isHovered = hovered.kind === "join" && hovered.join.id === join.id;
        const bottom = top + row.height - ROW_INSET * 2 - 1;
        this.#paintCurve("join", join.join.transition, { from: left, to: right, top, bottom });
        this.#paintBlock({
          from: left,
          to: right,
          top,
          label: this.#sources.transitionLabelOf(join.join.transition, "join", row),
          hovered: isHovered,
          chosen: isChosen,
          works: join.trouble === undefined,
          under: () => {
            this.#paintStill(join, span, top);
            context.fillStyle = CUT_LINE;
            context.fillRect(this.sharp(editor.xAt(join.at)), top, 1, TRANSITION_BAND);
          },
        });
        if (isChosen && !row.track.locked) this.#paintJoinHandles(join, left, right, top);
        const lit = editor.flashOf("joins", join.id);
        if (lit > 0) this.#paintLit(lit, left, top, Math.max(right - left, 4), TRANSITION_BAND);
      }
    }
  }

  /** Stripes where a side of a join shows a frame that stands still. */
  #paintStill(join: JoinBox, span: { start: number; end: number }, top: number): void {
    const editor = this.#editor;
    const { context } = this;
    for (const still of join.still) {
      const from = editor.xAt(Math.max(still.from, span.start));
      const to = editor.xAt(Math.min(still.to, span.end));
      if (to <= from) continue;
      context.save();
      context.beginPath();
      context.rect(from, top, to - from, TRANSITION_BAND);
      context.clip();
      context.strokeStyle = STILL_LINE;
      context.lineWidth = 1;
      context.beginPath();
      for (let x = from - TRANSITION_BAND; x < to; x += STILL_STRIPES) {
        context.moveTo(x, top + TRANSITION_BAND);
        context.lineTo(x + TRANSITION_BAND, top);
      }
      context.stroke();
      context.restore();
    }
  }

  /** The edges of a selected join that change how long it is. */
  #paintJoinHandles(join: JoinBox, left: number, right: number, top: number): void {
    const { context } = this;
    const align = join.join.transition.align ?? "center";
    const at = [...(align === "after" ? [] : [left]), ...(align === "before" ? [] : [right])];
    for (const middle of at) {
      const x = this.sharp(middle - TRANSITION_HANDLE / 4);
      context.fillStyle = this.theme.selected;
      context.fillRect(x, top, TRANSITION_HANDLE / 2, TRANSITION_BAND);
    }
  }

  /**
   * The speed curve of a transition: its progress over its time, from nothing at the edge of the
   * clip to all of it, with what does not show yet shaded. A join goes the way the clip it brings
   * in does.
   */
  #paintCurve(
    edge: Edge | "join",
    transition: Transition,
    { from, to, top, bottom }: { from: number; to: number; top: number; bottom: number },
  ): void {
    const { context } = this;
    const curve = transition.curve;
    const points: [number, number][] = [];
    for (let step = 0; step <= CURVE_STEPS; step++) {
      const share = step / CURVE_STEPS;
      const progress = curve ? Math.min(Math.max(bezierProgress(...curve, share), 0), 1) : share;
      const shown = edge === "exit" ? 1 - progress : progress;
      points.push([from + (to - from) * share, bottom - (bottom - top) * shown]);
    }
    context.fillStyle = FADE_SHADE;
    context.beginPath();
    context.moveTo(from, top);
    for (const [x, y] of points) context.lineTo(x, y);
    context.lineTo(to, top);
    context.closePath();
    context.fill();
    context.strokeStyle = FADE_LINE;
    context.lineWidth = 1;
    context.beginPath();
    points.forEach(([x, y], index) => (index === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
    context.stroke();
  }

  /**
   * The block of a transition at the top of its clip, with its name where that fits. What else is
   * on it goes in between: over its background, under its outline and its name.
   */
  #paintBlock(block: {
    readonly from: number;
    readonly to: number;
    readonly top: number;
    readonly label: string;
    readonly hovered: boolean;
    readonly chosen: boolean;
    readonly works: boolean;
    readonly under?: () => void;
  }): void {
    const { context } = this;
    const { from, to, top, label, hovered, chosen, works, under } = block;
    const width = Math.max(to - from, 1);
    context.fillStyle = hovered ? BLOCK_HOVERED : BLOCK_FILL;
    context.fillRect(from, top, width, TRANSITION_BAND);
    if (under) {
      context.save();
      context.beginPath();
      context.rect(from, top, width, TRANSITION_BAND);
      context.clip();
      under();
      context.restore();
    }
    context.lineWidth = chosen ? 1.5 : 1;
    context.strokeStyle = chosen ? this.theme.selected : works ? BLOCK_LINE : this.theme.warning;
    context.setLineDash(works || chosen ? [] : [3, 2]);
    context.strokeRect(from + 0.5, top + 0.5, width - 1, TRANSITION_BAND - 1);
    context.setLineDash([]);
    if (width < BLOCK_LABEL_MIN_WIDTH) return;
    context.save();
    context.beginPath();
    context.rect(from, top, width, TRANSITION_BAND);
    context.clip();
    context.fillStyle = works ? ON_CLIP : ON_CLIP_WARNING;
    context.fillText(label, from + LABEL_PLATE_PADDING + 2, top + TRANSITION_BAND / 2);
    context.restore();
  }

  /** The handles at the top corners, where each transition ends. They stay inside the clip. */
  #paintTransitionHandles(
    box: ClipBox,
    look: ClipLook,
    edges: Readonly<Record<Edge, number>>,
    { left, right, top }: { readonly left: number; readonly right: number; readonly top: number },
  ): void {
    const editor = this.#editor;
    if (!editor.showsTransitionHandles(look.row) || right - left < TRANSITION_HANDLE * 2) return;
    const { context } = this;
    const at = { enter: look.start + edges.enter, exit: look.end - edges.exit };
    const joined = editor.shownModel?.joined;
    for (const edge of EDGES) {
      // Only an edge with a transition has a handle, and where a join is, it has its own.
      if (edges[edge] <= 0 || joined?.has(`${box.id} ${edge}`) === true) continue;
      const middle = editor.xAt(at[edge]);
      const x = Math.min(Math.max(middle - TRANSITION_HANDLE / 2, left), right - TRANSITION_HANDLE);
      context.fillStyle = look.handle === edge ? this.theme.selected : "#ffffff";
      context.strokeStyle = "#000000b3";
      context.lineWidth = 1;
      context.fillRect(this.sharp(x), top + 1, TRANSITION_HANDLE, TRANSITION_HANDLE);
      context.strokeRect(
        this.sharp(x) + 0.5,
        top + 1.5,
        TRANSITION_HANDLE - 1,
        TRANSITION_HANDLE - 1,
      );
    }
  }

  /**
   * What a clip shows, by its kind: pictures under a band for its name, or the waveform of what it
   * sounds like. A colour is its fill, and a caption its name.
   */
  #paintContent(box: ClipBox, look: ClipLook, area: Area): void {
    const { kind } = box.clip.source;
    const sound = isSound(kind);
    if ((!sound && !hasPictures(kind)) || area.width < CLIP_RADIUS * 3) return;
    const band = nameBand(kind, area.height);
    const { context } = this;
    const under = { ...area, top: area.top + band, height: area.height - band };
    const colors = this.theme.clips[clipKindOf(box.clip, look.row.track)];
    // Behind the pictures, which can let through what is under them or not be there yet, and
    // behind a waveform, which so never runs through the name.
    if (band > 0 || sound) {
      context.fillStyle = colors.bed;
      context.beginPath();
      context.roundRect(under.left, under.top, under.width, under.height, BED_CORNERS);
      context.fill();
    }
    if (sound) {
      this.#paintWaveform(box, look, under, colors.ink);
      this.#paintSeams(box, look, under, readableOn(colors.bed));
      return;
    }
    // A few pixels wide it shows nothing anybody could tell, and thousands may be on screen.
    const strip = area.width >= PICTURES_MIN_WIDTH ? this.#sources.stripOf(box.clip) : undefined;
    if (strip && strip.duration > 0) {
      context.save();
      context.beginPath();
      context.roundRect(area.left, area.top, area.width, area.height, CLIP_RADIUS);
      context.clip();
      this.#paintFilmstrip(box, look, under, strip);
      context.restore();
    }
    this.#paintSeams(box, look, under, ON_CLIP);
  }

  /**
   * Where what a clip shows starts over: a line with a notch at its top, also where an edge that is
   * dragged takes it to. None where they would be so close that they are no lines any more.
   */
  #paintSeams(
    box: ClipBox,
    look: { readonly start: number; readonly end: number },
    area: Area,
    color: string,
  ): void {
    if (box.clip.loop !== true) return;
    const editor = this.#editor;
    const map = editor.mediaMapOf(box.clip);
    if (map?.loop === undefined || (!map.knots && map.speed === 0)) return;
    if (!map.knots && (map.loop / map.speed) * editor.pixelsPerSecond < SEAM_LEAST) return;
    // Its clock on the timeline, which a clip that moves takes along and an edge does not.
    const moved = look.end - look.start === box.end - box.start ? look.start - box.start : 0;
    const zero = box.start + moved - box.offset;
    const from = Math.max(look.start, editor.timeAt(0)) - zero;
    const to = Math.min(look.end, editor.timeAt(editor.width)) - zero;
    if (to <= from) return;
    const { context } = this;
    context.save();
    context.fillStyle = color;
    const alpha = context.globalAlpha;
    for (const clock of seamsOf(map, from, to)) {
      const x = this.sharp(editor.xAt(zero + clock));
      context.globalAlpha = alpha * 0.55;
      context.fillRect(x, area.top, 1, area.height);
      context.globalAlpha = alpha;
      context.beginPath();
      context.moveTo(x - SEAM_NOTCH, area.top);
      context.lineTo(x + 1 + SEAM_NOTCH, area.top);
      context.lineTo(x + 0.5, area.top + SEAM_NOTCH + 1);
      context.closePath();
      context.fill();
    }
    context.restore();
  }

  /** Pictures side by side, from the part of what the clip shows that plays at each place. */
  #paintFilmstrip(
    box: ClipBox,
    look: { readonly start: number; readonly end: number },
    area: Area,
    strip: ClipStrip,
  ): void {
    const editor = this.#editor;
    const { context } = this;
    const { image, count, duration, from: first = 0, gap = 0 } = strip;
    const frameWidth = (image.width - gap * (count - 1)) / count;
    const tile = Math.max((area.height * frameWidth) / image.height, 8);
    const moved = look.end - look.start === box.end - box.start ? look.start - box.start : 0;
    const { offset } = box;
    const last = offset + look.end - moved - box.start - 0.001;
    const time = editor.mediaMapOf(box.clip);

    // Tiles stay on a grid that starts at the clip, and only the ones that show get drawn.
    const skipped = Math.max(Math.floor(-area.left / tile), 0);
    const end = Math.min(area.right, editor.width);
    for (let x = area.left + skipped * tile; x < end; x += tile) {
      const at = offset + editor.timeAt(x + tile / 2) - moved - box.start;
      // The last tile may reach past the clip: what starts over there is not to be seen.
      const clock = time?.loop === undefined ? at : Math.min(at, last);
      // Those of a file go by its own seconds, those of a scene by the clock of its clip.
      const own = strip.from === undefined ? mediaAt(time, clock) : clock;
      const share = (own - first) / duration;
      const slot = Math.min(Math.max(Math.floor(share * count), 0), count - 1);
      const from = slot * (frameWidth + gap);
      context.drawImage(image, from, 0, frameWidth, image.height, x, area.top, tile, area.height);
    }
  }

  /** One bar per pixel, and only where it shows, so that a long file costs no more than a short one. */
  #paintWaveform(
    box: ClipBox,
    look: { readonly start: number; readonly end: number },
    area: {
      readonly left: number;
      readonly right: number;
      readonly top: number;
      readonly height: number;
    },
    ink: string,
  ): void {
    const peaks = this.#sources.peaksOf(box.clip);
    if (!peaks) return;
    const editor = this.#editor;
    const { context } = this;
    // A clip that moves takes its sound along. An edge that moves uncovers what is there.
    const moved = look.end - look.start === box.end - box.start ? look.start - box.start : 0;
    const { offset } = box;
    const time = editor.mediaMapOf(box.clip);
    // Standing still, there is no sound.
    if (time && !time.knots && time.speed === 0) return;
    const clockAt = (x: number) => offset + editor.timeAt(x) - moved - box.start;
    const middle = area.top + area.height / 2;
    context.fillStyle = ink;
    context.beginPath();
    const first = Math.max(Math.floor(area.left), 0);
    const last = Math.min(Math.ceil(area.right), editor.width);
    // As loud as the volume of the clip makes it: a lower line, a smaller waveform.
    const gainAt = editor.onClips?.gainOf(box);
    for (let x = first; x < last; x += 1) {
      let level = 0;
      for (const [start, stop] of stretchesOf(time, clockAt(x), clockAt(x + 1))) {
        const from = Math.max(Math.floor(start * PEAKS_PER_SECOND), 0);
        const to = Math.min(Math.max(Math.floor(stop * PEAKS_PER_SECOND), from + 1), peaks.length);
        const step = Math.max(Math.floor((to - from) / MAX_SLOTS_PER_BAR), 1);
        for (let slot = from; slot < to; slot += step) level = Math.max(level, peaks[slot] ?? 0);
      }
      if (gainAt) level *= gainAt(editor.timeAt(x + 0.5) - moved);
      if (level === 0) continue;
      const half = Math.min(Math.max((level / 255) * (area.height / 2), 0.5), area.height / 2);
      context.rect(x, middle - half, 1, half * 2);
    }
    context.fill();
  }

  #fillOf({ clip }: ClipBox, track: Row["track"]): string {
    const { source } = clip;
    if (source.kind === "color" && typeof source["color"] === "string") return source["color"];
    return this.theme.clips[clipKindOf(clip, track)].fill;
  }

  /**
   * Says that a clip has effects, and where they work: a colored band along its bottom over that
   * much of it, with their names on it where there is room, dimmed when all of them are off. A
   * low track gets a thin band without names. The button at the bottom left goes over it, and the
   * names start after that.
   */
  #paintEffectsBand(
    box: ClipBox,
    look: ClipLook,
    area: { left: number; right: number; top: number; height: number; width: number },
    expander: number | undefined,
  ): void {
    const band = effectBandOf(box.clip);
    if (!band || band.spans.length === 0) return;
    const editor = this.#editor;
    const { context } = this;
    const { left, right, top, height, width } = area;
    const thick = height >= EFFECT_BAND_MIN_CLIP;
    const size = thick ? EFFECT_BAND_HEIGHT : EFFECT_BAND_THIN;
    const y = top + height - size;
    context.save();
    context.beginPath();
    context.roundRect(left, top, width, height, CLIP_RADIUS);
    context.clip();
    context.globalAlpha *= band.off ? 0.4 : 1;
    context.fillStyle = this.theme.effect;
    let widest: { from: number; to: number } | undefined;
    for (const [from, to] of band.spans) {
      const x = Math.max(this.sharp(editor.xAt(look.start + from)), left);
      const end = Math.min(this.sharp(editor.xAt(look.start + to)), right);
      if (end <= x) continue;
      context.fillRect(x, y, Math.max(end - x, 1), size);
      if (!widest || end - x > widest.to - widest.from) widest = { from: x, to: end };
    }
    const names = this.#sources.effectNamesOf(band.types);
    if (thick && widest && names) {
      // The button at the bottom left of the clip comes first.
      const after = expander === undefined ? widest.from : expander + EXPANDER_SIZE + 2;
      const from = Math.max(widest.from, after) + 4;
      const room = widest.to - from - 4;
      if (room >= EFFECT_BAND_LABEL_MIN) {
        context.beginPath();
        context.rect(from, y, room, size);
        context.clip();
        context.fillStyle = readableOn(this.theme.effect);
        context.font = `600 ${10 * this.theme.fontScale}px ${this.theme.font}`;
        context.textBaseline = "middle";
        context.fillText(fitText(context, names, room), from, y + size / 2 + 0.5);
      }
    }
    context.restore();
  }

  /** Lights up a clip, or its band of effects, that something just happened to, fading away. */
  #paintFlash(
    box: ClipBox,
    { left, top, height, width }: { left: number; top: number; height: number; width: number },
  ): void {
    const editor = this.#editor;
    const whole = editor.flashOf("clips", box.id);
    if (whole > 0) this.#paintLit(whole, left, top, width, height);
    const blocked = editor.flashOf("blocked", box.id);
    if (blocked > 0) this.#paintLit(blocked, left, top, width, height, this.theme.failed);
    const band = editor.flashOf("bands", box.id);
    if (band > 0) {
      const size = height >= EFFECT_BAND_MIN_CLIP ? EFFECT_BAND_HEIGHT : EFFECT_BAND_THIN;
      this.#paintLit(band, left, top + height - size, width, size);
    }
  }

  /**
   * The one way something that was just added lights up, fading away over `FLASH_MS`: a clip, the
   * block of a transition or a join, or the band of effects of a clip.
   */
  #paintLit(
    share: number,
    left: number,
    top: number,
    width: number,
    height: number,
    color = this.theme.flash,
  ): void {
    const { context } = this;
    context.save();
    context.globalAlpha *= share * 0.4;
    context.fillStyle = color;
    context.beginPath();
    context.roundRect(left, top, width, height, CLIP_RADIUS);
    context.fill();
    context.globalAlpha = Math.min(share * 1.5, 1);
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.beginPath();
    context.roundRect(left + 1, top + 1, width - 2, height - 2, CLIP_RADIUS);
    context.stroke();
    context.restore();
  }

  /**
   * Says whether the keys of a clip show under its track, at its bottom left: the top has its name
   * and the blocks of its transitions.
   */
  #paintExpander(box: ClipBox, x: number, bottom: number, fill: string): void {
    const { context } = this;
    const open = this.#editor.extras?.isOpen(box) === true;
    const middle = x + EXPANDER_SIZE / 2;
    const y = bottom - 10;
    const color = hasPictures(box.clip.source.kind) ? ON_CLIP : readableOn(fill);
    context.save();
    if (hasPictures(box.clip.source.kind)) {
      context.fillStyle = BLOCK_FILL;
      context.beginPath();
      context.roundRect(x, y - 7, EXPANDER_SIZE, 14, 3);
      context.fill();
    }
    // A key as the rows under the clip draw them: whole while they show, its outline while not.
    context.beginPath();
    context.moveTo(middle, y - EXPANDER_KEY);
    context.lineTo(middle + EXPANDER_KEY, y);
    context.lineTo(middle, y + EXPANDER_KEY);
    context.lineTo(middle - EXPANDER_KEY, y);
    context.closePath();
    context.fillStyle = color;
    context.strokeStyle = color;
    context.lineWidth = 1.3;
    if (open) context.fill();
    context.stroke();
    context.restore();
  }

  /** The name stays in view while a long clip scrolls past. */
  #paintLabel(
    box: ClipBox,
    left: number,
    top: number,
    width: number,
    height: number,
    fill: string,
    room: number,
    track: Row["track"]["kind"],
  ): void {
    const { context } = this;
    context.save();
    context.beginPath();
    context.rect(left, top, width, height);
    context.clip();
    const { kind } = box.clip.source;
    const band = nameBand(kind, height);
    const full = this.#sources.labelOf(box);
    const scale = this.theme.fontScale;
    // What a text says is not its name, which people gave it or not.
    const isNamed = kind !== "text" || Boolean(box.clip.name);
    // A caption says both of its languages where they fit, small and one under the other.
    const under =
      isNamed || track !== "caption" || height < TWO_LINES_MIN * scale
        ? undefined
        : this.#sources.secondOf(box);
    const y =
      band > 0
        ? top + band / 2
        : under !== undefined
          ? top + height / 2 - 6 * scale
          : top + (track === "caption" ? height / 2 : Math.min(height / 2, 12));
    const font = context.font;
    const syncFont = `600 ${10 * scale}px ${this.theme.font}`;
    // Out of step with its partner: how many frames, in red, right after the name, which gives way
    // where both do not fit, so that a short clip still shows it.
    const { shownModel: model } = this.#editor;
    const sync = model?.outOfSync.get(box.id);
    const syncText = sync ? signedFrames(sync) : "";
    context.font = syncFont;
    const plate = sync ? context.measureText(syncText).width + SYNC_PADDING * 2 : 0;
    context.font = under === undefined ? font : `${10 * scale}px ${this.theme.font}`;
    // How fast it goes, after its name, which gives way to it the same.
    const pace = speedMark(box.clip);
    const paceWidth = pace === undefined ? 0 : context.measureText(pace).width;
    const after = (sync ? plate + SYNC_GAP : 0) + (pace === undefined ? 0 : paceWidth + SYNC_GAP);
    // On a track of captions all of them are: only one that is off says so.
    const own = track === "caption" ? undefined : isFrozen(box.clip) ? "frozen" : kind;
    const mark = box.clip.hidden === true ? "off" : own;
    const size = Math.round(12 * scale);
    const named = (glyphRoom: number) => {
      const start = Math.max(left, 0) + LABEL_PADDING + room + glyphRoom;
      const free = left + width - start - LABEL_EDGE - after;
      const fitted =
        width < LABEL_MIN_WIDTH
          ? { text: "", width: 0 }
          : fitName((text) => context.measureText(text).width, full, free);
      return { start, ...fitted };
    };
    let glyph = mark && glyphOf(mark);
    let glyphRoom = glyph && width >= GLYPH_MIN_WIDTH ? size + GLYPH_GAP : 0;
    let name = named(glyphRoom);
    // Not even two letters of the name: what kind of clip it is still shows, in the middle of what
    // there is of it, so that it never looks like one with nothing in it.
    if (name.text === "" && full !== "" && !sync) {
      glyph ??= track === "caption" ? glyphOf("caption") : undefined;
      const from = Math.max(left, 0) + room;
      const free = left + width - from;
      glyphRoom = glyph && free >= size ? size + GLYPH_GAP : 0;
      if (glyphRoom > 0)
        name = { ...name, start: from + Math.min((free - size) / 2, LABEL_PADDING) + glyphRoom };
    }
    const { start: x, text: label, width: length } = name;
    const paceAt = x + (length > 0 ? length + SYNC_GAP : 0);
    const showsPace = pace !== undefined && paceAt + paceWidth <= left + width - 2;
    // Where the words end, which what is behind them over pictures goes by.
    const wordsEnd = showsPace ? paceAt + paceWidth : x + length;
    const syncAt = showsPace ? paceAt + paceWidth + SYNC_GAP : paceAt;
    // Over pictures no single colour stays readable.
    const onPicture = hasPictures(kind) && band === 0;
    if (onPicture && wordsEnd > x) {
      const from = x - glyphRoom - LABEL_PLATE_PADDING;
      context.fillStyle = BLOCK_FILL;
      context.fillRect(from, y - 8, wordsEnd + LABEL_PLATE_PADDING - from, 16);
    }
    // What is turned off is faint, and its name stays readable on whatever shows through.
    const off = box.clip.hidden === true;
    if (off) context.globalAlpha = Math.max(context.globalAlpha, OFF_LABEL_ALPHA);
    const color = onPicture ? ON_CLIP : off ? this.theme.tipText : readableOn(fill);
    if (glyph && glyphRoom > 0) {
      context.save();
      context.translate(x - glyphRoom, y - size / 2);
      context.scale(size / GLYPH_BOX, size / GLYPH_BOX);
      context.strokeStyle = color;
      context.lineWidth = 2.2;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.stroke(glyph);
      context.restore();
    }
    context.fillStyle = color;
    context.fillText(label, x, y);
    if (showsPace) context.fillText(pace, paceAt, y);
    if (under !== undefined) {
      const fitted = fitName(
        (text) => context.measureText(text).width,
        under,
        left + width - x - LABEL_EDGE,
      );
      context.save();
      context.globalAlpha *= 0.75;
      context.fillText(fitted.text, x, y + 12 * scale);
      context.restore();
    }
    if (length > 0 && isNamed) this.#names.set(box.id, { from: x - glyphRoom, to: x + length, y });
    // Linked clips have their names underlined, as in Premiere.
    const link = box.clip.link;
    if (length > 0 && link !== undefined && (model?.links.get(link)?.length ?? 0) > 1) {
      context.fillRect(x, Math.round(y + 7 * scale), length, Math.max(1, Math.round(scale)));
    }
    if (sync) {
      const tall = Math.round(14 * scale);
      context.font = syncFont;
      context.fillStyle = this.theme.unsynced;
      context.beginPath();
      context.roundRect(syncAt, y - tall / 2, plate, tall, 2);
      context.fill();
      context.fillStyle = ON_CLIP;
      context.fillText(syncText, syncAt + SYNC_PADDING, y + 0.5);
    }
    context.restore();
  }

  #paintOutside(): void {
    const editor = this.#editor;
    const { context } = this;
    const end = this.sharp(editor.xAt(editor.visibleDuration));
    // Before 0 too, where the playhead held in the middle lets the view go.
    const start = this.sharp(editor.xAt(0));
    context.fillStyle = this.theme.outside;
    if (start > 0) context.fillRect(0, RULER_HEIGHT, Math.min(start, editor.width), editor.height);
    // An empty timeline has no end to be past of yet: all of it is room for the first clip.
    if (end >= editor.width || editor.visibleDuration === 0) return;
    context.fillRect(Math.max(end, 0), RULER_HEIGHT, editor.width, editor.height);
  }

  #paintMarquee(): void {
    const editor = this.#editor;
    const marquee = editor.preview?.marquee;
    if (!marquee) return;
    const { context } = this;
    const left = editor.xAt(marquee.from);
    const width = editor.xAt(marquee.to) - left;
    const top = RULER_HEIGHT - editor.scrollY + marquee.top;
    const height = marquee.bottom - marquee.top;
    context.fillStyle = this.theme.marquee;
    context.globalAlpha = 0.2;
    context.fillRect(left, top, width, height);
    context.globalAlpha = 1;
    context.strokeStyle = this.theme.marquee;
    context.lineWidth = 1;
    context.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1);
  }

  #paintRuler(model: TimelineModel): void {
    const editor = this.#editor;
    const { context } = this;
    const theme = this.theme;
    const look = { ...theme, background: theme.ruler };
    paintRuler(context, editor, model.rate, RULER_HEIGHT, look, (value) => this.sharp(value));
    const start = this.sharp(editor.xAt(0));
    if (start > 0) {
      context.fillStyle = theme.outside;
      context.fillRect(0, 0, Math.min(start, editor.width), RULER_HEIGHT);
    }
    this.#paintMarkers(model);
    this.#paintMarks();
    if (editor.visibleDuration === 0) return;

    const end = this.sharp(editor.xAt(editor.visibleDuration));
    context.fillStyle = theme.end;
    context.beginPath();
    context.moveTo(end - END_HANDLE, RULER_HEIGHT - 1);
    context.lineTo(end, RULER_HEIGHT - 1 - END_HANDLE * 1.5);
    context.lineTo(end + END_HANDLE, RULER_HEIGHT - 1);
    context.closePath();
    context.fill();
  }

  /** The colour a marker shows in: one of the theme's, or its own. */
  #markerColor(box: MarkerBox): string {
    const id = markerColorOf(box.marker);
    const index = MARKER_COLORS.findIndex((color) => color.id === id);
    return index < 0 ? (box.marker.color ?? "") : (this.theme.markers[index] ?? "");
  }

  /**
   * Markers along the lower part of the ruler, as Premiere has them: a flag that points down at
   * its moment, with a thin line along the bottom as long as its duration. A name shows to the right
   * of its flag between the timecodes and that line, where it fits and runs into no timecode and no
   * next marker. Where it does not, it shows only for the marker under the pointer and the selected
   * one, over what is there. The selected one is outlined, and one being dragged shows where it goes.
   */
  #paintMarkers(model: TimelineModel): void {
    const editor = this.#editor;
    const { context } = this;
    const moving = editor.preview?.marker;
    const { marker: selected } = editor.getSnapshot();
    const { hovered } = editor;
    const pointed = hovered.kind === "marker" ? hovered.box.id : undefined;
    const boxes = model.markers
      .map((box) => (moving?.id === box.id ? { ...box, time: moving.time, end: moving.end } : box))
      .toSorted((a, b) => a.time - b.time);
    if (boxes.length === 0) return;
    const scale = this.theme.fontScale;
    const bottom = RULER_HEIGHT - 1;
    // The timecodes, in the font they are drawn in, which takes up to here from the top.
    const labels = rulerLabels(editor, model.rate).map(({ x, text }) => ({
      from: x,
      to: x + context.measureText(text).width,
    }));
    const below = RULER_LABEL_Y + 6 * scale;
    const nameSize = 10 * scale;
    const roomy = bottom - MARKER_BAR - below >= nameSize * 0.9;
    const nameY = roomy ? (below + bottom - MARKER_BAR) / 2 : bottom - MARKER_BAR - nameSize / 2;
    const meetsLabel = (from: number, to: number) =>
      labels.some(
        (label) => label.from < to + MARKER_NAME_GAP && label.to + MARKER_NAME_GAP > from,
      );
    context.save();
    context.font = `${nameSize}px ${this.theme.font}`;
    boxes.forEach((box, index) => {
      const x = this.sharp(editor.xAt(box.time));
      const end = box.end === undefined ? undefined : this.sharp(editor.xAt(box.end));
      if ((end ?? x) + MARKER_HALF < 0 || x - MARKER_HALF > editor.width) return;
      const color = this.#markerColor(box);
      if (end !== undefined) {
        context.fillStyle = color;
        context.fillRect(x, bottom - MARKER_BAR, end - x, MARKER_BAR);
        context.fillRect(end - MARKER_END_BAR, MARKER_TOP, MARKER_END_BAR, bottom - MARKER_TOP);
      }
      const focused = box.id === selected || box.id === pointed;
      const name = box.marker.name;
      const next = boxes[index + 1];
      const left = x + MARKER_HALF + MARKER_NAME_GAP;
      const right = Math.min(
        next && !focused
          ? this.sharp(editor.xAt(next.time)) - MARKER_HALF - MARKER_NAME_GAP
          : Number.POSITIVE_INFINITY,
        editor.width,
      );
      const text =
        name && right - left >= MARKER_NAME_MIN ? fitText(context, name, right - left) : "";
      if (text !== "") {
        const width = context.measureText(text).width;
        if (focused) {
          context.fillStyle = this.theme.ruler;
          const top = nameY - nameSize / 2 - 1;
          context.fillRect(left - 2, top, width + 4, bottom - MARKER_BAR - top);
        }
        if (focused || (roomy && !meetsLabel(left, left + width))) {
          context.fillStyle = this.theme.label;
          context.fillText(text, left, nameY);
        }
      }
      context.beginPath();
      context.moveTo(x - MARKER_HALF, MARKER_TOP);
      context.lineTo(x + MARKER_HALF, MARKER_TOP);
      context.lineTo(x + MARKER_HALF, MARKER_TOP + MARKER_BAND);
      context.lineTo(x, bottom);
      context.lineTo(x - MARKER_HALF, MARKER_TOP + MARKER_BAND);
      context.closePath();
      context.fillStyle = color;
      context.fill();
      if (box.id === selected) {
        context.strokeStyle = this.theme.selected;
        context.lineWidth = 1.5;
        context.stroke();
        if (end !== undefined)
          context.strokeRect(x, bottom - MARKER_BAR - 1, end - x, MARKER_BAR + 1);
      }
    });
    context.restore();
  }

  /** The tracks are a little lighter where something is marked, as in Premiere. */
  #paintMarkedLanes(): void {
    const editor = this.#editor;
    const span = editor.markedSpan;
    if (!span) return;
    const left = Math.max(this.sharp(editor.xAt(span.from)), 0);
    const right = Math.min(this.sharp(editor.xAt(span.to)), editor.width);
    if (right <= left) return;
    this.context.fillStyle = this.theme.markedLanes;
    this.context.fillRect(left, RULER_HEIGHT, right - left, editor.height - RULER_HEIGHT);
  }

  /**
   * A light band along the bottom of the ruler, between two handles: a bold [ at the in and ] at the
   * out, a little longer than the ruler, so that they look like something to take hold of.
   */
  #paintMarks(): void {
    const editor = this.#editor;
    const span = editor.markedSpan;
    if (!span) return;
    const { context } = this;
    const { in: from, out } = editor.marks;
    const left = this.sharp(editor.xAt(span.from));
    const right = this.sharp(editor.xAt(span.to));
    context.fillStyle = this.theme.marked;
    context.globalAlpha = 0.3;
    context.fillRect(left, RULER_HEIGHT - MARK_BAND, right - left, MARK_BAND - 1);
    context.globalAlpha = 1;
    const bottom = RULER_HEIGHT + MARK_OVERHANG;
    const bracket = (x: number, toward: 1 | -1) => {
      const bar = toward > 0 ? x : x - MARK_BAR;
      context.fillRect(bar, 0, MARK_BAR, bottom);
      const foot = toward > 0 ? x : x - MARK_FOOT;
      context.fillRect(foot, 0, MARK_FOOT, MARK_BAR);
      context.fillRect(foot, bottom - MARK_BAR, MARK_FOOT, MARK_BAR);
    };
    if (from !== undefined) bracket(left, 1);
    if (out !== undefined) bracket(right, -1);
  }

  /** Lines across everything, for what is happening right now. */
  #paintLines(): void {
    const editor = this.#editor;
    const { context } = this;
    context.fillStyle = this.theme.end;
    const end = this.sharp(editor.xAt(editor.visibleDuration));
    if (end >= 0 && end <= editor.width && editor.visibleDuration > 0) {
      context.fillRect(end, RULER_HEIGHT, 1, editor.height);
    }
    context.fillStyle = this.theme.snap;
    for (const moment of [editor.preview?.snap, editor.razorAt, editor.pointedAt]) {
      if (moment === undefined) continue;
      context.fillRect(this.sharp(editor.xAt(moment)), 0, 1, editor.height);
    }
  }
}
