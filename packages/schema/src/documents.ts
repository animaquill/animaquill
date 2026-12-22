import { z } from "zod";
import {
  Color,
  Duration,
  HttpsUrl,
  Id,
  LanguageId,
  Rate,
  RelativePath,
  Time,
  checkUnique,
  sortKeys,
  without,
} from "./basics.ts";
import { Value } from "./values.ts";

const Language = z.strictObject({
  id: LanguageId,
  name: z.string().min(1),
  /** Font family for this language, from the fonts of the project. */
  font: z.string().optional(),
});

/** Fractions of the picture that a platform covers with its own buttons and text. */
const SafeArea = z.strictObject({
  top: z.number().min(0).max(1),
  right: z.number().min(0).max(1),
  bottom: z.number().min(0).max(1),
  left: z.number().min(0).max(1),
});

/**
 * How much of each a project's own commands write (the project properties, AI): sizes a canvas can
 * have, lists people can read. Files are read as they are: what has more is a problem to look at
 * (`manifest-over-limit`), not a file that cannot be read.
 */
export const PROJECT_LIMITS = {
  /** Pixels on a side of a format: as much as browsers make a canvas. */
  side: 16384,
  formats: 16,
  languages: 64,
  /** Frames a second, of editing and of a format. */
  fps: 1000,
  /** Characters of the description. */
  description: 5000,
  credits: 100,
  /** Characters of a name: of a format, a language, a role or a name of a credit. */
  name: 100,
} as const;

/** A size and frame rate the project is made in and exported at, see `ProjectManifest.formats`. */
export const ProjectFormat = z.strictObject({
  id: Id,
  name: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: Rate,
  safeArea: SafeArea.optional(),
});

const Font = z.strictObject({
  family: z.string().min(1),
  asset: Id,
  weight: z.number().int().min(1).max(1000).optional(),
  style: z.enum(["normal", "italic"]).optional(),
});

const Tag = z.strictObject({
  name: z.string().min(1),
  color: Color.optional(),
  /** Nobody can change the project, neither people nor AI, until the tag is taken away. */
  locked: z.boolean().optional(),
});

/** animaquill.json: what makes a folder a project. See `ManifestFile` for reading one. */
export const ProjectManifest = z
  .strictObject({
    formatVersion: z.number().int().positive(),
    id: Id,
    name: z.string().min(1),
    description: z.string().optional(),
    /** The first one is the master language. */
    languages: z.array(Language).min(1),
    /** The first one is the master format. */
    /**
     * The frame rate of editing: what the ruler counts and what things land on. Times in a project
     * do not depend on it, so every format can have its own frame rate when it is exported.
     * Without it, the first format decides.
     */
    fps: Rate.optional(),
    formats: z.array(ProjectFormat).min(1),
    /** The first one opens by default. */
    timelines: z.array(Id).min(1),
    fonts: z.array(Font).optional(),
    tags: z.array(Tag).optional(),
    /** Which frame stands for the project. */
    cover: z.strictObject({ timeline: Id, time: Time }).optional(),
    credits: z.array(z.strictObject({ role: z.string(), name: z.string() })).optional(),
  })
  .superRefine((project, context) => {
    const unique = (items: readonly string[], field: string) => {
      items.forEach((item, index) => {
        if (items.indexOf(item) !== index) {
          context.addIssue({ code: "custom", path: [field, index], message: `重复：${item}` });
        }
      });
    };
    unique(
      project.languages.map((language) => language.id),
      "languages",
    );
    unique(
      project.formats.map((format) => format.id),
      "formats",
    );
    unique(project.timelines, "timelines");
  });

/** What the project said once: where the files of new assets went. See `RETIRED_ASSET_FIELDS`. */
const RETIRED_PROJECT_FIELDS: readonly string[] = ["defaultStorage"];

/** animaquill.json as a file has it, also one from before a field went. */
export const ManifestFile = z.preprocess(without(RETIRED_PROJECT_FIELDS), ProjectManifest);

