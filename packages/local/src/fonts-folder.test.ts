import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fontsFolder } from "./fonts-folder.ts";

describe("the folder of the fonts", () => {
  it("is that of the package of the fonts, where it is installed", () => {
    const folder = fontsFolder("/bundled");
    expect(folder).not.toBe("/bundled");
    expect(existsSync(join(folder, "smiley-sans@1.woff2"))).toBe(true);
  });

  it("is in the package itself, where it came without the other one", () => {
    const missing = (id: string) => {
      throw Object.assign(new Error(`Cannot find module '${id}'`), { code: "MODULE_NOT_FOUND" });
    };
    expect(fontsFolder("/bundled", missing)).toBe("/bundled");
  });

  it("does not hide a package that is broken", () => {
    const broken = () => {
      throw Object.assign(new Error("Invalid package config"), {
        code: "ERR_INVALID_PACKAGE_CONFIG",
      });
    };
    expect(() => fontsFolder("/bundled", broken)).toThrow("Invalid package config");
  });
});
