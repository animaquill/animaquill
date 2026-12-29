import type { MixPlan, MixSound } from "@animaquill/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MixerCore, type MixerMessage, type MixerReport } from "./engine/mixer-core.ts";
import { MIX_RATE } from "./engine/resample.ts";
import type { DecodedChunk } from "./engine/samples.ts";
import { chunksOf, inFile, planOf, sound, track } from "./engine/test-support.ts";
import { PlaybackAudio, type PitchKeeper, type PlaybackAudioOptions } from "./index.ts";
import type { MixerNode } from "./mixer.ts";
import { serveDecoder } from "./engine/decode-port.ts";
import type { MixPort } from "./mix-port.ts";
import { Decoder } from "./time/reader-port.ts";

const QUANTUM = 128;
const sampleOf = (seconds: number) => Math.round(seconds * MIX_RATE);
const f32 = Math.fround;
/** Four seconds of a file, in chunks of a tenth of a second. */
const FILE = chunksOf({ frames: 4 * MIX_RATE, size: MIX_RATE / 10 });

function fakeContext(latency = 0) {
  return {
    state: "running" as AudioContextState,
    currentTime: 10,
    sampleRate: MIX_RATE,
    outputLatency: latency,
    baseLatency: 0,
    destination: { name: "speakers" },
    resume: async () => {},
    close: async () => {},
  };
}

/**
 * The mixer of the audio thread, run right here: `quanta` plays some, as the audio thread would,
 * and `heard` has what the engine gave, by sample of the timeline.
 */
function fakeMixer(context: ReturnType<typeof fakeContext>) {
  const handlers: ((report: MixerReport) => void)[] = [];
  const broken: ((message: string) => void)[] = [];
  const sent: MixerMessage[] = [];
  const heard = new Map<number, [number, number]>();
  const core = new MixerCore((report) => {
    if (report.kind === "captured") {
      for (let index = 0; index < report.left.length; index += 1) {
        const at = report.sample + index * report.rate;
        heard.set(at, [report.left[index] ?? 0, report.right[index] ?? 0]);
      }
    }
    for (const handler of handlers) handler(report);
  }, MIX_RATE);
  core.receive({ kind: "capture", on: true });
  const output = {
    to: undefined as unknown,
    connect(to: unknown) {
      output.to = to;
    },
    disconnect() {
      output.to = undefined;
    },
  };
  const node: MixerNode = {
    output: output as unknown as AudioNode,
    send(message, transfer = []) {
      // As through a port: samples that are handed over are gone from where they were.
      const there = structuredClone(message, { transfer });
      sent.push(there);
      core.receive(there);
    },
    listen: (handler) => handlers.push(handler),
    onFailure: (handler) => broken.push(handler),
  };
  /** Breaks down, as when the processor in the audio thread throws. */
  const fail = () => {
    for (const handler of broken) handler("no number");
  };
  const left = new Float32Array(QUANTUM);
  const right = new Float32Array(QUANTUM);
  /** Plays for `seconds` of the context, a quantum at a time, and lets its clock go on. */
  let frame = Math.round(context.currentTime * MIX_RATE);
  let until = frame;
  const quanta = (seconds: number) => {
    until += seconds * MIX_RATE;
    while (frame + QUANTUM <= until + 1e-6) {
      core.process(frame, left, right);
      frame += QUANTUM;
    }
    context.currentTime = until / MIX_RATE;
  };
  return { node, output, sent, heard, quanta, fail };
}

