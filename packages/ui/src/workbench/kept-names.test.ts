import { memoryOrganizer, type Host } from "@animaquill/host";
import { expect, it, vi } from "vitest";
import { layouts } from "./layouts.ts";
import {
  MemoryExports,
  MemoryLibrary,
  MemoryTrials,
  memoryAddress,
  memoryWindow,
} from "./memory-library.ts";
import { Workbench } from "./workbench.ts";

/**
 * The names under which the browser keeps what people set, which never change: another name is one
 * the editor finds nothing under, and what people had is gone. The names of the databases are in
 * scope.test.ts of the host.
 */
it("what people set is where it always was", async () => {
  const asked = new Set<string>();
  const host: Host = {
    projects: new MemoryLibrary(),
    address: memoryAddress(),
    windowMemory: memoryWindow(),
    organizer: memoryOrganizer(),
    settings: {
      load: async (key) => void asked.add(key),
      save: async (key) => void asked.add(key),
      listen: (key) => {
        asked.add(key);
        return () => {};
      },
    },
    folders: {
      chooseSource: async () => undefined,
      chooseTarget: async () => undefined,
      saveFile: () => {},
      chooseFile: async () => undefined,
      reopen: async () => "gone" as const,
      dropTarget: async () => false,
      savesInBrowser: false,
    },
    trials: new MemoryTrials(),
    drafts: new MemoryTrials(),
    exports: new MemoryExports(),
  };
  const workbench = new Workbench({
    host,
    t: ((key: string) => key) as never,
    version: "test",
    platform: "other",
    panels: [],
    layouts,
    compositorUrl: "",
  });
  await workbench.load();
  workbench.ai.add("deepseek", "DeepSeek");
  await vi.waitFor(() => expect(asked).toContain("ai.latest"));
  expect([...asked].toSorted()).toEqual([
    "agentsFile",
    "ai",
    "ai.latest",
    "ai.packs",
    "appearance",
    "input",
    "keybindings",
    "keyframes",
    "layout",
    "layout.createOffered",
    "localAi.autoConnect",
    "localAi.paused",
    "palette",
    "previewQuality",
    "properties",
    "proxyOffer",
    "recentColors",
    "recentFonts",
    "removeEmptyTracks",
    "resources",
    "start.keepReminded",
    "startPage",
    "timeline",
    "trial",
    "voice",
  ]);
});
