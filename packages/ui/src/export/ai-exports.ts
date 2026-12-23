import type { ProjectStore } from "@animaquill/core";
import type { ExportHost, ExportOrder, ExportReport } from "@animaquill/tools";
import type { TFunction } from "i18next";
import type { Checkup } from "./checkup.ts";
import { cleanFileName, type ExportChoice } from "./choice.ts";
import { suggestedName } from "./names.ts";
import { EXPORTS_FOLDER, type ExportRequest, type ExportResult } from "./request.ts";
import type { VideoExport } from "./video.ts";

export interface AiExportsOptions {
  readonly videos: Pick<
    VideoExport,
    | "add"
    | "cancel"
    | "getSnapshot"
    | "subscribe"
    | "queue"
    | "places"
    | "folderOfProject"
    | "takenNames"
  >;
  readonly checkup: Pick<Checkup, "start" | "stop" | "subscribe" | "getSnapshot">;
  readonly store: () => ProjectStore | undefined;
  readonly t: TFunction;
}

/** The exports of this page, whose waits end with a signal: what stops the task that waits. */
export interface PageExports extends ExportHost {
  wait(id: string, ms: number, signal?: AbortSignal): Promise<ExportReport | "stopped" | undefined>;
}

interface Known {
  /** How it was when last heard of: what is over stays known after people cleared the list. */
  report: ExportReport;
  readonly over: PromiseWithResolvers<void>;
}

const choiceOf = (order: ExportOrder): ExportChoice => {
  const { format, width, height, fit, fps, quality, loudness } = order;
  return { format, width, height, fit, fps, quality, loudness };
};

const isOver = ({ status }: ExportReport) =>
  status === "done" || status === "failed" || status === "cancelled";

const placeWords = (kind: ExportResult["kind"], inProject: boolean) => {
  if (kind === "download") return "the downloads of the browser";
  return inProject ? "the folder of the project" : "the folder the user chose";
};

function fileOf(result: ExportResult, inProject: boolean): ExportReport["file"] {
  const { path, file, kind, width, height, fps, seconds, bytes, codec, soundCodec } = result;
  const { loudness, truePeak, issues } = result;
  return {
    path: inProject ? `${EXPORTS_FOLDER}/${file}` : path,
    place: placeWords(kind, inProject),
    width,
    height,
    fps,
    seconds,
    bytes,
    codec,
    issues,
    ...(soundCodec !== undefined && { soundCodec }),
    ...(loudness !== undefined && { loudness }),
    ...(truePeak !== undefined && { truePeak }),
  };
}

/**
 * The exports of one conversation, or of one AI tool on this computer, for `aq_export`: they go
 * through the same line as those of people, who see them in the same list and can stop them there.
 * What a conversation did not start it neither sees nor stops.
 */
export class AiExports implements PageExports {
  readonly #options: AiExportsOptions;
  readonly #known = new Map<string, Known>();
  #last: string | undefined;
  #checks = 0;

  constructor(options: AiExportsOptions) {
    this.#options = options;
    options.videos.subscribe(this.#look);
    options.videos.queue.subscribe(this.#look);
    options.checkup.subscribe(this.#look);
  }

  get #inProject(): boolean {
    return this.#options.videos.places()[0] === "project";
  }

  get place(): string {
    return this.#inProject
      ? `the ${EXPORTS_FOLDER} folder of the project`
      : "the downloads of the browser";
  }

  async nameOf(order: ExportOrder): Promise<string> {
    const { videos, store, t } = this.#options;
    const given = order.name === undefined ? "" : cleanFileName(order.name);
    const open = store();
    if (given !== "" || !open) return given;
    return suggestedName(t, order.state, choiceOf(order), await videos.takenNames(open));
  }

  async start(order: ExportOrder) {
    const { videos, store } = this.#options;
    if (!store()) return { refused: "gone" };
    const { timeline, from, to, whole } = order;
    const request: ExportRequest = {
      timeline,
      choice: choiceOf(order),
      range: { id: whole ? "all" : "custom", from, to },
      name: await this.nameOf(order),
      place: this.#inProject ? "project" : "download",
      folder: this.#inProject ? videos.folderOfProject() : undefined,
      // Nobody pressed a button, which the browser wants for a window of its own.
      ownWindow: false,
    };
    const added = await videos.add(request);
    if (typeof added === "string") return { refused: added };
    const { id } = added;
    this.#keep({ id, kind: "export", status: "waiting", timeline, name: request.name, done: 0 });
    this.#look();
    return { id };
  }

  check({ state, timeline, format, from, to, loudness: levels }: ExportOrder) {
    this.#checks += 1;
    const id = `check${this.#checks}`;
    this.#keep({ id, kind: "check", status: "running", timeline, done: 0 });
    const range = { from, to };
    void this.#options.checkup.start({ state, timeline, range, format, levels }).then((came) => {
      if (came.result?.issues) {
        const { loudness, truePeak, exported, issues } = came.result;
        const sound = {
          ...(loudness !== undefined && { loudness }),
          ...(truePeak !== undefined && { truePeak }),
          ...(exported !== undefined && { exported }),
        };
        this.#update(id, { status: "done", done: 1, check: { ...range, ...sound, issues } });
      } else if (came.failed !== undefined) {
        this.#update(id, { status: "failed", failure: came.failed });
      } else this.#update(id, { status: "cancelled" });
    });
    return { id };
  }

