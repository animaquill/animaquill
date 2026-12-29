# 合成画面（render）

- 预览和导出用同一个合成器，每帧的结果只由时间和输入决定。
- 转场由 `src/compose.ts` 画，没有转场的图层照旧直接画。
- 场景的捕获倍率（`capture`，这一刻拍多少像素）和代码读到的 `aq.view.pixelRatio`（成片全尺寸的倍率）是两个数：捕获倍率随时能换，不进场景的键，不重新加载、不跑项目代码。比原计划小或只画一部分的计划要带上 `full`，否则代码画出来的和成片不一样；中途有一次没带，场景就全部重开，正在问的那一页没了，答不出来。
- 场景的文件还在路上时，每来一份新计划就会再要一次，所以同一个场景会收到两份 `scene-files`：第二份不理（`SceneLayers`），不然每个片段的场景都从头重开一遍。只有带 `more: true` 的才让正在跑的重开：上一份里缺的库、字体这一份有了，或者素材、字体的文件动过（找回来了、换了一份、删掉了，原来那份已经读不出来）。几个文件一起动，编辑器只发一次。
- 场景的一张画面从下到上是背景、放在后面的 canvas、整页 HTML、放在前面的 canvas（`scene/src/runtime/layers.ts`）。canvas 的前后按页面结构算，不看这一帧显示了什么，淡入淡出时才不跳。背景要单独画时由 `stage.ts` 的 `partBackground` 从 body 上分出来，要在请求绘制之前做。
- 场景的画面哪里有东西（`scene-cover`，长边 96 格，一格是平均的不透明度）由 `src/cover.ts` 从留着的那张画面缩出来，编辑器靠它点穿透明的地方。只给被问手柄的图层，播放时不算；同一层两张至少隔 100 毫秒，算得慢就隔得更久，最后一张一定发。场景到了这一帧却没有画面的（整页藏着时浏览器截不出来），发的是这时看得到的：上一张的；一张都没有就是全空，画着占位图案的（`showsPlaceholder`，开发页的 `?sceneStage=plain` 也算）是全满。缩小要在显卡上做、只读回小图，而且要取平均（`imageSmoothingQuality` 不能是 `low`），否则细线就没了。
- 显卡会断开，画布和留着的图当场变空。合成器里凡是交出去的成品走 `sendIfWhole`、报失败走 `sendFailure`，先看一眼 `src/graphics-watch.ts` 的探子；断开只说一次 `graphics-lost`，由外面换一个新的合成器。文件读不了一律由 `src/read-failures.ts` 说：解码器比画布先知道显卡断了，不等一下就会怪到好的文件头上。`graphics-watch.ts` 也进做代理的 worker，不要让它引别的。
- 打开页面、画第一张之前，不许有等显卡的读（`getImageData`、`cardCaughtUp`、`GraphicsWatch.isLost()`）：读一次要等显卡把手上的活做完，刚打开时那是整个界面，慢的电脑上要几秒，预览就起不来。所以 `GraphicsWatch` 建的时候只画探子，头一次 `isLost()` 才读，也才弄清读出来的能不能信（拿新的画布试，不拿探子试：它可能已经空了）。`ui/e2e/preview.spec.ts` 数着。
- 显卡断开两次后，浏览器约两分钟不给用过 WebGL 的站点 `<canvas>` 的 WebGL（`OffscreenCanvas` 照给，着色器不受影响）。场景说没拿到、而且是被扣着（浏览器说的，或者 `SceneSetup.isCardUnsure`）时，`SceneLayers` 不交它的画面（`reason: "graphics"`、`heldBack`），它报的错先扣着；场景自己问到有了才重开它，每个只重开一次。新加的建合成器的地方，`setup` 里要带上 `pageGraphics.forSetup()`。
- 内置转场的代码在 `src/transitions`，写法和第三方代码一样（`aq.render`，拿到两边的画面和进度），在合成器里直接调用。
- 淡入淡出和叠化有不经过代码的快路，结果要和按代码算的一致，改的时候两条路都要测。
- `progress` 为 0 时必须逐像素等于前一边、为 1 时等于后一边，对照图测试（`ui/e2e/looks.spec.ts`）盯着。
- 入、出转场按片段框走（`regionOf`、`regionOnPicture`），不按整幅画面走，否则小片段大半时间看不见；框外的投影跟着旁边的框边。
- 命令没写曲线时由 `core/src/transition-speed.ts` 的 `atItsSpeed` 补：新的用自己的默认曲线（在结尾用 `curveFor` 倒过来），同一个保持原样。所以要匀速就写 `EVEN_SPEED`，复制片段时也是。
- 衔接转场让两边的图层在片段外多显示一段（`RenderLayer.shows`）。视频、场景、预加载都要按这个范围算，不要只看片段的开头结尾。
- 会动的图片（GIF 这类）哪一刻显示哪一帧，只由 `media/src/animation.ts` 的 `animationFrameAt` 按文件里写的时长算，给它的是 `mediaTimeOf`（变速、循环已经算好）和是不是倒放（倒放取这一刻之前开始的那帧），预览和导出才一致。
- 循环的场景一次只知道一遍（`mapOfLap`）：过接缝时由 `SceneLayers` 重新开始，场景运行时不管循环。
- 播放时，`FrameLoop` 每帧之前先等排着的消息收完（`heard`），只画最新的时刻；少了这一步，慢的电脑会把每个时刻都画一遍，越积越多，场景得不到时间打开。
- 播放到一个还没有第一张画面的场景时，画面留在上一张（`last-picture.ts`），停着、拖动和导出不留。哪些场景该在跑只由 `scenesNear` 说：合成器和界面的安全记录（`ui/src/preview/link.ts`）用同一个，播放时下一个提前 6 秒打开。
- SVG 每帧按图形画（`src/images.ts`），不要先栅格化，否则放大就糊。画之前经过 `media/src/svg.ts` 去掉脚本和动画；用 `data:` 地址载入：`blob:` 的带 `foreignObject` 时会污染画布，导出就读不出来。
- AI 看画面时的标注、总览的拼图和对比的差异都在合成器里画（`src/look.ts`、合成器的 `look` 消息），出来的只有编码后的图。看出毛病的时刻过 0.2 秒再看一次，把还在动的去掉；没能再看的标成 `unsettled`，不能说成没有问题。看不清的字再看片段后半段，轮到它时会亮起来的（颜色或透明度变了）也去掉。
- 倒着读视频用 `src/reverse-reader.ts` 的 `ReverseReader`（问法和 `VideoCursor` 一样，时刻往前走时仍用 `VideoCursor`）：取的是开始时刻**早于**这一刻的最后一帧，不是正好在这一刻的那帧。留着等着显示的帧都是复制品（`frame-copy.ts`：导出留解码器的原格式，预览用 `previewCopyOf`，多半是画面大小的图，用 `standsFor` 带着原来的尺寸，“固定大小”的片段才不会跟着变小），不许留着解码器给的帧，硬件解码器会停住；要留帧的都从 `frame-budget.ts` 领份额，上限是硬的。刚放过的几帧也留着（算在份额里），小步来回不用重解。声音倒着读是 `audio/src/time/resample.ts` 的 `retimed`，它要求从哪里开始读样本的位置都一样：Vorbis 和按毫秒记时间的容器（MKV、WebM）靠 `audio/src/engine/place.ts` 校正，读文件的声音都走 `readSamples`。改这些要跑 `packages/ui/e2e/reverse.spec.ts`（`e2e/fixtures/numbered` 里的视频每帧画着自己的帧号）。
- 倒放的视频留多大的帧由 `src/copy-size.ts` 的 `keptCopyOf` 定：两个关键帧之间的一整段放得下，就按停住时的大小（`plan` 消息的 `still`），播放、暂停都不重新解码；放不下就按动着时的大小（`moving`），停住的那一帧由 `SharpenedReader` 单独再解一张清楚的，留着的那张够大、但是一次缩到位的也要再解。清楚的那张多大按片段现在的样子算，不按打开时的；没露面、只在准备的不补，手里已有的同一帧留着，走出去一步再回来不用重解。没有显卡时，解码器给的帧已经在内存里，一律原样留着，再大也不缩（`previewCopyOf`）：缩一张的时间是复制一张的好几倍，4K 的比解码还慢，而且多半的帧根本轮不到显示。有显卡、用处理器解码的，缩一张很便宜，照旧缩小了留，免得放不下、反复解；有没有显卡问 `graphics-card.ts` 的 `drawsOnCard`。
- 倒放时留多大的帧会变（换画质、自动画质升降、面板变大变小），但不重开：每次取帧时 `ReverseReader` 问一次现在怎么复制（`Copying`），变小了，留着的照用，往后留小的；变大了，播放时先用完手里的，停住才重读（`isGoodEnough`）。重开要把整段再解一遍，偏偏是解得慢的时候画质才会降。份额按每帧真实占的字节算，大小可以混着。
- `ReverseReader` 里一段的最后一帧最先显示、最后解出来：新到一个地方只解到得了那里的一段，不按放得下多少来解；再往前的等停住 0.15 秒或者播放起来才读，读多少跟着手里已有的走。段按真能从那里解起的关键帧分（`key-frames.ts` 的 `REAL_KEYS`），不按文件的标记：H.264 开放 GOP 的文件里 Chrome 只能从第一个解起。`VideoCursor` 往前跳时定“接着解还是换个地方解”也按它，但只看跳过的那一小段（`hasKeyBetween`）：播放时每一帧都可能问到，往回找最近一个真的会一路读到片头。
- 视频缩到一半以下要先减半，但画面在动而且画质降过（`copy-size.ts` 的 `isLowered`，预览比成片大不算）、或者播放中解码跟不上时不减半（`compositor.ts` 的 `isQuick`）：没有显卡时减半比画还慢。同一帧再画一遍时（停着，在上面拖东西），减半的图还在就接着用（`shrink.ts` 的 `Drawable.frame`、`PassingHalves.has`），画质降过的也用。`frame` 只给永远不变的东西，会换内容的画布不能给。
- 照片减半的图由 `src/shrink.ts` 的 `KeptHalves` 留着：片段快出现时 `getReady` 一条一条提前做，屏幕每刷新一次做一条，每条之前 `FrameLoop` 先看一遍别的片段要不要准备，同一张照片又要准备就按最新的再来一遍（合成器的 `refreshed`；一条接一条做会让每一帧都晚一点，自动画质跟着降）。还没做好就要画的，由 `of` 当场接着做完；只有没有显卡又在播放时，先用手里有的画（`soFar`，合成器的 `photoNow`），一边显示一边接着做，暂停时补一张：当场做完会让慢的电脑停下来，连下一张照片也耽误。两边走同一段代码（`#next`），像素才不随早晚变；不要换成 `createImageBitmap` 的缩放，它缩出来的和画出来的不一样。
- 倒放的片段（`isTurned`）由 `VideoReads` 交给 `turned-reader.ts`：平时用 `ReverseReader`，整条时间轴倒着播时换成 `VideoCursor`，定格只用 `VideoCursor`；三种情况取的都是同一帧。
- 倒放的场景不自己走：播放时也逐帧 `seek`。跑过定时器或 `requestAnimationFrame` 的场景不能往回，连着往回时由 `scene-reel.ts` 一段一段地从头跑，留下画面倒着用，份额和视频同一份预算。凡是让留着的画面过时的改动（值、速度、像素、换了实例）都要 `#endReel`。

