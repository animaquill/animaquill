import { describe, expect, it } from "vitest";
import { OFFICIAL_SOURCE, sourceOf } from "./source.ts";

describe("where the source of a build is", () => {
  it("is the tag of the version in the official repository, unless the build says otherwise", () => {
    expect(sourceOf(undefined, "1.2.3")).toBe(`${OFFICIAL_SOURCE}/tree/v1.2.3`);
    // As a build argument that was not given arrives.
    expect(sourceOf("", "1.2.3")).toBe(`${OFFICIAL_SOURCE}/tree/v1.2.3`);
  });

  it("is the repository itself for a build that is no release: it has no tag", () => {
    for (const version of ["dev", "local", "0.0.0", "1.2.3-mine"])
      expect(sourceOf(undefined, version), version).toBe(OFFICIAL_SOURCE);
  });

  it("is what somebody else's build says", () => {
    expect(sourceOf("https://github.com/me/fork/", "1.0.0")).toBe(
      "https://github.com/me/fork/tree/v1.0.0",
    );
    expect(sourceOf("https://github.com/me/fork/tree/my-branch", "1.0.0")).toBe(
      "https://github.com/me/fork/tree/my-branch",
    );
    expect(sourceOf("https://git.example.com/me/fork", "1.0.0")).toBe(
      "https://git.example.com/me/fork",
    );
    expect(sourceOf("https://git.example.com/me/fork/-/tree/v{version}", "1.0.0")).toBe(
      "https://git.example.com/me/fork/-/tree/v1.0.0",
    );
  });

  it("stops the build where it is no web address", () => {
    expect(() => sourceOf("me/fork", "1.0.0")).toThrow("AQ_SOURCE_URL");
    expect(() => sourceOf("javascript:alert(1)", "1.0.0")).toThrow("AQ_SOURCE_URL");
  });
});