/** What a video, a sound or a picture is like, as the editor found it out. */
export const MediaInfo = z.strictObject({
  duration: Duration.optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  fps: Rate.optional(),
  sampleRate: z.number().int().positive().optional(),
  channels: z.number().int().positive().optional(),
  /** Whether a video also has sound. */
  hasAudio: z.boolean().optional(),
});

/**
 * Free words that people find a resource by, each once: not what it is, which its kind says. See
 * docs/design/libraries.md, "分类". Unlike the tags of the project, they lock nothing.
 */
export const ResourceTags = z
  .array(z.string().trim().min(1, "标签不能是空的").max(40, "标签最多 40 个字"))
  .max(30, "最多 30 个标签")
  .refine((tags) => new Set(tags).size === tags.length, "标签不能重复");

/**
 * The SHA-256 of the content of a file: `sha256-` and the digest in URL-safe base64, with the `=`
 * at the end. Other tools may write it in plain base64 or in hexadecimal, see `isSameHash`.
 */
export const AssetHash = z.string().regex(/^sha256-[A-Za-z0-9+/=_-]+$/, "要写成 sha256-…");

declare const atob: (data: string) => string;

const HASH_PREFIX = "sha256-";
const DIGEST_BYTES = 32;

/**
 * The digest a hash stands for, in lower-case hexadecimal, whatever a tool wrote it as: what Git LFS
 * calls the oid of the content, see lfs.ts. Undefined for what is no hash of the format.
 */
export function hexDigestOf(hash: string): string | undefined {
  if (!hash.startsWith(HASH_PREFIX)) return undefined;
  const text = hash.slice(HASH_PREFIX.length);
  if (/^[0-9a-fA-F]{64}$/.test(text)) return text.toLowerCase();
  try {
    const bytes = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    if (bytes.length !== DIGEST_BYTES) return undefined;
    return [...bytes].map((byte) => byte.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}

/**
 * Whether two hashes of files stand for the same content. The format is public, so one can come
 * from a tool that writes hexadecimal, or base64 with or without padding.
 */
export function isSameHash(a: string, b: string): boolean {
  const digest = hexDigestOf(a);
  return digest !== undefined && digest === hexDigestOf(b);
}

export const Asset = z.strictObject({
  name: z.string().optional(),
  kind: z.enum(["video", "audio", "image", "font", "model", "other"]),
  /** Where the file is, or would be, inside the project. */
  path: RelativePath,
  /** Caches and exports know by this whether the content changed. */
  hash: AssetHash.optional(),
  size: z.number().int().nonnegative().optional(),
  info: MediaInfo.optional(),
  license: z.string().optional(),
  credit: z.string().optional(),
  /** Free words for finding it, such as 片头 or 竖屏可用. See `ResourceTags`. */
  tags: ResourceTags.optional(),
});

/**
 * What assets said once: where else than in the project their file was kept. A file that still says
 * it opens without it: the format was not out yet, so this is no migration and no new version.
 */
export const RETIRED_ASSET_FIELDS: readonly string[] = ["storage", "url"];
/** assets.json: every file a project uses, so that renaming one breaks nothing. */
export const Assets = z.strictObject({
  assets: z
    .record(Id, z.preprocess(without(RETIRED_ASSET_FIELDS), Asset))
    .overwrite(sortKeys),
});

/** libraries.json */
export const Libraries = z.strictObject({
  libraries: z.array(
    z.strictObject({
      id: Id,
      type: z.enum(["assets", "experience"]),
      source: HttpsUrl,
      /** A branch or a release to follow. */
      track: z.string().min(1),
      /** When two libraries offer the same thing, the lower number wins. */
      priority: z.number().int().optional(),
      /** Own libraries can follow the latest state while they are being worked on. */
      followLatest: z.boolean().optional(),
    }),
  ),
});

/** libraries.lock.json: what makes a render repeatable even when a library moves on. */
export const LibrariesLock = z.strictObject({
  libraries: z
    .record(
      Id,
      z.strictObject({
        commit: z.string().regex(/^[0-9a-f]{7,64}$/, "要写成 Git 提交的十六进制编号"),
        integrity: z.string().regex(/^sha256-[A-Za-z0-9+/=_-]+$/, "要写成 sha256-…"),
      }),
    )
    .overwrite(sortKeys),
});

const ParamType = z.enum(["text", "number", "color", "boolean", "choice", "asset"]);

const Param = z.strictObject({
  id: z.string().regex(/^[^\s.]+$/, "参数名不能有空格和点"),
  name: z.string().min(1),
  type: ParamType,
  default: Value.optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  options: z.array(z.string()).optional(),
});

const scriptManifest = {
  name: z.string().min(1),
  description: z.string().optional(),
  /** Which file starts it, relative to its folder. Runs as it is, so it has to be JavaScript. */
  entry: RelativePath.refine(
    (path) => /\.(html|js|mjs)$/.test(path),
    "入口要是 .html、.js 或 .mjs 文件：代码直接运行，不做 TypeScript 转换",
  ),
  /**
   * The version of the runtime interface it was written for. New editors keep supporting old
   * versions, so old projects still render the same.
   */
  runtime: z.number().int().positive(),
  params: z.array(Param).optional(),
  /** Free words for finding it, see `ResourceTags`. */
  tags: ResourceTags.optional(),
};

/** scenes/<id>/scene.json */
export const SceneManifest = z.strictObject({
  ...scriptManifest,
  presets: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        values: z.record(z.string(), Value).overwrite(sortKeys),
      }),
    )
    .optional(),
});