## 文字

- 标题和字幕只有一条画法：计划里是 `TextSource`，排版是 `core/src/text/layout.ts`，量字和画在 `src/text/`。预览、导出、AI 看的画面都走合成器里的 `TextPainter`，静止和在动的字也是同一段代码，不然会对不上。
- 打到一半的字由 `LayerChanges.text` 换进计划（`withText`），和写进项目后走同一条画法；换的时候入场、出场按做完画。
- 字体按文件哈希注册（`fonts.ts`，名字以 `aq-` 开头），列表最后是一款空白字体，电脑上的字体插不进来：换台电脑画出来也一样。
- 只有位移、锚点、缩放、旋转都没有关键帧的文字才对齐整像素，动的文字对齐了会一格一格跳。
- 小图按字重、颜色、描边宽各成一套，整套回收。能随时间变的样子都要进这套的键，不然每帧加一套，上限管不住。
- 严格出帧（导出、单帧、看画面）等字体到齐，取不到以 `reason: "font"` 失败，不拿别的字体顶。
- 描边、阴影伸到框外的部分和效果的留边（`room`）算在一起，文字至少留 1 像素，模糊才会往框外化开。
- 文字动画（`isTextMotion` 的转场类型）由 `TextPainter` 画，不进 `Composer`：计划里在 `TextSource.motion`，`RenderLayer.enter`、`exit` 只放普通转场。
- 每个字某一刻在哪由 `core/src/text/motion.ts` 算，数值写进了项目格式，改数值就是改格式。缓动是每种动画自己的，`curve` 叠在上面。
- 正在说哪个词、词怎么弹由 `core/src/text/spoken.ts` 算，也是项目格式的一部分。弹的位置接在文字动画前面（`withPops`），留边 `popReach` 整段时间不变。
- 不在动的字走静止那条路，动画结束那一帧才和没有动画逐像素相同；在动的帧不缓存，只有整块一起动时画一次再移动。
- 加一种文字动画时 `motionReach` 要够大，不然边上被裁。出场是入场倒放，只有 `text-rise` 两边都按 `direction` 走。

