import type { BridgeSession } from "@animaquill/tools";
import { Emitter } from "../workbench/emitter.ts";
import type { BridgeSnapshot } from "./bridge/bridge.ts";
import type { BusyCall } from "./bridge/executor.ts";
import type { ToolClient } from "./tools.ts";

/** What an AI tool is at in the project, as far as people need to know. */
export type ToolDoing = "change" | "look" | "listen" | "check" | "export" | "read";

const DOING: Readonly<Record<string, ToolDoing>> = {
  aq_edit: "change",
  aq_file_write: "change",
  aq_file_edit: "change",
  aq_render_frames: "look",
  aq_audio_analyze: "listen",
  aq_check_run: "check",
  aq_export: "export",
};

/** How the AI tools on this computer are getting on, for the one place that always shows it. */
export type ToolPresenceSnapshot =
  /** None is connected, and none was: nothing to show. */
  | { readonly state: "none" }
  /** Connected: those on the project of this window, or else all there are. */
  | { readonly state: "here"; readonly clients: readonly (ToolClient | undefined)[] }
  | {
      readonly state: "working";
      readonly client: ToolClient | undefined;
      readonly doing: ToolDoing;
    }
  /** It goes on once people do something: let go of what they hold, or open a project. */
  | {
      readonly state: "waiting";
      readonly client: ToolClient | undefined;
      readonly for: "hands" | "project";
    }
  /** The last one shown went away while the project was open. */
  | { readonly state: "gone"; readonly client: ToolClient | undefined }
  /** Its version does not fit the editor's. */
  | { readonly state: "outdated" };

/** AI thinks between its calls: how long it still counts as working after one. */
const THINKS_MS = 4_000;
/** Another `animaquill mcp` takes over within this where the one that was the relay ends. */
const GONE_MS = 4_000;

/** One that was shown and is not there now. */
interface Lost {
  readonly client: ToolClient | undefined;
  /** Those that were there beside it: that they are still there does not bring it back. */
  readonly beside: ReadonlySet<string>;
}

const NONE: ToolPresenceSnapshot = { state: "none" };

/**
 * Puts what the bridge knows and what runs together into one state: one that needs people comes
 * first, then what is at work, then who is there. It holds on for a moment where things come and go
 * by themselves, so that what people see does not flicker.
 */
export class ToolPresence {
  readonly #emitter = new Emitter();
  #snapshot = NONE;
  #bridge: BridgeSnapshot | undefined;
  #here: readonly BridgeSession[] = [];
  #busy: readonly BusyCall[] = [];
  /** The call that ran last, until a moment after it ended. */
  #last: BusyCall | undefined;
  #gone: Lost | undefined;
  #thinks: ReturnType<typeof setTimeout> | undefined;
  /** The last one shown is not there now: it may be back in a moment, see `GONE_MS`. */
  #leaving: (Lost & { readonly timer: ReturnType<typeof setTimeout> }) | undefined;

  subscribe = this.#emitter.subscribe;
  getSnapshot = (): ToolPresenceSnapshot => this.#snapshot;

  /** What the bridge says now, and the sessions on the project of this window. */
  follow(bridge: BridgeSnapshot, here: readonly BridgeSession[]): void {
    const lost = this.#lostTo(bridge.sessions);
    this.#bridge = bridge;
    this.#here = here;
    if (bridge.status === "off") {
      // People took it off: nothing went away on them.
      this.reset();
      return;
    }
    const known = this.#leaving ?? this.#gone;
    const another = known && bridge.sessions.some(({ session }) => !known.beside.has(session));
    if (here.length > 0 || another) {
      this.#stays();
      this.#gone = undefined;
    } else if (lost && !this.#leaving) {
      const timer = setTimeout(() => {
        this.#leaving = undefined;
        this.#last = undefined;
        this.#gone = lost;
        this.#tell();
      }, GONE_MS);
      this.#leaving = { ...lost, timer };
    }
    this.#tell();
  }

  /**
   * Which of those shown is not among the sessions there are now: one on the project, or, where none
   * is on it and all there are were shown, the last of them.
   */
  #lostTo(now: readonly BridgeSession[]): Lost | undefined {
    const before = this.#bridge?.sessions ?? [];
    const onIt = this.#here.length > 0;
    if (!onIt && now.length > 0) return undefined;
    const left = (onIt ? this.#here : before).find(
      ({ session }) => !now.some((each) => each.session === session),
    );
    if (!left) return undefined;
    const beside = onIt ? before.filter(({ session }) => session !== left.session) : [];
    return { client: left.client, beside: new Set(beside.map(({ session }) => session)) };
  }

  #stays(): void {
    clearTimeout(this.#leaving?.timer);
    this.#leaving = undefined;
  }

  /** The calls that run now. */
  busy(calls: readonly BusyCall[]): void {
    this.#busy = calls;
    clearTimeout(this.#thinks);
    const now = calls.at(-1);
    if (now) this.#last = now;
    else
      this.#thinks = setTimeout(() => {
        this.#last = undefined;
        this.#tell();
      }, THINKS_MS);
    this.#tell();
  }

  /** Another project is open, or none: who left was of the one before. */
  reset(): void {
    clearTimeout(this.#thinks);
    this.#stays();
    this.#last = undefined;
    this.#gone = undefined;
    this.#here = [];
    this.#tell();
  }

  #now(): ToolPresenceSnapshot {
    const bridge = this.#bridge;
    const held = this.#busy.find((call) => call.held);
    if (held) return { state: "waiting", client: held.client, for: "hands" };
    if (this.#last)
      return {
        state: "working",
        client: this.#last.client,
        doing: DOING[this.#last.tool] ?? "read",
      };
    const wanted = bridge?.waiting[0];
    if (wanted) return { state: "waiting", client: wanted.clients[0], for: "project" };
    if (bridge?.status === "outdated") return { state: "outdated" };
    if (this.#leaving) return { state: "here", clients: [this.#leaving.client] };
    if (bridge?.status === "connected" && !this.#gone) {
      const there = this.#here.length > 0 ? this.#here : bridge.sessions;
      return { state: "here", clients: there.map(({ client }) => client) };
    }
    if (this.#gone) return { state: "gone", client: this.#gone.client };
    return NONE;
  }

  #tell(): void {
    const next = this.#now();
    if (JSON.stringify(next) === JSON.stringify(this.#snapshot)) return;
    this.#snapshot = next;
    this.#emitter.emit();
  }
}
