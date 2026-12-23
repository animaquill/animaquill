# 场景自带的库（scene-kit）

场景里按名字 `import` 就能用的东西：`aq/kit`、anime.js、d3、three、KaTeX、lottie。

- 主入口只有目录，是纯数据（`LIBRARIES`），哪个包都能引。库的代码不进任何 JS 包，不然首屏会变大：`scripts/build.ts` 在构建时逐个打包成文件（缓存在 `node_modules/.cache/aq-kit`），`sceneKit()`（Vite 插件，`ui` 的开发页和 `web` 都要挂）发到 `assets/kit/<哈希>/`。
- 打包用到的文件由虚拟模块的 `meta.bundledFrom` 报给 `web/src/licenses.ts`，和主包的许可列在同一份里。包里抄来的别人的代码要补声明时放 `LICENSES/<包名>.txt`。
- 用到哪些库由 `core/src/scene-plan.ts` 从场景自己的文件和 `code/` 的文字里找，算进 `revision`。预览、导出、AI 看画面只经 `ui/src/preview/content.ts` 的 `sceneContent` 取文件（`built-in.ts`，存进 Cache API，所以断网能用），放在场景的 `aq-lib/<id>/` 下。
- 取不到时预览照开并报 `library-missing`，联网后重发；导出和看画面直接失败，不出缺东西的画面。
- 场景写到名字的字体由 `ui/src/preview/scene-fonts.ts` 按哈希先从项目取、没有再用自带的，放在 `aq-lib/fonts/`。取不到报 `font-missing`，其余和库一样。
- 项目的 import map 先、自带的后。只有 import map 指向外部地址、而自带的有这个名字时用自带的（`scene/src/loader/project.ts`）：外部地址本来就加载不了。
- 不带版本的名字永远指第一次带上的版本，旧场景的画面才不变。要新版就用 npm 别名另装一份，在 `LIBRARIES` 里加一条 `pinned` 的，原来那条不动。

## `aq/kit`（`src/kit`）

- 对外接口只写在 `kit.d.ts`，给 AI 的一页用法是 `GUIDE.md`（手册的 `howto/scene-kit`），两处和实现一起改。改完运行 `pnpm --filter @animaquill/scene-kit guide`：`GUIDE.md` 里的接口表从 `kit.d.ts` 生成（函数说明的第一句、`Default …`），类型也抄一份到 `local/types/`。然后运行 tools 的 `guide-texts`。
- 写在元素上的 `data-in` 这类属性（`attributes.ts`）只是把同样的 `timeline()`、`drawPath()` 调用写短：第一帧之前搭好，归到最后一个 `scene()` 的后面。它和手写的画面要一字不差（`e2e/attributes.spec.ts`），写错的值要报出能用的值。
- 会跳的数字单独占一个文字节点（`numbers.ts` 的 `isRunning`），每帧往里写。断行、拆字、缩字号要重排文字时留着这个节点，只能移动，不能换成新的，否则数字不再跳。
- 元素本来的透明度在第一条动它的时间线加上之前记下（`track.ts` 的 `ownOpacity`）；`transformOrigin` 只当设定值，不插值。
- 量大小（`fitText`）一律在 `atRest` 里量：字体到了、每帧写了东西都会再量一次，那时元素正在动画的位置上。舞台满没满用 `overflowOf` 算，不直接比 `scrollHeight`：行高小的字，字形会比行高出几个像素。
- 主题的背景靠 `:root` 的 `min-height: 100vh` 铺满，场景里不用给 `body` 设高度。
- 元素自己的 CSS `transform` 由 `keepTransform` 保留，动画加在它后面。
- 每一帧只由时间决定：所有部件由 `runtime.ts` 里唯一的 `aq.frame` 回调带着走，不自己起 `requestAnimationFrame`，不逐帧累加。新接口在 `e2e/kit.spec.ts` 的 `CASES` 里加一条乱序测试。
- 样式全在 `@layer aq-kit`，场景自己写的总是赢。主题只改变量，对比度由 `themes.test.ts` 守住。样式里换字体时同时改 `src/theme-fonts.ts`：项目看不到这份样式，场景要的字体靠它找，漏了就退回电脑上的字体。
- 出不兼容的改动要另发 `aq/kit@2`，旧场景的画面不能变。

## 模板（`templates/`）

- 一个文件夹一个模板：`template.json`（名字、分组、给 AI 的英文说明、建议时长、封面时刻）、`scene.json`（参数）、`index.html`。加了或改了要运行 `pnpm --filter @animaquill/scene-kit templates`，生成 `src/templates/`：目录进主入口，文件正文按需加载。
- 用的时候是抄一份进项目（`sceneOfTemplate`），以后改模板不影响已有的场景。
- 加了或改了画面还要运行 `pnpm --filter @animaquill/scene-kit pictures`（只做几个时后面加 `-g 名字`）：真的渲染出横竖两份封面和短片（一个不超过 `MOST_BYTES`），底是透明的就在 `template.json` 里记 `overlay`（放进时间轴时盖在上面，不接在后面），最后重新生成目录。
- 声音的模板在 `sounds/<id>/`，也由 `templates` 命令打包：`template.json` 的 `by` 是选哪一种声音的参数（每个选项在素材面板里是一张卡），`lengths` 是每种多长，没有就跟着片段；`sound.json`；程序。每种的波形也由它算出来。改了程序要渲染出来听、量响度，`sounds.test.ts` 只管不出错。配乐不写 `param.duration`，所以拉长剪短片段会重新作曲，总在主和弦上收尾。
- 六个主题的颜色在 `src/themes.ts` 另有一份给编辑器画色块，`templates.test.ts` 查它和 `kit.css` 一致。
- 每个模板都有 `theme` 参数，颜色只用主题的变量，四种画幅都要好看（`e2e/examples.spec.ts` 查越界和乱序）。
