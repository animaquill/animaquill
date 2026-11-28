/**
 * Starting the API and the worker again within the process of the backend of `npx animaquill`, as
 * after its GitHub App was made, one at a time and never side by side with the ones before:
 *
 * - the ones before stop all the way first, the work they were doing finished (as the worker's
 *   archive of a project: two archives of one project at a time is what must never be); where they
 *   do not within `stopMs`, no new ones start, and the restart failed;
 * - an export of the data that runs (`exportData` of run.ts) ends first, and none begins while the
 *   API starts again, so that what it exports is of one moment;
 * - once the backend stops, nothing starts again, and what started meanwhile is what it stops.
 */

/** One API with its worker, as run.ts starts them. */
export interface Running {
  /** Stops both, resolving once what they were doing is done. */
  stop(): Promise<void>;
}

export interface RestartsOptions<R extends Running> {
  /** The ones that run now. */
  readonly first: R;
  /** Starts new ones, resolving once they take requests. */
  readonly launch: () => Promise<R>;
  /** How long the ones before may take to stop: 15 s unless said (their worker takes up to 10). */
  readonly stopMs?: number;
}

/** The ones before did not stop in time: none were started in their place. */
export class StillStopping extends Error {
  override name = "StillStopping";
}

/** The backend stops: nothing starts again. */
export class Stopping extends Error {
  override name = "Stopping";
}

export class Restarts<R extends Running> {
  readonly #options: RestartsOptions<R>;
  #running: R | undefined;
  #restarting: Promise<void> | undefined;
  #exporting: Promise<unknown> | undefined;
  #stopping = false;

  constructor(options: RestartsOptions<R>) {
    this.#options = options;
    this.#running = options.first;
  }

  /** The ones that run now: undefined between stopping the ones before and starting new ones. */
  get running(): R | undefined {
    return this.#running;
  }

  get restarting(): boolean {
    return this.#restarting !== undefined;
  }

  /**
   * Stops the ones that run and starts new ones (after an export that runs), once at a time:
   * another call meanwhile is the same restart. Rejects with StillStopping, Stopping, or what
   * starting the new ones rejected with.
   */
  restart(): Promise<void> {
    this.#restarting ??= (async () => {
      try {
        await this.#exporting?.catch(() => {});
        if (this.#stopping) throw new Stopping("the backend stops");
        const before = this.#running;
        this.#running = undefined;
        if (before && !(await this.#stopWithin(before))) {
          throw new StillStopping("the API before did not stop in time");
        }
        if (this.#stopping) throw new Stopping("the backend stops");
        this.#running = await this.#options.launch();
      } finally {
        this.#restarting = undefined;
      }
    })();
    return this.#restarting;
  }

  /**
   * Runs an export, while no restart does: undefined where one does now (the caller says to try
   * again in a moment). A restart asked for meanwhile waits for it.
   */
  export<T>(run: () => Promise<T>): Promise<T> | undefined {
    if (this.#restarting || this.#stopping) return undefined;
    const exporting = run();
    this.#exporting = exporting;
    void exporting
      .catch(() => {})
      .finally(() => {
        if (this.#exporting === exporting) this.#exporting = undefined;
      });
    return exporting;
  }

  /**
   * Stops for good: a restart that runs starts nothing more, and what runs then is stopped, within
   * `ms`. Resolves to whether it all stopped in time.
   */
  async stop(ms: number): Promise<boolean> {
    this.#stopping = true;
    const until = Date.now() + ms;
    const left = () => Math.max(0, until - Date.now());
    if (this.#restarting)
      await Promise.race([
        this.#restarting.catch(() => {}),
        new Promise((done) => setTimeout(done, left())),
      ]);
    const last = this.#running;
    this.#running = undefined;
    return last ? this.#stopWithin(last, left()) : true;
  }

  async #stopWithin(running: R, ms = this.#options.stopMs ?? 15_000): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stopped = await Promise.race([
      running.stop().then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((done) => {
        timer = setTimeout(() => done(false), ms);
      }),
    ]);
    clearTimeout(timer);
    return stopped;
  }
}
