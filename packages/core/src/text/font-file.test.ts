import { deflateSync, inflateSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { fontFormatOf, fontNameOfFile, readFontFile } from "./font-file.ts";

const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));

const u16 = (...values: readonly number[]) =>
  Buffer.concat(
    values.map((value) => {
      const bytes = Buffer.alloc(2);
      bytes.writeUInt16BE(value);
      return bytes;
    }),
  );
const u32 = (...values: readonly number[]) =>
  Buffer.concat(
    values.map((value) => {
      const bytes = Buffer.alloc(4);
      bytes.writeInt32BE(value);
      return bytes;
    }),
  );
const utf16 = (text: string) => Buffer.from(text, "utf16le").swap16();

interface Name {
  readonly id: number;
  readonly language: number;
  readonly text: string;
  readonly platform?: number;
}

function nameTable(names: readonly Name[]): Buffer {
  let offset = 0;
  const records = names.map(({ id, language, text, platform = 3 }) => {
    const length = text.length * 2;
    const record = u16(platform, 1, language, id, length, offset);
    offset += length;
    return record;
  });
  return Buffer.concat([
    u16(0, names.length, 6 + names.length * 12),
    ...records,
    ...names.map(({ text }) => utf16(text)),
  ]);
}

const os2 = (weight: number, selection = 0) => {
  const table = Buffer.alloc(78);
  table.writeUInt16BE(weight, 4);
  table.writeUInt16BE(selection, 62);
  return table;
};

const fvar = (from: number, to: number) =>
  Buffer.concat([
    u16(1, 0, 16, 2, 2, 20, 0, 0),
    Buffer.from("wdth"),
    u32(50 * 65_536, 100 * 65_536, 200 * 65_536),
    u16(0, 256),
    Buffer.from("wght"),
    u32(from * 65_536, 400 * 65_536, to * 65_536),
    u16(0, 257),
  ]);

type Tables = Readonly<Record<string, Buffer>>;

function plainFont(signature: Buffer, tables: Tables): Uint8Array {
  const all = Object.entries(tables);
  let offset = 12 + all.length * 16;
  const entries = all.map(([tag, table]) => {
    const entry = Buffer.concat([Buffer.from(tag), u32(0, offset, table.length)]);
    offset += table.length;
    return entry;
  });
  return Buffer.concat([
    signature,
    u16(all.length, 0, 0, 0),
    ...entries,
    ...all.map(([, table]) => table),
  ]);
}

function woff(tables: Tables): Uint8Array {
  const all = Object.entries(tables).map(([tag, table]) => {
    const packed = deflateSync(table);
    return { tag, whole: table.length, bytes: packed.length < table.length ? packed : table };
  });
  let offset = 44 + all.length * 20;
  const entries = all.map(({ tag, whole, bytes }) => {
    const entry = Buffer.concat([Buffer.from(tag), u32(offset, bytes.length, whole, 0)]);
    offset += bytes.length;
    return entry;
  });
  return Buffer.concat([
    Buffer.from("wOFF"),
    Buffer.alloc(8),
    u16(all.length),
    Buffer.alloc(30),
    ...entries,
    ...all.map(({ bytes }) => bytes),
  ]);
}

const TTF = u32(0x1_0000);
const OTF = Buffer.from("OTTO");
const CHINESE: readonly Name[] = [
  { id: 1, language: 0x409, text: "Test Hand Bold" },
  { id: 16, language: 0x409, text: "Test Hand" },
  { id: 2, language: 0x804, text: "粗体" },
  { id: 1, language: 0x804, text: "测试手写体" },
];

describe("what the file of a font says about itself", () => {
  test("a TTF, an OTF and a WOFF say the same", async () => {
    const tables = { "OS/2": os2(700), glyf: Buffer.from("...."), name: nameTable(CHINESE) };
    const said = { family: "测试手写体", weight: [700, 700], style: "normal" };
    expect(await readFontFile(plainFont(TTF, tables), inflate)).toEqual(said);
    expect(await readFontFile(plainFont(OTF, tables), inflate)).toEqual(said);
    expect(await readFontFile(woff(tables), inflate)).toEqual(said);
  });

  test("a font without a Chinese name goes by the family of all its weights", async () => {
    const tables = { "OS/2": os2(400, 1), name: nameTable(CHINESE.slice(0, 2)) };
    expect(await readFontFile(plainFont(TTF, tables), inflate)).toEqual({
      family: "Test Hand",
      weight: [400, 400],
      style: "italic",
    });
  });

  test("a variable font has all weights from the lightest to the heaviest", async () => {
    const tables = { "OS/2": os2(400), fvar: fvar(100, 900), name: nameTable(CHINESE) };
    expect(await readFontFile(plainFont(TTF, tables), inflate)).toMatchObject({
      weight: [100, 900],
    });
  });

  test("a WOFF2 is a font that says nothing here, and other files are none", async () => {
    expect(await readFontFile(Buffer.from("wOF2............"), inflate)).toEqual({});
    expect(await readFontFile(Buffer.from("ttcf............"), inflate)).toBeUndefined();
    expect(await readFontFile(Buffer.from("RIFF"), inflate)).toBeUndefined();
    expect(fontFormatOf(Buffer.from("ttcf"))).toBe("collection");
    expect(fontFormatOf(Buffer.from("OTTO"))).toBe("otf");
    expect(fontFormatOf(new Uint8Array())).toBeUndefined();
  });

  test("a file that is cut off or lies gives what it can, and never fails", async () => {
    const whole = plainFont(TTF, { "OS/2": os2(700), name: nameTable(CHINESE) });
    for (let length = 0; length < whole.length; length += 1) {
      await readFontFile(whole.subarray(0, length), inflate);
    }
    expect(await readFontFile(plainFont(TTF, { "OS/2": os2(0) }), inflate)).toEqual({
      style: "normal",
    });
    const packed = woff({ name: nameTable(CHINESE) });
    expect(await readFontFile(packed, async () => Promise.reject(new Error("broken")))).toEqual({});
  });

  test("takes the name of the file where the font has none", () => {
    expect(fontNameOfFile("我的_手写体.woff2")).toBe("我的 手写体");
    expect(fontNameOfFile(".ttf")).toBe(".ttf");
  });
});
