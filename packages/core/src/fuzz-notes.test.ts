/**
 * Notes while AI and a person edit the same timeline in turns, and AI's changes then go back as a
 * whole. Every clip shows its own piece of a video, so what a note is about can be told by the
 * video and the time in it, whatever became of the clip: after each edit and after taking AI's
 * changes back, a note on a clip is at the same time of the same video. What AI said is gone, what
 * the person wrote stays, and the same again after the project was closed and opened, and when
 * some of it went back, and was done again, part by part before.
 */
import {
  add,
  compare,
  createProject,
  formatTime,
  parseTime,
  subtract,
  writeProject,
  type Rational,
} from "@animaquill/schema";
import { afterAll, describe, expect, it } from "vitest";
import { mediaMoment } from "./clip-time.ts";
import { FUZZ, randomFrom, seedIds, type Random } from "./fuzz-support.ts";
import { clipEnd, clipOffset, clipStart, type ClipState } from "./model.ts";
import { placeOfNote, type Note } from "./note-edits.ts";
import { ProjectStore, USER, aiTask, type CommandCall, type Origin } from "./store.ts";

const MAIN = "timelines/main/timeline.json";
const AI = aiTask("t_1");
const VIDEOS = 6;
const LENGTH = 6;
const counts = { back: 0, onClip: 0, timed: 0, moved: 0, exact: 0, restored: 0, parts: 0 };

afterAll(() => {
  for (const [what, count] of Object.entries(counts)) {
    expect(count, what).toBeGreaterThanOrEqual(20);
  }
});

function open(): ProjectStore {
  const files = writeProject(createProject({ name: "批注" }));
  const timeline = JSON.parse(files.get(MAIN) as string);
  timeline.sections = [{ id: "s1", duration: String(VIDEOS * LENGTH + 12) }];
  const clips = Array.from({ length: VIDEOS }, (_, index) => ({
    id: `c${index}`,
    start: String(index * LENGTH),
    duration: String(LENGTH),
    offset: String(index),
    source: { kind: "video", media: { asset: `v${index}` } },
  }));
  timeline.tracks = [{ id: "V1", kind: "video", clips }];
  files.set(MAIN, JSON.stringify(timeline));
  const note = (id: string, time: number, more: object = {}) => ({
    id,
    status: "pending",
    text: id,
    timeline: "main",
    time: String(time),
    createdAt: "2026-11-05T10:00:00.000Z",
    ...more,
  });
  const notes = clips.flatMap((clip, index) => [
    note(`on_${index}`, index + 1.75, { targets: [{ clip: clip.id }] }),
    note(`two_${index}`, index + 3.25, {
      targets: [{ clip: clip.id }, { clip: `c${(index + 1) % VIDEOS}` }],
    }),
    note(`at_${index}`, index * LENGTH + 2.25),
    note(`span_${index}`, index * LENGTH + 1.25, { end: String(index * LENGTH + 2.75) }),
  ]);
  const assets = clips.map(({ source }) => [
    source.media.asset,
    {
      kind: "video",
      path: `assets/${source.media.asset}.mp4`,
      hash: `sha256-${source.media.asset}`,
    },
  ]);
  files.set("assets.json", JSON.stringify({ assets: Object.fromEntries(assets) }));
  files.set("notes.json", JSON.stringify({ notes }));
  const { store, problems } = ProjectStore.open(files);
  if (!store) throw new Error(JSON.stringify(problems));
  return store;
}

/** Whether a clip shows a time of its video, its edges too. */
function showsTime(clip: ClipState, time: Rational): boolean {
  const from = clipOffset(clip);
  const to = add(from, parseTime(clip.duration));
  const [first, last] = [mediaMoment(clip.time, from), mediaMoment(clip.time, to)];
  return compare(first, time) <= 0 && compare(time, last) <= 0;
}

const videoOf = (clip: ClipState): string =>
  (clip.source as { media?: { asset?: string } }).media?.asset ?? "none";
const clipsOf = (store: ProjectStore) => store.getState().timelines["main"]!.clips;
const notesOf = (store: ProjectStore) => store.getState().notes ?? {};

/** Which video a note is on and at what time of it; nothing where it is on no clip. */
function aboutOf(store: ProjectStore, note: Note): string | undefined {
  const [target] = note.targets ?? [];
  const clip = target && clipsOf(store)[target.clip];
  return clip && `${videoOf(clip)}@${formatTime(mediaMoment(clip.time, parseTime(note.time)))}`;
}

/** What shows at a moment of the timeline, when it is one clip and not the edge of one. */
function shownAt(store: ProjectStore, note: Note): { video: string; time: number } | undefined {
  const at = parseTime(note.time);
  const shown = Object.values(clipsOf(store)).filter(
    (clip) => compare(clipStart(clip), at) < 0 && compare(at, clipEnd(clip)) < 0,
  );
  const [clip] = shown;
  if (!clip || shown.length > 1) return undefined;
  const seconds = (value: { n: bigint; d: bigint }) => Number(value.n) / Number(value.d);
  const clock = add(clipOffset(clip), subtract(at, clipStart(clip)));
  return { video: videoOf(clip), time: seconds(mediaMoment(clip.time, clock)) };
}

