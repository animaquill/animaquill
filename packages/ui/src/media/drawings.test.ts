import type { ProjectProblem, ProjectState } from "@animaquill/core";
import { describe, expect, it, vi } from "vitest";
import { DrawingNotes, type DrawingFacts } from "./drawings.ts";

const asset = (path: string, hash: string) => ({ kind: "image", path, storage: "local", hash });

/** Only what a look for uses reads. */
function stateWith(clips: readonly string[]): ProjectState {
  return {
    manifest: { formats: [], languages: [] },
    assets: {
      logo: asset("assets/logo.SVG", "h1"),
      photo: asset("assets/photo.svg", "h2"),
      // A drawing, whatever its name says.
      named: asset("assets/named.png", "h3"),
    },
    scenes: {},
    sounds: {},
    timelines: {
      main: {
        id: "main",
        sections: {},
        markers: {},
        overrides: {},
        joins: {},
        tracks: { v: { id: "v", kind: "video", order: "a" } },
        clips: Object.fromEntries(
          clips.map((id) => [
            id,
            {
              id,
              track: "v",
              start: "0",
              duration: "5",
              source: { kind: "image", media: { asset: id } },
            },
          ]),
        ),
      },
    },
  } as unknown as ProjectState;
}

function setup(state: ProjectState, facts: DrawingFacts) {
  let reported: readonly ProjectProblem[] = [];
  const file = vi.fn<(hash: string) => Promise<Blob | undefined>>(async (hash) =>
    hash === "h2" ? new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]) : new Blob(["<svg/>"]),
  );
  const read = vi.fn<() => DrawingFacts>(() => facts);
  const notes = new DrawingNotes({
    state: () => state,
    file,
    hasFont: (name) => name === "Arial",
    report: (problems) => {
      reported = problems;
    },
    read,
  });
  return {
    notes,
    file,
    read,
    said: () => reported.map(({ code, params }) => [code, params["font"]]),
  };
}

describe("drawings", () => {
  it("say which fonts are not here, and that they do not move", async () => {
    const fonts = [["思源宋体"], ["没有的", "Arial"], ["Arial"]];
    const { notes, file, said } = setup(stateWith(["logo"]), { fonts, moves: true, outside: true });
    notes.update();
    await vi.waitFor(() =>
      expect(said()).toEqual([
        ["drawing-font", "思源宋体"],
        ["drawing-outside", undefined],
        ["drawing-moves", undefined],
      ]),
    );
    notes.update();
    expect(file).toHaveBeenCalledExactlyOnceWith("h1");
  });

  it("that no clip shows are not looked at", () => {
    const { notes, file } = setup(stateWith([]), { fonts: [], moves: true, outside: false });
    notes.update();
    expect(file).not.toHaveBeenCalled();
  });

  it("are told from other pictures by what is in the file, not by its name", async () => {
    const { notes, file, read, said } = setup(stateWith(["photo", "named"]), {
      fonts: [],
      moves: true,
      outside: false,
    });
    notes.update();
    await vi.waitFor(() => expect(said()).toEqual([["drawing-moves", undefined]]));
    expect(read).toHaveBeenCalledOnce();
    notes.update();
    // Each file once, also the one that is no drawing.
    expect(file.mock.calls).toEqual([["h2"], ["h3"]]);
  });

  it("whose file is not here are looked at again later", async () => {
    const { notes, file, said } = setup(stateWith(["logo"]), {
      fonts: [],
      moves: true,
      outside: false,
    });
    file.mockResolvedValueOnce(undefined);
    notes.update();
    await new Promise((resolve) => setTimeout(resolve));
    expect(said()).toEqual([]);
    notes.update();
    await vi.waitFor(() => expect(said()).toHaveLength(1));
  });
});
