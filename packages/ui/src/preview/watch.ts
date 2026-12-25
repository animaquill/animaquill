import { Watchdog, WATCHDOG_RULES, type ScenePhase, type WatchdogRules } from "@animaquill/scene";

/** How often the watchdog looks. It decides by itself when to ask. */
const WATCH_EVERY_MS = 200;

/**
 * No code of a project runs in there. Even with one old processor for all of the editor it answers
 * within three seconds, so there is no reason to look at a picture that stands still for longer
 * where scenes are slow, see `Pace`. Loading depends on the network.
 */
export const COMPOSITOR_RULES: WatchdogRules = {
  ...WATCHDOG_RULES,
  limitMs: { hello: 30000, loading: 30000, running: 8000 },
  slowLimitMs: 0,
};

/** A number that only something that read the message can know. */
const randomNonce = () => crypto.getRandomValues(new Uint32Array(1))[0] as number;

/**
 * Keeps an eye on the compositor. Scenes run below it, and in a browser that does not keep them
 * apart a scene that hangs takes it along, which leaves people looking at a picture that stands
 * still with nothing that says why. A crash looks the same from here.
 */
export class CompositorWatch {
  readonly #dog: Watchdog;
  readonly #ping: (nonce: number) => void;
  readonly #silent: (phase: ScenePhase) => void;
  readonly #timer: ReturnType<typeof setInterval>;
  /** The page the compositor is in, which can be a window of its own, on the screen or not. */
  readonly #page: () => Document;
  #isOver = false;

  constructor(
    ping: (nonce: number) => void,
    silent: (phase: ScenePhase) => void,
    rules: WatchdogRules = COMPOSITOR_RULES,
    page: () => Document = () => document,
  ) {
    this.#page = page;
    this.#dog = new Watchdog(performance.now(), rules);
    this.#ping = ping;
    this.#silent = silent;
    this.#timer = setInterval(this.#check, WATCH_EVERY_MS);
  }

  dispose(): void {
    this.#isOver = true;
    clearInterval(this.#timer);
  }

  /**
   * Another compositor of this page hangs, see `CompositorProcess`. This one hangs along with it
   * where it is quiet by now, and where it did not say hello yet it is not going to: no need to wait
   * for a limit of its own. One that answers is somewhere else, and goes on.
   */
  othersHang(): void {
    if (this.#isOver || (this.#dog.phase !== "hello" && !this.#dog.isQuiet)) return;
    this.dispose();
    // Not `hello`, which would mean that nobody can get there.
    this.#silent("running");
  }

  /** It said hello. */
  ready(): void {
    this.#dog.enter("running");
  }

  pong(nonce: number): void {
    this.#dog.answered(nonce);
  }

  #check = (): void => {
    const visible = this.#page().visibilityState === "visible";
    const verdict = this.#dog.check(performance.now(), visible);
    if (verdict === "silent" || verdict === "stuck") {
      this.dispose();
      this.#silent(this.#dog.phase);
    } else if (verdict === "ping") {
      const nonce = randomNonce();
      this.#dog.pinged(nonce);
      this.#ping(nonce);
    }
  };
}