function setup(
  options: {
    latency?: number;
    chunks?: readonly DecodedChunk[];
    file?: boolean;
    /** Says whether the file is here by now. */
    arrived?: () => boolean;
    /** Holds the file back until it resolves. */
    found?: Promise<void>;
    /** How many milliseconds it takes to find a file. */
    finding?: number;
    /** Holds reading back until it resolves. */
    gate?: Promise<void>;
    keepPitch?: PlaybackAudioOptions["keepPitch"];
    mixer?: "fails";
    decoder?: PlaybackAudioOptions["decoder"];
  } = {},
) {
  const context = fakeContext(options.latency);
  const mixer = fakeMixer(context);
  /** The mixers made so far, the last of them playing. */
  const mixers = [mixer];
  let made = 0;
  let wall = 0;
  const read = vi.fn(async function* (_file: Blob, from: number, to: number) {
    await options.gate;
    for (const chunk of options.chunks ?? FILE) {
      const start = chunk.start / chunk.rate;
      const end = start + (chunk.channels[0]?.length ?? 0) / chunk.rate;
      if (end > from && start < to) {
        // Each its own copy: what goes to the mixer is handed over.
        yield { ...chunk, channels: chunk.channels.map((channel) => channel.slice()) };
      }
    }
  });
  const onProblem = vi.fn();
  const onNoMixer = vi.fn();
  const notes: [string, Readonly<Record<string, string | number>>][] = [];
  /** The files it looked for, in order. */
  const looked: string[] = [];
  const audio = new PlaybackAudio({
    fileOf: async (file) => {
      looked.push(file);
      await options.found;
      if (options.finding) await new Promise((done) => setTimeout(done, options.finding));
      if (options.arrived) return options.arrived() ? new Blob() : undefined;
      return options.file === false ? undefined : new Blob();
    },
    onProblem,
    onNoMixer,
    read,
    createContext: () => context as unknown as AudioContext,
    wallClock: () => wall,
    onNote: (kind, data) => notes.push([kind, data]),
    mixer: async () => {
      if (options.mixer === "fails") throw new Error("no worklets");
      made += 1;
      if (made === 1) return mixer.node;
      const next = fakeMixer(context);
      mixers.push(next);
      return next.node;
    },
    ...(options.keepPitch && { keepPitch: options.keepPitch }),
    ...(options.decoder && { decoder: options.decoder }),
  });
  /** A while of playing: the timers go off, and the mixer plays. */
  const pass = async (ms: number) => {
    for (let done = 0; done < ms; done += 10) {
      wall += 10;
      await vi.advanceTimersByTimeAsync(10);
      const clock = context.currentTime;
      for (const each of mixers) {
        context.currentTime = clock;
        each.quanta(0.01);
      }
    }
  };
  const walk = (ms: number) => {
    wall += ms;
  };
  return {
    context,
    ...mixer,
    mixers,
    audio,
    read,
    looked,
    onProblem,
    onNoMixer,
    notes,
    pass,
    walk,
  };
}

