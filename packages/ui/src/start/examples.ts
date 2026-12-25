import type { FolderFile, SourceFolder } from "@animaquill/host";
import { Emitter } from "../workbench/emitter.ts";

/**
 * The examples and templates that come with the editor: projects next to the page as files, with an
 * `index.json` that lists them, see `packages/web/examples/README.md`. Without one, or with nothing
 * in it, the start page shows none. Nothing of a project is read before people open it.
 */

/** Where the examples are. The page is not always at the top, see the addresses of projects. */
export const EXAMPLES_URL = "/examples/";
export const EXAMPLES_VERSION = 1;

export interface Example {
  readonly id: string;
  /** An example shows what can be made; a template is there to put one's own things into. */
  readonly kind: "example" | "template";
  readonly name: string;
  /** How long its video is, in seconds. */
  readonly seconds: number | undefined;
  /** The shape of its picture, which its cover has too: width over height. */
  readonly ratio: number;
  /** The address of its picture, and of a short video or moving picture of it. */
  readonly cover: string;
  readonly preview: string | undefined;
  /** The files of its project folder, by their path in it. */
  readonly files: readonly { readonly path: string; readonly url: string }[];
}

/** A path of a file in the folder of the examples, and nothing outside of it. */
const isInside = (path: unknown): path is string =>
  typeof path === "string" &&
  path !== "" &&
  !path.includes("\\") &&
  path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/** Takes what an index says. What is not right in it is left out, and says so for who writes it. */
export function parseExamples(value: unknown, base: string): readonly Example[] {
  const { version, examples } = (value ?? {}) as { version?: unknown; examples?: unknown };
  if (version !== EXAMPLES_VERSION || !Array.isArray(examples)) return [];
  const at = (path: string) =>
    new URL(path.split("/").map(encodeURIComponent).join("/"), base).href;
  return examples.flatMap((each: Record<string, unknown> | null): Example[] => {
    const { id, kind, name, seconds, width, height, cover, preview, files } = each ?? {};
    const isRight =
      isInside(id) &&
      !id.includes("/") &&
      (kind === "example" || kind === "template") &&
      typeof name === "string" &&
      isInside(cover) &&
      Array.isArray(files) &&
      files.length > 0 &&
      files.every(isInside);
    if (!isRight) {
      console.warn("An example is not listed right", each);
      return [];
    }
    const isSize = (size: unknown): size is number => typeof size === "number" && size > 0;
    return [
      {
        id,
        kind,
        name,
        seconds: isSize(seconds) ? seconds : undefined,
        ratio: isSize(width) && isSize(height) ? width / height : 16 / 9,
        cover: at(`${id}/${cover}`),
        preview: isInside(preview) ? at(`${id}/${preview}`) : undefined,
        files: (files as string[]).map((path) => ({ path, url: at(`${id}/project/${path}`) })),
      },
    ];
  });
}

type Fetch = (url: string) => Promise<Response>;

/**
 * The project folder of an example. All its files are asked for as the first one is read: a film has
 * a hundred small ones, and one after the other each would wait for its own way to the server.
 */
export function folderOfExample(example: Example, get: Fetch = (url) => fetch(url)): SourceFolder {
  const fetched = async ({ path, url }: Example["files"][number]): Promise<File> => {
    const response = await get(url);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return new File([await response.blob()], path.split("/").at(-1) as string);
  };
  let coming: ReadonlyMap<string, Promise<File>> | undefined;
  const all = () =>
    new Map(
      example.files.map((file) => {
        const one = fetched(file);
        // Whoever reads it hears of it; nobody may, where one before it has stopped the reading.
        one.catch(() => {});
        return [file.path, one] as const;
      }),
    );
  return {
    name: example.name,
    async *files() {
      for (const { path } of example.files) {
        const file: FolderFile = {
          path,
          read: () => (coming ??= all()).get(path) as Promise<File>,
        };
        yield file;
      }
    },
  };
}

/** Which examples there are, read once people look at the start page. */
export class StartExamples {
  readonly #get: Fetch;
  readonly #base: () => string;
  readonly #emitter = new Emitter();
  #list: readonly Example[] = [];
  #loading: Promise<void> | undefined;

  constructor(
    get: Fetch = (url) => fetch(url),
    base = () => new URL(EXAMPLES_URL, document.baseURI).href,
  ) {
    this.#get = get;
    this.#base = base;
  }

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): readonly Example[] => this.#list;

  /** Without a network, or an index, there are none; the next look tries again. */
  load(): Promise<void> {
    this.#loading ??= this.#read().catch(() => {
      this.#loading = undefined;
    });
    return this.#loading;
  }

  async #read(): Promise<void> {
    const base = this.#base();
    const response = await this.#get(`${base}index.json`);
    // A server that has no examples may answer with the page itself.
    const isJson = response.headers.get("content-type")?.includes("json") === true;
    if (!response.ok || !isJson) return;
    this.#list = parseExamples(await response.json(), base);
    this.#emitter.emit();
  }
}
