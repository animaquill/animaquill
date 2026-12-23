import type { SettingsStore } from "@animaquill/host";
import type { ProjectStore } from "@animaquill/core";
import { describe, expect, it, vi } from "vitest";
import { Emitter } from "../workbench/emitter.ts";
import { KeepReminders, WORKED_MS } from "./keep-reminders.ts";

/** A project with nothing but how many assets it has, and changes made here. */
function project() {
  const changes = new Emitter();
  const assets: Record<string, unknown> = {};
  return {
    store: {
      getState: () => ({ assets }),
      onLocalUpdate: changes.subscribe,
    } as unknown as ProjectStore,
    change: () => changes.emit(),
    addAsset: (id: string, kind = "video") => {
      assets[id] = { kind };
      changes.emit();
    },
  };
}

async function setup(values = new Map<string, unknown>()) {
  const settings: SettingsStore = {
    load: async (key) => values.get(key),
    save: async (key, value) => void values.set(key, structuredClone(value)),
    listen: () => () => {},
  };
  const changed = new Emitter();
  const session = {
    subscribe: changed.subscribe,
    store: undefined as ProjectStore | undefined,
    key: undefined as string | undefined,
  };
  const state = { now: 0, onlyHere: true, showing: false };
  const dismiss = vi.fn(() => (state.showing = false));
  const remind = vi.fn((_moment: string) => {
    state.showing = true;
    return dismiss as () => void;
  });
  const reminders = new KeepReminders({
    settings,
    session,
    isOnlyHere: () => state.onlyHere,
    remind,
    isShowing: () => state.showing,
    now: () => state.now,
  });
  await reminders.load();
  const open = (key: string | undefined, store?: ProjectStore) => {
    session.key = key;
    session.store = store;
    changed.emit();
  };
  return { reminders, open, remind, dismiss, state, values };
}

describe("reminders that a project is only in this browser", () => {
  it("come with the first asset, after ten minutes of work and when AI did something, once each", async () => {
    const { reminders, open, remind, state } = await setup();
    const film = project();
    open("film", film.store);
    film.change();
    expect(remind).not.toHaveBeenCalled();
    film.addAsset("a");
    film.addAsset("b");
    expect(remind.mock.calls).toEqual([["asset"]]);
    state.showing = false;
    state.now = WORKED_MS;
    film.change();
    film.change();
    expect(remind.mock.calls).toEqual([["asset"], ["time"]]);
    state.showing = false;
    reminders.note("ai");
    reminders.note("ai");
    expect(remind).toHaveBeenCalledTimes(3);
  });

  it("are one at a time, and none comes back after a reload", async () => {
    const values = new Map<string, unknown>();
    const first = await setup(values);
    const film = project();
    first.open("film", film.store);
    film.addAsset("a");
    first.reminders.note("ai");
    expect(first.remind).toHaveBeenCalledTimes(1);

    const second = await setup(values);
    second.open("film", project().store);
    second.reminders.note("ai");
    expect(second.remind).not.toHaveBeenCalled();
    // Another project is another matter.
    second.open("other", project().store);
    second.reminders.note("ai");
    expect(second.remind).toHaveBeenCalledTimes(1);
  });

  it("say nothing of a project in a folder, and go once it is in one or closed", async () => {
    const { reminders, open, remind, dismiss, state } = await setup();
    open("film", project().store);
    reminders.note("ai");
    reminders.settled();
    expect(dismiss).toHaveBeenCalledTimes(1);
    state.onlyHere = false;
    reminders.note("asset");
    expect(remind).toHaveBeenCalledTimes(1);
    state.onlyHere = true;
    reminders.note("time");
    open(undefined);
    expect(dismiss).toHaveBeenCalledTimes(2);
  });

  it("do not count fonts, which come by themselves with what uses them", async () => {
    const { open, remind } = await setup();
    const film = project();
    open("film", film.store);
    film.addAsset("sans", "font");
    expect(remind).not.toHaveBeenCalled();
    film.addAsset("a");
    expect(remind.mock.calls).toEqual([["asset"]]);
  });

  it("do not count the assets a project comes with as its first", async () => {
    const { open, remind } = await setup();
    const film = project();
    film.addAsset("a");
    open("film", film.store);
    film.addAsset("b");
    expect(remind).not.toHaveBeenCalled();
  });
});
