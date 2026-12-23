import type { TakeBlock } from "@animaquill/audio";
import type { SavedTake, SettingsStore, TakeStore } from "@animaquill/host";
import { orderedTracks } from "@animaquill/core";
import { parseTime, toSeconds } from "@animaquill/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimelineEditor } from "../timeline/editor.ts";
import { MemoryLibrary, memoryAddress, memoryWindow } from "../workbench/memory-library.ts";
import type { NotificationOptions } from "../workbench/notifications.ts";
import { ProjectSession, projectKeyOf } from "../workbench/session.ts";
import { MicrophoneError, type Microphone, type MicrophoneEvents } from "./microphone.ts";
import { VoiceRecorder } from "./recorder.ts";
import { VoicePreferences } from "./settings.ts";

const RATE = 48_000;
const BLOCK = 480;
const BLOCK_MS = (BLOCK / RATE) * 1000;
/** How long after it was said a sample comes in. */
const LATENCY = 0.02;

class MemoryTakes implements TakeStore {
  readonly saved = new Map<string, SavedTake>();
  readonly kept = new Map<string, Map<number, Blob>>();
  readonly claimed = new Set<string>();
  /** The disk is full from this piece on. */
  fullFrom = Number.POSITIVE_INFINITY;

  list = async (project: string) =>
    [...this.saved.values()].filter((take) => take.project === project);
  save = async (take: SavedTake) => void this.saved.set(take.id, structuredClone(take));
  addPiece = async (id: string, seq: number, data: Blob) => {
    if (seq >= this.fullFrom) throw new Error("quota");
    if (!this.saved.has(id)) throw new Error("gone");
    const pieces = this.kept.get(id) ?? new Map<number, Blob>();
    this.kept.set(id, pieces.set(seq, data));
  };
  pieces = async (id: string) =>
    [...(this.kept.get(id) ?? [])].toSorted(([a], [b]) => a - b).map(([, data]) => data);
  remove = async (id: string) => {
    this.saved.delete(id);
    this.kept.delete(id);
  };
  forget = async () => {};
  claim = async (id: string) => {
    if (this.claimed.has(id)) return undefined;
    this.claimed.add(id);
    return () => void this.claimed.delete(id);
  };
}

const settingsStore = (): SettingsStore => ({
  load: async () => undefined,
  save: async () => {},
  listen: () => () => {},
});

/**
 * A window with a microphone in which every sample says when it was spoken: its time on the clock
 * of playing, in seconds, over a thousand.
 */
