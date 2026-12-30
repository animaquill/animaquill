import type { LayerRead } from "./slow-videos.ts";

/**
 * How the preview keeps up while it plays, a second of the timeline at a time: how many of the frames
 * it was asked for reached the screen, what held the others back, and how many pictures each scene
 * gave of those it should have. A scene goes by itself and the picture has whatever it drew last, so
 * one that is slow shows nowhere else: every frame is in time, with an old picture in it.
 *
 * Only what can be blamed on what plays counts. The first second after playing starts, or after
 * somebody moved the playhead, says how things start and not how they go on. Time that went by while
 * the editor stood still, as behind another tab, did not play, and the rest of the second after it
 * says nothing. Neither does one in which what plays changed, nor scenes of a page that gets no
 * frames of the screen, nor anything before a new page showed a first whole picture.
 */

/** What held frames back: waiting for the picture of a video, or drawing them. */
export interface SlowLayer {
  /** Undefined where no single clip took most of the drawing. */
  readonly layer?: string;
  readonly kind: "decode" | "draw";
  /** What was decoded was a smaller file that stands in for the video. */
  readonly standIn?: boolean;
  /** How long the frames that came late took because of it, together. */
  readonly ms: number;
}

/** How a scene went along. */
export interface ScenePace {
  readonly layer: string;
  /** Pictures of different frames that came. */
  readonly drawn: number;
  /** Frames it went through in that time, as far as a screen can show them. */
  readonly wanted: number;
  /** For how much of the second it was there to be counted, in seconds. */
  readonly seconds: number;
  /** How many frames its picture was behind when the frame was asked for, on average. */
  readonly behind: number;
}

/** What one second of the timeline came to, or the part of it that played. */
export interface PlayedSecond {
  /** Where on the timeline, within one second of it. */
  readonly from: number;
  readonly to: number;
  /**
   * How much of that the numbers are about, in seconds. Zero where it played and nothing can be said
   * about how: then the numbers are zero as well.
   */
  readonly judged: number;
  /**
   * Frames that had to be asked for, as many as the screen can show of those of the project. A page
   * that asked for far fewer was held up itself, by a computer that is busy with something.
   */
  readonly due: number;
  /** Frames that were asked for. */
  readonly asked: number;
  /** Those that reached the screen. */
  readonly drawn: number;
  /** What held frames back, slowest first. */
  readonly slow: readonly SlowLayer[];
  /**
   * Drawing alone took longer than a frame of the project lasts, whatever else held it back. Without
   * a graphics card it also takes from the time there is for decoding.
   */
  readonly drawsLate?: true;
  readonly scenes: readonly ScenePace[];
}

/** Where a scene is at a moment, see `SceneLayers.paces`. */
export interface SceneNow {
  readonly layer: string;
  /** Which run of it: another one starts counting over. */
  readonly run: object;
  /** The frame the time says. */
  readonly wanted: number;
  /** The frame of its picture. */
  readonly shown: number;
  /** How many pictures of different frames came of it so far. */
  readonly pictures: number;
}

/** A frame that was drawn. */
export interface DrawnFrame {
  readonly ms: number;
  readonly decodeMs: number;
  /** How long a frame of the project lasts. */
  readonly frameMs: number;
  readonly newPlace: boolean;
  readonly reads: readonly LayerRead[];
  /** How long drawing each clip took. */
  readonly paints: ReadonlyMap<string, number>;
}

/** One that is not drawn yet, with what it waited for so far. */
export type FrameOnItsWay = Pick<DrawnFrame, "ms" | "frameMs" | "reads">;

export const HEALTH_RULES = {
  /** The first moment of playing says how it starts. */
  warmMs: 1000,
  /** Less of a second than this says nothing about it. */
  leastSeconds: 0.5,
  /** Asked for no frame for this long, the editor stood still. */
  gapSeconds: 0.25,
  /** Clips that held frames back at least this much as long as the slowest one are named as well. */
  share: 0.5,
  /** More than this many would be no help. */
  most: 8,
} as const;

/** A moment that floats put just before a second is in that second. */
const TINY = 1e-6;
/** What was drawn of a frame that is not drawn yet. */
const NOTHING: DrawnFrame["paints"] = new Map();

/**
 * How many frames a second the screen shows, by when they came. The shortest times between two are
 * what the screen does, and the longer ones are frames this page missed.
 */
export class ScreenRate {
  #last: number | undefined;
  #gaps: number[] = [];
  #best: number | undefined;