/** What the engine gives at a sample of the timeline for a sound with all of its file. */
const want = (played: MixSound, sample: number, gain = played.gain) =>
  f32(
    f32(inFile(Math.round((sample / MIX_RATE - played.start + played.offset) * MIX_RATE))) * gain,
  );

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the clock", () => {
  it("goes by the wall until there is sound", () => {
    const { audio, walk } = setup();
    const start = audio.now();
    walk(250);
    expect(audio.now() - start).toBe(250);
  });

  it("goes by the sound once it runs, however the wall behaves", () => {
    const { audio, context, walk } = setup();
    audio.play(planOf([]), 0, audio.now());
    const start = audio.now();
    context.currentTime += 0.5;
    walk(9000);
    expect(audio.now() - start).toBeCloseTo(500);
  });

  it("carries on by the wall when sound gets suspended, without a jump", () => {
    const { audio, context, walk } = setup();
    audio.play(planOf([]), 0, audio.now());
    const start = audio.now();
    context.state = "suspended";
    walk(100);
    expect(audio.now() - start).toBeCloseTo(100);
    context.currentTime += 50;
    context.state = "running";
    expect(audio.now() - start).toBeCloseTo(100);
    context.currentTime += 0.1;
    expect(audio.now() - start).toBeCloseTo(200);
  });

  it("keeps going when a browser has no audio at all", () => {
    const fail = () => {
      throw new Error("no audio");
    };
    let wall = 0;
    const audio = new PlaybackAudio({
      fileOf: async () => undefined,
      onProblem() {},
      createContext: fail,
      wallClock: () => wall,
    });
    audio.play(planOf([sound()]), 0, audio.now());
    const start = audio.now();
    wall += 40;
    expect(audio.now() - start).toBe(40);
  });

  it("keeps going when the mixer cannot start, and says so", async () => {
    const { audio, notes, pass, onNoMixer } = setup({ mixer: "fails" });
    audio.play(planOf([sound()]), 0, audio.now());
    const start = audio.now();
    await pass(100);
    // The clock of the context, which goes by quanta.
    expect(audio.now() - start).toBeCloseTo(100, -1);
    expect(notes.map(([kind]) => kind)).toContain("audio.no-mixer");
    // People hear nothing, so they are told, once.
    expect(onNoMixer).toHaveBeenCalledTimes(1);
    audio.play(planOf([sound()]), 0, audio.now());
    await pass(50);
    expect(onNoMixer).toHaveBeenCalledTimes(1);
    expect(onNoMixer).toHaveBeenCalledWith("start");
    audio.stop();
  });

  it("goes on without sound when the mixer breaks down, says so, and has a new one next time", async () => {
    const { audio, mixers, fail, notes, pass, onNoMixer } = setup();
    const levels = vi.fn();
    audio.listenLevels(levels);
    const played = sound({ end: 4 });
    audio.play(planOf([played]), 0, audio.now());
    await pass(200);
    fail();
    expect(onNoMixer).toHaveBeenCalledTimes(1);
    expect(onNoMixer).toHaveBeenCalledWith("stopped");
    expect(notes.map(([kind]) => kind)).toContain("audio.mixer-stopped");
    // The meters drop.
    expect(levels).toHaveBeenLastCalledWith(undefined);
    const start = audio.now();
    await pass(100);
    expect(audio.now() - start).toBeCloseTo(100, -1);
    expect(mixers).toHaveLength(1);

    audio.stop();
    audio.play(planOf([played]), 1, audio.now());
    await pass(300);
    expect(mixers).toHaveLength(2);
    const at = sampleOf(1.1);
    expect(mixers[1]?.heard.get(at)?.[0]).toBe(want(played, at));
    // One that broke down before is not heard of again.
    fail();
    expect(onNoMixer).toHaveBeenCalledTimes(1);
    audio.stop();
  });

  it("tells the mixer not to wait for a file that is not there, or cannot be read", async () => {
    const missing = setup({ file: false });
    missing.audio.play(planOf([sound()]), 0, missing.audio.now());
    await missing.pass(50);
    expect(missing.sent).toContainEqual(
      expect.objectContaining({ kind: "end", id: "s", frame: 0 }),
    );
    missing.audio.stop();
    const unread = setup({ gate: Promise.reject(new Error("not a sound")) });
    unread.audio.play(planOf([sound()]), 0, unread.audio.now());
    await unread.pass(50);
    expect(unread.sent).toContainEqual(expect.objectContaining({ kind: "end", id: "s", frame: 0 }));
    expect(unread.onProblem).toHaveBeenCalledTimes(1);
    unread.audio.stop();
  });
});