function randomEdit(store: ProjectStore, random: Random, origin: Origin): CommandCall {
  const clips = Object.values(clipsOf(store));
  const clip = random.pick(clips);
  const timeline = "main";
  if (!clip) return { type: "marker.add", params: { timeline, time: "0" } };
  const note = random.pick(Object.keys(notesOf(store))) ?? "none";
  const start = Number(parseTime(clip.start).n) / Number(parseTime(clip.start).d);
  const length = Number(parseTime(clip.duration).n) / Number(parseTime(clip.duration).d);
  // On halves of a second, so that a quarter, where the notes are, is never where a cut is.
  const within = start + random.int(Math.max(1, Math.floor(length * 2))) / 2;
  const edits: (() => CommandCall)[] = [
    () => ({ type: "clip.split", params: { timeline, clip: clip.id, at: String(within) } }),
    () => ({ type: "clip.split", params: { timeline, clip: clip.id, at: String(within) } }),
    () => ({
      type: "clip.remove",
      params: { timeline, clips: [clip.id], ripple: random.chance(0.7) },
    }),
    () => ({
      type: "timeline.openGap",
      params: { timeline, at: String(within), duration: String(1 + random.int(3)) },
    }),
    () => ({
      type: "clip.setSpeed",
      params: {
        timeline,
        clips: [clip.id],
        speed: random.pick([0.5, 1, 2]) ?? 1,
        ripple: random.chance(0.7),
      },
    }),
    () => ({
      type: "clip.setProperty",
      params: { timeline, clip: clip.id, path: "opacity", value: random.int(10) / 10 },
    }),
  ];
  if (origin === USER) {
    edits.push(() => ({
      type: "note.update",
      params: { note, changes: { text: `改过 ${random.int(99)}` } },
    }));
  } else {
    edits.push(
      () => ({ type: "note.answer", params: { note, reply: "好了" } }),
      () => ({
        type: "note.add",
        params: {
          timeline,
          time: String(within),
          text: "？",
          ...(random.chance(0.6) && { targets: [{ clip: clip.id }] }),
        },
      }),
    );
  }
  return (random.pick(edits) as () => CommandCall)();
}

/** Each note on a clip is on the video it was on, at the same time of it. */
function checkOnClips(store: ProjectStore, first: Readonly<Record<string, string>>, where: string) {
  for (const note of Object.values(notesOf(store))) {
    const about = aboutOf(store, note);
    const was = first[note.id];
    if (about === undefined || was === undefined) continue;
    // One with a second clip goes on to that where the first is gone: at a time of its own.
    if (note.id.startsWith("two") && !about.startsWith(was.split("@")[0] as string)) continue;
    expect(about, `${where} ${note.id}`).toBe(was);
    // It is on the part that shows that time, as long as one does: what goes back can leave none.
    const [video, time] = about.split("@") as [string, string];
    const isShown = Object.values(clipsOf(store)).some(
      (clip) => videoOf(clip) === video && showsTime(clip, parseTime(time)),
    );
    expect(placeOfNote(store.getState(), note)?.shown, `${where} ${note.id}`).toBe(isShown);
    counts.onClip += 1;
  }
}

