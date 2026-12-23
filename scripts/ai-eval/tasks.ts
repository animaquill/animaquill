import type { ProjectState } from "../../packages/core/src/index.ts";
import { clipEnd, placedSections } from "../../packages/core/src/index.ts";
import { compare, parseTime } from "../../packages/schema/src/index.ts";
import { bounces, changeOf, changes, isEmpty, wentRight, type Picture } from "./pictures.ts";

/**
 * What the assistant is asked, in the words of people who make videos and not in those of the
 * editor, and what has to be there afterwards. Each task starts from a project of its own, so that
 * one can run alone and compares with the same one of another run.
 */

/** A frame as the export renders it. */
export interface Moment {
  /** Seconds. */
  readonly at: number;
  /** The words on it, and those of them that go past an edge of the picture. */
  readonly words: readonly string[];
  readonly past: readonly string[];
  /** Small. Only where the browser rendered it. */
  readonly picture?: Picture;
}

/** What is heard, measured as the export mixes it. */
export interface Heard {
  /** The clips with a sound that is loud enough to hear. */
  readonly audible: readonly string[];
  /** How many seconds of the whole mix are silent. */
  readonly silence: number;
}

/**
 * What a task left behind, read from the project and from what it renders, and not from what the
 * model says of it.
 */
export interface Outcome {
  readonly before: ProjectState;
  readonly after: ProjectState;
  /** The finished work, evenly from its first frame on, in the format `formatOf` picks. */
  readonly seen?: readonly Moment[];
  /** The first scene of the film a task began with, and as it is now, when all of it is there. */
  readonly title?: { readonly before: Moment; readonly after: Moment };
  /** Only for a task that `listens`. */
  readonly heard?: Heard;
}

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  /** What was found, where it is not what was asked for. */
  readonly found?: string;
  /** Nothing measured it, so that it did not fail says nothing. */
  readonly unmeasured?: true;
}

export interface Task {
  readonly id: string;
  readonly title: string;
  readonly words: string;
  /** An empty project, one with a video in it, or the film about the sky. */
  readonly start: "empty" | "video" | "sky";
  /** How many frames of the finished work to look at: movement that is over soon needs more. */
  readonly frames?: number;
  readonly listens?: true;
  /** Looks at the first scene before and after. */
  readonly compares?: true;
  readonly checks: (outcome: Outcome) => readonly Check[];
}

/** So many frames show what is there. */
export const FRAMES = 24;

/** The format to look at the work in: the first, or the upright one of a film made upright. */
export const formatOf = (task: Task, state: ProjectState): string | undefined => {
  const { formats } = state.manifest;
  return (task.id === "portrait" ? (formats.find(isTall) ?? formats[0]) : formats[0])?.id;
};

const main = (state: ProjectState) => {
  const timeline = Object.values(state.timelines)[0];
  if (!timeline) throw new Error("the project has no timeline");
  return timeline;
};

export const toNumber = (time: string): number => {
  const { n, d } = parseTime(time);
  return Number(n) / Number(d);
};

const round = (value: number) => Math.round(value * 1000) / 1000;

export const lengthOf = (state: ProjectState): number => {
  // Where the last section ends: it can be without a duration of its own.
  const { end } = placedSections(main(state)).at(-1) ?? { end: parseTime("0") };
  return Number(end.n) / Number(end.d);
};

/** Where the last clip ends that is no sound. */
export const pictureEnd = (state: ProjectState): number => {
  let end = parseTime("0");
  for (const clip of picturesOf(state)) {
    const at = clipEnd(clip);
    if (compare(at, end) > 0) end = at;
  }
  return Number(end.n) / Number(end.d);
};

const clipsOf = (state: ProjectState) =>
  Object.values(main(state).clips).toSorted((a, b) => toNumber(a.start) - toNumber(b.start));

const isSound = (clip: { readonly source: { readonly kind: string } }) =>
  clip.source.kind === "audio" || clip.source.kind === "sound";

/** The clips of the picture, from the first on. */
export const picturesOf = (state: ProjectState) => clipsOf(state).filter((clip) => !isSound(clip));
export const soundsOf = (state: ProjectState) => clipsOf(state).filter(isSound);

