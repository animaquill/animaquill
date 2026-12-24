import type { Locator, Page } from "@playwright/test";
import { field, goTo, keyButton, placeImage, typeInto } from "./property-helpers.ts";
import { content, devPageOnly, expect, showTab, test } from "./support.ts";
import { execute } from "./undo-support.ts";

/** What people move on the picture shows in the properties while they move it. */

devPageOnly("window.aqState and window.aqExecute");

interface Place {
  readonly x: number;
  readonly y: number;
}

interface State {
  readonly timelines: Record<
    string,
    { readonly clips: Record<string, { readonly properties?: Record<string, unknown> }> }
  >;
}

const handle = (page: Page, name: string) =>
  content(page, "preview")
    .getByRole("list", { name: "画面上的手柄", exact: true })
    .getByRole("listitem", { name, exact: true });

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not on the page");
  return box;
}

async function middleOf(locator: Locator): Promise<Place> {
  const { x, y, width, height } = await boxOf(locator);
  return { x: x + width / 2, y: y + height / 2 };
}

/** Takes hold of something and drags it along, without letting go. */
async function dragAlong(page: Page, from: Place, ...to: Place[]) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const place of to) await page.mouse.move(place.x, place.y, { steps: 6 });
}

const numberOf = async (page: Page, name: string) =>
  Number((await field(page, name).inputValue()).replace(/[%°]$/u, ""));

/** Waits for a field to come close to a number, or to what something on the page comes to. */
const expectNear = (
  page: Page,
  name: string,
  wanted: number | (() => Promise<number>),
  within = 1,
) =>
  expect
    .poll(
      async () => {
        const goal = typeof wanted === "number" ? wanted : await wanted();
        return Math.abs((await numberOf(page, name)) - goal);
      },
      { message: name },
    )
    .toBeLessThanOrEqual(within);

/** What the project holds of every clip, which a drag only changes at its end. */
const written = (page: Page) =>
  page.evaluate(() => {
    const { timelines } = (window as unknown as { aqState(): State }).aqState();
    return Object.values(timelines).flatMap(({ clips }) =>
      Object.entries(clips).map(([id, { properties }]) => ({ id, properties: properties ?? {} })),
    );
  });

const valuesOf = (page: Page, ...names: string[]) =>
  Promise.all(names.map((name) => field(page, name).inputValue()));

/**
 * Notes every text a field shows from now on, to see that it does not jump when it is let go of.
 */
async function watch(page: Page, name: string): Promise<() => Promise<readonly string[]>> {
  await field(page, name).evaluate((element) => {
    const input = element as HTMLInputElement;
    const seen: string[] = [input.value];
    Object.assign(window, { seenValues: seen });
    const look = () => {
      if (seen.at(-1) !== input.value) seen.push(input.value);
      requestAnimationFrame(look);
    };
    look();
  });
  return () => page.evaluate(() => (window as unknown as { seenValues: string[] }).seenValues);
}

test("the numbers of the place go along while the picture is dragged", async ({ page }) => {
  await placeImage(page);
  const before = await boxOf(handle(page, "片段框"));
  const per = 1080 / before.width;
  const from = { x: before.x + before.width / 2 + 60, y: before.y + before.height / 2 + 40 };
  await dragAlong(page, from, { x: from.x + 90, y: from.y + 50 });
  // Half way: what the numbers say is where the picture is.
  await expectNear(page, "位置 X", 90 * per);
  await expectNear(page, "位置 X", async () => {
    return ((await boxOf(handle(page, "片段框"))).x - before.x) * per;
  });
  await expectNear(page, "位置 Y", async () => {
    return ((await boxOf(handle(page, "片段框"))).y - before.y) * per;
  });
  expect((await written(page))[0]?.properties).toEqual({});

  // Somebody else changes another property in the meantime.
  const [clip] = await written(page);
  const edits = [{ owner: { clip: clip?.id }, path: "opacity", op: "set", value: 0.5 }];
  await execute(page, { type: "property.edit", params: { timeline: "main", edits } });
  await expect(field(page, "不透明度")).toHaveValue("50%");
  await expectNear(page, "位置 X", 90 * per);

  await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
  await expectNear(page, "位置 X", 40 * per);
  const last = await valuesOf(page, "位置 X", "位置 Y");
  const seen = await watch(page, "位置 X");
  await page.mouse.up();
  await expect.poll(async () => (await written(page))[0]?.properties["transform.x"]).toBeTruthy();
  await page.waitForTimeout(200);
  expect(await valuesOf(page, "位置 X", "位置 Y")).toEqual(last);
  expect(await seen()).toEqual([last[0]]);

  await page.keyboard.press("Control+z");
  await expect(field(page, "位置 X")).toHaveValue("0");
  await expect(field(page, "位置 Y")).toHaveValue("0");
});

