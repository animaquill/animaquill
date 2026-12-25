import type { Page } from "@playwright/test";
import { expectColor, field, goTo, typeInto } from "./property-helpers.ts";
import {
  canCapture,
  importFolder,
  openForScenes,
  previewButton,
  projectFolder,
  sceneFrames,
  type SceneClip,
} from "./scene-support.ts";
import { content, devPageOnly, expect, showTab, test } from "./support.ts";

/**
 * Pointing at what shows through a scene in front, by where the picture of that one is clear. Only a
 * browser that can capture has pictures of scenes.
 */
test.skip(!canCapture, "pictures of scenes");
test.use({ withProject: false });

interface Place {
  readonly x: number;
  readonly y: number;
}

/** Four people beside each other, each a square that moves with its object. */
const PEOPLE = `<!doctype html>
<style>
  body { margin: 0; background: #004 }
  i { position: absolute; left: 860px; top: 440px; width: 200px; height: 200px; background: #f00 }
</style>
<script>
  const people = [0, 1, 2, 3].map((index) => {
    const person = aq.object("p" + index, {
      name: "人物 " + index,
      properties: {
        x: { type: "number", unit: "world", default: index * 400 - 600 },
        y: { type: "number", unit: "world", default: 200 },
      },
      bounds: (v) => [v.x - 100, v.y - 100, 200, 200],
      handles: (v) => [{ kind: "move", id: "place", at: [v.x, v.y], bind: { x: "x", y: "y" } }],
    });
    const box = document.createElement("i");
    addEventListener("DOMContentLoaded", () => document.body.append(box));
    return { person, box };
  });
  aq.frame((seconds) => {
    for (const [index, { person, box }] of people.entries()) {
      const { x, y } = person.at(seconds);
      box.style.transform = "translate(" + x + "px, " + y + "px)";
      document.body.dataset["p" + index] = Math.round(x) + " " + Math.round(y);
    }
  });
</script>`;

/**
 * A title on nothing, as people and AI write it, that registers nothing anybody could grab: a block
 * of 200 around a place that a property moves, and that goes down after a second.
 */
const TITLE = `<!doctype html>
<style>
  body { margin: 0 }
  b { position: absolute; left: 860px; top: 440px; width: 200px; height: 200px; background: #0f0 }
</style>
<b></b>
<script>
  const title = aq.object("title", {
    name: "标题",
    properties: { x: { type: "number", unit: "world", name: "左右", default: -200 } },
  });
  aq.frame((seconds) => {
    const { x } = title.at(seconds);
    const y = seconds < 1 ? 200 : -200;
    document.querySelector("b").style.transform = "translate(" + x + "px, " + y + "px)";
  });
</script>`;

/** A page that shows nothing of itself, of which the browser takes no picture. */
const HIDDEN = `<!doctype html>
<style>
  body { visibility: hidden }
</style>
<h1>标题</h1>`;

/** One line of two pixels across the middle. */
const LINE = `<!doctype html>
<style>
  body { margin: 0 }
  b { position: absolute; left: 0; top: 539px; width: 100%; height: 2px; background: #fff }
</style>
<b></b>`;

async function openWith(
  page: Page,
  front: string,
  properties: SceneClip["properties"] = {},
): Promise<(x: number, y: number) => Place> {
  await openForScenes(page);
  const scenes = { crowd: { "index.html": PEOPLE }, front: { "index.html": front } };
  await importFolder(
    page,
    projectFolder(scenes, [
      { id: "crowd", scene: "crowd", duration: "30" },
      { id: "front", scene: "front", duration: "30", above: true, properties },
    ]),
  );
  // Both scenes have been drawn.
  await expect.poll(() => placeOf(page, "p3")).toEqual([600, 200]);
  await expectColor(page, 1560, 800, [255, 0, 0]);
  return placesOn(page);
}

/** Where a place of the project is on the page, from the middle of the picture. */
async function placesOn(page: Page): Promise<(x: number, y: number) => Place> {
  await showTab(page, "properties");
  const box = await picture(page).boundingBox();
  if (!box) throw new Error("no picture");
  const per = Math.max(1920 / box.width, 1080 / box.height);
  return (x, y) => ({
    x: box.x + box.width / 2 + x / per,
    y: box.y + box.height / 2 + y / per,
  });
}

const picture = (page: Page) => content(page, "preview").getByLabel("预览画面上的手柄").first();
const framed = (page: Page, name: string) =>
  content(page, "preview")
    .getByRole("list", { name: "画面上的手柄", exact: true })
    .getByRole("listitem", { name: `${name} 的框`, exact: true });