async function setup({
  takes = new MemoryTakes(),
  library = new MemoryLibrary(),
  open = undefined as string | undefined,
  /** The timeline ends where what is on it does. */
  follows = false,
} = {}) {
  const session = new ProjectSession(library, memoryAddress(), {
    createFailed: vi.fn(),
    notFound: vi.fn(),
    openFailed: vi.fn(),
    tooNew: vi.fn(),
    damaged: vi.fn(),
    saveFailed: vi.fn(),
    saveRecovered: vi.fn(),
  });
  const timeline = new TimelineEditor(session, memoryWindow(), settingsStore(), {
    commandFailed: vi.fn(),
  });
  const preferences = new VoicePreferences(settingsStore());
  const files: File[] = [];
  /** The files of the project take nothing more, as on a full disk. */
  const refused = { now: false };
  const notes: {
    message: string;
    options: NotificationOptions | undefined;
    isGone?: boolean;
  }[] = [];
  let events: MicrophoneEvents | undefined;
  let clock = 1000;
  let problem: MicrophoneError | undefined;
  const voice = new VoiceRecorder({
    session,
    timeline,
    takes,
    preferences,
    projectKeyOf,
    media: {
      async keepTake(file) {
        files.push(file);
        if (refused.now) return undefined;
        const id = `asset-${files.length}`;
        const asset = { name: file.name, kind: "audio", path: `assets/${id}.wav` };
        return { id, add: { type: "asset.add", params: { id, asset } } };
      },
    },
    messages: {
      trackName: () => "配音",
      fileName: () => "录音.wav",
      notify: (message, options) => notes.push({ message, options }),
      dismiss: (id) => void Object.assign(notes[id - 1] ?? {}, { isGone: true }),
      found: (seconds) => `found ${seconds.toFixed(1)}`,
      dropped: (seconds) => `dropped ${seconds.toFixed(1)}`,
      notPlaced: (seconds) => `not placed ${seconds.toFixed(1)}`,
      several: (count, seconds) => `${count} left, ${seconds.toFixed(1)}`,
      noRoom: "no room",
      unplugged: "unplugged",
      putBack: "put back",
      putBackLatest: "put back latest",
      throwAway: "throw away",
      throwAwayAll: "throw away all",
    },
    devices: async () => [{ id: "default", label: "麦克风" }],
  });
  if (open === undefined) {
    await session.create("录音");
    // One with nothing on it has no length of its own.
    const { sections = {} } = session.store?.getState().timelines["main"] ?? {};
    const [section] = Object.keys(sections);
    const params = { timeline: "main", section, duration: "10" };
    if (!follows) session.store?.execute({ type: "section.update", params });
  } else await session.open(open);
  timeline.setViewport(1000, 400);
  voice.attach(async (_, listener) => {
    if (problem) throw problem;
    events = listener;
    return {
      device: "default",
      rate: RATE,
      latency: LATENCY,
      outputLatency: 0,
      now: () => ({ context: clock / 1000, clock }),
      playChirps: () => [],
      close: () => (events = undefined),
    } satisfies Microphone;
  });

  const spoken = (frame: number) => (frame / RATE - LATENCY) / 1000;
  /** Time goes by: the picture moves on, and sound comes in. */
  const pass = (milliseconds: number) => {
    const end = clock + milliseconds;
    while (clock < end - 1e-6) {
      const frame = Math.round((clock / 1000) * RATE);
      clock += BLOCK_MS;
      const samples = Float32Array.from({ length: BLOCK }, (_, index) => spoken(frame + index));
      const block: TakeBlock = { frame, samples };
      timeline.tick(clock);
      events?.block(block);
    }
  };
  /** What comes in after people stopped, until it is all on the timeline. */
  const settle = async () => {
    for (let round = 0; round < 50 && voice.getSnapshot().phase === "saving"; round += 1) {
      pass(BLOCK_MS);
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  };
  const main = () => session.store?.getState().timelines["main"];
  const clips = () =>
    orderedTracks(main() as NonNullable<ReturnType<typeof main>>).flatMap((track) =>
      Object.values(main()?.clips ?? {})
        .filter((clip) => clip.track === track.id)
        .map(({ start, duration }) => ({
          track: track.name ?? track.id,
          start,
          // Frames of a thirtieth have no decimals.
          duration: toSeconds(parseTime(duration)),
        })),
    );
  /** When each sample of a file was spoken, on the clock of playing, in milliseconds. */
  const timesIn = async (file: File) => {
    const bytes = new Uint8Array(await file.slice(44).arrayBuffer());
    return Array.from({ length: Math.floor(bytes.length / 3) }, (_, index) => {
      const [low = 0, middle = 0, high = 0] = bytes.subarray(index * 3, index * 3 + 3);
      const value = ((high << 24) | (middle << 16) | (low << 8)) >> 8;
      return (value / (2 ** 23 - 1)) * 1_000_000;
    });
  };
  /** What people still see. */
  const asking = () => notes.filter(({ isGone }) => !isGone);
  /** Presses a button on the one notice there is, which goes then. */
  const answer = (label: string) => {
    const [note, ...others] = asking();
    expect(others).toEqual([]);
    const action = note?.options?.actions?.find((each) => each.label === label);
    if (!note || !action) throw new Error(`No ${label}`);
    note.isGone = true;
    action.run();
  };
  /** From the playhead on, for as long. */
  const record = async (milliseconds: number) => {
    voice.start();
    pass(milliseconds);
    voice.stop();
    await settle();
  };
  const listening = async () => {
    voice.open();
    await vi.waitFor(() => expect(voice.getSnapshot().mic).toBe("ready"));
    preferences.change({ countdown: false });
  };
  return {
    voice,
    session,
    timeline,
    preferences,
    takes,
    library,
    files,
    notes,
    asking,
    answer,
    refused,
    record,
    pass,
    settle,
    clips,
    timesIn,
    listening,
    now: () => clock,
    unplug: () => events?.ended(),
    fail: (error: MicrophoneError | undefined) => (problem = error),
  };
}

beforeEach(() => vi.spyOn(console, "warn").mockImplementation(() => {}));
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("recording a voice", () => {
  it("puts it where the playhead was, with the first sample of what was said then", async () => {
    const { voice, timeline, pass, settle, listening, clips, files, timesIn } = await setup();
    await listening();
    pass(300);
    timeline.seek(60);
    voice.toggle();
    expect(voice.getSnapshot().phase).toBe("recording");
    pass(2000);
    const since = timeline.playbackStart?.since as number;
    expect(voice.live()).toMatchObject({ from: 2 });
    timeline.togglePlayback();
    await settle();
    expect(clips()).toMatchObject([{ start: "2" }]);
    const [clip] = clips();
    // Playing began with the first picture, one block in.
    expect(clip?.duration).toBeCloseTo(1.99, 1);
    const times = await timesIn(files[0] as File);
    // To the sample, which is a fiftieth of a millisecond.
    expect(times[0]).toBeCloseTo(since, 0);
    expect(times[RATE]).toBeCloseTo(since + 1000, 0);
    expect(timeline.frame).toBe(60 + Math.round((clip?.duration ?? 0) * 30));
  });

  it("goes earlier by as much as people set, also before they pressed", async () => {
    const { voice, timeline, preferences, pass, settle, listening, files, timesIn } = await setup();
    await listening();
    preferences.change({ adjust: -200 });
    pass(600);
    voice.start();
    pass(1000);
    const since = timeline.playbackStart?.since as number;
    voice.stop();
    await settle();
    expect((await timesIn(files[0] as File))[0]).toBeCloseTo(since - 200, 0);
  });

  it("is one step to undo, which goes back to where it began", async () => {
    const { voice, session, timeline, pass, settle, listening, clips } = await setup();
    await listening();
    timeline.seek(30);
    voice.start();
    pass(1000);
    voice.stop();
    await settle();
    expect(clips()).toHaveLength(1);
    expect(voice.undo()).toBe(false);
    session.store?.undo();
    voice.undone();
    expect(clips()).toHaveLength(0);
    expect(Object.keys(session.store?.getState().assets ?? {})).toHaveLength(0);
    expect(timeline.frame).toBe(30);
  });

  it("makes a timeline that follows what is on it longer by being there", async () => {
    const { voice, timeline, pass, settle, listening, clips } = await setup({ follows: true });
    await listening();
    expect(timeline.model?.duration).toBe(0);
    voice.start();
    pass(2000);
    expect(timeline.frame).toBeGreaterThan(50);
    voice.stop();
    await settle();
    const [clip] = clips();
    expect(clip?.start).toBe("0");
    expect(timeline.model?.duration).toBeCloseTo(clip?.duration ?? 0);
    expect(timeline.followsContent).toBe(true);
  });

  it("goes on past the end, and takes the end along", async () => {
    const { voice, timeline, pass, settle, listening, clips } = await setup();
    await listening();
    timeline.seek(285);
    voice.start();
    pass(2000);
    expect(timeline.frame).toBeGreaterThan(330);
    voice.stop();
    await settle();
    const [clip] = clips();
    expect(clip?.start).toBe("9.5");
    expect(timeline.model?.duration).toBeCloseTo(9.5 + (clip?.duration ?? 0));
  });

  it("goes on a new track where something is in the way", async () => {
    const { voice, timeline, pass, settle, listening, clips } = await setup();
    await listening();
    for (const [from, length] of [
      [60, 1000],
      [30, 2000],
    ] as const) {
      timeline.seek(from);
      voice.start();
      if (from === 30) {
        pass(500);
        expect(voice.live()?.row).toBeDefined();
        pass(length - 500);
        expect(voice.live()?.row).toBeUndefined();
        expect(voice.landing()).toBeUndefined();
      } else pass(length);
      voice.stop();
      await settle();
    }
    const [first, second] = clips();
    expect(first?.start).toBe("2");
    expect(second).toMatchObject({ start: "1", track: "配音" });
    expect(first?.track).not.toBe("配音");
  });

  it("goes on the track people choose, also halfway through", async () => {
    const { voice, session, pass, settle, listening, clips } = await setup();
    session.store?.execute({
      type: "track.add",
      params: { timeline: "main", id: "other", kind: "audio", name: "旁白" },
    });
    await listening();
    voice.start();
    pass(500);
    voice.choose("other");
    expect(voice.live()?.row?.id).toBe("other");
    expect(voice.landing()?.id).toBe("other");
    pass(500);
    voice.stop();
    await settle();
    expect(clips()).toMatchObject([{ track: "旁白" }]);
  });

  it("does not move the playhead while it goes", async () => {
    const { voice, timeline, pass, listening } = await setup();
    await listening();
    voice.start();
    pass(500);
    const { frame } = timeline;
    timeline.seek(200);
    timeline.goTo(200);
    timeline.scrubTo(200, {});
    timeline.play(2);
    expect(timeline.frame).toBe(frame);
    expect(voice.getSnapshot().phase).toBe("recording");
  });
});

describe("doing it over", () => {
  it("takes the last one off, and starts from the same place", async () => {
    const { voice, timeline, pass, settle, listening, clips } = await setup();
    await listening();
    timeline.seek(30);
    voice.start();
    pass(1000);
    voice.stop();
    await settle();
    voice.retake();
    expect(voice.getSnapshot().phase).toBe("recording");
    pass(500);
    voice.stop();
    await settle();
    expect(clips()).toHaveLength(1);
    expect(clips()[0]?.start).toBe("1");
    expect(clips()[0]?.duration).toBeLessThan(0.6);
  });

  it("throws away what is being recorded, which a long one can be had back from", async () => {
    const { voice, timeline, takes, notes, answer, pass, listening, clips } = await setup();
    await listening();
    timeline.seek(30);
    voice.start();
    pass(1000);
    expect(voice.undo()).toBe(true);
    expect(voice.getSnapshot().phase).toBe("idle");
    expect(timeline.frame).toBe(30);
    await vi.waitFor(() => expect(takes.saved.size).toBe(0));
    expect(notes).toEqual([]);

    voice.start();
    pass(6000);
    voice.undo();
    expect(notes[0]?.message).toMatch(/^dropped 5\.9|^dropped 6/);
    // That goes for a slip of the finger too: it stays until people say.
    expect(notes[0]?.options?.stays).toBe(true);
    expect(clips()).toHaveLength(0);
    answer("put back");
    await vi.waitFor(() => expect(clips()).toMatchObject([{ start: "1" }]));
    await vi.waitFor(() => expect(takes.saved.size).toBe(0));
  });

  it("asks about all that was thrown away at once, and keeps it until people say", async () => {
    const { voice, session, takes, library, asking, answer, pass, listening, clips } =
      await setup();
    await listening();
    voice.start();
    for (const seconds of [6, 7, 8]) {
      pass(seconds * 1000);
      voice.retake();
    }
    pass(1000);
    voice.undo();
    expect(asking().map(({ message }) => message)).toEqual([
      expect.stringMatching(/^3 left, (7\.9|8\.0)$/),
    ]);
    answer("put back latest");
    await vi.waitFor(() => expect(asking()).toHaveLength(1));
    expect(asking()[0]?.message).toMatch(/^2 left, (6\.9|7\.0)$/);
    expect(clips()).toHaveLength(1);
    expect(clips()[0]?.duration).toBeGreaterThan(7.8);

    // Nobody says anything, and the page goes away.
    await session.trySave();
    await vi.waitFor(() => expect(takes.saved.size).toBe(2));
    takes.claimed.clear();
    const next = await setup({ takes, library, open: session.key as string });
    await vi.waitFor(() => expect(next.asking()).toHaveLength(1));
    expect(next.asking()[0]?.message).toMatch(/^2 left, (6\.9|7\.0)$/);
    next.answer("throw away all");
    await vi.waitFor(() => expect(takes.saved.size).toBe(0));
    expect(next.clips()).toHaveLength(1);
  });

  it("leaves the last one alone where nothing can be recorded, and gets ready for it", async () => {
    const { voice, preferences, record, fail, unplug, listening, clips } = await setup();
    await listening();
    await record(1000);

    voice.close();
    voice.retake();
    expect(clips()).toHaveLength(1);
    expect(voice.getSnapshot().open).toBe(true);
    // Not there yet.
    voice.retake();
    expect(clips()).toHaveLength(1);
    await vi.waitFor(() => expect(voice.getSnapshot().mic).toBe("ready"));

    fail(new MicrophoneError("busy"));
    unplug();
    voice.retake();
    await vi.waitFor(() => expect(voice.getSnapshot().mic).toBe("busy"));
    expect(clips()).toHaveLength(1);
    fail(undefined);
    await voice.reopen();

    const measured = voice.measureDelay().catch(() => {});
    voice.retake();
    expect(clips()).toHaveLength(1);
    expect(voice.getSnapshot()).toMatchObject({ delay: "measuring", phase: "idle" });
    await measured;

    expect(preferences.getSnapshot().countdown).toBe(false);
    voice.retake();
    expect(voice.getSnapshot().phase).toBe("recording");
    expect(clips()).toHaveLength(0);
  });

  it("is over once people changed the last one, until they take that back", async () => {
    const { voice, session, timeline, record, listening, clips } = await setup();
    await listening();
    await record(1000);
    expect(voice.getSnapshot().canRetake).toBe(true);
    const [clip] = Object.keys(timeline.model?.state.clips ?? {});
    // Something else changed.
    session.store?.execute({
      type: "track.add",
      params: { timeline: "main", id: "other", kind: "audio", name: "旁白" },
    });
    expect(voice.getSnapshot().canRetake).toBe(true);
    const moved = session.store?.execute({
      type: "clip.move",
      params: { timeline: "main", clips: [{ clip, start: "2" }] },
    });
    expect(moved).toMatchObject({ ok: true });
    expect(voice.getSnapshot().canRetake).toBe(false);
    voice.retake();
    expect(clips()).toMatchObject([{ start: "2" }]);
    expect(voice.getSnapshot().phase).toBe("idle");
    session.store?.undo();
    expect(voice.getSnapshot().canRetake).toBe(true);
  });

  it("counts down first, and the key for playing calls that off", async () => {
    const { voice, timeline, preferences, listening } = await setup();
    await listening();
    preferences.change({ countdown: true });
    vi.useFakeTimers();
    voice.toggle();
    expect(voice.getSnapshot()).toMatchObject({ phase: "countdown", count: 3 });
    vi.advanceTimersByTime(1000);
    expect(voice.getSnapshot().count).toBe(2);
    timeline.togglePlayback();
    expect(voice.getSnapshot().phase).toBe("idle");
    expect(timeline.getSnapshot().playing).toBe(false);
    voice.toggle();
    vi.advanceTimersByTime(3000);
    expect(voice.getSnapshot().phase).toBe("recording");
  });

  it("leaves nothing of a slip of the finger", async () => {
    const { voice, timeline, takes, pass, settle, listening, clips } = await setup();
    await listening();
    timeline.seek(30);
    voice.start();
    pass(100);
    voice.stop();
    await settle();
    expect(clips()).toHaveLength(0);
    expect(timeline.frame).toBe(30);
    await vi.waitFor(() => expect(takes.saved.size).toBe(0));
  });
});

describe("when something goes wrong", () => {
  it("offers what a page left behind, once", async () => {
    const { voice, timeline, session, takes, library, pass, listening } = await setup();
    await listening();
    timeline.seek(90);
    voice.start();
    pass(3000);
    await vi.waitFor(() => expect(takes.kept.size).toBe(1));
    await session.trySave();
    // The page is gone now, and its locks with it.
    takes.claimed.clear();
    const key = session.key as string;

    const next = await setup({ takes, library, open: key });
    await vi.waitFor(() => expect(next.notes).toHaveLength(1));
    // All of it but the half second that was not on the disk yet.
    expect(next.notes[0]?.message).toMatch(/^found (2\.[5-9]|3\.0)$/);
    next.notes[0]?.options?.actions?.[0]?.run();
    await vi.waitFor(() => expect(next.clips()).toMatchObject([{ start: "3" }]));
    await vi.waitFor(() => expect(takes.saved.size).toBe(0));
  });

  it("asks again when people come back from another project", async () => {
    const before = await setup();
    await before.listening();
    before.voice.start();
    before.pass(3000);
    await vi.waitFor(() => expect(before.takes.kept.size).toBe(1));
    await before.session.trySave();
    const { takes, library } = before;
    takes.claimed.clear();
    const key = before.session.key as string;

    const { session, asking, answer, clips } = await setup({ takes, library, open: key });
    await vi.waitFor(() => expect(asking()).toHaveLength(1));
    await session.create("别的");
    await vi.waitFor(() => expect(asking()).toHaveLength(0));
    // Another window could have it now.
    await vi.waitFor(() => expect(takes.claimed.size).toBe(0));
    await session.open(key);
    await vi.waitFor(() => expect(asking()).toHaveLength(1));
    answer("put back");
    await vi.waitFor(() => expect(clips()).toHaveLength(1));
  });

  it("stops and lets go of the microphone when the bar goes away", async () => {
    const { voice, pass, settle, listening, clips, unplug } = await setup();
    await listening();
    voice.start();
    pass(1000);
    voice.close();
    await settle();
    await vi.waitFor(() => expect(clips()).toHaveLength(1));
    await vi.waitFor(() => expect(voice.getSnapshot()).toMatchObject({ mic: "off", open: false }));
    // It is closed: there is nobody left to hear from.
    unplug();
    expect(voice.getSnapshot().mic).toBe("off");
  });

  it("leaves alone what another window is recording", async () => {
    const { voice, session, takes, library, pass, listening } = await setup();
    await listening();
    voice.start();
    pass(2000);
    await session.trySave();
    const other = await setup({ takes, library, open: session.key as string });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(other.notes).toEqual([]);
    expect(takes.saved.size).toBe(1);
  });

  it("stops when the disk is full, with all that was said", async () => {
    const { voice, takes, notes, pass, settle, listening, files, clips } = await setup();
    await listening();
    takes.fullFrom = 2;
    voice.start();
    pass(1600);
    await vi.waitFor(() => expect(voice.getSnapshot().phase).not.toBe("recording"));
    await settle();
    expect(notes.map(({ message }) => message)).toEqual(["no room"]);
    expect(clips()).toHaveLength(1);
    expect(files[0]?.size).toBeGreaterThan(1.5 * RATE * 3);
  });

  it("has all of it still when there was no room for it on the timeline at first", async () => {
    const { voice, takes, refused, asking, answer, pass, settle, listening, files, clips } =
      await setup();
    await listening();
    takes.fullFrom = 2;
    refused.now = true;
    voice.start();
    pass(1600);
    await settle();
    await vi.waitFor(() => expect(asking().at(-1)?.message).toMatch(/^not placed 1\.[56]$/));
    const kept = await takes.pieces([...takes.saved.keys()][0] as string);
    const onDisk = kept.reduce((sum, piece) => sum + piece.size, 0);
    expect(onDisk).toBeLessThan(1.1 * RATE * 3);
    // People made room, and heard what the other notice said.
    refused.now = false;
    Object.assign(asking()[0] ?? {}, { isGone: true });
    answer("put back");
    await vi.waitFor(() => expect(clips()).toHaveLength(1));
    expect(files.at(-1)?.size).toBe(files[0]?.size);
    expect(files.at(-1)?.size).toBeGreaterThan(1.5 * RATE * 3);
  });

  it("keeps what was said when the microphone is pulled out", async () => {
    const { voice, notes, unplug, pass, listening, clips } = await setup();
    await listening();
    voice.start();
    pass(1000);
    unplug();
    await vi.waitFor(() => expect(clips()).toHaveLength(1));
    expect(voice.getSnapshot().mic).toBe("gone");
    expect(notes.map(({ message }) => message)).toEqual(["unplugged"]);
    // Plugged in again, it goes on by itself.
    await voice.devicesChanged();
    await vi.waitFor(() => expect(voice.getSnapshot().mic).toBe("ready"));
  });

  it("says why there is no microphone, and tries again when asked", async () => {
    const { voice, fail } = await setup();
    fail(new MicrophoneError("denied"));
    voice.open();
    await vi.waitFor(() => expect(voice.getSnapshot().mic).toBe("denied"));
    voice.toggle();
    expect(voice.getSnapshot().phase).toBe("idle");
    fail(undefined);
    await voice.reopen();
    expect(voice.getSnapshot().mic).toBe("ready");
  });
});