test("the scale goes along with a corner, on its slider too", async ({ page }) => {
  await placeImage(page);
  const before = await boxOf(handle(page, "片段框"));
  const anchor = await middleOf(handle(page, "锚点"));
  const corner = await middleOf(handle(page, "缩放（左上）"));
  const knob = content(page, "properties").getByRole("slider", { name: "缩放", exact: true });
  const sliderBefore = await knob.getAttribute("aria-valuenow");
  await dragAlong(page, corner, {
    x: corner.x + (anchor.x - corner.x) * 0.4,
    y: corner.y + (anchor.y - corner.y) * 0.4,
  });
  await expectNear(page, "缩放", 60);
  await expectNear(page, "缩放", async () => {
    return ((await boxOf(handle(page, "片段框"))).width / before.width) * 100;
  });
  await expect(knob).not.toHaveAttribute("aria-valuenow", sliderBefore ?? "");
  const last = await valuesOf(page, "缩放");
  await page.mouse.up();
  await expect
    .poll(async () => (await written(page))[0]?.properties["transform.scale"])
    .toBeTruthy();
  expect(await valuesOf(page, "缩放")).toEqual(last);
  await page.keyboard.press("Control+z");
  await expect(field(page, "缩放")).toHaveValue("100%");
});

test("the rotation goes along with its handle, and Escape takes it back", async ({ page }) => {
  await placeImage(page);
  await typeInto(field(page, "缩放"), "50");
  const anchor = await middleOf(handle(page, "锚点"));
  const knob = await middleOf(handle(page, "旋转"));
  const reach = anchor.y - knob.y;
  const quarter = { x: anchor.x + reach, y: anchor.y };
  const eighth = { x: anchor.x + reach * Math.SQRT1_2, y: anchor.y - reach * Math.SQRT1_2 };
  await dragAlong(page, knob, eighth);
  await expectNear(page, "旋转", async () => {
    const now = await middleOf(handle(page, "旋转"));
    return (Math.atan2(now.x - anchor.x, anchor.y - now.y) * 180) / Math.PI;
  });
  await expectNear(page, "旋转", 45);
  await page.keyboard.press("Escape");
  await expect(field(page, "旋转")).toHaveValue("0°");
  await page.mouse.up();
  await expect(field(page, "旋转")).toHaveValue("0°");

  await dragAlong(page, knob, eighth, quarter);
  await expectNear(page, "旋转", 90);
  const last = await valuesOf(page, "旋转");
  await page.mouse.up();
  await expect
    .poll(async () => (await written(page))[0]?.properties["transform.rotation"])
    .toBeTruthy();
  expect(await valuesOf(page, "旋转")).toEqual(last);
  await page.keyboard.press("Control+z");
  await expect(field(page, "旋转")).toHaveValue("0°");
  await expect(field(page, "缩放")).toHaveValue("50%");
});

test("the anchor goes along, with the place that keeps the picture still", async ({ page }) => {
  await placeImage(page);
  const anchor = await middleOf(handle(page, "锚点"));
  await page.keyboard.down("Alt");
  await dragAlong(page, anchor, { x: anchor.x + 50, y: anchor.y + 35 });
  await expect(field(page, "锚点 X")).not.toHaveValue("50%");
  await expect(field(page, "位置 X")).not.toHaveValue("0");
  const names = ["锚点 X", "锚点 Y", "位置 X", "位置 Y"];
  const last = await valuesOf(page, ...names);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect
    .poll(async () => (await written(page))[0]?.properties["transform.anchorX"])
    .toBeTruthy();
  expect(await valuesOf(page, ...names)).toEqual(last);
});

for (const automatic of [false, true]) {
  const name = automatic ? "automatic keys" : "keys";
  test(`with ${name}, the numbers say what the playhead gets`, async ({ page }) => {
    await placeImage(page);
    if (automatic) {
      await content(page, "properties").getByRole("button", { name: "自动关键帧" }).click();
    } else {
      await typeInto(field(page, "位置 X"), "0");
      await keyButton(page, "位置 X").click();
      await goTo(page, "0:03/00");
      await typeInto(field(page, "位置 X"), "300");
    }
    await goTo(page, "0:01/00");
    await expect(field(page, "位置 X")).toHaveValue(automatic ? "0" : "100");
    const start = await numberOf(page, "位置 X");
    const before = await boxOf(handle(page, "片段框"));
    const per = 1080 / before.width;
    const from = { x: before.x + before.width / 2 + 60, y: before.y + before.height / 2 + 40 };
    await dragAlong(page, from, { x: from.x + 70, y: from.y + 30 });
    await expectNear(page, "位置 X", start + 70 * per);
    await expect(keyButton(page, "位置 X")).toHaveAttribute("aria-pressed", "true");
    const last = await valuesOf(page, "位置 X", "位置 Y");
    await page.mouse.up();
    await expect
      .poll(async () => JSON.stringify((await written(page))[0]?.properties["transform.x"]))
      .toMatch(/"time":"1"/);
    expect(await valuesOf(page, "位置 X", "位置 Y")).toEqual(last);
    await page.keyboard.press("Control+z");
    await expect(field(page, "位置 X")).toHaveValue(String(start));
    await expect(keyButton(page, "位置 X")).toHaveAttribute("aria-pressed", "false");
  });
}

