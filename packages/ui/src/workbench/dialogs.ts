import type { MergeConflict, ProjectState, ProjectStore } from "@animaquill/core";
import { Emitter } from "./emitter.ts";
import type { NewProjectDraft } from "./new-project.ts";
import type { ExportRequest } from "../export/request.ts";
import type { ExportSetup } from "../export/setup.ts";

export interface PromptOptions {
  readonly title: string;
  readonly value?: string;
  /** What people should know about what comes next, under the box. */
  readonly hint?: string;
  readonly confirm: string;
  /** Nothing is an answer too, as for no tags at all. */
  readonly allowEmpty?: boolean;
}

export interface ConfirmOptions {
  readonly title: string;
  readonly message: string;
  readonly confirm: string;
  /** The word on the button that says no, where "cancel" would not say what it does. */
  readonly cancel?: string;
  /** The action cannot be taken back, so it should look that way. */
  readonly danger?: boolean;
  /** Only something to read, so there is nothing to cancel. */
  readonly noticeOnly?: boolean;
  /**
   * Saying no is what people most likely want, as it keeps something going: that button looks like
   * the main one, and the one that says yes does not.
   */
  readonly keep?: boolean;
  /** Lists below the message, which can get long. */
  readonly details?: readonly DialogDetail[];
  /** What is lost for good where people go on, standing out under the message. */
  readonly warning?: string;
}

export interface ChoiceOptions {
  readonly title: string;
  readonly message: string;
  /** What is lost for good where people go on, standing out under the message. */
  readonly warning?: string;
  /** The word on the button that says no, where "cancel" would not say what it does. */
  readonly cancel?: string;
  /** In the order of the buttons. Cancelling is always there, in front of them. */
  readonly choices: readonly DialogChoice[];
  /** What people should know besides, one line each, under the message. */
  readonly notes?: readonly string[];
  /** Lists below the message, which can get long. */
  readonly details?: readonly DialogDetail[];
  /** Pictures side by side under the message, such as before and after a change. */
  readonly pictures?: readonly DialogPicture[];
  /** The choices are a sentence each: one under another, with cancelling apart below them. */
  readonly stacked?: boolean;
  /**
   * What it says is over, so there is nothing to cancel: no button for it, and closing it is
   * as the primary choice.
   */
  readonly done?: boolean;
  /**
   * Only a choice closes it: Escape and a click beside it do nothing, as where closing it would
   * leave something behind that one of the choices takes along.
   */
  readonly staysOpen?: boolean;
  /** The choice that has the keys at first, by its id: the primary one where `done`, unless said. */
  readonly focus?: string;
}

export interface DialogPicture {
  readonly label: string;
  /** Where the picture is, such as an object URL that whoever asks takes away afterwards. */
  readonly url: string;
}

export interface DialogChoice {
  readonly id: string;
  readonly label: string;
  /** What people most likely want, or what cannot be taken back. */
  readonly kind?: "primary" | "danger";
}

/** Choices to make before something starts, one list each. */
export interface FormOptions {
  readonly title: string;
  readonly fields: readonly FormField[];
  /** What people should know first, one line each. */
  readonly notes?: readonly string[];
  /** The notes go above the fields: what the choice is about comes first. */
  readonly notesFirst?: boolean;
  readonly confirm: string;
}

export interface FormField {
  readonly id: string;
  readonly label: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  /** The id of the option chosen at first. */
  readonly value: string;
}

/** The id of the option chosen in each field, by field. */
export type FormAnswer = Readonly<Record<string, string>>;

export interface DialogDetail {
  readonly title: string;
  /** Each a line, or a line to click, which shows something without closing the dialog. */
  readonly items: readonly (string | DialogDetailLink)[];
}

export interface DialogDetailLink {
  readonly label: string;
  /** What a click on it shows, such as where on the timeline it is. */
  readonly show: () => void;
}

/** "新建项目": what it is called, and its format. */
export interface NewProjectDialogOptions {
  readonly draft: NewProjectDraft;
}