describe("playing", () => {
  it("plays the file at its place, from its offset, with the gains of clip and track", async () => {
    const { audio, heard, pass, sent } = setup();
    const played = sound({ start: 0.5, end: 1.5, offset: 0.25, gain: 0.5 });
    audio.play(planOf([played], [track({ gain: 0.5 })]), 0, audio.now());
    await pass(1800);
    expect(sent[0]).toMatchObject({ kind: "play", frame: 480_000, sample: 0, rate: 1 });
    for (const at of [0, 23_999, 72_000, 80_000]) expect(heard.get(at)).toEqual([0, 0]);
    for (const at of [24_000, 40_000, 71_999]) {
      expect(heard.get(at)?.[0]).toBe(f32(want(played, at) * 0.5));
    }
    audio.stop();
  });

  it("goes on where it was after a change while playing, and after a pause without one", async () => {
    const { audio, sent, pass } = setup();
    const plan = () => planOf([sound({ end: 3 })]);
    const cut = planOf([sound({ end: 2 })]);
    audio.play(plan(), 0, audio.now());
    await pass(100);
    audio.play(cut, 0.1, audio.now());
    await pass(100);
    audio.stop();
    await pass(50);
    audio.play(planOf([sound({ end: 2 })]), 0.2, audio.now());
    await pass(100);
    audio.stop();
    // Changed during the pause, and stopped again before the mixer heard of it.
    audio.play(plan(), 0.3, audio.now());
    audio.play(plan(), 0.3, audio.now());
    await pass(50);
    audio.stop();
    const plays = sent.flatMap((each) => (each.kind === "play" ? [each.goesOn] : []));
    expect(plays).toEqual([false, true, true, false]);
  });

  it("reads the file from the place where the clip starts, up to where it ends", async () => {
    const { audio, read, pass } = setup();
    audio.play(planOf([sound({ start: 5, end: 6.5, offset: 1 })]), 5, audio.now());
    await pass(50);
    // A little around it, for resampling.
    expect(read.mock.calls[0]?.slice(1)).toEqual([0.99, 2.51]);
    audio.stop();
  });

  it("starts in the middle of a clip that is already going", async () => {
    const { audio, heard, pass, sent } = setup();
    const played = sound({ end: 3 });
    audio.play(planOf([played]), 1.25, audio.now());
    await pass(300);
    expect(sent[0]).toMatchObject({ kind: "play", sample: 60_000 });
    expect(heard.get(60_000)?.[0]).toBe(want(played, 60_000));
    expect(heard.has(59_999)).toBe(false);
    audio.stop();
  });

  it("leaves out what has passed when decoding is late, says so, and stays in step", async () => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { audio, heard, pass, notes } = setup({ gate });
    const played = sound({ end: 3 });
    audio.play(planOf([played]), 0, audio.now());
    await pass(300);
    open();
    await pass(200);
    expect(heard.get(10_000)).toEqual([0, 0]);
    expect(heard.get(20_000)?.[0]).toBe(want(played, 20_000));
    const late = notes.find(([kind]) => kind === "audio.late");
    expect(late?.[1]).toMatchObject({ seconds: 0 });
    expect(Number(late?.[1].ms)).toBeGreaterThan(250);
    audio.stop();
  });

  it("says nothing is late for a clip that starts past the end of its file", async () => {
    const { audio, pass, notes } = setup();
    audio.play(planOf([sound({ end: 3, offset: 10 })]), 0, audio.now());
    await pass(300);
    // What was late is said once it is there again, or when playing stops.
    audio.stop();
    expect(notes.filter(([kind]) => kind === "audio.late")).toEqual([]);
  });

  it("plays sound earlier by what the device takes", async () => {
    const { audio, pass, sent } = setup({ latency: 0.1 });
    audio.play(planOf([sound()]), 0, audio.now());
    await pass(20);
    expect(sent[0]).toMatchObject({ kind: "play", frame: (10 - 0.1) * MIX_RATE, sample: 0 });
    audio.stop();
  });

  it("does not read a sound that is still far away, or that lies before the playhead", async () => {
    const { audio, read, pass } = setup();
    audio.play(planOf([sound({ start: 30, end: 31 }), sound({ id: "b", end: 2 })]), 5, audio.now());
    await pass(100);
    expect(read).not.toHaveBeenCalled();
    audio.stop();
  });

  it("has short pieces that follow on each other in time on a page that finds files slowly", async () => {
    const { audio, heard, pass } = setup({ finding: 2500 });
    const pieces = [0, 1, 2, 3, 4, 5].map((start) =>
      sound({ id: `piece ${start}`, start, end: start + 1, offset: start % 3, file: `f${start}` }),
    );
    audio.play(planOf(pieces), 0, audio.now());
    await pass(6000);
    // The first ones play while they are looked for.
    for (const piece of pieces.slice(3)) {
      const first = sampleOf(piece.start) + 64;
      for (let at = first; at < first + MIX_RATE - 128; at += 101) {
        expect(heard.get(at)?.[0]).toBe(want(piece, at));
      }
    }
    audio.stop();
  });

  it("finds the file of a sound cut into pieces once, however long that takes", async () => {
    // Longer than a piece lasts after it was opened: looked for one by one, none would be in time.
    const { audio, heard, looked, pass } = setup({ finding: 4500 });
    const pieces = [0, 1, 2, 3, 4, 5, 6].map((start) =>
      sound({ id: `piece ${start}`, start, end: start + 1, offset: start % 3 }),
    );
    audio.play(planOf(pieces), 0, audio.now());
    await pass(7000);
    for (const piece of pieces.slice(5)) {
      const first = sampleOf(piece.start) + 64;
      for (let at = first; at < first + MIX_RATE - 128; at += 101) {
        expect(heard.get(at)?.[0]).toBe(want(piece, at));
      }
    }
    // Nor when it plays again.
    audio.stop();
    audio.play(planOf(pieces), 0, audio.now());
    await pass(100);
    expect(looked).toEqual(["f"]);
    audio.stop();
  });

  it("looks again for a file that was not there, or could not be read", async () => {
    const pieces = [sound({ id: "a" }), sound({ id: "b", start: 5, end: 6 })];
    const played = sampleOf(5.5);
    let isHere = false;
    const missing = setup({ arrived: () => isHere });
    missing.audio.play(planOf(pieces), 0, missing.audio.now());
    await missing.pass(500);
    expect(missing.onProblem).toHaveBeenCalledTimes(1);
    isHere = true;
    await missing.pass(5500);
    expect(missing.looked).toEqual(["f", "f"]);
    expect(missing.heard.get(played)?.[0]).toBe(want(pieces[1] as MixSound, played));
    missing.audio.stop();

    const unread = setup();
    unread.read.mockImplementationOnce(async function* () {
      yield* [];
      throw new Error("gone from the disk");
    });
    unread.audio.play(planOf(pieces), 0, unread.audio.now());
    await unread.pass(6000);
    expect(unread.looked).toEqual(["f", "f"]);
    expect(unread.heard.get(played)?.[0]).toBe(want(pieces[1] as MixSound, played));
    unread.audio.stop();
  });

  it("does not hold on to files that are not in what plays any more", async () => {
    const { audio, looked, pass } = setup();
    const plans = ["one", "two", "one"].map((file) => planOf([sound({ file })]));
    for (const plan of plans) {
      audio.play(plan, 0, audio.now());
      await pass(50);
    }
    expect(looked).toEqual(["one", "two", "one"]);
    audio.stop();
  });

  it("does not open many short sounds far ahead, unless the page draws slowly", async () => {
    const tracks = [0, 1, 2, 3, 4, 5, 6, 7].map((id) => track({ id: `track ${id}` }));
    const pieces = tracks.flatMap(({ id }) =>
      Array.from({ length: 40 }, (_, at) =>
        sound({ id: `${id}, ${at}`, track: id, start: at / 2, end: (at + 1) / 2 }),
      ),
    );
    for (const rate of [1, 4]) {
      const { audio, read, pass, walk } = setup();
      audio.play(planOf(pieces, tracks), 0, audio.now(), rate);
      await pass(20);
      // All that begin within a second, whatever the speed, and none of the others.
      expect(read).toHaveBeenCalledTimes(tracks.length * (2 * rate + 1));
      // It got to look again only now.
      walk(400);
      await pass(100);
      expect(read).toHaveBeenCalledTimes(tracks.length * (2 * 3 * rate + 1));
      audio.stop();
    }
  });

  it("goes quiet at once when stopped", async () => {
    const { audio, heard, pass, quanta } = setup();
    audio.play(planOf([sound({ end: 3 })]), 0, audio.now());
    await pass(200);
    audio.stop();
    heard.clear();
    quanta(0.1);
    expect([...heard.values()].every(([left]) => left === 0)).toBe(true);
  });

  it("says so when a file is gone, and the clock goes on", async () => {
    const { audio, onProblem, walk, pass } = setup({ file: false });
    audio.play(planOf([sound()]), 0, audio.now());
    await pass(20);
    expect(onProblem).toHaveBeenCalledWith("f");
    const start = audio.now();
    walk(10);
    expect(audio.now()).toBeGreaterThanOrEqual(start);
    audio.stop();
  });

  it("says nothing of a file gone on a track that is not heard", async () => {
    const { audio, onProblem, pass } = setup({ file: false });
    audio.play(planOf([sound()], [track({ muted: true })]), 0, audio.now());
    await pass(20);
    expect(onProblem).not.toHaveBeenCalled();
    audio.stop();
  });
});