test("a key on the path goes along, and the keyframes read the same", async ({ page }) => {
  await placeImage(page);
  await typeInto(field(page, "缩放"), "25");
  await typeInto(field(page, "位置 X"), "-500");
  await keyButton(page, "位置 X").click();
  await goTo(page, "0:02/00");
  await typeInto(field(page, "位置 X"), "500");
  await showTab(page, "keyframes");
  const keyframes = content(page, "keyframes");
  for (const name of ["展开 红色.png", "展开 位置"]) {
    await keyframes.getByRole("button", { name, exact: true }).click();
  }
  const lane = keyframes.getByRole("spinbutton", { name: "位置 X", exact: true });
  await expect(lane).toHaveValue("500");
  await expect(field(page, "位置 X")).toHaveValue("500");
  const per = 270 / (await boxOf(handle(page, "片段框"))).width;
  const key = await middleOf(handle(page, "位置关键帧 2"));
  await dragAlong(page, key, { x: key.x - 80, y: key.y + 30 });
  await expectNear(page, "位置 X", 500 - 80 * per, 2);
  await expect(lane).toHaveValue(await field(page, "位置 X").inputValue());
  const last = await valuesOf(page, "位置 X", "位置 Y");
  await page.mouse.up();
  await expect
    .poll(async () => JSON.stringify((await written(page))[0]?.properties["transform.y"]))
    .toMatch(/"keys"/);
  expect(await valuesOf(page, "位置 X", "位置 Y")).toEqual(last);
  await expect(lane).toHaveValue(last[0] as string);
});

test("several clips that move together keep saying where they differ", async ({ page }) => {
  await placeImage(page);
  const [clip] = await written(page);
  // Another one, as far right and further down.
  await execute(page, {
    type: "clip.add",
    params: {
      timeline: "main",
      id: "other",
      track: await page.evaluate(() => {
        const { timelines } = (
          window as unknown as {
            aqState(): { timelines: Record<string, { clips: Record<string, { track: string }> }> };
          }
        ).aqState();
        return Object.values(timelines["main"]?.clips ?? {})[0]?.track;
      }),
      start: "20",
      duration: "5",
      source: { kind: "color", color: "#00ff00" },
      properties: { "transform.y": 40 },
    },
  });
  const time = content(page, "timeline").getByRole("group", { name: "时间轴" });
  await time.focus();
  await page.keyboard.press("Control+a");
  const [x, y] = [field(page, "位置 X"), field(page, "位置 Y")];
  await expect(y).toHaveValue("混合");
  await expect(x).toHaveValue("0");
  await page.keyboard.press("Control+Shift+ArrowRight");
  await page.keyboard.press("Control+Shift+ArrowDown");
  // Before it is written, once the keys rest.
  await expect(x).toHaveValue("10");
  await expect(y).toHaveValue("混合");
  await expect
    .poll(async () => (await written(page)).map(({ properties }) => properties["transform.y"]))
    .toEqual([10, 50]);
  await expect(x).toHaveValue("10");
  await expect(y).toHaveValue("混合");
  await page.keyboard.press("Control+z");
  await expect(x).toHaveValue("0");
  expect(clip?.properties).toEqual({});
});

test("a number that somebody is typing in stays as they have it", async ({ page }) => {
  await placeImage(page);
  const before = await boxOf(handle(page, "片段框"));
  const per = 1080 / before.width;
  const from = { x: before.x + before.width / 2 + 60, y: before.y + before.height / 2 + 40 };
  await dragAlong(page, from, { x: from.x + 50, y: from.y + 30 });
  await expectNear(page, "位置 X", 50 * per);
  await field(page, "位置 X").focus();
  const typed = await field(page, "位置 X").inputValue();
  await page.mouse.move(from.x + 90, from.y + 60, { steps: 4 });
  await expectNear(page, "位置 Y", 60 * per);
  await expect(field(page, "位置 X")).toHaveValue(typed);
  await page.mouse.up();
  await expect(field(page, "位置 X")).toHaveValue(typed);
  await field(page, "位置 Y").focus();
  await expectNear(page, "位置 X", 90 * per);
});
