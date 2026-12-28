import { TIME_TOLERANCE } from "@animaquill/core/view";
import type { FrameReader, TimedFrame } from "./cursor.ts";
import type { FrameBudget, FrameShare } from "./frame-budget.ts";

/** The frames from one key frame up to the next, by when they start, in order. */
export type Stretch = readonly number[];

/** A video to read backwards. */
export interface ReverseSource<Sample extends TimedFrame> {
  /** How far off the start of a frame can be, because the file only knows it so exactly. */
  rounding(): Promise<number>;
  /** When the first frame that can be decoded starts, if there is any. */
  first(): Promise<number | undefined>;
  /** The stretch with the last frame that starts before a moment. */
  stretchBefore(seconds: number): Promise<Stretch | undefined>;
  /**
   * The frames that start at these moments, forwards, and nothing decoded after the last of them.
   * Null, or the frame before once more, stands for one that did not come out of the decoder. As for
   * `FrameSource`, `return` during a `next` has to end that `next` early and close what it does not
   * hand out.
   */
  samples(times: readonly number[]): AsyncGenerator<Sample | null, void, unknown>;
}

/** A frame of its own memory, which keeps nothing of the decoder. */
export interface KeptFrame extends TimedFrame {
  readonly bytes: number;
}

/** A way to copy the frames that are kept. */
export interface Copying<Sample extends TimedFrame, Frame extends KeptFrame> {
  /** What a copy takes, as far as that is known before there is one. */
  readonly bytes: number;
  copy(sample: Sample): Frame | Promise<Frame>;
  /** Whether a frame will do that was copied in this way or in another one. */
  isGoodEnough(frame: Frame): boolean;
}

/** Room that a block leaves: for the frame that shows, and one of the next block. */
const SPARE = 2;
/** So many frames further back in a row are playing, not somebody looking for a place. */
const STEPS_TO_READ_AHEAD = 2;
/** As far as a read that is only being planned is taken to go, see `giveUpUnlessLeadsTo`. */
const NEAR_SECONDS = 2;
/** The last frames that showed stay, for somebody who goes a step the other way: so many at most, */
const MOST_PAST = 8;
/** and never more than this part of the room, because the blocks get smaller by them. */
const PAST_PART = 1 / 16;

/**
 * Who stays at a place may play from there. Where less than this is left to show, more gets read:
 * decoding a stretch can take that long, as from one key frame to the next it often is ten seconds,
 */
const SECONDS_TO_GO_ON = 2;
/** but only once they stayed for so long: the frame that was asked for comes first. */
const CALM_MS = 150;
/** So many frames are read ahead in one go, even where key frames are closer to each other. */
const LEAST_AHEAD = 30;

/** How many frames that showed may stay, with room for so many in all. */
const pastOf = (room: number): number => Math.min(Math.floor(room * PAST_PART), MOST_PAST);

/**
 * How many frames decoded in one go wait to be shown, with room for so many in all. A video with more
 * than that from one key frame to the next has some of them decoded more than once.
 */
export const framesThatWait = (room: number): number => Math.max(room - SPARE - pastOf(room), 1);

/** Frames next to each other, decoded in one go. */
interface Block<Frame> {
  /** It has all frames that start before here, down to its first one. */
  to: number;
  /** Where it was meant to start, once that is known. */
  from: number;
  readonly frames: Frame[];
  /** Nothing comes before it in the file. */
  first: boolean;
  /** Its first frames had to make room, so they have to be read again for whoever gets there. */
  cut: boolean;
  done: boolean;
  stopped: boolean;
  /** Somebody waits for its last frame, which matters more than keeping its first ones. */
  wanted: boolean;
  /** Ends the decoding. */
  end: (() => void) | undefined;
  reading: Promise<void>;
}

/** What a block has apart from the frames between its end and the key frame before that. */
interface Reach {
  /** Goes on to earlier key frames as long as it has no more frames than this in all. */
  readonly most?: number;
  /** So many frames after its end, as far as they decode along with the others. */
  readonly after?: number;
}

/** Down to where nothing is left to read. What never came out of the decoder would not come later. */
const bottomOf = <Frame extends TimedFrame>({ frames, from, to, cut }: Block<Frame>) =>
  cut ? (frames[0]?.timestamp ?? to) : from;