describe("a sound that code is still making", () => {
  const made = (changes: Partial<MixSound> = {}) => sound({ made: true, end: 10, ...changes });
  const long = chunksOf({ frames: 10 * MIX_RATE, size: MIX_RATE / 10 });

  it("is no problem, and the clock goes on without it", async () => {
    const { audio, onProblem, read, pass, notes } = setup({ file: false });
    audio.play(planOf([made()]), 0, audio.now());
    const start = audio.now();
    await pass(300);
    expect(audio.now() - start).toBeCloseTo(300, -1);
    expect(onProblem).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(notes.filter(([kind]) => kind === "audio.late")).toEqual([]);
    audio.stop();
  });

  it("comes in when it is there, at the place the timeline has got to", async () => {
    let here = false;
    const { audio, read, heard, pass } = setup({ arrived: () => here, chunks: long });
    const played = made();
    audio.play(planOf([played]), 0, audio.now());
    await pass(2000);
    expect(read).not.toHaveBeenCalled();
    here = true;
    await pass(700);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]?.[1]).toBeGreaterThan(2);
    expect(heard.get(sampleOf(2.6))?.[0]).toBe(want(played, sampleOf(2.6)));
    audio.stop();
  });

  it("does not bother the store for every turn of the timer", async () => {
    const looks = vi.fn(() => false);
    const { audio, pass } = setup({ arrived: looks });
    audio.play(planOf([made()]), 0, audio.now());
    await pass(1000);
    expect(looks.mock.calls.length).toBeLessThanOrEqual(4);
    audio.stop();
  });

  it("is left alone once its clip went by", async () => {
    const looks = vi.fn(() => false);
    const { audio, pass } = setup({ arrived: looks });
    audio.play(planOf([made({ end: 1 })]), 0, audio.now());
    await pass(1500);
    const before = looks.mock.calls.length;
    await pass(2000);
    expect(looks.mock.calls.length).toBe(before);
    audio.stop();
  });
});