describe.each(Array.from({ length: 120 }, (_, index) => index + 1))(
  "notes while AI and a person edit in turns, seed %i",
  FUZZ,
  (seed) => {
    it.each([
      ["at once", false],
      ["after some parts of them did", true],
    ])("stay on what they are about when all of AI's changes go back %s", (_, byParts) => {
      seedIds(seed);
      const random = randomFrom(seed);
      let store = open();
      const words: Record<string, string> = {};
      // Some that the person writes here: those have somebody who wrote them, unlike those of files.
      for (let index = 0; index < VIDEOS; index++) {
        const time = String(index * LENGTH + 3.75);
        const params = { timeline: "main", time, text: "我写的", targets: [{ clip: `c${index}` }] };
        const added = store.execute({ type: "note.add", params });
        if (added.ok) words[(added.results[0] as { id: string }).id] = params.text;
      }
      const start = store.getState();
      const about = Object.fromEntries(
        Object.values(notesOf(store)).flatMap((note) => {
          const what = aboutOf(store, note);
          return what === undefined ? [] : [[note.id, what] as const];
        }),
      );
      const shown = Object.fromEntries(
        Object.values(notesOf(store)).flatMap((note) => {
          const what = note.targets ? undefined : shownAt(store, note);
          return what ? [[note.id, what] as const] : [];
        }),
      );
      // Some rounds only AI edits: then taking it back leaves everything as it was, to the letter.
      const isAlone = random.chance(0.25);
      /**
       * Parts go back in an order of their own: a clip that AI cut off stays where it was moved to when
       * the move goes, and so does a note about a moment over it. And a note that lost both of its
       * clips is on whichever came back first.
       */
      const isFree = (id: string) => byParts && !/^(on|note)_/.test(id);
      let rippled = false;
      // Then other things show at moments that nothing moved, and notes about those stay there.
      let spedInPlace = false;
      for (let step = 0; step < 10; step++) {
        const origin = isAlone || random.chance(0.5) ? AI : USER;
        const call = randomEdit(store, random, origin);
        const result = store.execute(call, { origin });
        const where = `seed ${seed} step ${step} ${origin} ${JSON.stringify(call)}`;
        if (!result.ok) continue;
        const params = call.params as { note?: string; changes?: { text: string } };
        if (call.type === "note.update") words[params.note as string] = params.changes!.text;
        if (origin === USER && call.type !== "note.update") rippled = true;
        const { ripple } = call.params as { ripple?: boolean };
        if (origin === USER && call.type === "clip.setSpeed" && !ripple) spedInPlace = true;
        checkOnClips(store, about, where);
      }
      const where = `seed ${seed}`;
      const isRestored = random.chance(0.3);
      if (isRestored) {
        const record = store.saveUndo(AI);
        const { store: again } = ProjectStore.fromUpdates([store.encodeState()]);
        if (!again) throw new Error("did not open again");
        if (record) again.restoreUndo([JSON.parse(JSON.stringify(record))]);
        store = again;
        counts.restored += 1;
      }
      if (byParts) {
        const some = randomFrom(seed + 1000);
        for (let time = 0; time < 5; time++) {
          const part = some.pick(store.partsOf(AI));
          const path = part?.paths[0];
          if (!part || !path) break;
          const was = notesOf(store);
          const result =
            part.state === "done"
              ? store.undoOriginPart(AI, [path])
              : store.redoOriginPart(AI, [path]);
          const what = `${where} part ${time} ${part.state} ${path.join("/")}`;
          if (!result.ok) {
            expect(notesOf(store), what).toEqual(was);
            continue;
          }
          checkOnClips(store, about, what);
          counts.parts += 1;
        }
      }
      const before = store.getState();
      const shownBefore = Object.fromEntries(
        Object.keys(shown).map((id) => [id, shownAt(store, notesOf(store)[id]!)]),
      );
      const result = store.undoOrigin(AI);
      if (!result.ok) return;
      counts.back += 1;
      checkOnClips(store, about, where);
      for (const note of Object.values(notesOf(store))) {
        // What AI said is gone, also what it asked: nobody else wrote on those.
        const text = `${where} ${note.id}`;
        if (note.by !== "ai") {
          expect([note.status, note.reply, note.task], text).toEqual([
            "pending",
            undefined,
            undefined,
          ]);
          expect(note.text, text).toBe(words[note.id] ?? note.id);
        } else {
          expect(words[note.id], text).toBeDefined();
        }
        // Where the clip a note was on first is back, the note is on it again.
        const old = start.notes?.[note.id]?.targets?.[0]?.clip;
        const isGone = old !== undefined && !before.timelines["main"]!.clips[old];
        const clip = old === undefined ? undefined : clipsOf(store)[old];
        const time = parseTime(start.notes?.[note.id]?.time ?? "0");
        const isBack = clip !== undefined && showsTime(clip, time);
        if (isGone && isBack && !isFree(note.id)) {
          expect(aboutOf(store, note), text).toBe(about[note.id]);
          counts.moved += 1;
        }
      }
      // A clip that AI cut and then removed does not come back after opening again: not about notes.
      if (isAlone && !isRestored) expect(result.kept, where).toEqual([]);
      if (!rippled && result.kept.length === 0) {
        // The person changed words only: every place is what it was.
        for (const [id, note] of Object.entries(start.notes ?? {})) {
          if (isFree(id)) continue;
          const { time, end, targets } = notesOf(store)[id]!;
          expect([time, end, targets], `${where} ${id}`).toEqual([
            note.time,
            note.end,
            note.targets,
          ]);
        }
        counts.exact += 1;
      } else if (result.kept.length === 0 && !spedInPlace) {
        // All of it went back: a note about a moment still shows what it did.
        for (const [id, was] of Object.entries(shown)) {
          if (isFree(id) || shownBefore[id]?.video !== was.video) continue;
          const now = shownAt(store, notesOf(store)[id]!);
          if (now?.video !== was.video) continue;
          expect(now.time, `${where} ${id}`).toBeCloseTo(was.time, 6);
          counts.timed += 1;
        }
      }
      const undone = notesOf(store);
      if (store.redoOrigin(AI).ok && result.kept.length === 0) {
        expect(notesOf(store), where).toEqual(before.notes);
        expect(store.undoOrigin(AI).ok).toBe(true);
        expect(notesOf(store), where).toEqual(undone);
      }
    });
  },
);
