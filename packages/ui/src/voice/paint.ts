import { PEAKS_PER_SECOND } from "@animaquill/audio";
import { RULER_HEIGHT, type TimelineEditor } from "../timeline/editor.ts";
import { clipAreaOf } from "../timeline/model.ts";
import type { Theme } from "../timeline/stage-painter.ts";
import type { LiveTake } from "./recorder.ts";

/** How tall it shows on a track that is not there yet, as tall as tracks for sound are. */
const NEW_TRACK = 44;
const RADIUS = 3;
const NAME_HEIGHT = 15;

/**
 * The voice that is being recorded, in red where its clip will be, growing with its waveform. It
 * shows under the tracks for sound when it is going to be on a new one.
 */
export function paintVoice(
  context: CanvasRenderingContext2D,
  theme: Theme,
  editor: TimelineEditor,
  live: LiveTake | undefined,
  label: (seconds: number) => string,
): void {
  const { model } = editor;
  if (!live || !model) return;
  const from = editor.xAt(live.from);
  const to = Math.max(editor.xAt(live.to), from + 2);
  if (to < 0 || from > editor.width) return;
  const { row } = live;
  // A new track comes under all there are.
  const band = clipAreaOf(
    RULER_HEIGHT - editor.scrollY + (row?.top ?? model.height),
    row ?? { height: Math.round(NEW_TRACK * model.rowScale) },
  );
  const { top } = band;
  const left = Math.max(from, -RADIUS);
  const width = Math.min(to, editor.width + RADIUS) - left;
  context.save();
  context.fillStyle = theme.recording;
  context.beginPath();
  context.roundRect(left, top, width, band.height, Math.min(RADIUS, width / 2));
  context.fill();
  context.clip();
  context.fillStyle = theme.onRecording;
  const nameHeight = band.height > 30 ? NAME_HEIGHT * theme.fontScale : 0;
  const middle = top + nameHeight + (band.height - nameHeight) / 2;
  const half = (band.height - nameHeight) / 2 - 1;
  const slotAt = (x: number) => Math.floor((editor.timeAt(x) - live.from) * PEAKS_PER_SECOND);
  context.globalAlpha = 0.75;
  context.beginPath();
  const last = Math.min(Math.ceil(to), editor.width);
  for (let x = Math.max(Math.floor(from), 0); x < last; x += 1) {
    const first = Math.max(slotAt(x), 0);
    const end = Math.min(Math.max(slotAt(x + 1), first + 1), live.peaks.length);
    let level = 0;
    for (let slot = first; slot < end; slot += 1) level = Math.max(level, live.peaks[slot] ?? 0);
    const reach = Math.max((level / 255) * half, 0.5);
    context.rect(x, middle - reach, 1, reach * 2);
  }
  context.fill();
  context.globalAlpha = 1;
  if (nameHeight > 0) {
    context.font = `600 ${11 * theme.fontScale}px ${theme.font}`;
    context.textBaseline = "middle";
    context.textAlign = "left";
    const text = label(live.to - live.from);
    // The start of it can be off the screen, and how long it is still matters.
    const at = Math.max(from, 0) + 6;
    if (context.measureText(text).width + 8 < to - at) {
      context.fillText(text, at, top + nameHeight / 2 + 1);
    }
  }
  context.restore();
}
