import type { RenderLayer } from "@animaquill/core";
import { comesUpAfter, showsAt } from "./cursor.ts";
import type { ColdClip, FrameTiming } from "./index.ts";
import { GiveUpTimer, type Wait } from "./patience.ts";
import type { LayerRead } from "./slow-videos.ts";

/**
 * What is left to do for a clip that could show already, only not as evenly. Before each step it asks
 * whether it is still wanted, which takes as long as others have something more urgent to do. When it
 * gets another try, it goes on from there.
 */
export type WhatCanWait = (isWanted: () => Promise<boolean>) => Promise<void>;

/** One that fails keeps no other one from getting ready. What is wrong with it shows once it does. */
const notReady = (error: unknown): void => console.warn("A clip could not get ready", error);

/** A frame on its way to the screen. */
export class PendingFrame {
  readonly seconds: number;
  /** Nothing of it may reach the screen any more. */
  givenUp = false;
  /** How long it waited for pictures. */
  decodeMs = 0;
  /** How long laying out and drawing texts took. */
  textMs = 0;
  /** Clips that had to start decoding at a keyframe for it. */
  readonly cold: ColdClip[] = [];
  /** How long the picture of each video took, see `SlowVideos`. */
  readonly videos: LayerRead[] = [];
  /** How long drawing each clip took, see `PlaybackHealth`. */
  readonly paints = new Map<string, number>();
  readonly startedAt: number;
  /** The videos whose picture is not there yet, and since when it waits for them. */
  readonly #waiting = new Map<Omit<LayerRead, "ms">, number>();
  readonly #jumps: number;
  readonly #loop: FrameLoop;

  constructor(seconds: number, loop: FrameLoop) {
    this.seconds = seconds;
    this.startedAt = loop.now();
    this.#loop = loop;
    this.#jumps = loop.jumps;
  }

  /** Somebody moved the playhead since it started, so the playhead does not wait for it. */
  get jumped(): boolean {
    return this.#loop.jumps !== this.#jumps;
  }