  read(id: string | undefined): ExportReport | undefined {
    const wanted = id ?? this.#last;
    return wanted === undefined ? undefined : this.#known.get(wanted)?.report;
  }

  async wait(
    id: string,
    ms: number,
    signal?: AbortSignal,
  ): Promise<ExportReport | "stopped" | undefined> {
    const known = this.#known.get(id);
    if (!known) return undefined;
    if (!isOver(known.report) && ms > 0 && signal?.aborted !== true) {
      const enough = Promise.withResolvers<void>();
      const timer = setTimeout(enough.resolve, ms);
      const stop = () => enough.resolve();
      signal?.addEventListener("abort", stop, { once: true });
      await Promise.race([known.over.promise, enough.promise]);
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
    return signal?.aborted === true ? "stopped" : known.report;
  }

  async cancel(id: string): Promise<void> {
    const known = this.#known.get(id);
    if (!known || isOver(known.report)) return;
    if (known.report.kind === "check") this.#options.checkup.stop();
    else this.#options.videos.cancel(id);
  }

  #keep(report: ExportReport): void {
    this.#last = report.id;
    this.#known.set(report.id, { report, over: Promise.withResolvers<void>() });
  }

  #update(id: string, changes: Partial<ExportReport>): void {
    const known = this.#known.get(id);
    if (!known || isOver(known.report)) return;
    known.report = { ...known.report, ...changes };
    if (isOver(known.report)) known.over.resolve();
  }

  /** Takes in how things are now, of what still goes. */
  readonly #look = (): void => {
    for (const [id, { report }] of this.#known) {
      if (isOver(report)) continue;
      if (report.kind === "check") {
        const { running } = this.#options.checkup.getSnapshot();
        if (running && running.only === undefined) this.#update(id, { done: running.done });
      } else this.#follow(id);
    }
  };

  #follow(id: string): void {
    const { videos } = this.#options;
    const entry = videos.queue.get(id);
    // Whoever stopped it, it is gone from the list, with its file.
    if (!entry) {
      this.#update(id, { status: "cancelled" });
      return;
    }
    const job = videos.getSnapshot();
    const known = this.#known.get(id);
    if (!known) return;
    const { remaining: _, doing: __, ...report } = known.report;
    const share = entry.total > 0 ? entry.done / entry.total : 0;
    if (entry.status === "done" && entry.result) {
      const file = fileOf(entry.result, this.#inProject);
      this.#update(id, { status: "done", done: 1, ...(file && { file }) });
    } else if (entry.status === "failed") {
      this.#update(id, { status: "failed", ...(entry.failure && { failure: entry.failure }) });
    } else if (entry.status === "running" && job?.id === id) {
      const doing = job.writing
        ? "writing"
        : job.hidden
          ? "hidden"
          : job.measuring !== undefined
            ? "measuring"
            : job.makingSound
              ? "sound"
              : job.readingMedia
                ? "media"
                : undefined;
      known.report = {
        ...report,
        status: job.paused ? "paused" : "running",
        done: job.total > 0 ? job.done / job.total : 0,
        ...(job.remainingMs !== undefined && { remaining: job.remainingMs / 1000 }),
        ...(doing && { doing }),
      };
    } else {
      const waits = entry.status === "waiting" || entry.status === "running";
      known.report = { ...report, status: waits ? "waiting" : "paused", done: share };
    }
  }
}

/**
 * The same exports for the calls of a task: waiting for one ends with the task, whose signal is read
 * as the wait starts. `waits` is told then, for a host that lets other calls go meanwhile.
 */
export const exportsOfTask = (
  host: PageExports,
  signalNow: () => AbortSignal | undefined,
  waits?: () => void,
): ExportHost => ({
  get place() {
    return host.place;
  },
  nameOf: (order) => host.nameOf(order),
  start: (order) => host.start(order),
  check: (order) => host.check(order),
  read: (id) => host.read(id),
  cancel: (id) => host.cancel(id),
  wait: (id, ms) => {
    const waiting = host.wait(id, ms, signalNow());
    waits?.();
    return waiting;
  },
});