  note(at: number): void {
    if (this.#last !== undefined && at > this.#last) this.#gaps.push(at - this.#last);
    this.#last = at;
    if (this.#gaps.length < 30) return;
    const sorted = this.#gaps.toSorted((a, b) => a - b);
    const gap = sorted[Math.floor(sorted.length / 5)] as number;
    this.#best = Math.max(this.#best ?? 0, 1000 / gap);
    this.#gaps = [];
  }

  /** Nothing in between counts, as while nothing plays. */
  pause(): void {
    this.#last = undefined;
  }

  get perSecond(): number | undefined {
    return this.#best;
  }
}

interface Cell {
  readonly index: number;
  readonly from: number;
  to: number;
  judged: number;
  due: number;
  asked: number;
  drawn: number;
  /** Something else than what plays had a part in it. */
  spoiled: boolean;
  /** Frames of the screen this page got meanwhile. */
  screens: number;
  /** How much longer than a frame lasts drawing took, all in all: less than nothing where it did not. */
  drawOverMs: number;
  readonly blame: Map<string, SlowLayer>;
  readonly scenes: Map<string, Pace>;
}

interface Pace {
  drawn: number;
  wanted: number;
  seconds: number;
  behind: number;
  asks: number;
}

const cellAt = (seconds: number): Cell => ({
  index: Math.floor(seconds + TINY),
  from: seconds,
  to: seconds,
  judged: 0,
  due: 0,
  asked: 0,
  drawn: 0,
  spoiled: false,
  screens: 0,
  drawOverMs: 0,
  blame: new Map(),
  scenes: new Map(),
});

const drawOverMs = ({ ms, decodeMs, frameMs }: DrawnFrame): number => ms - decodeMs - frameMs;

function resultOf(cell: Cell): PlayedSecond {
  const { from, to } = cell;
  if (cell.spoiled || cell.judged < HEALTH_RULES.leastSeconds - TINY) {
    return { from, to, judged: 0, due: 0, asked: 0, drawn: 0, slow: [], scenes: [] };
  }
  const blamed = [...cell.blame.values()].toSorted((a, b) => b.ms - a.ms);
  const least = (blamed[0]?.ms ?? 0) * HEALTH_RULES.share;
  return {
    from,
    to,
    judged: cell.judged,
    due: Math.round(cell.due),
    asked: cell.asked,
    drawn: Math.min(cell.drawn, cell.asked),
    slow: blamed.filter(({ ms }) => ms >= least).slice(0, HEALTH_RULES.most),
    ...(cell.drawOverMs > 0 && { drawsLate: true }),
    // Without a frame of the screen a scene draws nothing, and that is not up to it.
    scenes:
      cell.screens === 0
        ? []
        : [...cell.scenes].map(([layer, { drawn, wanted, seconds, behind, asks }]) => ({
            layer,
            drawn: Math.min(drawn, Math.round(wanted)),
            wanted: Math.round(wanted),
            seconds,
            behind: Math.round(behind / asks),
          })),
  };
}

/**
 * Puts together what `PlayedSecond` says. Whoever feeds this leaves out all but normal speed.
 *
 * A second is told as soon as it is over, with what is known by then of the frame on its way. That one
 * may never get drawn, as where somebody moves the playhead, and then nobody would say what held it
 * back. And told later, a second would be taken for how it plays by then, when a proxy may have taken
 * the place of the video.
 */
export class PlaybackHealth {
  readonly #tell: (second: PlayedSecond) => void;
  readonly #now: () => number;
  readonly #onItsWay: () => FrameOnItsWay | undefined;
  readonly #screen = new ScreenRate();
  #isOpen = false;
  /** When playing started, or the playhead was moved last. Undefined while nothing plays. */
  #since: number | undefined;
  #last: { readonly seconds: number; readonly scenes: ReadonlyMap<string, SceneNow> } | undefined;
  #cell: Cell | undefined;
  /**
   * The last frame, where drawing it took too long, until the next one starts. Nothing is heard while
   * a frame is drawn, so all that is heard right after it had to wait for it.
   */
  #slowPaint: DrawnFrame | undefined;

  /**
   * `onItsWay` is the frame that is not drawn yet, if there is one. It may be from before playing
   * started, or before somebody moved the playhead: nothing else gets to the screen until it is done.
   */
  constructor(
    tell: (second: PlayedSecond) => void,
    now: () => number = () => performance.now(),
    onItsWay: () => FrameOnItsWay | undefined = () => undefined,
  ) {
    this.#tell = tell;
    this.#now = now;
    this.#onItsWay = onItsWay;
  }

  /** Whether this page showed a first whole picture. */
  get isOpen(): boolean {
    return this.#isOpen;
  }

  /**
   * The first picture with everything on it is there. Before that, all that plays is only opening,
   * which can take seconds: as in a page that takes the place of one while it plays. So this is when
   * playing starts there.
   */
  opened(): void {
    this.#isOpen = true;
    if (this.#since !== undefined) this.#since = this.#now();
  }

  /** Playing starts, or the playhead was moved while playing. */
  startOver(): void {
    this.#close();
    this.#slowPaint = undefined;
    this.#since = this.#now();
    this.#last = undefined;
  }

  /** Playing stopped. */
  stop(): void {
    this.#close();
    this.#slowPaint = undefined;
    this.#since = undefined;
    this.#last = undefined;
    this.#screen.pause();
  }

  /** What plays changed, so that this second is neither how it was nor how it is. */
  spoil(): void {
    if (this.#cell) this.#cell.spoiled = true;
  }

  /** The screen shows another frame. */
  screenFrame(at: number): void {
    this.#screen.note(at);
    if (this.#cell) this.#cell.screens += 1;
  }

  /** Time went on to here by itself, in a project whose frames last `frameMs`. */
  asked(seconds: number, frameMs: number, scenes: readonly SceneNow[]): void {
    const since = this.#since;
    if (since === undefined) return;
    // The next frame only starts once all that waited for this one has been heard.
    if (this.#slowPaint && this.#onItsWay()) this.#slowPaint = undefined;
    const last = this.#last;
    if (last && seconds <= last.seconds) return;
    this.#last = { seconds, scenes: new Map(scenes.map((scene) => [scene.layer, scene])) };
    if (!last) return;
    const passed = seconds - last.seconds;
    if (passed > HEALTH_RULES.gapSeconds) {
      this.#skip(seconds, passed);
      return;
    }
    if (this.#cell && this.#cell.index !== Math.floor(last.seconds + TINY)) this.#close();
    const cell = (this.#cell ??= this.#open(last.seconds));
    cell.to = seconds;
    if (!this.#isOpen || this.#now() - since < HEALTH_RULES.warmMs) return;
    cell.judged += passed;
    cell.asked += 1;
    const most = (this.#screen.perSecond ?? Number.POSITIVE_INFINITY) * passed;
    cell.due += Math.min((passed * 1000) / frameMs, most);
    for (const scene of scenes) {
      const before = last.scenes.get(scene.layer);
      if (!before || before.run !== scene.run) continue;
      const pace = cell.scenes.get(scene.layer) ?? {
        drawn: 0,
        wanted: 0,
        seconds: 0,
        behind: 0,
        asks: 0,
      };
      cell.scenes.set(scene.layer, pace);
      pace.drawn += scene.pictures - before.pictures;
      pace.wanted += Math.min(Math.abs(scene.wanted - before.wanted), most);
      pace.seconds += passed;
      pace.behind += Math.max(scene.wanted - scene.shown, 0);
      pace.asks += 1;
    }
  }

  /** The editor stood still while time went on to here: none of what is in between played. */
  #skip(seconds: number, passed: number): void {
    this.#close();
    if (passed * 1000 >= HEALTH_RULES.warmMs) {
      // As when somebody moved the playhead.
      this.#since = this.#now();
      return;
    }
    this.#cell = cellAt(seconds);
    this.#cell.spoiled = true;
  }

  /** A frame is drawn, whenever it was asked for. */
  drew(frame: DrawnFrame): void {
    const cell = this.#cell;
    if (cell) this.#count(cell, frame);
    if (cell && frame.newPlace && cell.asked > 0) cell.drawn += 1;
    this.#slowPaint = drawOverMs(frame) > 0 ? frame : undefined;
  }

  #count(cell: Cell, frame: DrawnFrame): void {
    cell.drawOverMs += drawOverMs(frame);
    if (frame.ms >= frame.frameMs) this.#blame(cell, frame);
  }

  /** Whichever took longer of waiting and drawing is what made it late. */
  #blame(
    cell: Cell,
    { ms, decodeMs, reads, paints }: Pick<DrawnFrame, "ms" | "decodeMs" | "reads" | "paints">,
  ): void {
    const add = (slow: SlowLayer) => {
      const key = `${slow.kind}\n${slow.standIn ?? ""}\n${slow.layer ?? ""}`;
      cell.blame.set(key, { ...slow, ms: slow.ms + (cell.blame.get(key)?.ms ?? 0) });
    };
    const drawMs = ms - decodeMs;
    if (decodeMs >= drawMs) {
      // They are read at the same time, so each that took most of the wait would do so alone.
      for (const { layer, standIn, ms: took } of reads) {
        if (took >= decodeMs / 2) add({ kind: "decode", layer, standIn, ms: took });
      }
      return;
    }
    const [slowest] = [...paints].toSorted(([, a], [, b]) => b - a);
    const isOne = slowest !== undefined && slowest[1] >= drawMs / 2;
    add({ kind: "draw", ...(isOne && { layer: slowest[0] }), ms: drawMs });
  }

  #open(seconds: number): Cell {
    const cell = cellAt(seconds);
    if (this.#slowPaint) this.#count(cell, this.#slowPaint);
    return cell;
  }

  /** The second is over, or what played of it. */
  #close(): void {
    const cell = this.#cell;
    this.#cell = undefined;
    if (!cell || cell.to <= cell.from) return;
    const frame = this.#onItsWay();
    if (frame && frame.ms >= frame.frameMs) {
      this.#blame(cell, { ...frame, decodeMs: frame.ms, paints: NOTHING });
    }
    this.#tell(resultOf(cell));
  }
}
