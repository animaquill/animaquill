import { CURRENT_SCENE_RUNTIME, type SceneManifest } from "@animaquill/schema";

/** Nothing but a stage and a title, with `aq/kit` at hand. */
const PAGE = `<!doctype html>
<html data-theme="ink">
  <head>
    <meta charset="utf-8" />
  </head>
  <body>
    <div class="k-stage k-center" data-out="fade">
      <h1 class="k-display" id="title" data-param="title" data-fit data-in="rise"></h1>
    </div>
    <script type="module">
      import "aq/kit";
    </script>
  </body>
</html>
`;

export interface BlankWords {
  /** What the parameter with the title is called, and what it says at first. */
  readonly param: string;
  readonly title: string;
}

/** What a new scene starts out as where people start from nothing: a stage and a title to type. */
export function blankScene(
  name: string,
  { param, title }: BlankWords,
): { readonly manifest: SceneManifest; readonly files: Readonly<Record<string, string>> } {
  return {
    manifest: {
      name,
      entry: "index.html",
      runtime: CURRENT_SCENE_RUNTIME,
      params: [{ id: "title", name: param, type: "text", default: title }],
    },
    files: { "index.html": PAGE },
  };
}