const isAtStart = ({ first, cut }: Block<unknown>) => first && !cut;

/**
 * Reads a video backwards. What shows at a moment is the last frame that starts *before* it, not at
 * it: played backwards, a stretch begins with its own last frame and not with the one after it.
 *
 * Frames only decode forwards from a key frame, so they come in blocks: from the key frame on, the
 * last ones kept and handed out from the end. As many as the budget has room for, and beginning at a
 * key frame wherever one is in reach, so that nothing decodes twice that does not have to. While a
 * block is used up, the ones before it decode: into the room that there is and that the used frames
 * leave, frame by frame, so all of them together never take more.
 *
 * The last frame of a block is the last to decode, and the first that somebody waits for. So the block
 * for a new place has no more than it takes to get there, and one that is read ahead has about as many
 * frames as there are to show in the meantime.
 *
 * Frames that are kept are copies. A decoder has only a few frames to write to, and stops for good
 * when they are all kept. How they are copied can change along the way, as when the preview gets
 * another quality: what is kept goes on being used where it will do, because to start over takes the
 * longest where decoding is slow, which is where the quality gets lowered.
 *
 * Has the same questions as `VideoCursor`. For moments that go forwards, that one is the right one:
 * this one only keeps a few frames that showed, so that a step the other way and back costs nothing.
 */
export class ReverseReader<
  Sample extends TimedFrame,
  Frame extends KeptFrame,
