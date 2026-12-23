import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { build, type Rollup } from "vite";
import type { OpenScene } from "../../scene/e2e/harness/messages.ts";
import { openScene, TestScene } from "../../scene/e2e/support.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export const EXAMPLES = readdirSync(here("../src/kit/examples"));

export const TEMPLATES = readdirSync(here("../templates")).map((id) => `templates/${id}`);

let bundled: Promise<string> | undefined;

/** The kit as one module, the way it goes out. */
export function kit(): Promise<string> {
  bundled ??= (async () => {
    const output = (await build({
      configFile: false,
      logLevel: "warn",
      build: {
        write: false,
        minify: true,
        target: "esnext",
        lib: { entry: here("../src/kit/index.ts"), formats: ["es"], fileName: () => "kit.js" },
      },
    })) as Rollup.RollupOutput[] | Rollup.RollupOutput;
    const [result] = Array.isArray(output) ? output : [output];
    const chunk = result?.output.find((file) => file.type === "chunk");
    if (chunk?.type !== "chunk") throw new Error("Nothing came out of the kit");
    return chunk.code;
  })();
  return bundled;
}

/** Where a name in an import leads, which is the business of the editor and not of these tests. */
const MAP = `<script type="importmap">{"imports":{"aq/kit":"../../code/kit.js"}}</script>`;

export const SHAPES = {
  wide: { width: 1920, height: 1080 },
  tall: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  classic: { width: 1440, height: 1080 },
} as const;

type Options = Partial<Omit<OpenScene, "files" | "entry">> & {
  readonly files?: OpenScene["files"];
};

/** Opens a page that uses the kit. */
export async function openKit(
  page: Page,
  html: string,
  { files, ...options }: Options = {},
): Promise<TestScene> {
  await page.goto("/?size=1920x1920");
  const scene = html.includes("<head>") ? html.replace("<head>", `<head>${MAP}`) : `${MAP}${html}`;
  return openScene(page, {
    stage: "plain",
    fps: 30,
    view: SHAPES.wide,
    ...options,
    entry: "scenes/test/index.html",
    files: { "scenes/test/index.html": scene, "code/kit.js": await kit(), ...files },
  });
}

interface Manifest {
  readonly params: NonNullable<OpenScene["params"]>;
}

/** One of the examples, or a template. */
export function example(id: string): {
  readonly html: string;
  readonly params: Manifest["params"];
} {
  const folder = id.startsWith("templates/") ? "../" : "../src/kit/examples/";
  const read = (name: string) => readFileSync(here(`${folder}${id}/${name}`), "utf8");
  const { params } = JSON.parse(read("scene.json")) as Manifest;
  return { html: read("index.html"), params };
}

/** `frames` in another order that is the same every time. */
export function shuffled(frames: readonly number[]): number[] {
  const left = [...frames];
  const order: number[] = [];
  for (let at = 7; left.length > 0; at += 5) order.push(...left.splice(at % left.length, 1));
  return order;
}

/**
 * Everything a frame looks like, as text: the computed style of every element, what it says and what
 * is on its canvases. Called in the scene.
 */
export function pageAsText(): string {
  /** The text would be megabytes, so this is a hash of it (FNV-1a). */
  const pixelsOf = (canvas: HTMLCanvasElement) => {
    const { width, height } = canvas;
    const data = canvas.getContext("2d")?.getImageData(0, 0, width, height).data;
    let hash = 0x811c9dc5;
    for (const value of new Uint32Array(data?.buffer ?? new ArrayBuffer(0))) {
      hash = Math.imul(hash ^ value, 0x01000193);
    }
    return hash;
  };
  const lines: string[] = [];
  for (const element of document.querySelectorAll("html, body, body *")) {
    if (element instanceof HTMLScriptElement || element instanceof HTMLStyleElement) continue;
    const style = getComputedStyle(element);
    let line = `${element.localName}#${element.id}.${element.getAttribute("class") ?? ""}`;
    // Variables come in an order that is another one each time a page opens.
    for (const name of [...style].toSorted()) {
      line += `;${name}:${style.getPropertyValue(name)}`;
    }
    for (const { name, value } of element.attributes) {
      // A style that had something in it and one that never did are the same.
      if (name !== "style" || value !== "") line += `;${name}=${value}`;
    }
    const words = [...element.childNodes].filter((node) => node instanceof Text);
    line += `;${words
      .map(({ data }) => data)
      .join("")
      .replaceAll(/\s+/g, " ")}`;
    if (element instanceof HTMLCanvasElement) line += `;${pixelsOf(element)}`;
    lines.push(line);
  }
  return lines.join("\n");
}

/** Where two of those differ, in words: the whole of them is far too long to look at. */
export function differences(one = "", other = ""): string[] {
  const [before, after] = [one.split("\n"), other.split("\n")];
  const found: string[] = [];
  for (const [index, line] of before.entries()) {
    const [parts, others] = [line.split(";"), (after[index] ?? "").split(";")];
    if (line === after[index]) continue;
    const [has, had] = [new Set(others), new Set(parts)];
    const gone = parts.filter((part) => !has.has(part)).join("; ");
    const came = others.filter((part) => !had.has(part)).join("; ");
    found.push(`${parts[0]}: ${gone} → ${came}`);
  }
  if (after.length !== before.length) found.push(`${before.length} → ${after.length} elements`);
  return found;
}

export const problemsOf = async (scene: TestScene) =>
  (await scene.problems()).map((problem) => JSON.stringify(problem));