/** sounds/<id>/sound.json: code that makes sound, the way a scene makes pictures. */
export const SoundManifest = z.strictObject({
  ...scriptManifest,
  /** Named results of one program, for example one per kind of effect. */
  outputs: z.array(z.string().min(1)).optional(),
});

/** locales/<language>.json */
export const Locale = z.strictObject({
  strings: z
    .record(
      z.string().min(1),
      z.strictObject({
        text: z.string(),
        /** The master text this was translated from. When it differs, the translation is stale. */
        base: z.string().optional(),
        note: z.string().optional(),
      }),
    )
    .overwrite(sortKeys),
});

const Point = z.tuple([z.number(), z.number()]);

const Mark = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("area"),
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  z.strictObject({ type: z.literal("arrow"), from: Point, to: Point }),
  z.strictObject({ type: z.literal("stroke"), points: z.array(Point).min(2) }),
]);

const Note = z.strictObject({
  id: Id,
  status: z.enum(["pending", "working", "review", "done", "rejected"]),
  text: z.string(),
  timeline: Id,
  time: Time,
  end: Time.optional(),
  /** The version it was written in. */
  language: z.string().optional(),
  format: z.string().optional(),
  /** Objects it points at, by clip and property tree path. */
  targets: z
    .array(
      z.strictObject({ clip: Id, path: z.string().min(1).optional(), name: z.string().optional() }),
    )
    .optional(),
  /** Coordinates are fractions of the picture. */
  marks: z.array(Mark).optional(),
  /** What was shown by dragging: an illustration, not a change to the project. */
  changes: z
    .array(z.strictObject({ path: z.string().min(1), from: Value.optional(), to: Value }))
    .optional(),
  createdAt: z.iso.datetime(),
});

/** notes.json: annotations, which live with the project but never reach an export. */
export const Notes = z.strictObject({
  notes: z
    .array(Note)
    .overwrite((notes) =>
      notes.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    )
    .superRefine((notes, context) => checkUnique(notes, context, (index) => [index, "id"])),
});

export type ProjectManifest = z.output<typeof ProjectManifest>;
export type Asset = z.output<typeof Asset>;
export type Assets = z.output<typeof Assets>;
export type Libraries = z.output<typeof Libraries>;
export type LibrariesLock = z.output<typeof LibrariesLock>;
export type SceneManifest = z.output<typeof SceneManifest>;
export type SoundManifest = z.output<typeof SoundManifest>;
export type Locale = z.output<typeof Locale>;
export type Notes = z.output<typeof Notes>;
