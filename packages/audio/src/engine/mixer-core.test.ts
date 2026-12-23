import type { MixPlan } from "@animaquill/core";
import { describe, expect, it } from "vitest";
import { BLOCK, MixEngine } from "./engine.ts";
import { MixerCore, type MixerReport } from "./mixer-core.ts";
import { MIX_RATE } from "./resample.ts";
import type { DecodedChunk } from "./samples.ts";
import { chunksOf, planOf, sound, storeOf, track } from "./test-support.ts";

/**
 * Playing from the middle, and again after stopping, against the export: the effects have to
 * remember what came before, however long working that out takes and whenever the samples come.
 */

const still = (value: number) => ({ kind: "still" as const, value });
const LIMITED = { gain: 1, limit: { ceiling: -1 } };
/** As far as a mix from the middle may be from the export: −96 dBFS. */
const CLOSE = 2 ** -16;

/** One track with a reverb. */
const reverbPlan = (decay: number): MixPlan => ({
  ...planOf(
    [sound({ end: 30 })],
    [
      track({
        effects: [{ id: "r", type: "reverb", params: { mix: still(0.6), decay: still(decay) } }],
      }),
    ],
  ),
  master: LIMITED,
});

/** Half a second of sound from `from` seconds on, and silence elsewhere: later only its tail sounds. */
const burstAt = (from: number, seconds: number) =>
  chunksOf({
    frames: seconds * MIX_RATE,
    value: (frame) => {
      const at = frame - from * MIX_RATE;
      if (at < 0 || at >= MIX_RATE / 2) return 0;
      return 0.7 * Math.sin(at * 0.03) + 0.2 * Math.sin(at * 0.21);
    },
  });

function exported(plan: MixPlan, chunks: readonly DecodedChunk[], seconds: number) {
  const store = storeOf(chunks);
  const left = new Float32Array(Math.round(seconds * MIX_RATE));
  new MixEngine(plan, () => store).render(0, left.length, left, new Float32Array(left.length));
  return left;
}

/** The mixer as the audio thread runs it, a quantum at a time, fed as the page feeds it. */
class Preview {
  readonly reports: MixerReport[] = [];
  readonly core = new MixerCore((report) => this.reports.push(report), MIX_RATE);
  #frame = 0;
  #run = 0;
  #first = 0;

  play(plan: MixPlan, seconds: number, goesOn = false): void {
    this.#run += 1;
    this.#first = Math.round(seconds * MIX_RATE) - this.#frame;
    this.core.receive({
      kind: "play",
      run: this.#run,
      plan,
      frame: this.#frame,
      sample: Math.round(seconds * MIX_RATE),
      rate: 1,
      goesOn,
    });
  }