const outlined = (page: Page) => content(page, "preview").locator("[data-outlined]").first();

/** Where somebody is, as the scene has it. */
async function placeOf(page: Page, person: string): Promise<readonly number[] | undefined> {
  for (const frame of sceneFrames(page)) {
    const place = await frame
      .evaluate((name) => document.body.dataset[name], person)
      .catch(() => undefined);
    if (place !== undefined) return place.split(" ").map(Number);
  }
  return undefined;
}

/** The pointer goes there once, and rests. */
const rest = (page: Page, { x, y }: Place) => page.mouse.move(x, y);

/** Beside the picture, where there is nothing to point at. */
async function restBeside(page: Page) {
  const box = await picture(page).boundingBox();
  if (box) await rest(page, { x: box.x + 2, y: box.y + 2 });
}

async function dragUp(page: Page, from: Place) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - 40, { steps: 5 });
  await page.mouse.up();
}

test("a title that fills the picture lets through where it is clear, with nothing selected", async ({
  page,
}) => {
  const at = await openWith(page, TITLE);
  await rest(page, at(200, 200));
  await expect(framed(page, "人物 2")).toBeAttached();
  await content(page, "preview").screenshot({ path: test.info().outputPath("through.png") });
  // Between the people it is the scene they are in.
  const free = at(400, -300);
  await page.mouse.click(free.x, free.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  // By the timeline nothing is selected again, and the title is what a click on it selects.
  await page.keyboard.press("Control+z");
  await page.reload();
  await expect(picture(page)).toBeVisible();
  await expect.poll(() => placeOf(page, "p3")).toEqual([600, 200]);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "");
  await expectColor(page, 760, 740, [0, 255, 0]);
  const title = at(-200, 200);
  await rest(page, title);
  await page.waitForTimeout(500);
  await expect(framed(page, "人物 1")).toHaveCount(0);
  await page.mouse.click(title.x, title.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "front");
});

test("somebody behind it is dragged right away, and the title where it is", async ({ page }) => {
  const at = await openWith(page, TITLE);
  // Pressed as soon as the pointer is there, before anything is known of the scene in front.
  const from = at(600, 200);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.waitForTimeout(400);
  await page.mouse.move(from.x, from.y - 40, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await placeOf(page, "p3"))?.[1]).toBeLessThan(170);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  await expect(field(page, "位置 Y")).toHaveValue("0");
  expect(await placeOf(page, "p2")).toEqual([200, 200]);
});

test("with a scene selected, what shows through a small one in front lights up and moves", async ({
  page,
}) => {
  // Half as large: over the two in the middle, with its block from -150 to -50 across.
  const at = await openWith(page, TITLE, { "transform.scale": 0.5, "transform.y": 150 });
  const free = at(850, -400);
  await page.mouse.click(free.x, free.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  // Beside its block, on somebody behind it.
  const person = at(160, 200);
  await rest(page, person);
  await expect.poll(() => picture(page).evaluate((it) => it.style.cursor)).toBe("move");
  await expect(framed(page, "场景 front")).toHaveCount(0);
  await content(page, "preview").screenshot({ path: test.info().outputPath("person.png") });
  const block = at(-120, 260);
  await rest(page, block);
  await expect(framed(page, "场景 front")).toBeAttached();
  await content(page, "preview").screenshot({ path: test.info().outputPath("block.png") });
  await dragUp(page, person);
  await expect.poll(async () => (await placeOf(page, "p2"))?.[1]).toBeLessThan(170);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  await expect(field(page, "位置 Y")).toHaveValue("0");
  await dragUp(page, block);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "front");
  await expect.poll(async () => Number(await field(page, "位置 Y").inputValue())).toBeLessThan(120);
});

