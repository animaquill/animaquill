# 场景自带的库（scene-kit）

场景里按名字 `import` 就能用的东西：`aq/kit`、anime.js、d3、three、KaTeX、lottie。

- 主入口只有目录，是纯数据（`LIBRARIES`、`FONTS`），哪个包都能引。库的代码不进任何 JS 包，不然首屏会变大：`scripts/build.ts` 在构建时逐个打包成文件（缓存在 `node_modules/.cache/aq-kit`），`sceneKit()`（Vite 插件，`ui` 的开发页和 `web` 都要挂）发到 `assets/kit/<哈希>/`。
- 打包用到的文件由虚拟模块的 `meta.bundledFrom` 报给 `web/src/licenses.ts`，和主包的许可列在同一份里。包里抄来的别人的代码要补声明时放 `LICENSES/<包名>.txt`。
- 用到哪些库由 `core/src/scene-plan.ts` 从场景自己的文件和 `code/` 的文字里找，算进 `revision`。预览、导出、AI 看画面只经 `ui/src/preview/content.ts` 的 `sceneContent` 取文件（`built-in.ts`，存进 Cache API，所以断网能用），放在场景的 `aq-lib/<id>/` 下。
- 取不到时预览照开并报 `library-missing`，联网后重发；导出和看画面直接失败，不出缺东西的画面。
- 项目的 import map 先、自带的后。只有 import map 指向外部地址、而自带的有这个名字时用自带的（`scene/src/loader/project.ts`）：外部地址本来就加载不了。
- 不带版本的名字永远指第一次带上的版本，旧场景的画面才不变。要新版就用 npm 别名另装一份，在 `LIBRARIES` 里加一条 `pinned` 的，原来那条不动。

## `aq/kit`（`src/kit`）

- 对外接口只写在 `kit.d.ts`，给 AI 的一页用法是 `GUIDE.md`，两处和实现一起改。
- 每一帧只由时间决定：所有部件由 `runtime.ts` 里唯一的 `aq.frame` 回调带着走，不自己起 `requestAnimationFrame`，不逐帧累加。新接口在 `e2e/kit.spec.ts` 的 `CASES` 里加一条乱序测试。
- 样式全在 `@layer aq-kit`，场景自己写的总是赢。主题只改变量，对比度由 `themes.test.ts` 守住。
- 出不兼容的改动要另发 `aq/kit@2`，旧场景的画面不能变。