  /** Waits for the picture of a video and keeps how long that took, where one comes. */
  async waitFor<Read>(video: Omit<LayerRead, "ms">, read: Promise<Read | undefined>) {
    const since = this.#loop.now();
    this.#waiting.set(video, since);
    try {
      const came = await read;
      if (came !== undefined) this.videos.push({ ...video, ms: this.#loop.now() - since });
      return came;
    } finally {
      this.#waiting.delete(video);
    }
  }

  /** How long it takes so far, and how long of that each video took, or takes yet. */
  soFar(): { readonly ms: number; readonly reads: readonly LayerRead[] } {
    const now = this.#loop.now();
    const waiting = [...this.#waiting].map(([video, since]) => ({ ...video, ms: now - since }));
    return { ms: now - this.startedAt, reads: [...this.videos, ...waiting] };
  }
}

export interface FrameLoopParts {
  /** The clips there are now. */
  layers(): readonly RenderLayer[];
  /**
   * Draws a frame, and says whether it reached the screen. A frame that got given up meanwhile does
   * not: it waits for nothing more, and nothing of it reaches the screen.
   */
  draw(frame: PendingFrame): Promise<boolean>;
  /**
   * Gets a clip that comes up soon ready to show, with the playhead at a moment. One that shows
   * already may have come too soon for what can wait.
   */
  prepare(layer: RenderLayer, seconds: number): Promise<WhatCanWait | undefined>;
  /** Gives up reads that do not lead to a moment, see `VideoReads`. Says which clips gave up. */
  giveUpFor(seconds: number): readonly string[];
  /** After each frame that was not given up, and whether it showed a new place. */
  drew(timing: FrameTiming, newPlace: boolean, frame: PendingFrame): void;
  /**
   * Comes back once all that was said to this page by now has been heard. A frame of scenes alone
   * waits for nothing, so without this each step of the playhead would get a frame of its own, however
   * late: a computer that takes longer over a frame than it lasts would fall further and further
   * behind, and never get to hear of the scenes that are ready.
   */
  heard(): Promise<void>;
  wait: Wait;
  now(): number;
}

/**
 * Draws the preview, one frame at a time. When time runs ahead of it, frames in between are skipped.
 * It is apart from the compositor so that how it keeps up can be tried with a decoder that is slow on
 * purpose, see the tests.
 */
export class FrameLoop {
  readonly #parts: FrameLoopParts;
  #wanted = 0;
  /** How many times somebody moved the playhead. */
  jumps = 0;
  /** It only draws what an export asks for, which goes on another way. */
  exporting = false;
  #drawing: PendingFrame | undefined;
  /** It is at it: drawing, or about to. */
  #busy = false;
  #again = false;
  #preparing = false;
  /** The place of a frame, until the clips it needs got ready. */
  #toPrepare: number | undefined;
  /** Frames given up since the last one that was drawn. */
  #abandoned = 0;
  /** The place the last frame showed. Drawing a place again is not another frame of it. */
  #lastPainted: number | undefined;
  /** Only somebody moving the playhead starts this. Time carries it along without any rest. */
  readonly #patience: GiveUpTimer;

  constructor(parts: FrameLoopParts) {
    this.#parts = parts;
    this.#patience = new GiveUpTimer(parts.wait, () => this.#giveUp());
  }

  now(): number {
    return this.#parts.now();
  }

  /** The frame that is not drawn yet, while there is one. */
  get onItsWay(): PendingFrame | undefined {
    return this.#drawing;
  }

  get wanted(): number {
    return this.#wanted;
  }

  /** Where the playhead is, for what is drawn another way, such as for an export. */
  set wanted(seconds: number) {
    this.#wanted = seconds;
  }

  /** The playhead moved: by somebody, which is a jump, or with time while playing. */
  seek(seconds: number, jump: boolean): void {
    this.#wanted = seconds;
    if (!jump) return;
    this.jumps += 1;
    this.#patience.jumped();
  }

  /** The clips showing at a moment. */
  showing(seconds: number): RenderLayer[] {
    return this.#parts.layers().filter((layer) => showsAt(layer, seconds));
  }

  /** The clips a moment needs: those showing at it first, and then those that come up soon after. */
  needed(seconds: number): RenderLayer[] {
    const comeUp = this.#parts.layers().filter((layer) => comesUpAfter(layer, seconds));
    return [...this.showing(seconds), ...comeUp];
  }

  /** Reading to a place the playhead left is what keeps it from getting to where it is now. */
  #giveUp(): boolean {
    const gaveUp = this.#parts.giveUpFor(this.#wanted).length > 0;
    if (gaveUp) {
      if (this.#drawing) this.#drawing.givenUp = true;
      void this.refresh();
    }
    return gaveUp;
  }

  async refresh(): Promise<void> {
    if (this.exporting) return;
    if (this.#busy) {
      this.#again = true;
      return;
    }
    this.#busy = true;
    do {
      this.#drawing = undefined;
      await this.#parts.heard();
      if (this.exporting) break;
      this.#again = false;
      const frame = new PendingFrame(this.#wanted, this);
      this.#drawing = frame;
      const preparing = this.#preparing;
      let painted = false;
      try {
        painted = await this.#parts.draw(frame);
      } catch (error) {
        console.warn("A frame could not be drawn", error);
      }
      // Whatever gave it up asked for the next round.
      if (frame.givenUp) {
        this.#abandoned += 1;
        continue;
      }
      this.#patience.drew();
      // Getting ready for a place the playhead left would only be in the way.
      if (!frame.jumped) {
        this.#toPrepare = frame.seconds;
        void this.#prepareAll();
      }
      const newPlace = painted && frame.seconds !== this.#lastPainted;
      if (newPlace) this.#lastPainted = frame.seconds;
      this.#parts.drew(
        {
          seconds: frame.seconds,
          ms: this.#parts.now() - frame.startedAt,
          decodeMs: frame.decodeMs,
          gettingReady: preparing,
          cold: frame.cold.length,
          behindMs: Math.max(this.#wanted - frame.seconds, 0) * 1000,
          abandoned: this.#abandoned,
          ...(frame.textMs > 0 && { textMs: frame.textMs }),
          ...(frame.cold.length > 0 && { coldClips: frame.cold }),
        },
        newPlace,
        frame,
      );
      this.#abandoned = 0;
    } while (this.#again);
    this.#drawing = undefined;
    this.#busy = false;
  }

  /**
   * Opening a file and decoding up to a first frame takes longer than a frame may, so a clip does
   * that before it shows, and playing goes straight from one clip into the next.
   */
  async #prepareAll(): Promise<void> {
    if (this.#preparing) return;
    this.#preparing = true;
    try {
      const later = new Map<string, WhatCanWait>();
      await this.#prepareClips(later);
      // More can come while this is under way, and gets its turn as well.
      for (const [id, rest] of later) {
        // Asked for again from here on, it gets another turn: its picture can be another one by then.
        later.delete(id);
        const isWanted = async () => {
          await this.#prepareClips(later);
          return this.needed(this.#wanted).some((layer) => layer.id === id);
        };
        await rest(isWanted).catch(notReady);
        await this.#prepareClips(later);
      }
    } finally {
      this.#preparing = false;
    }
  }

  /**
   * Sees to the clips there are now, unless nothing was drawn since the last time. A frame can mean
   * that others come up, or that the file of one is there that was not.
   */
  async #prepareClips(later: Map<string, WhatCanWait>): Promise<void> {
    while (this.#toPrepare !== undefined) {
      const seconds = this.#toPrepare;
      this.#toPrepare = undefined;
      for (const layer of this.needed(seconds)) {
        const rest = await this.#parts.prepare(layer, seconds).catch(notReady);
        if (rest) later.set(layer.id, rest);
      }
    }
  }
}