## 画面效果

- 代码在 `src/effects`，写法和转场一样，按片段框像素大小的画布依次跑。
- 默认值必须让效果不起作用（`effectValuesAt` 的 `idle` 会整个跳过它），界面加上去时看得见的初值写在 `EffectSpec.start`。
- 会画到片段框外的效果要带 `room`，画布按它留边；后面的效果用 `EffectFrame.box` 认片段框在哪，不要当成整张画布。
- 按像素算的转场和效果用 `shaded`、`shadedEffect`，全部共用 `src/shaders.ts` 的一个 WebGL 2 画布，因为浏览器只留得住几个。大半径的模糊用 `blurred`，它先缩小再算。
- 着色器中间步骤的纹理按尺寸留着复用，靠 `SPARE_BYTES` 封顶：片段每帧换尺寸时会越积越多。
- 没有 WebGL 2 时预览按叠化画转场、跳过效果，出图和导出停下来报 `graphics`，界面用 `ui/src/resources/graphics.ts` 说明用不了，不要悄悄跳过。
- 效果引用的素材（LUT 的 `.cube`）走 `core/src/effect-files.ts` 和 `filesOfLayer`，不要另外找文件；还在试改的由 `channels` 消息的 `files` 带过去。
- 片段一离开，它的场景当场停住（`scenes.ts` 的 `#leave`），留着的 3 秒里什么都不发给它；变了的值、时间和大小等片段回来时一起补。新加的发给场景的东西，离开的（`stopLingering`）要跳过。
- 编辑器拿掉一个合成器页前发 `leave`：里面的场景全部送走了才答 `left`，断开过的页也照答。断开、要走以后还说什么、听什么只由 `src/ending.ts` 定，`handle` 里不要另加提前返回的分支。
