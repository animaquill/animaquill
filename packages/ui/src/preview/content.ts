import {
  entryOf,
  sceneFilesOf,
  type ProjectState,
  type RenderPlan,
  type SceneSource,
} from "@animaquill/core";
import type { ToCompositor } from "@animaquill/render";
import { editorBuiltIns, type BuiltInFiles } from "./built-in.ts";
import { sceneFontFiles } from "./scene-fonts.ts";
import { editorFonts, type FontShelf } from "../text/font-shelf.ts";

export interface SceneContent {
  /** What goes to the compositor. */
  readonly message: Extract<ToCompositor, { type: "scene-files" }>;
  /** The built-in libraries that could not be had, by id: there was no network. */
  readonly missing: readonly string[];
  /** The fonts it names that could not be had, by family. */
  readonly missingFonts: readonly string[];
}

/** The files a scene is drawn from, by what is in them: those of its assets and of its fonts. */
export const filesOfScene = ({ assets, fonts }: SceneSource): readonly string[] => [
  ...assets.map(({ file }) => file),
  ...fonts.flatMap(({ files }) => files.map(({ hash }) => hash)),
];

/** Whether a plan shows a scene in this state of the project. */
function sourceIn(plan: RenderPlan | undefined, scene: string, revision: string) {
  for (const { source } of plan?.layers ?? []) {
    if (source.kind === "scene" && source.scene === scene && source.revision === revision) {
      return source;
    }
  }
  return undefined;
}

/**
 * A scene only gets what the plan says is its own, however it asks. The preview, exports and the
 * pictures for AI all have it from here.
 */
export async function sceneContent(
  state: ProjectState,
  plan: RenderPlan | undefined,
  { scene, revision }: Pick<SceneSource, "scene" | "revision">,
  mediaOf: (hash: string) => Promise<Blob | undefined>,
  builtIns: BuiltInFiles = editorBuiltIns,
  shelf: FontShelf = editorFonts,
): Promise<SceneContent | undefined> {
  const source = sourceIn(plan, scene, revision);
  if (!source) return undefined;
  const files = new Map(
    sceneFilesOf(state, scene).map((path) => [path, new Blob([entryOf(state.files, path) ?? ""])]),
  );
  const assets = new Map<string, Blob>();
  const missing: string[] = [];
  const [fonts] = await Promise.all([
    sceneFontFiles(source.fonts, mediaOf, shelf),
    ...source.libraries.map(async (id) => {
      try {
        for (const [path, file] of await builtIns(id)) files.set(path, file);
      } catch {
        missing.push(id);
      }
    }),
    ...source.assets.map(async ({ id, file }) => {
      // The scene says so itself when it asks for one that is not there, and it can run without it.
      const media = await mediaOf(file).catch(() => undefined);
      if (media) assets.set(id, media);
    }),
  ]);
  for (const [path, file] of fonts.files) files.set(path, file);
  const message = { type: "scene-files", scene, revision, files, assets } as const;
  return { message, missing: missing.toSorted(), missingFonts: fonts.missing };
}
