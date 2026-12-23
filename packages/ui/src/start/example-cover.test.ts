import { COVER_BYTES } from "@animaquill/host";
import { expect, it } from "vitest";
import { coverOfExample } from "./example-cover.ts";

const example = { cover: "https://editor.test/examples/a/cover.webp", seconds: 12.5 };
const answers =
  (body: BodyInit, status = 200) =>
  async () =>
    new Response(body, { status });

it("takes the picture of the example, for one the editor makes to take the place of", async () => {
  const cover = await coverOfExample(example, answers("a picture"));
  expect(cover).toMatchObject({ at: 0, durationMs: 12_500 });
  expect(await cover?.picture.text()).toBe("a picture");
  expect(cover?.chosen).toBeUndefined();
});

it("does without where there is none to have", async () => {
  expect(await coverOfExample(example, answers("gone", 404))).toBeUndefined();
  expect(await coverOfExample(example, answers(""))).toBeUndefined();
  expect(await coverOfExample(example, answers("x".repeat(COVER_BYTES + 1)))).toBeUndefined();
  const offline = () => Promise.reject(new TypeError("Failed to fetch"));
  expect(await coverOfExample(example, offline)).toBeUndefined();
});