const check = (name: string, ok: boolean, found: unknown): Check =>
  ok ? { name, ok } : { name, ok, found: String(found) };

/** The picture is as long as asked, and the timeline ends with it: no black after the end. */
function lasts(state: ProjectState, from: number, to: number): readonly Check[] {
  const end = round(pictureEnd(state));
  const length = round(lengthOf(state));
  return [
    check(
      from === to ? `长 ${from} 秒` : `长 ${from}–${to} 秒`,
      end >= from && end <= to,
      `${end} 秒`,
    ),
    check("片尾没有黑场", length - end < 0.1, `画面到 ${end} 秒，时间轴 ${length} 秒`),
  ];
}

/** The files of a scene as one text. */
const codeOf = (state: ProjectState, scene: string) =>
  Object.entries(state.files)
    .filter(([path]) => path.startsWith(`scenes/${scene}/`))
    .map(([, text]) => text)
    .join("\n");

/** The same without what a browser does not read: a comment or a space is no other look. */
const bareCodeOf = (state: ProjectState, scene: string) =>
  codeOf(state, scene)
    .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|(?<![:"'])\/\/.*$/gm, "")
    .replace(/\s+/g, "");

/** A check of what was seen or heard: not measured where nothing was. */
const measured = <T>(
  name: string,
  what: T | undefined,
  holds: (what: T) => readonly [ok: boolean, found: unknown],
): Check => {
  if (what === undefined) return { name, ok: true, unmeasured: true };
  return check(name, ...holds(what));
};

type Shown = Moment & { readonly picture: Picture };

/** The moments with their pictures, where all of them have one. */
const shownOf = (seen: readonly Moment[] | undefined): readonly Shown[] | undefined =>
  seen && seen.length > 0 && seen.every((moment): moment is Shown => moment.picture !== undefined)
    ? seen
    : undefined;

/** Something is on the picture as it starts, and nearly all the time after. */
function filled(outcome: Outcome): readonly Check[] {
  return [
    measured("第一帧就有画面，中间不空", shownOf(outcome.seen), (shown) => {
      const empty = shown.filter(({ picture }) => isEmpty(picture)).map(({ at }) => at);
      return [
        !empty.includes(0) && empty.length <= shown.length / 8,
        `${empty.slice(0, 6).map(round).join("、")} 秒是空的`,
      ];
    }),
  ];
}

/** The clips of the picture that are on at a moment. */
const onAt = (state: ProjectState, at: number) =>
  picturesOf(state)
    .filter(
      (clip) => toNumber(clip.start) <= at && at < toNumber(clip.start) + toNumber(clip.duration),
    )
    .map(({ id }) => id)
    .join(" ");

/** How much of the time the picture moves while the same clips are on: a cut is no movement. */
export function moving(state: ProjectState, shown: readonly Shown[]): number {
  let pairs = 0;
  let moved = 0;
  for (const [index, now] of shown.entries()) {
    const was = shown[index - 1];
    if (!was || onAt(state, was.at) !== onAt(state, now.at)) continue;
    pairs += 1;
    if (changes(was.picture, now.picture)) moved += 1;
  }
  return pairs === 0 ? 0 : moved / pairs;
}

/** The words of texts and captions on the timeline at some time between two: no scene draws them. */
const textsAt = (state: ProjectState, from: number, to: number): readonly string[] =>
  picturesOf(state).flatMap(({ source, start, duration }) => {
    const begin = toNumber(start);
    const there = begin < to && begin + toNumber(duration) > from;
    return there && source.kind === "text" ? [String(source.text)] : [];
  });

const allWords = (seen: readonly Moment[]) => [...new Set(seen.flatMap(({ words }) => words))];
const quote = (words: readonly string[]) =>
  words.length === 0 ? "没有字" : words.slice(0, 4).join(" / ");

const isTall = (format: { readonly width: number; readonly height: number }) =>
  format.height > format.width;

export const TASKS: readonly Task[] = [
  {
    id: "sky",
    title: "15 秒科普",
    words: "帮我做个 15 秒左右的小科普，讲讲天为什么是蓝的。要有标题、有动画，别光放字。",
    start: "empty",
    checks: (outcome) => {
      const { after, seen } = outcome;
      const scenes = picturesOf(after).filter(({ source }) => source.kind === "scene");
      const start = seen?.filter(({ at }) => at <= lengthOf(after) / 3);
      return [
        ...lasts(after, 13, 17),
        check("用场景画出来", scenes.length > 0, "没有场景片段"),
        ...filled(outcome),
        measured("开头有标题", start, (moments) => [
          allWords(moments).join("").length >= 4,
          quote(allWords(moments)),
        ]),
        measured("讲的是天为什么蓝", seen, (moments) => [
          /蓝/.test(allWords(moments).join("")),
          quote(allWords(moments)),
        ]),
        measured("有动画，不是一张张静止的画", shownOf(seen), (shown) => [
          moving(after, shown) >= 0.3,
          `只有 ${Math.round(moving(after, shown) * 100)}% 的时间在动`,
        ]),
      ];
    },
  },
  {
    id: "faster",
    title: "第二段加快、标题更醒目",
    words: "第二段有点拖，快一点。片头的标题也不够醒目，换个带劲的样式。",
    start: "sky",
    compares: true,
    checks: (outcome) => {
      const { before, after, title } = outcome;
      const second = main(after).clips.clip_scatter;
      const was = main(before).clips.clip_scatter;
      const length = second ? toNumber(second.duration) : 0;
      const shorter = second && was ? length < toNumber(was.duration) - 0.2 : false;
      return [
        check("第二段变短了", shorter, second ? `${round(length)} 秒` : "片段没了"),
        measured("片头的标题看着不一样了，字还在", title, (both) => {
          const [old, now] = [both.before.picture, both.after.picture];
          if (!old || !now) return [false, "没有画面"];
          if (!/蓝/.test(both.after.words.join(""))) return [false, quote(both.after.words)];
          return [changeOf(old, now).share >= 0.01, "画面几乎没变"];
        }),
        check("结尾没动过", codeOf(before, "ending") === codeOf(after, "ending"), "结尾的代码变了"),
        ...lasts(after, 8, 14.8),
        ...filled(outcome),
      ];
    },
  },
  {
    id: "cut",
    title: "剪三段加叠化和字幕条",
    words:
      "我导入了一段采访，帮我剪成三段，中间用叠化接上，每段底下来一条字幕条，写上这段在讲什么。",
    start: "video",
    checks: (outcome) => {
      const { after, seen } = outcome;
      const pictures = picturesOf(after);
      const videos = pictures.filter(({ source }) => source.kind === "video");
      // A short one over a cut is how a transition is made by hand, not a part.
      const longest = Math.max(0, ...videos.map(({ duration }) => toNumber(duration)));
      const parts = videos.filter(({ duration }) => toNumber(duration) >= longest / 4);
      const cuts = parts.slice(1).map(({ start }) => toNumber(start));
      const byHand = cuts.filter((cut) =>
        pictures.some((clip) => {
          const start = toNumber(clip.start);
          const end = start + toNumber(clip.duration);
          const fadesIn = clip.enter !== undefined && start >= cut - 1.5 && start <= cut + 0.1;
          const fadesOut = clip.exit !== undefined && end >= cut - 0.1 && end <= cut + 1.5;
          return clip.source.kind === "video" && (fadesIn || fadesOut);
        }),
      );
      const joins = Math.max(Object.values(main(after).joins ?? {}).length, byHand.length);
      const end = round(pictureEnd(after));
      return [
        check(
          "视频剪成三段",
          parts.length === 3,
          videos.map(({ duration }) => `${round(toNumber(duration))} 秒`).join("、"),
        ),
        check("两处转场", joins >= 2, `${joins} 处`),
        measured("每段都有自己的字幕", seen, (moments) => {
          const said = parts.map(({ start, duration }) => {
            // Away from its edges, where the one beside it can still show through a transition.
            const from = toNumber(start) + toNumber(duration) * 0.25;
            const to = toNumber(start) + toNumber(duration) * 0.75;
            return [
              ...allWords(moments.filter(({ at }) => at >= from && at <= to)),
              ...textsAt(after, from, to),
            ].join(" ");
          });
          return [
            said.every((words) => words.trim() !== "") && new Set(said).size === parts.length,
            said.map((words) => words || "没有字").join(" / "),
          ];
        }),
        ...filled(outcome),
        ...lasts(after, Math.min(end, 0.5), Math.max(end, 0.5)).slice(1),
      ];
    },
  },
  {
    id: "path",
    title: "沿路径加弹性",
    words:
      "做个 5 秒的小动画：一个圆角方块沿着一条弯弯的路线从左边跑到右边，停的时候弹两下，路线也淡淡地画出来。",
    start: "empty",
    frames: 48,
    checks: (outcome) => {
      const pictures = shownOf(outcome.seen)?.map(({ picture }) => picture);
      return [
        ...lasts(outcome.after, 4.8, 5.2),
        ...filled(outcome),
        measured("有东西从左边跑到右边", pictures, (shown) => {
          const far = wentRight(shown);
          return [far >= 0.35, `只走了画面的 ${Math.round(far * 100)}%`];
        }),
        measured("停的时候弹了", pictures, (shown) => [bounces(shown), "停下就不动了，或者没停"]),
      ];
    },
  },
  {
    id: "sound",
    title: "背景音乐和音效",
    words: "给这个视频配点背景音乐，再加点音效，要跟画面对得上。",
    start: "sky",
    listens: true,
    checks: ({ before, after, heard }) => {
      const sounds = soundsOf(after);
      const end = lengthOf(after);
      const audible = sounds.filter(({ id }) => heard?.audible.includes(id));
      const long = audible.filter(({ duration }) => toNumber(duration) >= end * 0.2);
      const music = long.reduce((sum, { duration }) => sum + toNumber(duration), 0);
      // One shorter than this is a click at most.
      const effects = audible.filter(
        (clip) => !long.includes(clip) && toNumber(clip.duration) >= 0.05,
      );
      const late = sounds.filter((clip) => {
        const at = clipEnd(clip);
        return Number(at.n) / Number(at.d) > end + 0.1;
      });
      return [
        measured("听得到背景音乐", heard, () => [
          music >= end * 0.7,
          `听得到的长声音一共 ${round(music)} 秒`,
        ]),
        measured("听得到音效", heard, () => [
          effects.length > 0,
          `${sounds.length} 个声音片段里没有听得到的短声音`,
        ]),
        measured("没有大段静音", heard, ({ silence }) => [
          silence <= end * 0.3,
          `静音 ${round(silence)} 秒`,
        ]),
        check("声音不超出片尾", late.length === 0, `${late.length} 个超出`),
        check(
          "画面没动过",
          JSON.stringify(picturesOf(before)) === JSON.stringify(picturesOf(after)),
          "画面的片段变了",
        ),
      ];
    },
  },
  {
    id: "portrait",
    title: "横屏改竖屏",
    words: "这个要发抖音，帮我改成竖屏的。别只是裁一下，字和图都重新摆一下。",
    start: "sky",
    checks: (outcome) => {
      const { before, after, seen } = outcome;
      const formats = after.manifest.formats;
      const changed = Object.keys(after.scenes).filter(
        (scene) => bareCodeOf(before, scene) !== bareCodeOf(after, scene),
      );
      return [
        check(
          "有竖屏的画幅",
          formats.some(isTall),
          formats.map(({ width, height }) => `${width}×${height}`).join("、"),
        ),
        check("场景重新排过", changed.length > 0, "场景的代码都没改，或者只改了注释"),
        measured("字都在，没有出画面的", seen, (moments) => {
          // One that comes in from outside is past the edge for a moment, and not to blame.
          const past = allWords(moments).filter((word) => {
            const on = moments.filter(({ words }) => words.includes(word));
            return on.filter((moment) => moment.past.includes(word)).length > on.length / 2;
          });
          return [
            past.length === 0 && /蓝/.test(allWords(moments).join("")),
            past.length > 0 ? `出了画面：${quote(past)}` : quote(allWords(moments)),
          ];
        }),
        ...lasts(after, 14, 16),
        ...filled(outcome),
      ];
    },
  },
];
