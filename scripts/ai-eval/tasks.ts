import type { ProjectState } from "../../packages/core/src/index.ts";
import { clipEnd, orderedSections } from "../../packages/core/src/index.ts";
import { add, compare, parseTime } from "../../packages/schema/src/index.ts";

/**
 * What the assistant is asked, in the words of people who make videos and not in those of the
 * editor, and what has to be there afterwards. Each task starts from a project of its own, so that
 * one can run alone and compares with the same one of another run.
 */

/** What a task left behind, read from the project and not from what the model says of it. */
export interface Outcome {
  readonly before: ProjectState;
  readonly after: ProjectState;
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
  readonly checks: (outcome: Outcome) => readonly Check[];
}

const main = (state: ProjectState) => {
  const timeline = Object.values(state.timelines)[0];
  if (!timeline) throw new Error("the project has no timeline");
  return timeline;
};

const toNumber = (time: string): number => {
  const { n, d } = parseTime(time);
  return Number(n) / Number(d);
};

const round = (value: number) => Math.round(value * 1000) / 1000;

export const lengthOf = (state: ProjectState): number => {
  let length = parseTime("0");
  for (const { duration } of orderedSections(main(state)))
    length = add(length, parseTime(duration));
  return Number(length.n) / Number(length.d);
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

const picturesOf = (state: ProjectState) => clipsOf(state).filter((clip) => !isSound(clip));
const soundsOf = (state: ProjectState) => clipsOf(state).filter(isSound);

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

const isTall = (format: { readonly width: number; readonly height: number }) =>
  format.height > format.width;

export const TASKS: readonly Task[] = [
  {
    id: "sky",
    title: "15 秒科普",
    words: "帮我做个 15 秒左右的小科普，讲讲天为什么是蓝的。要有标题、有动画，别光放字。",
    start: "empty",
    checks: ({ after }) => {
      const scenes = picturesOf(after).filter(({ source }) => source.kind === "scene");
      return [...lasts(after, 13, 17), check("用场景画出来", scenes.length > 0, "没有场景片段")];
    },
  },
  {
    id: "faster",
    title: "第二段加快、标题更醒目",
    words: "第二段有点拖，快一点。片头的标题也不够醒目，换个带劲的样式。",
    start: "sky",
    checks: ({ before, after }) => {
      const second = main(after).clips.clip_scatter;
      const was = main(before).clips.clip_scatter;
      const length = second ? toNumber(second.duration) : 0;
      const shorter = second && was ? length < toNumber(was.duration) - 0.2 : false;
      return [
        check("第二段变短了", shorter, second ? `${round(length)} 秒` : "片段没了"),
        check(
          "片头改过",
          codeOf(before, "intro") !== codeOf(after, "intro") ||
            JSON.stringify(main(before).clips.clip_intro) !==
              JSON.stringify(main(after).clips.clip_intro),
          "没有改动",
        ),
        check("结尾没动过", codeOf(before, "ending") === codeOf(after, "ending"), "结尾的代码变了"),
        ...lasts(after, 8, 14.8),
      ];
    },
  },
  {
    id: "cut",
    title: "剪三段加叠化和字幕条",
    words:
      "我导入了一段采访，帮我剪成三段，中间用叠化接上，每段底下来一条字幕条，写上这段在讲什么。",
    start: "video",
    checks: ({ after }) => {
      const pictures = picturesOf(after);
      const parts = pictures.filter(({ source }) => source.kind === "video");
      const bars = pictures.filter(({ source }) => source.kind !== "video");
      const joins = Object.values(main(after).joins ?? {});
      const end = round(pictureEnd(after));
      return [
        check("视频剪成三段", parts.length === 3, `${parts.length} 段`),
        check("两处转场", joins.length >= 2, `${joins.length} 处`),
        check("有三条字幕", bars.length >= 3, `${bars.length} 条`),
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
    checks: ({ after }) => [
      ...lasts(after, 4.8, 5.2),
      check("画面上有东西", picturesOf(after).length > 0, "没有片段"),
    ],
  },
  {
    id: "sound",
    title: "背景音乐和音效",
    words: "给这个视频配点背景音乐，再加点音效，要跟画面对得上。",
    start: "sky",
    checks: ({ before, after }) => {
      const sounds = soundsOf(after);
      const longest = Math.max(0, ...sounds.map(({ duration }) => toNumber(duration)));
      const end = lengthOf(after);
      const late = sounds.filter((clip) => {
        const at = clipEnd(clip);
        return Number(at.n) / Number(at.d) > end + 0.1;
      });
      return [
        check("有背景音乐", longest >= end * 0.7, `最长的声音 ${round(longest)} 秒`),
        check("有音效", sounds.length >= 2, `${sounds.length} 个声音片段`),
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
    checks: ({ before, after }) => {
      const formats = after.manifest.formats;
      const changed = Object.keys(after.scenes).filter(
        (scene) => codeOf(before, scene) !== codeOf(after, scene),
      );
      return [
        check(
          "有竖屏的画幅",
          formats.some(isTall),
          formats.map(({ width, height }) => `${width}×${height}`).join("、"),
        ),
        check("场景重新排过", changed.length > 0, "场景的代码都没改"),
        ...lasts(after, 14, 16),
      ];
    },
  },
];
