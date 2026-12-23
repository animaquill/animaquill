import { describe, expect, it, vi } from "vitest";
import { SourceMarksState } from "./source-marks.ts";

describe("what people marked of a file", () => {
  it("is what goes on the timeline, up to an end that is not marked", () => {
    const marks = new SourceMarksState();
    const film = { kind: "asset", id: "film" } as const;
    expect(marks.pickOf(film, 10)).toEqual(film);
    marks.setIn("film", 2);
    expect(marks.pickOf(film, 10)).toEqual({ ...film, range: { from: 2, to: 10 } });
    marks.setOut("film", 5);
    expect(marks.pickOf({ ...film, only: "audio" }, 10)).toEqual({
      ...film,
      only: "audio",
      range: { from: 2, to: 5 },
    });
    // A picture has no length to take a part of, and another file has marks of its own.
    expect(marks.pickOf(film, undefined)).toEqual(film);
    expect(marks.pickOf({ kind: "asset", id: "other" }, 10)).toEqual({
      kind: "asset",
      id: "other",
    });
  });

  it("never has its ends the wrong way round", () => {
    const marks = new SourceMarksState();
    marks.setIn("film", 2);
    marks.setOut("film", 5);
    marks.setIn("film", 7);
    expect(marks.of("film")).toEqual({ in: 7 });
    marks.setOut("film", 4);
    expect(marks.of("film")).toEqual({ out: 4 });
  });

  it("says when it changed, and forgets all of it with the project", () => {
    const marks = new SourceMarksState();
    const heard = vi.fn();
    marks.subscribe(heard);
    marks.clear("film");
    expect(heard).not.toHaveBeenCalled();
    marks.setIn("film", 1);
    marks.forget();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(marks.of("film")).toEqual({});
  });
});
