// oxlint-disable import/default, import/no-named-as-default -- `?worker` is something Vite makes
import * as monaco from "monaco-editor/editor/editor.api.js";
// All of the features of the editor that are not languages, such as finding and folding.
import "monaco-editor/internal/common/workers.js";
import "monaco-editor/languages/definitions/css/register.js";
import "monaco-editor/languages/definitions/html/register.js";
import "monaco-editor/languages/definitions/javascript/register.js";
import "monaco-editor/language/css/monaco.contribution.js";
import "monaco-editor/language/html/monaco.contribution.js";
import { javascriptDefaults } from "monaco-editor/languages/features/typescript/register.js";
import CssWorker from "monaco-editor/language/css/css.worker.js?worker";
import HtmlWorker from "monaco-editor/language/html/html.worker.js?worker";
import TypeScriptWorker from "monaco-editor/language/typescript/ts.worker.js?worker";
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker";
import KIT_TYPES from "@animaquill/scene-kit/kit.d.ts?raw";
import type { TFunction } from "i18next";
import type { ProblemList } from "../problems/list.ts";
import { onAppearanceChange } from "../theme/watch.ts";
import type { CodeDocument, CodeDocuments, CodeSnapshot, SelectedLines } from "./documents.ts";

/**
 * This file is the only one that knows Monaco, and it comes with the code panel, not with the page.
 * It comes through `load.ts`, which brings the messages of the editor first.
 * Everything that matters about open files is in `CodeDocuments`: this shows them, and says what
 * people typed.
 */

/** Workers are files of this site, which is the only place the policy of the site lets them be. */
(
  globalThis as { MonacoEnvironment?: { getWorker(id: string, label: string): Worker } }
).MonacoEnvironment = {
  getWorker(_, label) {
    if (label === "css") return new CssWorker();
    if (label === "html") return new HtmlWorker();
    if (label === "javascript" || label === "typescript") return new TypeScriptWorker();
    return new EditorWorker();
  },
};

/** What a scene has that no browser describes, see the scene runtime. */
const SCENE_API = `
interface AqView {
  /** Width of the clip box in world units, which are CSS pixels here. */
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  readonly format: string;
  readonly language: string;
}
declare const aq: {
  /** The version of the runtime. */
  readonly runtime: number;
  readonly view: AqView;
  /** Where the clip ends, in seconds of the time of frame. It changes with the clip: read it in there. */
  readonly duration: number;
  /** The address of an asset. Write the id as a literal, or the editor cannot find it. */
  asset(id: string): string;
  /** Called with the time in seconds. Returns how to stop that. */
  frame(callback: (seconds: number) => void): () => void;
  /** A parameter of scene.json at that moment; now without it. */
  param(id: string, seconds?: number): any;
  /** An object whose properties take keyframes. Its at() has their values. */
  object(id: string, options: {
    readonly name?: string;
    readonly properties: Readonly<Record<string, unknown>>;
    readonly parent?: string;
    /** Where it is: [x, y, width, height], and how far its corners are rounded, 0 without it. */
    readonly bounds?: (values: any) => readonly [number, number, number, number, number?];
    /** What is in front, as in CSS. */
    readonly zIndex?: number | ((values: any) => number);
    readonly handles?: (values: any) => readonly object[];
  }): { at(seconds?: number): any };
};
`;

const LANGUAGES: Readonly<Record<string, string>> = {
  css: "css",
  htm: "html",
  html: "html",
  svg: "html",
  cjs: "javascript",
  js: "javascript",
  mjs: "javascript",
};

const languageOf = (path: string) =>
  LANGUAGES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()] ?? "plaintext";

const THEME = "animaquill";

/** The size of the code at the standard size of words, which the settings make smaller or larger. */
const FONT_SIZE = 13;

const fontSize = () =>
  FONT_SIZE *
  (Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--aq-font-scale"),
  ) || 1);

/** The editors there are, which follow the theme and the size of words as they change. */
const editors = new Set<monaco.editor.IEditor>();

function defineTheme(): void {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  monaco.editor.defineTheme(THEME, {
    base: document.documentElement.dataset["theme"] === "light" ? "vs" : "vs-dark",
    inherit: true,
    rules: [],
    colors: {
      "editor.background": token("--aq-bg-panel"),
      "editorWidget.background": token("--aq-bg-menu"),
      "editorWidget.border": token("--aq-border"),
      focusBorder: token("--aq-you"),
      // Monaco's own are blue: the person's hand, and neutral greys for what is on.
      "editor.selectionBackground": token("--aq-you-soft-hover"),
      "editorCursor.foreground": token("--aq-you"),
      "list.activeSelectionBackground": token("--aq-bg-selected"),
      "list.activeSelectionForeground": token("--aq-text-strong"),
      "editorSuggestWidget.selectedBackground": token("--aq-bg-selected"),
      "editorSuggestWidget.selectedForeground": token("--aq-text-strong"),
      "editorSuggestWidget.highlightForeground": token("--aq-match"),
      "editorSuggestWidget.focusHighlightForeground": token("--aq-match"),
      "textLink.foreground": token("--aq-link"),
      "textLink.activeForeground": token("--aq-link"),
    },
  });
}