  open(): void {
    this.core.receive({ kind: "open", run: this.#run, id: "s" });
  }

  feed(chunks: readonly DecodedChunk[]): void {
    this.open();
    for (const chunk of chunks) {
      this.core.receive({
        ...chunk,
        kind: "chunk",
        run: this.#run,
        id: "s",
        channels: chunk.channels.map((channel) => channel.slice()),
        since: chunk.start,
      });
    }
  }

  end(): void {
    this.core.receive({ kind: "end", run: this.#run, id: "s", frame: 0 });
  }

  /** The left side of `count` quanta, each with its first sample on the timeline. */
  quanta(count: number): { sample: number; left: Float32Array }[] {
    return Array.from({ length: count }, () => {
      const left = new Float32Array(BLOCK);
      this.core.process(this.#frame, left, new Float32Array(BLOCK));
      const sample = this.#first + this.#frame;
      this.#frame += BLOCK;
      return { sample, left };
    });
  }
}

type Quanta = ReturnType<Preview["quanta"]>;
const silent = ({ left }: Quanta[number]) => left.every((value) => value === 0);

/**
 * How many quanta were silent at the start, how far those after are from the export, and how loud
 * they are, so that being close says something.
 */
function compared(quanta: Quanta, want: Float32Array) {
  const first = quanta.findIndex((quantum) => !silent(quantum));
  if (first < 0) return { late: quanta.length, most: Number.POSITIVE_INFINITY, peak: 0 };
  let most = 0;
  let peak = 0;
  for (const { sample, left } of quanta.slice(first)) {
    for (const [index, value] of left.entries()) {
      most = Math.max(most, Math.abs(value - (want[sample + index] ?? 0)));
      peak = Math.max(peak, Math.abs(value));
    }
  }
  return { late: first, most, peak };
}

/** Quanta it may take to get ready: a second and a half, for a busy machine. */
const READY = 560;

describe("playing from the middle of a tail", () => {
  it(
    "keeps what effects have yet to take in, however long getting ready takes",
    { timeout: 60_000 },
    () => {
      // Three seconds of decay take far longer than the 85 ms between two times it lets go of
      // samples, which it used to do up to half a second before the playhead.
      const plan = reverbPlan(3);
      const chunks = burstAt(5, 12);
      const preview = new Preview();
      preview.play(plan, 6);
      preview.feed(chunks);
      const { late, most, peak } = compared(preview.quanta(READY + 100), exported(plan, chunks, 8));
      expect(late).toBeLessThan(READY);
      expect(most).toBeLessThanOrEqual(CLOSE);
      expect(peak).toBeGreaterThan(100 * CLOSE);
      expect(preview.reports.filter((each) => each.kind === "late" && each.id === "s")).toEqual([]);
    },
  );

  it("waits for a sound whose file is still being opened", { timeout: 60_000 }, () => {
    const plan = reverbPlan(0.8);
    const chunks = burstAt(1, 8);
    const preview = new Preview();
    preview.play(plan, 1.6);
    const before = preview.quanta(20);
    expect(before.every(silent)).toBe(true);
    preview.feed(chunks);
    const { late, most, peak } = compared(preview.quanta(READY + 100), exported(plan, chunks, 4));
    expect(late).toBeLessThan(READY);
    expect(most).toBeLessThanOrEqual(CLOSE);
    expect(peak).toBeGreaterThan(100 * CLOSE);
  });

  it("does not wait for a sound that has no file, and takes it when it comes after all", () => {
    // The sound that is missing is on a track of its own, and another one plays.
    const chunks = chunksOf({ frames: 8 * MIX_RATE });
    const reverb = reverbPlan(0.3);
    const plan: MixPlan = {
      ...reverb,
      sounds: [sound({ end: 30 }), sound({ id: "gone", end: 30 })],
    };
    const lateOf = (told: boolean) => {
      const preview = new Preview();
      preview.play(plan, 2);
      preview.feed(chunks);
      if (told) preview.core.receive({ kind: "end", run: 1, id: "gone", frame: 0 });
      return preview.quanta(READY).findIndex((quantum) => !silent(quantum));
    };
    // About half a second is the most it waits when nobody says.
    expect(lateOf(false)).toBeGreaterThanOrEqual(190);
    expect(lateOf(true)).toBeLessThan(150);

    const alone: MixPlan = { ...planOf([sound({ end: 30 })]), master: LIMITED };
    const preview = new Preview();
    preview.play(alone, 2);
    preview.end();
    expect(preview.quanta(20).every(silent)).toBe(true);
    preview.feed(chunks);
    expect(preview.quanta(20).some((quantum) => !silent(quantum))).toBe(true);
  });
});

describe("playing again", () => {
  it("has nothing of what it gave out before: a muted track is silent at once", () => {
    const plan: MixPlan = { ...planOf([sound({ end: 30 })]), master: LIMITED };
    const chunks = chunksOf({ frames: 4 * MIX_RATE });
    const preview = new Preview();
    preview.play(plan, 1);
    preview.feed(chunks);
    expect(preview.quanta(100).every(silent)).toBe(false);
    preview.core.receive({ kind: "stop" });
    // From a little before where it stopped, which it still had.
    const again = 1 + (100 * BLOCK) / MIX_RATE - 0.05;
    preview.play({ ...plan, tracks: [track({ muted: true })] }, again);
    preview.feed(chunks);
    expect(preview.quanta(100).every(silent)).toBe(true);
  });

  it("has effects remember nothing of what played before", () => {
    const plan = reverbPlan(0.8);
    const chunks = burstAt(1, 8);
    const preview = new Preview();
    // The sound comes at once, and its tail is still ringing when it stops.
    preview.play({ ...plan, sounds: [sound({ end: 30, offset: 1 })] }, 0);
    preview.feed(chunks);
    expect(preview.quanta(200).every(silent)).toBe(false);
    preview.core.receive({ kind: "stop" });
    // Now it comes a second later: until then it is silent.
    preview.play(plan, 0.6);
    preview.feed(chunks);
    const { late, most, peak } = compared(preview.quanta(READY), exported(plan, chunks, 4));
    expect(late).toBeLessThan(READY);
    expect(most).toBeLessThanOrEqual(CLOSE);
    expect(peak).toBeGreaterThan(100 * CLOSE);
  });
});

describe("going on where it was", () => {
  const SECONDS = 7;
  const chunks = chunksOf({ frames: SECONDS * MIX_RATE });
  /** Plays from the start for `quanta`, stops, and goes on `apart` quanta from there. */
  const resumed = (decay: number, quanta: number, apart: number) => {
    const preview = new Preview();
    const plan = reverbPlan(decay);
    preview.play(plan, 0);
    preview.feed(chunks);
    preview.quanta(quanta);
    preview.core.receive({ kind: "stop" });
    preview.quanta(10);
    preview.play(plan, ((quanta + apart) * BLOCK) / MIX_RATE, true);
    preview.feed(chunks);
    return { preview, plan };
  };

  it(
    "sounds at once after a pause, as the export, however long effects remember",
    { timeout: 60_000 },
    () => {
      for (const apart of [0, 20]) {
        const { preview, plan } = resumed(10, 400, apart);
        const { late, most, peak } = compared(preview.quanta(100), exported(plan, chunks, 2));
        // Two blocks a quantum at least, to get over a little further on.
        expect(late, `${apart}`).toBeLessThanOrEqual(apart);
        expect(most, `${apart}`).toBeLessThanOrEqual(CLOSE);
        expect(peak, `${apart}`).toBeGreaterThan(100 * CLOSE);
      }
    },
  );

  it("waits for the file to be opened again, so that effects miss nothing", () => {
    const preview = new Preview();
    const plan = reverbPlan(10);
    preview.play(plan, 0);
    preview.feed(chunks);
    preview.quanta(400);
    preview.core.receive({ kind: "stop" });
    preview.play(plan, (400 * BLOCK) / MIX_RATE, true);
    const before = preview.quanta(15);
    expect(before.every(silent)).toBe(true);
    preview.feed(chunks);
    const { late, most } = compared(preview.quanta(100), exported(plan, chunks, 2));
    expect(late).toBeLessThanOrEqual(15);
    expect(most).toBeLessThanOrEqual(CLOSE);
  });

  it("sounds at once from a little earlier too, and is the export before long", () => {
    const { preview, plan } = resumed(0.3, 400, -20);
    const quanta = preview.quanta(1200);
    const want = exported(plan, chunks, 5);
    const { late, peak } = compared(quanta.slice(0, 50), want);
    expect(late).toBeLessThanOrEqual(3);
    // Not much louder than it should be, for what effects took in twice.
    expect(peak).toBeLessThan(1);
    expect(compared(quanta.slice(1000), want).most).toBeLessThanOrEqual(CLOSE);
  });

  it("works out what effects remember when it goes on elsewhere", { timeout: 60_000 }, () => {
    for (const apart of [-200, 200]) {
      const { preview, plan } = resumed(0.8, 400, apart);
      const { late, most } = compared(preview.quanta(READY), exported(plan, chunks, 4));
      expect(late, `${apart}`).toBeLessThan(READY);
      expect(most, `${apart}`).toBeLessThanOrEqual(CLOSE);
    }
  });
});