export interface ProgressOptions {
  readonly title: string;
  /** The word on the button that stops it. */
  readonly cancel: string;
  /** What it says from then on, until it has come to a stop. */
  readonly stopping: string;
}

export interface ProgressState {
  readonly title?: string;
  /** What it is working on right now. */
  readonly detail?: string;
  /** How much of it is done, from 0 to 1. Without it nobody knows yet. */
  readonly ratio?: number;
  /** The same for people to read. */
  readonly amount?: string;
}

/** A dialog that stays for as long as something takes, and can be asked to stop it. */
export interface ProgressDialog {
  /** Aborts when people want it to stop. It goes on until whoever runs it has got to that point. */
  readonly signal: AbortSignal;
  update(state: ProgressState): void;
  close(): void;
}

export type ProgressRequest = {
  readonly kind: "progress";
  readonly id: number;
  readonly stopped: boolean;
  readonly stop: () => void;
} & ProgressOptions &
  ProgressState;

/** Places that changed in the editor and outside of it, see both-changed.ts. */
export interface BothChangedOptions {
  readonly title: string;
  readonly store: ProjectStore;
  /** The project before they came together, for what people call things. */
  readonly state: ProjectState;
  readonly conflicts: readonly MergeConflict[];
}

/** What people decide about an export, see `ExportSetup`. */
export interface ExportDialogOptions {
  readonly setup: ExportSetup;
}

export type DialogRequest =
  | ({ readonly kind: "bothChanged"; readonly id: number } & BothChangedOptions)
  | ({ readonly kind: "prompt"; readonly id: number } & PromptOptions)
  | ({ readonly kind: "confirm"; readonly id: number } & ConfirmOptions)
  | ({ readonly kind: "choice"; readonly id: number } & ChoiceOptions)
  | ({ readonly kind: "form"; readonly id: number } & FormOptions)
  | ({ readonly kind: "newProject"; readonly id: number } & NewProjectDialogOptions)
  | ({ readonly kind: "export"; readonly id: number } & ExportDialogOptions)
  | ProgressRequest;

type DialogValue = ExportRequest | string | boolean | FormAnswer | undefined;

/** How long after a dialog went its opener is watched for going away, see `focusBack`. */
const FOCUS_WATCH_MS = 5000;

/**
 * The keyboard to the nearest of these that is still there: the first thing in it that takes the
 * keyboard, or itself.
 */
function focusWithin(within: readonly HTMLElement[]): void {
  const near = within.find((element) => element.isConnected);
  const target =
    near?.querySelector<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ) ?? near;
  if (target && target.tabIndex < 0 && !target.hasAttribute("tabindex"))
    target.setAttribute("tabindex", "-1");
  target?.focus({ preventScroll: true });
}

