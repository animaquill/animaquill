/** A proxy that is on its way when the graphics card goes away: none of it may come out black. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PROXY_FOLDER, proxyName } from "../src/proxy/spec.ts";
import { emulatedCard, loseGraphics } from "./graphics-support.ts";
import {
  decodedFrame,
  encodeIn,
  factsOf,
  kindIn,
  openProject,
  projectWith,
  stateIn,
} from "./proxy-support.ts";
import { expect, needsDevPage, resourcesIn, showTab, test } from "./support.ts";

test.use({
  folders: true,
  withProject: false,
  launchOptions: {
    ignoreDefaultArgs: emulatedCard.ignoreDefaultArgs,
    // For dropping a folder in.
    args: [...emulatedCard.args, "--enable-experimental-web-platform-features"],
  },
});

const FORMAT = { id: "small", name: "小屏", width: 320, height: 180, fps: "30" };
const SPEC = { width: 160, height: 90, fps: { num: 30, den: 1 } };
const VIDEO = { width: 640, height: 360, fps: 60 };

test("a proxy starts over by itself when the graphics card goes away, and has every frame", async ({
  page,
  devPage,
}) => {
  test.skip(!devPage, needsDevPage("window.aqProxies"));
  test.setTimeout(180_000);
  await page.goto("/?proxyFrameMs=40");
  const { disk, hash } = projectWith(await encodeIn(page, VIDEO, 180), {
    seconds: 3,
    format: FORMAT,
    shape: VIDEO,
  });
  await openProject(page, disk);
  await showTab(page, "assets");
  await resourcesIn(page, "assets").filter({ hasText: "数字.mp4" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "生成代理文件" }).click();
  const percent = async () => (await stateIn(page, hash)).percent;
  await expect.poll(percent, { timeout: 30_000 }).toBeGreaterThan(30);
  await loseGraphics(page);
  // It is still on its way, from the start. A busy computer took 20 seconds to notice.
  await expect.poll(percent, { intervals: [50], timeout: 40_000 }).toBe(0);
  expect(await kindIn(page, hash)).toBe("making");
  await expect.poll(() => kindIn(page, hash), { timeout: 60_000 }).toBe("ready");
  const name = proxyName(hash, SPEC);
  expect(readdirSync(join(disk, PROXY_FOLDER))).toEqual([name]);
  const file = readFileSync(join(disk, PROXY_FOLDER, name));
  expect((await factsOf(file)).frames).toBe(91);
  // Every other frame of the video, also where the first go was cut off and after it.
  for (const index of [20, 30, 35, 40, 50, 70, 85]) {
    expect((await decodedFrame(page, file, index)).index, `frame ${index}`).toBe(index * 2);
  }
});