> implements FrameReader<Frame> {
  readonly #source: ReverseSource<Sample>;
  readonly #copyingNow: () => Copying<Sample, Frame>;
  #copying: Copying<Sample, Frame>;
  readonly #share: FrameShare;
  /** From the one that shows back. Only the last one can still be decoding. */
  readonly #blocks: Block<Frame>[] = [];
  /** Frames that showed, right after the first block, in order. They go first when room is short. */
  readonly #past: Frame[] = [];
  /** Until when the last of them shows. */
  #pastTo = 0;
  /** Reads that were stopped and still have something to close. */
  readonly #ending = new Set<Promise<void>>();
  /** Wakes the read that waits for room. */
  #wake: (() => void) | undefined;
  /** Where reading ahead failed. Trying again for every frame would not make it better. */
  #failedAhead: number | undefined;
  /** Reads ahead for somebody who stays. */
  #calm: ReturnType<typeof setTimeout> | undefined;
  #last: number | undefined;
  /** When the first frame of the file starts, and how far its times may be off, once it said so. */
  #first = Number.NEGATIVE_INFINITY;
  #rounding = 0;
  /** How often in a row it went a little further back. */
  #steps = 0;
  #cold = false;
  #queue: Promise<unknown> = Promise.resolve();
  #asked = 0;
  #aim = 0;
  /** Goes up when all questions so far are given up. */
  #round = 0;
  #closed = false;

  /** `copyingNow` says for each question how to copy from there on: the same one until that changes. */
  constructor(
    source: ReverseSource<Sample>,
    copyingNow: () => Copying<Sample, Frame>,
    budget: FrameBudget,
  ) {
    this.#source = source;
    this.#copyingNow = copyingNow;
    this.#copying = copyingNow();
    this.#share = budget.join(this.#copying.bytes, () => this.#fit());
  }

  /** Whether a frame had to wait for decoding from a key frame since this was last asked. */
  takeCold(): boolean {
    const cold = this.#cold;
    this.#cold = false;
    return cold;
  }

  /**
   * The last frame that starts before a moment, or the first one of the file when there is none. It
   * stays open until the next question. Nothing comes back for a question that was given up.
   */
  at(seconds: number): Promise<Frame | undefined> {
    if (this.#closed) return Promise.resolve(undefined);
    const round = this.#round;
    this.#aim = seconds;
    this.#asked += 1;
    const turn = this.#queue.then(async () => {
      try {
        return round === this.#round ? await this.#moveTo(seconds, round) : undefined;
      } finally {
        this.#asked -= 1;
      }
    });
    this.#queue = turn.catch(() => {});
    return turn;
  }

  /**
   * Gives up what is being read when it does not lead to this moment, see `VideoCursor`. What was
   * read before stays: it is as good as it was. Says whether it gave up.
   */
  giveUpUnlessLeadsTo(seconds: number | undefined): boolean {
    if (this.#asked === 0) return false;
    if (seconds !== undefined) {
      const [moment, aim] = [this.#momentOf(seconds), this.#momentOf(this.#aim)];
      const block = this.#blocks.at(-1);
      const to = block?.to ?? aim;
      const from = block && Number.isFinite(block.from) ? block.from : aim - NEAR_SECONDS;
      if (moment > from + TIME_TOLERANCE && moment <= to + TIME_TOLERANCE) return false;
    }
    this.#giveUp();
    return true;
  }

  /** Resolves once its frames and its decoder are given back. */
  async close(): Promise<void> {
    if (!this.#closed) {
      this.#closed = true;
      this.#noLongerCalm();
      this.#giveUp();
    }
    await this.#queue;
    this.#clear();
    await Promise.all(this.#ending);
    this.#share.leave();
  }

  #giveUp(): void {
    this.#round += 1;
    const block = this.#blocks.at(-1);
    if (block && !block.done) this.#stop(block);
  }

  /**
   * The moment that the frame for this one is the last before. One that starts a hair before this one,
   * where the file rounded it down, is the one at it. And before the first there is nothing to show
   * but that one.
   */
  #momentOf(seconds: number): number {
    return Math.max(seconds - this.#rounding, this.#first + 2 * TIME_TOLERANCE);
  }

  async #moveTo(seconds: number, round: number): Promise<Frame | undefined> {
    const first = await this.#source.first();
    if (first === undefined) return undefined;
    this.#first = first;
    this.#rounding = await this.#source.rounding();
    let moment = this.#momentOf(seconds);
    const further = this.#last !== undefined && moment < this.#last - TIME_TOLERANCE;
    if (further) this.#steps += 1;
    else if (moment !== this.#last) this.#steps = 0;
    // A clip that gets ready is asked for its first place again and again.
    if (moment !== this.#last) this.#noLongerCalm();
    const later = moment - (this.#last ?? moment);
    // Whoever takes steps forwards takes more of them, and each would decode from the key frame.
    const isStep = later > TIME_TOLERANCE && later < NEAR_SECONDS;
    this.#last = moment;
    this.#copyAsAsked();

    while (round === this.#round) {
      const block = this.#blocks[0];
      if (block?.done) this.#takeBack(block, moment);
      if (!block || moment > block.to + TIME_TOLERANCE) {
        this.#clear();
        this.#cold = true;
        // As many as there is room for now: it can have become less while an earlier one was read.
        this.#read(moment, { after: isStep ? this.#pastRoom : 0 });
        continue;
      }
      if (!block.done) {
        // On its way there, unless it starts only after it.
        if (moment <= block.from + TIME_TOLERANCE) {
          this.#clear();
          continue;
        }
        block.wanted = true;
        this.#wake?.();
        await block.reading;
        continue;
      }
      const shows = block.frames.findLastIndex(
        ({ timestamp }) => timestamp < moment - TIME_TOLERANCE,
      );
      const frame = block.frames[shows];
      if (frame) {
        this.#passBy(block, shows + 1);
        this.#readAhead();
        return frame;
      }
      // All of it is used up. Frames that were in the plan and never came are not waited for again.
      const isFirst = isAtStart(block);
      if (isFirst && block.frames.length === 0) return undefined;
      moment = Math.min(moment, bottomOf(block));
      this.#passBy(block, 0);
      this.#stop(block);
      if (isFirst) return undefined;
    }
    return undefined;
  }

  /** Copies as it is asked to from here on, and lets go of what it has where that will not do. */
  #copyAsAsked(): void {
    const copying = this.#copyingNow();
    if (copying !== this.#copying) {
      this.#copying = copying;
      this.#share.expect(copying.bytes);
      this.#wake?.();
    }
    const kept = [...this.#blocks.flatMap(({ frames }) => frames), ...this.#past];
    if (!kept.every((frame) => copying.isGoodEnough(frame))) this.#clear();
  }

  /** How many frames that showed may stay. */
  get #pastRoom(): number {
    return pastOf(this.#share.room);
  }

  /** The frames of the first block from this one on have shown. */
  #passBy(block: Block<Frame>, index: number): void {
    const used = block.frames.splice(index);
    if (!used[0]) return;
    if (this.#past.length === 0) this.#pastTo = block.to;
    block.to = used[0].timestamp;
    this.#past.unshift(...used);
    while (this.#past.length > this.#pastRoom) this.#forget();
  }

  /** Lets go of the frame that showed the longest ago. Says whether there was one. */
  #forget(): boolean {
    const frame = this.#past.pop();
    if (!frame) return false;
    this.#pastTo = frame.timestamp;
    this.#drop(frame);
    return true;
  }

  /** Puts frames that showed back into the first block, up to the one at a moment. */
  #takeBack(block: Block<Frame>, moment: number): void {
    if (moment > this.#pastTo + TIME_TOLERANCE) return;
    while (moment > block.to + TIME_TOLERANCE) {
      const frame = this.#past.shift();
      if (!frame) return;
      block.frames.push(frame);
      block.to = this.#past[0]?.timestamp ?? this.#pastTo;
    }
  }

  /** Sees to the frames before the ones there are, while people play or could start to. */
  #readAhead(): void {
    if (this.#closed) return;
    if (this.#steps >= STEPS_TO_READ_AHEAD) {
      this.#readBefore();
      return;
    }
    const [block, another] = this.#blocks;
    if (!block || another || block.to - bottomOf(block) >= SECONDS_TO_GO_ON) return;
    this.#calm ??= setTimeout(() => {
      this.#calm = undefined;
      this.#readBefore();
    }, CALM_MS);
  }

  #noLongerCalm(): void {
    clearTimeout(this.#calm);
    this.#calm = undefined;
  }

  /** Starts on the block before the ones there are. */
  #readBefore(): void {
    const last = this.#blocks.at(-1);
    if (!last?.done || isAtStart(last)) return;
    const to = bottomOf(last);
    if (to === this.#failedAhead) return;
    this.#read(to, { most: Math.max(this.#share.held, LEAST_AHEAD) });
  }

  #read(to: number, reach: Reach): void {
    const block: Block<Frame> = {
      to,
      from: Number.NEGATIVE_INFINITY,
      frames: [],
      first: false,
      cut: false,
      done: false,
      stopped: false,
      wanted: false,
      end: undefined,
      reading: Promise.resolve(),
    };
    this.#blocks.push(block);
    const reading = this.#fill(block, reach)
      .catch((error: unknown) => {
        if (block.stopped) return;
        this.#stop(block);
        // The next question starts over. One that nobody waits for fails for whoever needs it.
        if (block.wanted) throw error;
        this.#failedAhead = to;
      })
      .finally(() => this.#ending.delete(settled));
    const settled = reading.catch(() => {});
    this.#ending.add(settled);
    block.reading = reading;
    // Nobody may be waiting for it when it fails.
    reading.catch(() => {});
  }

  /** When the frames of a block that ends here start, and until when the last of them shows. */
  async #plan(to: number, { most = 0, after: ahead = 0 }: Reach) {
    const count = framesThatWait(this.#share.room);
    const last = to - TIME_TOLERANCE;
    const stretch = (await this.#source.stretchBefore(to)) ?? [];
    const own = stretch.filter((time) => time < last);
    if (own.length === 0) return undefined;
    // The last frame shows until the next one starts, also at moments after the one asked for. For
    // the last one of the stretch that is not known here, so it cannot be one of those ahead.
    const next = Math.min(own.length + ahead, Math.max(stretch.length - 1, own.length));
    const until = stretch[next] ?? to;
    const after = stretch.slice(own.length, next);
    if (own.length >= count) return { times: [...own.slice(-count), ...after], until };
    let times = own;
    const enough = Math.min(count, most);
    // More of them only as a whole: a part would decode everything before it, for nothing.
    while (times.length < enough) {
      const from = times[0] as number;
      const before = (await this.#source.stretchBefore(from)) ?? [];
      const isBefore = before.length > 0 && (before[0] as number) < from;
      if (!isBefore || times.length + before.length > enough) break;
      times = [...before, ...times];
    }
    return { times: [...times, ...after], until };
  }

  async #fill(block: Block<Frame>, reach: Reach): Promise<void> {
    const first = await this.#source.first();
    const plan = await this.#plan(block.to, reach);
    if (block.stopped) return;
    if (!plan) {
      block.first = true;
      block.done = true;
      return;
    }
    block.from = plan.times[0] as number;
    block.to = plan.until;
    block.first = first !== undefined && block.from <= first + TIME_TOLERANCE;
    const samples = this.#source.samples(plan.times);
    let last = Number.NEGATIVE_INFINITY;
    /** How many are still to come. */
    let left = plan.times.length;
    block.end = () => void samples.return();
    try {
      for (;;) {
        const { value: sample, done } = await samples.next();
        if (done) break;
        left -= 1;
        if (!sample) continue;
        try {
          const { timestamp } = sample;
          if (block.stopped) break;
          const isNew = timestamp > last + TIME_TOLERANCE;
          if (!isNew || timestamp < block.from - TIME_TOLERANCE) continue;
          last = timestamp;
          // There is less room than when it was planned, as where copies turn out larger than thought.
          // This one would have to go again before the last one is there, so it does not even get one.
          if (left >= Math.max(this.#share.room - SPARE, 1)) {
            block.cut = true;
            while (this.#shorten(block));
            continue;
          }
          await this.#keep(block, sample);
        } finally {
          sample.close();
        }
      }
    } finally {
      block.end = undefined;
      await samples.return();
    }
    if (block.stopped) return;
    block.done = true;
    if (this.#blocks[0] !== block) this.#readAhead();
  }

  async #keep(block: Block<Frame>, sample: Sample): Promise<void> {
    while (!block.stopped && this.#share.isFull) {
      // Its own first ones make room: the last one is what somebody waits for.
      if (block.wanted && (this.#forget() || this.#shorten(block))) continue;
      await new Promise<void>((resolve) => (this.#wake = resolve));
    }
    if (block.stopped) return;
    const copying = this.#copying;
    // Its room is taken before there is any of it.
    const { bytes } = this.#share;
    this.#share.keep(bytes);
    let frame: Frame;
    try {
      frame = await copying.copy(sample);
    } catch (error) {
      this.#share.letGo(bytes);
      this.#wake?.();
      throw error;
    }
    this.#share.letGo(bytes);
    this.#share.keep(frame.bytes);
    // The next ones are taken to be as large, where this one turned out larger than thought.
    if (copying === this.#copying) this.#share.expect(Math.max(this.#share.bytes, frame.bytes));
    if (block.stopped) {
      this.#drop(frame);
      return;
    }
    block.frames.push(frame);
    // There may be less room than when the copy began.
    this.#fit();
  }

  /** Lets go of what is too much since there is less room: what would show last goes first. */
  #fit(): void {
    while (this.#share.isOver) {
      if (this.#forget()) continue;
      const block = this.#blocks.at(-1);
      // The frame that shows stays, whatever there is room for.
      if (!block || (block === this.#blocks[0] && block.frames.length <= 1)) break;
      this.#shorten(block);
      // Without any it would pass for one that is used up, and its frames would never show.
      if (block.frames.length === 0) this.#stop(block);
    }
    this.#wake?.();
  }

  /** Lets go of the first frame of a block. Says whether there was one. */
  #shorten(block: Block<Frame>): boolean {
    const frame = block.frames.shift();
    if (!frame) return false;
    block.cut = true;
    this.#drop(frame);
    return true;
  }

  #drop(frame: Frame): void {
    this.#share.letGo(frame.bytes);
    frame.close();
    this.#wake?.();
  }

  #stop(block: Block<Frame>): void {
    block.stopped = true;
    const index = this.#blocks.indexOf(block);
    if (index >= 0) this.#blocks.splice(index, 1);
    for (const frame of block.frames.splice(0)) this.#drop(frame);
    block.end?.();
    this.#wake?.();
  }

  #clear(): void {
    for (let last = this.#blocks.at(-1); last; last = this.#blocks.at(-1)) this.#stop(last);
    while (this.#forget());
  }
}
