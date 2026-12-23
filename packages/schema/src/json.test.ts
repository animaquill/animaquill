import { describe, expect, it } from "vitest";
import { jsonFault, stringifyDocument } from "./json.ts";

describe("stringifyDocument", () => {
  it("ends with one newline", () => {
    expect(stringifyDocument({ a: 1 })).toBe('{ "a": 1 }\n');
  });

  it("keeps a keyframe on one line, so that a change is one line in a diff", () => {
    const text = stringifyDocument({
      keys: [
        { time: "0", value: 0, interp: "bezier", out: [0.42, 0] },
        { time: "1", value: 1 },
      ],
    });
    expect(text).toBe(
      [
        "{",
        '  "keys": [',
        '    { "time": "0", "value": 0, "interp": "bezier", "out": [0.42, 0] },',
        '    { "time": "1", "value": 1 }',
        "  ]",
        "}",
        "",
      ].join("\n"),
    );
  });

  it("breaks what does not fit on a line", () => {
    const long = { text: "x".repeat(120), other: 1 };
    expect(stringifyDocument(long)).toContain('\n  "other": 1\n');
  });

  it("spreads out objects that contain objects", () => {
    expect(stringifyDocument({ a: { b: { c: 1 } } })).toBe(
      ["{", '  "a": {', '    "b": { "c": 1 }', "  }", "}", ""].join("\n"),
    );
  });

  it("writes empty containers compactly", () => {
    expect(stringifyDocument({ a: [], b: {}, c: { d: [] } })).toContain('"a": []');
  });

  it("keeps Chinese readable", () => {
    expect(stringifyDocument({ name: "原子" })).toContain("原子");
  });

  it("drops undefined values", () => {
    expect(stringifyDocument({ a: undefined, b: 1 })).toBe('{ "b": 1 }\n');
  });

  it("gives the same text for the same content", () => {
    const value = { a: [1, 2, { b: "c" }], d: "e" };
    expect(stringifyDocument(value)).toBe(stringifyDocument(JSON.parse(stringifyDocument(value))));
  });

  it("escapes what JSON has to escape", () => {
    const value = { text: 'quote " and\nnewline' };
    expect(JSON.parse(stringifyDocument(value))).toEqual(value);
  });
});

describe("jsonFault", () => {
  const fault = (text: string) => {
    try {
      JSON.parse(text);
    } catch (error) {
      return jsonFault(text, error as Error);
    }
    return "";
  };

  it("says the line and column of every fault, once", () => {
    const good = JSON.stringify({ name: "项目", list: [1, 2], more: "x".repeat(30) }, null, 2);
    for (const [text, place] of [
      [good.replace("{", "{,"), "(line 1 column 2)"],
      [good.replace("1,", "坏,"), "(line 4 column 5)"],
      [good.replace('"项目"', "'项目'"), "(line 2 column 11)"],
      [`坏${good}`, "(line 1 column 1)"],
      ["[1, @]", "(line 1 column 5)"],
      [good.replace("2\n", "2,\n"), "(line 6 column 3)"],
    ] as const) {
      const said = fault(text);
      expect(said, text).toContain(place);
      expect(said.match(/\(line /g), text).toHaveLength(1);
    }
  });

  it("claims no place it cannot tell", () => {
    expect(jsonFault("{}", new Error("something else"))).toBe("something else");
    // The same words around the fault twice, so either could be it.
    const text = "0123456789坏0123456789 0123456789坏0123456789";
    const message = `Unexpected token '坏', ..."0123456789坏0123456789"... is not valid JSON`;
    expect(jsonFault(text, new Error(message))).toBe(message);
  });
});