let configured = false;

/** What goes for all of Monaco, which is one thing per page. */
function configure(): void {
  if (configured) return;
  configured = true;
  defineTheme();
  // Monaco has one theme for the page: defined again, every editor takes it.
  onAppearanceChange(() => {
    defineTheme();
    monaco.editor.setTheme(THEME);
    for (const editor of editors) editor.updateOptions({ fontSize: fontSize() });
  });
  // Scenes are plain JavaScript in a page with globals nobody declares, so all it can say about
  // types is noise. What it says about syntax is real.
  javascriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: true,
    noSyntaxValidation: false,
  });
  javascriptDefaults.addExtraLib(SCENE_API, "aq.d.ts");
  javascriptDefaults.addExtraLib(KIT_TYPES, "aq-kit.d.ts");
  // This key opens the command palette of the editor around it.
  monaco.editor.addKeybindingRules([
    { keybinding: monaco.KeyCode.F1, command: "-editor.action.quickCommand" },
    // Asking AI about the lines; suggestions come as people type, and with Ctrl+Space.
    ...["editor.action.triggerSuggest", "toggleSuggestionDetails"].map((command) => ({
      keybinding: monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI,
      command: `-${command}`,
    })),
  ]);
}

interface OpenFile {
  readonly model: monaco.editor.ITextModel;
  /** The last text from outside that it took over. */
  version: number;
  /** Where people were, for coming back to this tab. */
  state: monaco.editor.ICodeEditorViewState | null;
}

const uriOf = (path: string) => monaco.Uri.from({ scheme: "file", path: `/${path}` });

const SEVERE = new Set([monaco.MarkerSeverity.Error, monaco.MarkerSeverity.Warning]);

interface LinesItem {
  readonly id: string;
  readonly label: string;
  readonly run: () => void;
}

/** The editor in the code panel. */
export class CodeView {
  readonly #editor: monaco.editor.IStandaloneCodeEditor;
  readonly #code: CodeDocuments;
  readonly #problems: ProblemList;
  readonly #origin: string;
  readonly #files = new Map<string, OpenFile>();
  readonly #stop: readonly (() => void)[];
  #shown: string | undefined;
  #revealed = 0;
  /** True while text from outside goes in, which is not people typing. */
  #applying = false;

