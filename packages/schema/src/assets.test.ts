import { describe, expect, it } from "vitest";
import { createProject } from "./create.ts";
import { Asset, Assets, ManifestFile, isSameHash } from "./documents.ts";
import { jsonSchemas } from "./json-schema.ts";
import { parseDocument } from "./project.ts";

const HASH = "sha256-47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU=";
const base = { kind: "video", path: "assets/a.mp4" } as const;

describe("what assets and the project said once", () => {
  it("is dropped as a file is read, without a word", () => {
    const text = JSON.stringify({
      assets: {
        a: { ...base, hash: HASH, size: 3, storage: "remote", url: "ftp://example.com/a" },
      },
    });
    expect(parseDocument("assets.json", text, Assets)).toEqual({
      value: { assets: { a: { ...base, hash: HASH, size: 3 } } },
      problems: [],
    });
    const manifest = createProject({ name: "片子" }).manifest;
    const old = JSON.stringify({ ...manifest, defaultStorage: { kind: "lfs" } });
    expect(parseDocument("animaquill.json", old, ManifestFile)).toEqual({
      value: manifest,
      problems: [],
    });
  });

  it("is nothing the format has any more", () => {
    expect(Asset.safeParse({ ...base, storage: "local" }).success).toBe(false);
    const schemas = JSON.stringify(jsonSchemas());
    for (const name of ["storage", "defaultStorage"]) expect(schemas).not.toContain(`"${name}"`);
  });
});

describe("hashes of files", () => {
  // SHA-256 of nothing at all, as each of them writes it.
  const hex = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
  const plain = "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=";

  it("are the same content however a tool wrote them", () => {
    for (const other of [
      `sha256-${hex}`,
      `sha256-${hex.toUpperCase()}`,
      `sha256-${plain}`,
      `sha256-${plain.slice(0, -1)}`,
      HASH,
    ]) {
      expect(isSameHash(HASH, other), other).toBe(true);
    }
  });

  it("are not the same content when the digest differs, or is no digest at all", () => {
    expect(isSameHash(HASH, "sha256-LCa0a2j_xo_5m0U8HTBBNBNCLXBkg7-g-YpeiGJm564=")).toBe(false);
    expect(isSameHash("sha256-abc", "sha256-abc")).toBe(false);
    expect(isSameHash(`md5-${hex}`, `md5-${hex}`)).toBe(false);
    expect(isSameHash("sha256-!!!", HASH)).toBe(false);
  });
});