/** Asks one thing at a time and answers with a promise. */
export class Dialogs {
  readonly #emitter = new Emitter();
  #nextId = 1;
  #current: DialogRequest | undefined;
  #answer: ((value: DialogValue) => void) | undefined;

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): DialogRequest | undefined => this.#current;

  /** Resolves to the text, or to undefined when cancelled. */
  prompt(options: PromptOptions): Promise<string | undefined> {
    return this.#ask({ kind: "prompt", id: this.#nextId++, ...options }) as Promise<
      string | undefined
    >;
  }

  async confirm(options: ConfirmOptions): Promise<boolean> {
    return (await this.#ask({ kind: "confirm", id: this.#nextId++, ...options })) === true;
  }

  /** Resolves to the id of the choice, or to undefined when cancelled. */
  choose(options: ChoiceOptions): Promise<string | undefined> {
    return this.#ask({ kind: "choice", id: this.#nextId++, ...options }) as Promise<
      string | undefined
    >;
  }

  /** Resolves to what was chosen, or to undefined when cancelled. */
  form(options: FormOptions): Promise<FormAnswer | undefined> {
    return this.#ask({ kind: "form", id: this.#nextId++, ...options }) as Promise<
      FormAnswer | undefined
    >;
  }

  /** Resolves once people looked at them. What they choose there happens at once. */
  async bothChanged(options: BothChangedOptions): Promise<void> {
    await this.#ask({ kind: "bothChanged", id: this.#nextId++, ...options });
  }

  /** Stays until people go on or close it, or another dialog takes its place. */
  async newProject(options: NewProjectDialogOptions): Promise<void> {
    await this.#ask({ kind: "newProject", id: this.#nextId++, ...options });
  }

  /** Resolves to what people decided about an export, or undefined where they closed it. */
  async export(options: ExportDialogOptions): Promise<ExportRequest | undefined> {
    const answer = await this.#ask({ kind: "export", id: this.#nextId++, ...options });
    return typeof answer === "object" && "choice" in answer && typeof answer.choice === "object"
      ? (answer as ExportRequest)
      : undefined;
  }

  /** Stays until `close`. Like every dialog it takes the place of the one before. */
  progress(options: ProgressOptions): ProgressDialog {
    this.#noteOpener();
    this.answer(undefined);
    const id = this.#nextId++;
    const controller = new AbortController();
    const change = (state: Partial<ProgressRequest>) => {
      const current = this.#current;
      if (current?.id !== id || current.kind !== "progress") return;
      this.#current = { ...current, ...state };
      this.#emitter.emit();
    };
    this.#current = {
      kind: "progress",
      id,
      ...options,
      stopped: false,
      stop: () => {
        controller.abort();
        change({ stopped: true });
      },
    };
    this.#emitter.emit();
    return {
      signal: controller.signal,
      update: change,
      close: () => {
        if (this.#current?.id === id) this.answer(undefined);
      },
    };
  }

  answer(value: DialogValue): void {
    const answer = this.#answer;
    this.#current = undefined;
    this.#answer = undefined;
    this.#emitter.emit();
    answer?.(value);
  }

  /**
   * Where the keyboard was as dialogs began to show, and what it was in: to go back to once none
   * shows (`focusBack`), also where what opened them is gone meanwhile (a row that went with what
   * the dialog did).
   */
  #opener: { readonly element: HTMLElement; readonly within: readonly HTMLElement[] } | undefined;

  #noteOpener(): void {
    if (this.#opener !== undefined || this.#current !== undefined) return;
    // Only in a page: not where something stands in for the document.
    if (typeof document === "undefined" || typeof HTMLElement === "undefined") return;
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || active === document.body) return;
    const within: HTMLElement[] = [];
    for (let at = active.parentElement; at && at !== document.body; at = at.parentElement)
      within.push(at);
    this.#opener = { element: active, within };
  }

  /**
   * Gives the keyboard back to what had it as dialogs began to show, once none shows: that, or
   * where it is gone, the first thing that takes the keyboard in the nearest of what it was in that
   * is still there. What the dialog host calls as the last dialog goes.
   */
  focusBack(): void {
    const opener = this.#opener;
    this.#opener = undefined;
    if (
      !opener ||
      this.#current !== undefined ||
      typeof document === "undefined" ||
      typeof HTMLElement === "undefined"
    )
      return;
    const active = document.activeElement;
    // Something took the keyboard meanwhile, as people did: theirs.
    if (active instanceof HTMLElement && active !== document.body && active !== opener.element)
      return;
    if (opener.element.isConnected) {
      opener.element.focus({ preventScroll: true });
      // What the dialog did can take what opened it away a moment later (a row that went with
      // it): the keyboard goes to what it was in then, not to nowhere.
      if (typeof MutationObserver !== "undefined") {
        const watch = new MutationObserver(() => {
          if (opener.element.isConnected) return;
          watch.disconnect();
          if (document.activeElement === document.body || document.activeElement === null)
            focusWithin(opener.within);
        });
        watch.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => watch.disconnect(), FOCUS_WATCH_MS);
      }
      return;
    }
    focusWithin(opener.within);
  }

  #ask(request: DialogRequest): Promise<DialogValue> {
    this.#noteOpener();
    this.answer(undefined);
    return new Promise((resolve) => {
      this.#current = request;
      this.#answer = resolve;
      this.#emitter.emit();
    });
  }
}