test("a title that fills the picture goes first on its words, and what is behind it beside them", async ({
  page,
}) => {
  const at = await openWith(page, TITLE);
  await rest(page, at(200, 200));
  await expect(framed(page, "人物 2")).toBeAttached();
  const free = at(850, -400);
  await page.mouse.click(free.x, free.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  // With the scene behind selected: its block lights up by itself, and a click goes to it, beside
  // the handle of whoever is behind it, which is on top of everything.
  const block = at(-150, 250);
  await rest(page, block);
  await expect(framed(page, "场景 front")).toBeAttached();
  await content(page, "preview").screenshot({ path: test.info().outputPath("words.png") });
  await page.mouse.click(block.x, block.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "front");
  // Now that one is selected, and whoever is behind it still lights up, moves, and is selected by that.
  const person = at(200, 200);
  await rest(page, person);
  await expect(framed(page, "人物 2")).toBeAttached();
  await content(page, "preview").screenshot({ path: test.info().outputPath("behind.png") });
  await dragUp(page, person);
  await expect.poll(async () => (await placeOf(page, "p2"))?.[1]).toBeLessThan(170);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  // The background is no thing to take hold of: a drag there is of the title, and a click goes to it.
  await page.mouse.click(block.x, block.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "front");
  await expect(field(page, "左右")).toBeVisible();
  await dragUp(page, free);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "front");
  await page.mouse.click(free.x, free.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
});

test("it goes by the picture of now, after another frame and after a change", async ({ page }) => {
  const at = await openWith(page, TITLE, { "transform.scale": 0.8 });
  // On the block, which goes from -240 to -80 across and from 80 to 240 down in the first second.
  const block = at(-200, 200);
  await rest(page, block);
  await expect(framed(page, "场景 front")).toBeAttached();
  await goTo(page, "0:02/00");
  await rest(page, block);
  await expect(framed(page, "人物 1")).toBeAttached();
  await goTo(page, "0:00/00");
  await rest(page, block);
  await expect(framed(page, "场景 front")).toBeAttached();

  // A property moves the block onto somebody else.
  await page.mouse.click(block.x, block.y);
  await typeInto(field(page, "左右"), "250");
  await expectColor(page, 1160, 700, [0, 255, 0]);
  const free = at(930, -500);
  await page.mouse.click(free.x, free.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  await rest(page, at(200, 160));
  await expect(framed(page, "场景 front")).toBeAttached();
  await rest(page, block);
  await expect(framed(page, "场景 front")).toHaveCount(0);
  await expect.poll(() => picture(page).evaluate((it) => it.style.cursor)).toBe("move");
});

test("a pointer that rests is on what shows through where it stops playing", async ({ page }) => {
  const at = await openWith(page, TITLE, { "transform.scale": 0.8 });
  await rest(page, at(-200, 200));
  await expect(framed(page, "场景 front")).toBeAttached();
  await picture(page).focus();
  await page.keyboard.press("Space");
  // Nobody can point at anything while it plays.
  await expect(framed(page, "场景 front")).toHaveCount(0);
  await expect(previewButton(page, "暂停")).toBeVisible();
  await expect
    .poll(() => page.getByRole("contentinfo").getByRole("status").allInnerTexts())
    .toContainEqual(expect.stringMatching(/^0:(0[2-9]|[12]\d)/));
  await page.keyboard.press("Space");
  await expect(previewButton(page, "播放")).toBeVisible();
  await expect(framed(page, "人物 1")).toBeAttached();
});

test("a line that is hardly there can be pointed at, and beside it what is behind", async ({
  page,
}) => {
  const at = await openWith(page, LINE, { "transform.scale": 0.9, "transform.y": 200 });
  const line = at(200, 200);
  for (const beside of [0, 5, -5]) {
    await rest(page, at(200, 0));
    await expect(framed(page, "场景 front")).toHaveCount(0);
    await rest(page, { x: line.x, y: line.y + beside });
    await expect(framed(page, "场景 front")).toBeAttached();
  }
  await rest(page, at(200, 130));
  await expect(framed(page, "人物 2")).toBeAttached();
});

test("a click that is over at once takes what shows through, also on another frame", async ({
  page,
}) => {
  const at = await openWith(page, TITLE);
  const person = at(200, 200);
  await page.mouse.click(person.x, person.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  await restBeside(page);
  await goTo(page, "0:02/00");
  // The title is up there now, on nothing but the background of the other one.
  await expectColor(page, 760, 340, [0, 255, 0]);
  const title = at(-200, -200);
  await page.mouse.click(title.x, title.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "front");
});

// One that moves at once is up again before the scenes have said what is there.
for (const { how, pause } of [
  { how: "after a while", pause: 400 },
  { how: "at once", pause: 0 },
]) {
  test(`a finger that moves ${how} takes hold of what shows through, wherever a mouse was left`, async ({
    page,
  }) => {
    const at = await openWith(page, TITLE);
    await restBeside(page);
    const from = at(200, 200);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", place?: Place) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: place ? [place] : [] });
    await touch("touchStart", from);
    if (pause > 0) await page.waitForTimeout(pause);
    for (let step = 1; step <= 5; step += 1) {
      await touch("touchMove", { x: from.x, y: from.y - step * 10 });
    }
    await touch("touchEnd");
    await expect.poll(async () => (await placeOf(page, "p2"))?.[1]).toBeLessThan(170);
    await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  });
}

test("a scene whose page is hidden lets through everything, and nobody waits for it", async ({
  page,
}) => {
  const at = await openWith(page, HIDDEN);
  const person = at(200, 200);
  await rest(page, person);
  await expect(framed(page, "人物 2")).toBeAttached();
  await dragUp(page, person);
  // Before a drag that waits for a picture would go on.
  await expect
    .poll(async () => (await placeOf(page, "p2"))?.[1], { timeout: 5000 })
    .toBeLessThan(170);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
});

/** No scene opens from now on, until it is let. */
async function holdScenes(page: Page): Promise<() => void> {
  let open = () => {};
  const opened = new Promise<void>((resolve) => (open = resolve));
  await page.route("**/scene.html*", async (route) => {
    await opened;
    await route.continue();
  });
  return open;
}

// Nobody sees what is in it until then, and it would take all of the clip along.
test("somebody in a scene that still opens is dragged once it is there", async ({ page }) => {
  test.setTimeout(120_000);
  await openForScenes(page);
  const scenes = { title: { "index.html": TITLE }, crowd: { "index.html": PEOPLE } };
  await importFolder(
    page,
    projectFolder(scenes, [
      { id: "title", scene: "title", duration: "10" },
      { id: "crowd", scene: "crowd", start: "20" },
    ]),
  );
  await expectColor(page, 760, 740, [0, 255, 0]);
  const at = await placesOn(page);
  await dragUp(page, at(-200, 200));
  await expect(field(page, "位置 Y")).not.toHaveValue("0");
  const moved = await field(page, "位置 Y").inputValue();
  const open = await holdScenes(page);
  await goTo(page, "0:21/00");
  const person = at(200, 200);
  // What still waits goes back first, and nothing else with it.
  for (const key of ["Escape", "Control+z"]) {
    await dragUp(page, person);
    await page.keyboard.press(key);
  }
  await dragUp(page, person);
  // Longer than one that runs has to say what is in it.
  await page.waitForTimeout(1200);
  expect(await placeOf(page, "p2")).toBeUndefined();
  open();
  const by = (40 * 100) / (person.y - at(200, 100).y);
  await expect
    .poll(async () => (await placeOf(page, "p2"))?.[1], { timeout: 30_000 })
    .toBeCloseTo(200 - by, -1);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
  await expect(field(page, "位置 Y")).toHaveValue("0");
  await goTo(page, "0:00/10");
  const title = at(-200, 200 - by);
  await page.mouse.click(title.x, title.y);
  await expect(outlined(page)).toHaveAttribute("data-outlined", "title");
  await expect(field(page, "位置 Y")).toHaveValue(moved);
});

test.describe("while AI changes the code of a scene", () => {
  devPageOnly("window.aqExecute");

  // The picture of the code before stays until then, with everybody in it.
  test("somebody in it is dragged once the new one is there", async ({ page }) => {
    test.setTimeout(120_000);
    const at = await openWith(page, "<p></p>");
    const open = await holdScenes(page);
    await page.evaluate(
      (text) => {
        const { aqExecute } = window as unknown as {
          aqExecute: (call: unknown, options: unknown) => { readonly ok: boolean };
        };
        const params = { path: "scenes/crowd/index.html", text };
        const { ok } = aqExecute({ type: "file.write", params }, { origin: "ai:task" });
        if (!ok) throw new Error("not written");
      },
      PEOPLE.replace("#f00", "#00f"),
    );
    const person = at(200, 200);
    await dragUp(page, person);
    await page.waitForTimeout(1200);
    expect(await placeOf(page, "p2")).toEqual([200, 200]);
    await expect(outlined(page)).toHaveAttribute("data-outlined", "");
    await expectColor(page, 1560, 800, [255, 0, 0]);
    open();
    const by = (40 * 100) / (person.y - at(200, 100).y);
    await expect
      .poll(async () => (await placeOf(page, "p2"))?.[1], { timeout: 30_000 })
      .toBeCloseTo(200 - by, -1);
    await expectColor(page, 1560, 800, [0, 0, 255]);
    await expect(outlined(page)).toHaveAttribute("data-outlined", "crowd");
    await expect(field(page, "位置 Y")).toHaveValue("0");
  });
});
