import { Emitter } from "./emitter.ts";

/** Something people can do about what a notification says, right there. */
export interface NotificationAction {
  readonly label: string;
  readonly run: () => void;
}

export interface Notification {
  readonly id: number;
  readonly message: string;
  /** Doing one of them is the end of the notification. */
  readonly actions?: readonly NotificationAction[];
  /** A line under it that needs looking at, such as what of people's own changes stayed. */
  readonly warning?: { readonly text: string; readonly action?: NotificationAction };
  /** What it is about, one by one, for people who open it, such as why each file did not come in. */
  readonly details?: readonly { readonly name: string; readonly text: string }[];
}

export interface NotificationOptions {
  readonly stays?: boolean;
  readonly actions?: readonly NotificationAction[];
  readonly warning?: Notification["warning"];
  readonly details?: Notification["details"];
  /** It went: people closed it or did something about it, or its time was over. */
  readonly onGone?: () => void;
}

/** What of the options shows, without what is not there. */
const shownOf = ({ actions, warning, details }: NotificationOptions) => ({
  ...(actions && { actions }),
  ...(warning && { warning }),
  ...(details && details.length > 0 && { details }),
});

const LIFETIME_MS = 10_000;
/** What is left to read once the pointer leaves one it was resting on. */
const AFTER_HOLD_MS = 4_000;

/** Short messages in the corner of the window. */
export class Notifications {
  readonly #emitter = new Emitter();
  #items: readonly Notification[] = [];
  #nextId = 1;
  readonly #timers = new Map<number, ReturnType<typeof setTimeout> | undefined>();
  readonly #onGone = new Map<number, () => void>();

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): readonly Notification[] => this.#items;

  /** Goes away by itself, unless it has to stay until whoever asked for it dismisses it. */
  push(message: string, options: NotificationOptions = {}): number {
    const id = this.#nextId++;
    this.#items = [...this.#items, { id, message, ...shownOf(options) }];
    if (options.onGone) this.#onGone.set(id, options.onGone);
    this.#emitter.emit();
    if (!options.stays)
      this.#timers.set(
        id,
        setTimeout(() => this.dismiss(id), LIFETIME_MS),
      );
    return id;
  }

  /**
   * Says something new in place of a notification that is still there, which starts its time
   * again unless someone is reading it; where it went already, it comes again as a new one.
   * Resolves to its id.
   */
  update(id: number | undefined, message: string, options: NotificationOptions = {}): number {
    const at = this.#items.findIndex((item) => item.id === id);
    if (id === undefined || at < 0) return this.push(message, options);
    const items = [...this.#items];
    items[at] = { id, message, ...shownOf(options) };
    this.#items = items;
    this.#emitter.emit();
    if (this.#timers.get(id) !== undefined) {
      clearTimeout(this.#timers.get(id));
      this.#timers.set(
        id,
        setTimeout(() => this.dismiss(id), LIFETIME_MS),
      );
    }
    return id;
  }

  /** Whether a notification is still there. */
  has(id: number | undefined): boolean {
    return this.#items.some((item) => item.id === id);
  }

  /** Someone is reading it, with the pointer or the keyboard on it: it stays until they leave. */
  hold(id: number): void {
    // Only what goes by itself has an entry, and it has none while it is held.
    if (!this.#timers.has(id)) return;
    clearTimeout(this.#timers.get(id));
    this.#timers.set(id, undefined);
  }

  /** They left it: a few more seconds, for the end of the line. */
  release(id: number): void {
    if (!this.#timers.has(id)) return;
    this.#timers.set(
      id,
      setTimeout(() => this.dismiss(id), AFTER_HOLD_MS),
    );
  }

  dismiss(id: number): void {
    const items = this.#items.filter((item) => item.id !== id);
    clearTimeout(this.#timers.get(id));
    this.#timers.delete(id);
    if (items.length === this.#items.length) return;
    this.#items = items;
    const onGone = this.#onGone.get(id);
    this.#onGone.delete(id);
    onGone?.();
    this.#emitter.emit();
  }
}