describe("changing the mix while it plays", () => {
  it("is no reason to start over when only gains, muting and soloing change", () => {
    const base = planOf([sound()], [track()]);
    const onTheSpot = (plan: MixPlan) => PlaybackAudio.onTheSpot(base, plan);
    expect(onTheSpot(planOf([sound({ gain: 0.5 })], [track({ gain: 0.1 })]))).toBe(true);
    expect(onTheSpot(planOf([sound()], [track({ muted: true })]))).toBe(true);
    expect(onTheSpot(planOf([sound()], [track({ solo: true })]))).toBe(true);
    expect(onTheSpot(planOf([sound({ end: 4 })]))).toBe(false);
    expect(onTheSpot(planOf([sound(), sound({ id: "t" })]))).toBe(false);
    expect(onTheSpot(planOf([sound()], [track(), track({ id: "u" })]))).toBe(false);
  });

  it("is heard from the next quantum on, without reading anything again", async () => {
    const { audio, read, heard, pass } = setup();
    const played = sound({ end: 3 });
    audio.play(planOf([played]), 0, audio.now());
    await pass(200);
    audio.change(planOf([sound({ end: 3, gain: 0.25 })]));
    await pass(200);
    const at = 0.3 * MIX_RATE;
    expect(heard.get(at)?.[0]).toBe(want(played, at, 0.25));
    audio.change(planOf([sound({ end: 3, gain: 0.25 })], [track({ muted: true })]));
    await pass(100);
    expect(heard.get(sampleOf(0.45))).toEqual([0, 0]);
    audio.change(planOf([played]));
    await pass(100);
    // Unmuted, it is right there.
    expect(heard.get(sampleOf(0.55))?.[0]).toBe(want(played, sampleOf(0.55)));
    expect(read).toHaveBeenCalledTimes(1);
    audio.stop();
  });

  it("reads the sounds of muted tracks too, so that unmuting them is heard at once", async () => {
    const { audio, read, pass } = setup();
    audio.play(planOf([sound()], [track({ muted: true })]), 0, audio.now());
    await pass(50);
    expect(read).toHaveBeenCalledTimes(1);
    audio.stop();
  });
});

function keeper(latency = 0) {
  const shifts: (number | undefined)[] = [];
  const input = { name: "keeper" };
  const keepPitch = vi.fn(async (): Promise<PitchKeeper> => ({
    input: input as unknown as AudioNode,
    latency,
    shift: (semitones) => shifts.push(semitones),
  }));
  return { keepPitch, shifts, input };
}

