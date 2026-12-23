import { describe, expect, it } from "vitest";
import type { SourceFolder } from "./index.ts";
import { NotAZip, zipSource } from "./unzip.ts";
import { buildZip, updateCrc, zipTarget } from "./zip.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

async function readAll(source: SourceFolder): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for await (const file of source.files()) files.set(file.path, await (await file.read()).text());
  return files;
}

const zipOf = (files: Record<string, string>) =>
  new File(
    [
      buildZip(
        Object.entries(files).map(([path, text]) => ({
          path,
          content: new Blob([text]),
          crc: updateCrc(0, bytes(text)),
        })),
        new Date(2026, 11, 22),
      ),
    ],
    "备份.zip",
  );

/** A zip file with one packed file, which says it unpacks to `size` bytes. */
async function packed(
  path: string,
  text: string,
  { size = bytes(text).length, method = 8, flags = 0 },
) {
  const name = bytes(path);
  const data = new Uint8Array(
    await new Response(
      new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw")),
    ).arrayBuffer(),
  );
  const header = new DataView(new ArrayBuffer(30));
  header.setUint32(0, 0x04034b50, true);
  header.setUint16(26, name.length, true);
  const entry = new DataView(new ArrayBuffer(46));
  entry.setUint32(0, 0x02014b50, true);
  entry.setUint16(8, flags, true);
  entry.setUint16(10, method, true);
  entry.setUint32(20, data.length, true);
  entry.setUint32(24, size, true);
  entry.setUint16(28, name.length, true);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, entry.byteLength + name.length, true);
  end.setUint32(16, header.byteLength + name.length + data.length, true);
  return new File([header, name, data, entry, name, end], "压缩.zip");
}

describe("a zip file", () => {
  it("is the folder that people were given to keep", async () => {
    let saved: File | undefined;
    const target = zipTarget("我的片子", (file, name) => (saved = new File([file], name)));
    await target.write("animaquill.json", new Blob(["{}"]));
    await target.write("assets/图 1.png", new Blob(["图"]));
    await target.finish();
    const source = await zipSource(saved as File);
    expect(source.name).toBe("我的片子");
    expect(await readAll(source)).toEqual(
      new Map([
        ["animaquill.json", "{}"],
        ["assets/图 1.png", "图"],
      ]),
    );
  });

  it("can be packed, and zipped from inside the folder", async () => {
    const text = "一样的话".repeat(500);
    const source = await zipSource(await packed("animaquill.json", text, {}));
    expect(source.name).toBe("压缩");
    expect(await readAll(source)).toEqual(new Map([["animaquill.json", text]]));
  });

  it("has nothing outside of its folder, nor what systems and tools leave", async () => {
    const source = await zipSource(
      zipOf({
        "片子/animaquill.json": "{}",
        "片子/../../外面.txt": "x",
        "片子/node_modules/a.js": "x",
        "__MACOSX/片子/._animaquill.json": "x",
      }),
    );
    expect([...(await readAll(source)).keys()]).toEqual(["animaquill.json"]);
  });

  it("does not unpack to more than it says", async () => {
    const source = await zipSource(await packed("a.txt", "x".repeat(100_000), { size: 10 }));
    await expect(readAll(source)).rejects.toThrow();
  });

  it("says so where it is none, is cut off, or has a password", async () => {
    await expect(zipSource(new File(["不是"], "a.zip"))).rejects.toThrow(NotAZip);
    const whole = zipOf({ "a/b.txt": "b" });
    await expect(zipSource(new File([whole.slice(20)], "a.zip"))).rejects.toThrow(NotAZip);
    await expect(zipSource(await packed("a.txt", "a", { flags: 1 }))).rejects.toThrow(NotAZip);
  });
});
