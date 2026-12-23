import { describe, expect, it } from "vitest";
import { oldProjects } from "./old-projects.ts";

const has =
  (...there: string[]) =>
  (path: string) =>
    there.includes(path);

describe("projects that versions before 1.0 kept on this computer", () => {
  it("are where those versions had them", () => {
    expect(oldProjects({}, "/home/an", "linux", has("/home/an/.animaquill/server/pg18"))).toBe(
      "/home/an/.animaquill/server",
    );
    expect(
      oldProjects(
        { LOCALAPPDATA: "C:\\Users\\张 三\\AppData\\Local" },
        "C:\\Users\\张 三",
        "win32",
        has("C:\\Users\\张 三\\AppData\\Local\\AnimaQuill\\server\\pg18"),
      ),
    ).toBe("C:\\Users\\张 三\\AppData\\Local\\AnimaQuill\\server");
    expect(oldProjects({ AQ_DATA_DIR: "/data" }, "/home/an", "darwin", has("/data/pg18"))).toBe(
      "/data",
    );
  });

  it("are none without their database", () => {
    expect(
      oldProjects({}, "/home/an", "linux", has("/home/an/.animaquill/server")),
    ).toBeUndefined();
    expect(oldProjects({}, "/home/an", "linux", has())).toBeUndefined();
  });
});