describe("playing faster and slower", () => {
  it("plays the timeline at twice the speed, through what keeps the pitch an octave down", async () => {
    const pitch = keeper();
    const { audio, heard, pass, output, sent } = setup({ keepPitch: pitch.keepPitch });
    const played = sound({ end: 4 });
    audio.play(planOf([played]), 0, audio.now(), 2);
    await pass(400);
    expect(pitch.shifts).toEqual([-12]);
    expect(output.to).toBe(pitch.input);
    expect(sent[0]).toMatchObject({ kind: "play", rate: 2 });
    // Every other sample of the timeline, as it is.
    expect(heard.get(20_000)?.[0]).toBe(want(played, 20_000));
    expect(heard.get(20_002)?.[0]).toBe(want(played, 20_002));
    expect(heard.has(20_001)).toBe(false);
    audio.stop();
    expect(pitch.shifts).toEqual([-12]);
    await pass(10);
    expect(pitch.shifts).toEqual([-12, undefined]);
  });

  it("shifts slow sound up: two octaves at a quarter of the speed", async () => {
    const pitch = keeper();
    const { audio, pass } = setup({ keepPitch: pitch.keepPitch });
    audio.play(planOf([sound()]), 0, audio.now(), 0.25);
    await pass(20);
    expect(pitch.shifts).toEqual([24]);
    audio.stop();
  });

  it("starts earlier by what keeping the pitch holds back", async () => {
    const pitch = keeper(0.05);
    const { audio, pass, sent } = setup({ keepPitch: pitch.keepPitch, latency: 0.1 });
    audio.play(planOf([sound()]), 0, audio.now(), 2);
    await pass(20);
    expect(sent[0]).toMatchObject({ kind: "play", frame: Math.round((10 - 0.15) * MIX_RATE) });
    audio.stop();
  });

  it("still plays, at another pitch, when the pitch cannot be kept", async () => {
    const { audio, pass, output, context, sent } = setup({
      keepPitch: () => Promise.reject(new Error("no worklets")),
    });
    audio.play(planOf([sound()]), 0, audio.now(), 2);
    await pass(20);
    expect(output.to).toBe(context.destination);
    expect(sent[0]).toMatchObject({ kind: "play", rate: 2 });
    audio.stop();
  });

  describe("on a page that takes half a second to find the file", () => {
    const begin = async (rate: number, end: number) => {
      let find = () => {};
      const page = setup({
        found: new Promise((resolve) => (find = resolve)),
        chunks: chunksOf({ frames: 10 * MIX_RATE, size: MIX_RATE / 10 }),
      });
      page.audio.play(planOf([sound({ end })]), 5, page.audio.now(), rate);
      await page.pass(500);
      find();
      await page.pass(300);
      return page;
    };

    it.each([
      { rate: 4, from: 7, to: 10 },
      { rate: -4, from: 0, to: 3 },
    ])("reads from where it is by then at $rate times the speed", async ({ rate, from, to }) => {
      const { audio, read, heard } = await begin(rate, 10);
      expect(read.mock.calls[0]?.slice(1)).toEqual([
        expect.closeTo(from, 1),
        expect.closeTo(to, 1),
      ]);
      const sample = sampleOf(5 + 0.7 * rate);
      expect(heard.get(sample)?.[0]).toBe(want(sound({ end: 10 }), sample));
      audio.stop();
    });

    it("reads all of it where effects may have to remember it", async () => {
      const { audio, read, heard } = await begin(1, 10);
      expect(read.mock.calls[0]?.[1]).toBeLessThan(5);
      expect(heard.get(sampleOf(5.7))?.[0]).toBe(want(sound({ end: 10 }), sampleOf(5.7)));
      audio.stop();
    });

    it("does not read a short sound that has gone by", async () => {
      const { audio, read, sent } = await begin(4, 6);
      expect(read).not.toHaveBeenCalled();
      expect(sent.at(-1)).toMatchObject({ kind: "end", frame: 0 });
      audio.stop();
    });
  });

  it("plays at one speed straight to the speakers", async () => {
    const pitch = keeper();
    const { audio, pass, output, context } = setup({ keepPitch: pitch.keepPitch });
    audio.play(planOf([sound()]), 0, audio.now(), 2);
    await pass(20);
    audio.play(planOf([sound()]), 0, audio.now(), 1);
    await pass(20);
    expect(output.to).toBe(context.destination);
    audio.stop();
  });
});