  constructor(
    host: HTMLElement,
    code: CodeDocuments,
    problems: ProblemList,
    t: TFunction,
    /** The first group of the menu, for the lines selected, else the one with the caret. */
    menuOf: (lines: SelectedLines) => readonly LinesItem[],
  ) {
    configure();
    this.#code = code;
    this.#problems = problems;
    this.#origin = t("problems.origin.editor");
    // Its menu opens in the host, beside the editor, and takes the colours of the theme from there.
    host.classList.add("monaco-component");
    this.#editor = monaco.editor.create(host, {
      model: null,
      theme: THEME,
      automaticLayout: true,
      // Suggestions and hovers need more room than a panel has.
      fixedOverflowWidgets: true,
      // With this the keys go to a textarea, which is what the shortcuts of the editor around it
      // take for text entry.
      editContext: false,
      minimap: { enabled: false },
      fontSize: fontSize(),
      fontFamily: "Consolas, 'Cascadia Mono', Menlo, 'DejaVu Sans Mono', monospace",
      tabSize: 2,
      scrollBeyondLastLine: false,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    });
    editors.add(this.#editor);
    const linesNow = (): SelectedLines => {
      const at = this.#editor.getSelection();
      const [from, to] = [at?.startLineNumber ?? 1, at?.endLineNumber ?? 1];
      return code.selectedLines ?? { path: this.#shown ?? "", from, to };
    };
    menuOf({ path: "", from: 1, to: 1 }).forEach(({ id, label }, order) =>
      this.#editor.addAction({
        id: `aq.${id}`,
        label,
        // This group comes first, and what Monaco has in it counts from 1.
        contextMenuGroupId: "navigation",
        contextMenuOrder: order / 10,
        run: () =>
          menuOf(linesNow())
            .find((item) => item.id === id)
            ?.run(),
      }),
    );
    const markers = monaco.editor.onDidChangeMarkers((uris) => this.#noteMarkers(uris));
    const stopCode = code.subscribe(this.#sync);
    // Lines people select can go into what they write to AI.
    const selected = this.#editor.onDidChangeCursorSelection(({ selection }) => {
      const path = this.#shown;
      const empty =
        selection.startLineNumber === selection.endLineNumber &&
        selection.startColumn === selection.endColumn;
      code.selectLines(
        path === undefined || empty
          ? undefined
          : { path, from: selection.startLineNumber, to: selection.endLineNumber },
      );
    });
    // Lines a block of the chat points at light up while the pointer is on it.
    const pointed = this.#editor.createDecorationsCollection();
    const point = () => {
      const lines = code.pointedLines;
      pointed.set(
        lines && lines.path === this.#shown
          ? [
              {
                range: new monaco.Range(lines.from, 1, lines.to, 1),
                options: { isWholeLine: true, className: "aq-pointed-lines" },
              },
            ]
          : [],
      );
    };
    const stopPointed = code.subscribeLines(point);
    this.#stop = [
      stopCode,
      () => markers.dispose(),
      () => selected.dispose(),
      stopPointed,
      () => pointed.clear(),
    ];
    this.#sync();
  }

  dispose(): void {
    for (const stop of this.#stop) stop();
    for (const [path, { model }] of this.#files) {
      this.#problems.setFile(path, []);
      model.dispose();
    }
    this.#files.clear();
    editors.delete(this.#editor);
    this.#editor.dispose();
  }

  focus(): void {
    this.#editor.focus();
  }

  #sync = (): void => {
    const { documents, active, reveal } = this.#code.getSnapshot();
    const open = new Set(documents.map(({ path }) => path));
    for (const [path, { model }] of this.#files) {
      if (open.has(path)) continue;
      if (this.#shown === path) this.#show(undefined);
      this.#files.delete(path);
      this.#problems.setFile(path, []);
      model.dispose();
    }
    for (const document of documents) this.#follow(document);
    this.#show(active);
    this.#reveal(reveal);
  };

  #follow({ path, text, version }: CodeDocument): void {
    const file = this.#files.get(path);
    if (!file) {
      const model = monaco.editor.createModel(text, languageOf(path), uriOf(path));
      model.onDidChangeContent(() => {
        if (!this.#applying) this.#code.edit(path, model.getValue());
      });
      this.#files.set(path, { model, version, state: null });
      return;
    }
    if (file.version === version) return;
    file.version = version;
    const { model } = file;
    this.#applying = true;
    // As an edit of its own, so that what people had is one undo away.
    model.pushStackElement();
    model.pushEditOperations(null, [{ range: model.getFullModelRange(), text }], () => null);
    model.pushStackElement();
    this.#applying = false;
  }

  #show(path: string | undefined): void {
    if (path === this.#shown) return;
    const before = this.#shown === undefined ? undefined : this.#files.get(this.#shown);
    if (before) before.state = this.#editor.saveViewState();
    this.#shown = path;
    const file = path === undefined ? undefined : this.#files.get(path);
    this.#editor.setModel(file?.model ?? null);
    if (file?.state) this.#editor.restoreViewState(file.state);
  }

  #reveal(reveal: CodeSnapshot["reveal"]): void {
    if (!reveal || reveal.request === this.#revealed || reveal.path !== this.#shown) return;
    this.#revealed = reveal.request;
    const { line, column = 1 } = reveal;
    const position = this.#editor.getModel()?.validatePosition({ lineNumber: line, column }) ?? {
      lineNumber: 1,
      column: 1,
    };
    this.#editor.setPosition(position);
    this.#editor.revealPositionInCenter(position);
    this.#editor.focus();
  }

  #noteMarkers(uris: readonly monaco.Uri[]): void {
    for (const uri of uris) {
      const path = uri.path.slice(1);
      if (!this.#files.has(path)) continue;
      const problems = monaco.editor
        .getModelMarkers({ resource: uri })
        .filter(({ severity }) => SEVERE.has(severity))
        .map(({ severity, message, startLineNumber, startColumn }) => ({
          severity:
            severity === monaco.MarkerSeverity.Error ? ("error" as const) : ("warning" as const),
          text: message,
          file: path,
          line: startLineNumber,
          column: startColumn,
          origin: this.#origin,
        }));
      this.#problems.setFile(path, problems);
    }
  }
}

/**
 * Two versions of a file side by side, only to read, as Monaco compares them: what AI changed in
 * it, before on the left and after on the right.
 */
export class DiffView {
  readonly #editor: monaco.editor.IStandaloneDiffEditor;
  readonly #models: readonly monaco.editor.ITextModel[];

  constructor(
    host: HTMLElement,
    {
      path,
      before,
      after,
    }: { readonly path: string; readonly before: string; readonly after: string },
  ) {
    configure();
    const language = languageOf(path);
    const original = monaco.editor.createModel(before, language);
    const modified = monaco.editor.createModel(after, language);
    this.#models = [original, modified];
    this.#editor = monaco.editor.createDiffEditor(host, {
      theme: THEME,
      automaticLayout: true,
      readOnly: true,
      renderSideBySide: true,
      // It stays side by side however narrow, as asked for.
      useInlineViewWhenSpaceIsLimited: false,
      editContext: false,
      minimap: { enabled: false },
      fontSize: fontSize(),
      fontFamily: "Consolas, 'Cascadia Mono', Menlo, 'DejaVu Sans Mono', monospace",
      scrollBeyondLastLine: false,
    });
    this.#editor.setModel({ original, modified });
    editors.add(this.#editor);
  }

  dispose(): void {
    editors.delete(this.#editor);
    this.#editor.dispose();
    for (const model of this.#models) model.dispose();
  }
}
