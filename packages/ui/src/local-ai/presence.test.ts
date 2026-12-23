import type { BridgeSession } from "@animaquill/tools";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeSnapshot } from "./bridge/bridge.ts";
import { ToolPresence } from "./presence.ts";

const claude = { name: "claude-code" };
const session = (id: string, name = "claude-code"): BridgeSession => ({
  session: id,
  client: { name },
  since: 1,
});
const bridge = (
  status: BridgeSnapshot["status"],
  sessions: readonly BridgeSession[] = [],
  more: Partial<BridgeSnapshot> = {},
): BridgeSnapshot => ({
  status,
  sessions,
  waiting: [],
  serving: true,
  asking: false,
  mismatch: false,
  ...more,
});

describe("how the AI tools on this computer are getting on", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const connected = () => {
    const presence = new ToolPresence();
    presence.follow(bridge("connected", [session("a")]), [session("a")]);
    return presence;
  };

  it("shows nothing until one is there, and those on this project before any other", () => {
    const presence = new ToolPresence();
    expect(presence.getSnapshot().state).toBe("none");
    presence.follow(bridge("connecting"), []);
    expect(presence.getSnapshot().state).toBe("none");
    const both = [session("a"), session("b", "codex")];
    presence.follow(bridge("connected", both), []);
    expect(presence.getSnapshot()).toEqual({ state: "here", clients: [claude, { name: "codex" }] });
    presence.follow(bridge("connected", both), [session("b", "codex")]);
    expect(presence.getSnapshot()).toEqual({ state: "here", clients: [{ name: "codex" }] });
  });

  it("goes on working between two calls, and says when it waits for people's hands", () => {
    const presence = connected();
    presence.busy([{ client: claude, tool: "aq_edit", held: false }]);
    expect(presence.getSnapshot()).toEqual({ state: "working", client: claude, doing: "change" });
    presence.busy([{ client: claude, tool: "aq_edit", held: true }]);
    expect(presence.getSnapshot()).toEqual({ state: "waiting", client: claude, for: "hands" });
    presence.busy([]);
    vi.advanceTimersByTime(1_000);
    presence.busy([{ client: claude, tool: "aq_render_frames", held: false }]);
    expect(presence.getSnapshot()).toMatchObject({ state: "working", doing: "look" });
    presence.busy([]);
    vi.advanceTimersByTime(10_000);
    expect(presence.getSnapshot().state).toBe("here");
  });

  it("says that one went away, but not while another takes over for the relay", () => {
    const presence = connected();
    presence.follow(bridge("connecting"), []);
    vi.advanceTimersByTime(1_000);
    expect(presence.getSnapshot().state).toBe("here");
    presence.follow(bridge("connected", [session("a")]), [session("a")]);
    vi.advanceTimersByTime(10_000);
    expect(presence.getSnapshot().state).toBe("here");
    presence.follow(bridge("connecting"), []);
    presence.follow(bridge("no-relay"), []);
    vi.advanceTimersByTime(10_000);
    expect(presence.getSnapshot()).toEqual({ state: "gone", client: claude });
    presence.follow(bridge("connected", [session("c")]), [session("c")]);
    expect(presence.getSnapshot().state).toBe("here");
  });

  it("says so too of one that was shown and never came to this project", () => {
    const presence = new ToolPresence();
    const codex = { name: "codex" };
    const both = [session("a"), session("b", "codex")];
    presence.follow(bridge("connected", both), []);
    // One of two goes: the other is what is shown.
    presence.follow(bridge("connected", [session("b", "codex")]), []);
    vi.advanceTimersByTime(10_000);
    expect(presence.getSnapshot()).toEqual({ state: "here", clients: [codex] });
    presence.follow(bridge("connecting"), []);
    vi.advanceTimersByTime(1_000);
    expect(presence.getSnapshot()).toEqual({ state: "here", clients: [codex] });
    vi.advanceTimersByTime(10_000);
    expect(presence.getSnapshot()).toEqual({ state: "gone", client: codex });
    presence.follow(bridge("connected", [session("c", "codex")]), []);
    expect(presence.getSnapshot().state).toBe("here");
  });

  it("keeps saying that the one on this project went, while only one elsewhere is there", () => {
    const presence = new ToolPresence();
    const other = session("b", "codex");
    presence.follow(bridge("connected", [session("a"), other]), [session("a")]);
    presence.follow(bridge("connecting"), []);
    presence.follow(bridge("connected", [other]), []);
    vi.advanceTimersByTime(10_000);
    expect(presence.getSnapshot()).toEqual({ state: "gone", client: claude });
    presence.follow(bridge("connected", [other, session("c")]), []);
    expect(presence.getSnapshot().state).toBe("here");
  });

  it("does not take one that went on to another project, or that people took off, for gone", () => {
    const moved = connected();
    moved.follow(bridge("connected", [session("a")]), []);
    vi.advanceTimersByTime(10_000);
    expect(moved.getSnapshot().state).toBe("here");
    const off = connected();
    off.follow(bridge("off"), []);
    vi.advanceTimersByTime(10_000);
    expect(off.getSnapshot().state).toBe("none");
  });

  it("says that one waits for a project, or is of another version", () => {
    const presence = new ToolPresence();
    const waiting = [{ key: "k", id: "x", name: "原子", clients: [claude] }];
    presence.follow(bridge("connected", [session("a")], { waiting }), []);
    expect(presence.getSnapshot()).toEqual({ state: "waiting", client: claude, for: "project" });
    presence.follow(bridge("outdated", [], { outdated: { side: "tools" } }), []);
    expect(presence.getSnapshot()).toEqual({ state: "outdated" });
  });
});