describe("playing backwards", () => {
  it("reads a second at a time from the end on, and plays the timeline back", async () => {
    const pitch = keeper();
    const { audio, read, heard, pass, output, context } = setup({
      keepPitch: pitch.keepPitch,
    });
    const played = sound({ end: 4 });
    audio.play(planOf([played]), 2.5, audio.now(), -1);
    await pass(800);
    expect(read.mock.calls[0]?.slice(1)).toEqual([expect.closeTo(1.51), 2.51]);
    expect(read.mock.calls[1]?.slice(1)).toEqual([expect.closeTo(0.51), expect.closeTo(1.51)]);
    // At one speed, straight to the speakers.
    expect(pitch.shifts).toEqual([]);
    expect(output.to).toBe(context.destination);
    for (const at of [2.4, 2, 1.9]) {
      expect(heard.get(sampleOf(at))?.[0]).toBe(want(played, sampleOf(at)));
    }
    // Nothing after where it started.
    expect(heard.get(sampleOf(2.6))).toBeUndefined();
    audio.stop();
  });
});

describe("decoding in a worker", () => {
  /** Two ports that need no timers, which stand still in here. */
  function portPair(): [MixPort, MixPort] {
    const listeners: ((event: MessageEvent) => void)[][] = [[], []];
    const port = (own: number): MixPort => ({
      postMessage: (data) =>
        queueMicrotask(() => {
          for (const listener of listeners[1 - own] ?? []) listener({ data } as MessageEvent);
        }),
      addEventListener: (_type, listener) => listeners[own]?.push(listener),
    });
    return [port(0), port(1)];
  }

  /** Longer than what comes in one go. */
  const chunks = chunksOf({ frames: 14 * MIX_RATE, size: MIX_RATE / 10 });
  function worker() {
    const [page, there] = portPair();
    const reads = { opened: 0, open: 0, seconds: 0 };
    serveDecoder(there, async function* (_file, from, to) {
      reads.opened += 1;
      reads.open += 1;
      try {
        for (const chunk of chunks) {
          const start = chunk.start / MIX_RATE;
          if (start + 0.1 <= from || start >= to) continue;
          reads.seconds += 0.1;
          yield chunk;
        }
      } finally {
        reads.open -= 1;
      }
    });
    const decoder = new Decoder(page);
    return { decoder, reads };
  }

  it("plays the same samples, read only a little ahead", async () => {
    const { decoder, reads } = worker();
    const { audio, heard, pass, read, notes } = setup({ decoder: () => decoder });
    const played = sound({ end: 14 });
    audio.play(planOf([played]), 0, audio.now());
    await pass(1000);
    expect(reads.seconds).toBeLessThan(4.5);
    await pass(2500);
    for (let at = 0; at < 3 * MIX_RATE; at += 101) {
      expect(heard.get(at)?.[0]).toBe(want(played, at));
    }
    expect(read).not.toHaveBeenCalled();
    expect(notes.filter(([kind]) => kind === "audio.late")).toEqual([]);
    audio.stop();
  });

  it("plays on without a gap when the worker breaks down", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { decoder } = worker();
    const { audio, heard, pass, read, onProblem } = setup({ decoder: () => decoder, chunks });
    const played = sound({ end: 14 });
    audio.play(planOf([played]), 0, audio.now());
    await pass(1000);
    decoder.fail(new Error("the worker stopped"));
    await pass(4500);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]?.[1]).toBeGreaterThan(2);
    for (let at = 0; at < 5 * MIX_RATE; at += 101) {
      expect(heard.get(at)?.[0]).toBe(want(played, at));
    }
    expect(onProblem).not.toHaveBeenCalled();
    audio.stop();
    warn.mockRestore();
  });

  it("leaves nothing open, however often it starts and stops", async () => {
    const { decoder, reads } = worker();
    const { audio, pass, read } = setup({ decoder: () => decoder });
    const plan = planOf([sound({ end: 4 }), sound({ id: "b", end: 4, offset: 0.5 })]);
    for (let time = 0; time < 120; time += 1) {
      audio.play(plan, (time % 7) / 4, audio.now(), time % 5 === 4 ? -1 : 1);
      await pass(10 * (time % 4));
      if (time % 3 > 0) audio.stop();
    }
    audio.stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads.opened).toBeGreaterThan(100);
    expect(reads.open).toBe(0);
    expect(read).not.toHaveBeenCalled();
  });
});
