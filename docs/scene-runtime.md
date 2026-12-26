# 场景运行时

版本 1，也就是 `scene.json` 里的 `"runtime": 1`。这份说明写场景代码能依赖什么，不能依赖什么。场景的文件怎么放，见[项目格式](project-format.md)。

## 场景在哪里跑

每个场景是一个独立的页面，放在沙箱里：没有存储，也碰不到外面的页面。场景读不到你的密钥、别的项目和电脑上别的文件，只有它自己的文件和用到的素材。

场景不能联网：请求全部被挡，并列进问题选项卡。`WebSocket`、`EventSource`、`RTCPeerConnection`、`WebTransport` 这些建立连接的接口还在，用来探测的代码不会出错，真的去建时抛出错误，比如“场景里不能联网：RTCPeerConnection”。它们在 Worker 和声音的代码里也一样。场景自己开的 `<iframe>` 里不运行脚本。摄像头、麦克风、蓝牙、USB、支付和通知也都关着。

能保证这一点的是浏览器的 `Connection-Allowlist` 响应头，它断开整个页面的网络，Chrome 157 认识它。不认识它的浏览器里，普通的请求照样被挡，别的只是尽力：有心绕过的代码可能还能用 WebRTC 把内容发出去，跳转到别的网址、`<link rel="dns-prefetch">` 和 `preconnect` 时，浏览器也可能先去查那个域名，域名本身就能带出一点内容。所以只打开你信任的项目。

场景的视口就是片段框，1 世界单位是 1 CSS 像素。成片分辨率场景看不到：页面按片段框排版，画面按成片的像素绘制，所以文字在任何分辨率下都清晰。片段的移动、缩放、旋转和不透明度都在画面之外完成，场景不用管。

片段框的大小在片段开始时定下。宽高打了关键帧时，画面按开始时的大小排版，再拉伸到每一刻的框里。改了宽高的值，保存后场景会重新打开。拖动和试改时画面只是拉伸，排版还按保存的大小，这样对比和放弃都不用重开场景。

播放时场景按时间轴自己往前走，每走到一帧就绘制一次。绘制跟不上时跳过中间的帧，但 `requestAnimationFrame`、定时器这些有状态的代码仍然逐帧执行，所以结果和不跳帧时相同。

## `aq`

| 接口 | 含义 |
| --- | --- |
| `aq.runtime` | 运行时接口版本 |
| `aq.view` | `width`、`height`、`pixelRatio`、`format`、`language` |
| `aq.duration` | 片段在哪一刻结束，单位秒，和 `aq.frame` 给的时刻是同一个时钟。片段没有裁过开头时就是片段的长度；裁掉了开头，要加上裁掉的那段。和下一个片段的转场里多显示的那一段不算进去。改片段的长短不重开场景：这个值跟着变，`aq.frame` 的回调再跑一次，所以在回调里读它，出场动画就总在结尾。片段变速时，它是片段放到的最后那个场景时刻；循环的片段放到头再放时，它是场景一遍的结尾。把片段切成几段，每一段读到的都还是切之前的结尾，所以每一帧和不切一样，出场动画只在最后一段播；拖动某一段的结尾以后，它按新的结尾算 |
| `aq.asset(id)` | 素材的地址。只有这个场景用到的素材才有，没有时返回空地址，并列进问题选项卡。编辑器从代码里找用到的素材，所以 `id` 要写成字面量，比如 `aq.asset("logo")`。`asset` 类型参数的默认值也算用到。这样用到的素材不能删除，要先改掉代码 |
| `aq.frame(callback)` | 注册帧回调，返回取消注册的函数 |
| `aq.object(id, options)` | 登记一个能打关键帧的对象，见下面[可以打关键帧的对象](#可以打关键帧的对象) |
| `aq.param(id, seconds?)` | 参数在这一刻的值：片段的值或关键帧，没有时是 `scene.json` 里的 `default`。不写 `seconds` 是现在 |

页面上同时有 `lang`、`data-format`，以及 CSS 变量 `--aq-width`、`--aq-height`、`--aq-pixel-ratio`。

`pixelRatio` 是成片里一个单位占几个像素，不随预览的画质、AI 看的图的大小变，场景运行中也不变。场景自己的 `<canvas>` 按它定像素（`canvas.width = 宽 * aq.view.pixelRatio`），预览和导出里画的就是同一样东西。预览画得多清楚是编辑器的事：它只换捕获用的像素，不重新加载场景，不通知代码。

```js
// 最后半秒淡出，片段拉长缩短都在结尾。
aq.frame((seconds) => {
  title.style.opacity = Math.min(1, (aq.duration - seconds) / 0.5);
});
```

## 自带的库

这些库编辑器自己带着，在模块脚本（`<script type="module">` 或 `.js` 文件）里按名字引入就能用，不用下载，也不用写 import map。断网时能用，预览、导出和 AI 看画面用的是同一份。

| 引入 | 用来做什么 |
| --- | --- |
| `import { timeline } from "aq/kit"` | AnimaQuill 自己的动画工具，代替 GSAP |
| `import * as THREE from "three"` | 3D |
| `import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"` | three 常用的附加模块，见下面 |
| `import * as d3 from "d3"` | 数据图表、比例尺、地图投影、布局 |
| `import anime from "animejs"` | anime.js 第 5 版。也可以按名字引入：`import { animate, stagger } from "animejs"` |
| `import katex from "katex"` | 数学公式。样式和字体自动带上 |
| `import lottie from "lottie-web"` | 播放 Lottie 动画，只有 SVG 渲染 |

- 名字要直接写在 `import` 里。编辑器从代码里找用到了哪些库，代码拼出来的名字找不到。
- 时间由时间轴决定，所以动画库都用“定位到某一刻”的方式，在 `aq.frame` 里写：anime.js 用 `animate(…, { autoplay: false })` 再 `seek(seconds * 1000)`，Lottie 用 `autoplay: false` 再 `goToAndStop(seconds * 1000)`，three 每次按 `seconds` 摆好再 `render`。这样播放头可以随意跳。
- 项目自己的写法优先：页面的 import map 里有同名的，而且指向项目里的文件，就用那个。指向 CDN 地址的本来就加载不了，编辑器带着这个库时改用自带的，所以网页上常见的 three.js 写法不用改；版本是自带的这一版，不是地址里的那一版。
- 不带版本的名字永远指编辑器第一次带上的那一版，编辑器升级以后旧场景的画面不变。以后有新版时另外加带版本的名字，旧的不删。名字后面写上版本也可以，比如 `aq/kit@1`、`three@0.188.0`。要用别的版本，把那一版的文件放进 `code/`，在 import map 里写上名字。
- 没有带的库（GSAP、Chart.js、PixiJS、MathJax 这些）和 CDN 地址用不了，问题选项卡会说换成什么。也可以把单个文件的 ES 模块版本放进 `code/`，用相对路径引入。

three 的附加模块，路径都以 `three/addons/` 开头：

- `environments/RoomEnvironment.js`
- `geometries/ConvexGeometry.js`、`geometries/ParametricGeometry.js`、`geometries/RoundedBoxGeometry.js`
- `lines/Line2.js`、`lines/LineGeometry.js`、`lines/LineMaterial.js`
- `loaders/SVGLoader.js`
- `math/ImprovedNoise.js`、`math/MeshSurfaceSampler.js`、`math/SimplexNoise.js`
- `objects/Reflector.js`
- `postprocessing/BokehPass.js`、`postprocessing/EffectComposer.js`、`postprocessing/OutputPass.js`、`postprocessing/RenderPass.js`、`postprocessing/ShaderPass.js`、`postprocessing/UnrealBloomPass.js`
- `utils/BufferGeometryUtils.js`

## 整页的样式

`html` 和 `body` 上的 CSS 和浏览器里一样，只有最后三条不同：

- 整个画面一起淡入淡出，把 `opacity` 写在 `html` 上，背景也跟着淡。
- 写在 `body` 上的不透明度、混合模式、滤镜、变换、裁剪和遮罩只作用于内容，页面的背景留在原处。页面的背景是 `html` 的背景，`html` 没有时用 `body` 的。两个都有时，`z-index` 为负的内容一般在 `body` 的背景下面，看不见。
- 要连背景一起变：不透明度和滤镜写在 `html` 上；推近、平移写在一个铺满画面、自己带背景的元素上。
- 场景要透明，好叠在别的画面上，`html` 和 `body` 都不能有背景。用 `aq/kit` 时，在 `<html>` 上写 `data-bg="none"`。
- `html` 上的变换、裁剪、遮罩和 `url()` 滤镜不起作用，用了时有提示 `page-style`，改写到 `body` 上就可以。`html` 上的 `padding`、`margin`、`border` 和 `zoom` 也不起作用。
- `html` 没有背景、`body` 比画面小或者有圆角时，`body` 的背景只铺它那一块，按排版的位置铺，不跟着它的 `transform`、`translate` 走，所以居中的卡片用 `body` 里的元素做。`body` 本来铺满、只是被外边距或位置让出一块，或者页面里有放在后面的 canvas 时，背景照样铺满整页。`body` 的书写方向和 `content-box` 的背景不传给整页。
- 选择器写 `body`，不要写 `html > body`，这两个中间隔着运行时的一层。

## canvas

画面是分层合成的：页面的背景在最下面，然后是放在后面的 canvas、整个页面的 HTML、放在前面的 canvas。canvas 不能夹在两块 HTML 中间。

- 一个 `<canvas>` 之前没有画别的东西，也就是文字、图片和有背景的元素都在它上面，它就放在后面。粒子背景加标题的页面，把 canvas 写在前面，标题写 `position: relative` 或 `z-index`，不用做别的。前后按 CSS 的规则算，和浏览器里看到的一样：`position: absolute` 的 canvas 会盖住没有定位的文字。
- 在 `<canvas>` 上写 `data-aq-layer="back"`，就总是放在后面，不管页面怎么写。放在后面的 canvas 在 `body` 的背景上面，`z-index` 为负的内容又在它上面；它在其他元素的背景下面，所以全屏的背景要写在 `body` 上；被别的元素的背景整个盖住时，问题选项卡里有提示 `canvas-hidden`。
- 其他情况放在前面。这时它盖住了本来在它上面的 HTML，问题选项卡里有提示 `canvas-layer`。盖上去的只有它的像素，它的背景、边框、阴影和轮廓仍在那些 HTML 下面，canvas 透明的地方看得见它们。叠得太乱、排不出先后时，这些不画，只剩像素，给标题写上 `position: relative` 和 `z-index: 1` 就有了。canvas 下面垫了一块全屏的背景元素时最容易这样，把背景写到 `body` 上就好。真的要夹在中间的，用 SVG 画，或者把下面那一层也画进 canvas。
- 有一处故意和浏览器不一样：canvas 的背景会盖住文字，或者把一张图片整个盖住时，它的背景、边框、阴影和轮廓都不画，只画像素，问题选项卡里有提示 `canvas-background`。比如标题写在 canvas 前面、没有定位，而 canvas 是 `position: absolute` 又有背景。canvas 或它的外层有小于 1 的 `opacity`、有 `transform` 或带着动画时也一样，浏览器把这些画在没有定位的文字上面。把背景写到 `body` 上，或者给标题写 `position: relative` 和 `z-index: 1`，就都看得见；canvas 自己写了 `z-index` 时，标题的要比它大。只看背景会不会盖住，光是边框、阴影或轮廓压着文字时照样画。
- 标题淡入淡出时，canvas 的背景不跟着忽有忽无：还没出现的和已经淡出的标题也算。入场时只是从文字上路过，也不会：动画或过渡在 1 秒以内、只放一次、停在页面给它的位置上时，按停下来的位置判断，路过的那一会儿背景会压住文字，和浏览器里一样。会跳一下的是这几种：标题移进、移出 canvas 的范围，用的是更慢的、来回的动画，或者代码一帧一帧地移；标题里的文字时有时无，比如逐句的字幕；用 `visibility` 或 `display` 藏起来的标题出现；带 `transform`、`filter` 这类样式的标题去掉了这个样式。
- SVG 的 `foreignObject` 里的 canvas 也照这些规则分前后：SVG 里写在它前面的图形在它下面，写在后面的在它上面。
- 看的是页面的结构，不看这一帧显示了什么，所以元素淡入淡出时 canvas 的前后不会变。页面超过 2000 个元素时不再判断，没有写 `data-aq-layer` 的都放在前面，只画像素，没有背景和边框这些。
- 位置、大小、平移、缩放和不透明度（包括外层元素的）照样生效。canvas 自己的边框、内边距、背景、圆角、阴影、轮廓、`object-fit` 和 `object-position`，外层元素的 `overflow` 和圆角，也都和浏览器里一样。`visibility`（写在它自己或外层元素上）和 `image-rendering` 的 `pixelated`、`crisp-edges` 也是。
- 滤镜、混合模式、`clip-path`、遮罩、旋转、翻转和 3D 变换对它不起作用，圆角以外的 `corner-shape`、`overflow-clip-margin`，以及 `border-radius` 和 `object-position` 里 `calc()`、`min()`、`max()`、`clamp()` 以外的函数也是。用了时有提示 `canvas-style`，在 canvas 里面画出来就可以。前四种对它的背景和边框起作用；它垫在别的内容下面时，除了模糊，这些背景和边框不画。旋转、翻转或者有 3D 变换时，上一条里它自己的样式和外层的裁剪一样都不画。文字用 `mix-blend-mode` 的 `difference` 或 `exclusion` 取反色时，取不到放在后面的 canvas，所以那个 canvas 的背景也不画，提示一样。
- 还有几处没有提示：别的混合模式和 `backdrop-filter` 也取不到放在后面的 canvas；外层元素淡化时，里面叠着的几个 canvas 各淡各的，不是一起淡；半透明的 canvas 上面有 HTML 时，它的背景会从像素下面透出来，像素铺满的地方整块颜色都会变；几个 canvas 叠着、上面又有 HTML 时，下面那个的像素会盖住上面那个的背景；背景只有一种颜色、别的样式都没写的 canvas，被后面带背景的块用负外边距叠上来时，那块的背景在 canvas 的颜色上面，浏览器里在下面；`object-view-box` 不起作用；外层同时有圆角和看得见的滚动条时，靠滚动条的角对不准。
- 带背景的外层元素和里面的 canvas 一起淡时，淡到一半，像素后面的背景会从像素里透出来：canvas 自己有背景时透的是它的，没有时透的是外层的。canvas 的背景、边框和阴影跟着外层一起淡，和浏览器里一样。外层没有背景、只有 canvas 有时，像素也不会透。

## 可以打关键帧的对象

场景里能动的东西有三种来源，都进编辑器的属性树，用同一套关键帧。关键帧存在片段上，不写进代码，所以改关键帧不用改场景代码，同一个场景放两次，两个片段有各自的关键帧。

| 来源 | 属性路径 | 怎么进属性树 |
| --- | --- | --- |
| 参数 | `param.<id>` | `scene.json` 里声明 |
| 页面元素 | `element.<id>.<属性>` | 有 `id` 的元素自动列出 |
| 代码对象 | `object.<对象>.<属性>` | 代码用 `aq.object` 登记 |

值都是这一帧的：编辑器把曲线一次交给场景，场景自己在每一帧求值，不用每帧传值。拖动和试改的值也会到场景里。场景停着的时候值变了，运行时会重新走到这一帧，`aq.frame` 的回调再跑一次，然后重新画。用 `requestAnimationFrame` 画的内容要等播放头动了才更新。

### 代码对象

```js
const arm = aq.object("arm", {
  name: "手臂",
  properties: {
    x: { type: "number", unit: "world", default: 0, group: "position" },
    y: { type: "number", unit: "world", default: 0, group: "position" },
    rotation: { type: "angle", default: 0, min: -180, max: 180 },
    tint: { type: "color", default: "#ffffff" },
    visible: true,
  },
});

aq.frame((seconds) => {
  const { x, y, rotation, tint } = arm.at(seconds);
  draw(x, y, rotation, tint);
});
```

- 第一个参数是稳定 ID，只能用英文字母、数字、下划线和连字符，可以用点分出层级，比如 `rig.arm_l`。中文名字写在 `name` 里。属性路径是 `object.<ID>.<属性>`，所以改了 ID，旧的关键帧就没有对象认领了，见下面[改名](#改名)。
- 属性的名字只能是一段 ID，不能有点。
- `type` 是 `number`、`angle`、`boolean`、`choice`、`text`、`asset`、`color`、`vec2`、`vec3`、`vec4` 或 `numbers`。`choice` 要写 `options`。只写一个值是简写：`visible: true` 等于 `{ type: "boolean", default: true }`，类型按值推断，`"#ff0000"` 这样的字符串是颜色，两到四个数字的数组是向量。
- 其他字段：`default`、`min`、`max`、`softMin`、`softMax`（拖动时的建议范围）、`unit`（`world`、`deg`、`ratio` 这类）、`name`、`group`（一层分组）、`components`（向量每个分量的名字，默认 `x`、`y`、`z`、`w`）、`animatable: false`（不能打关键帧）、`aliases`（改名前的名字）。
- 对象的字段：`name`、`parent`（属性树里的父对象，只决定显示位置，换父级不改路径）、`spans`（在片段时钟上存在的时间段，比如 `[[0, 2], [5, 8]]`，单位秒）、`presence`（对象自己的一个开关或数字属性，为真或大于 0 时才算存在）、`aliases`（改名前的 ID）。`spans` 和 `presence` 只影响属性树默认列出什么。
- `arm.at(seconds)` 返回这一刻全部属性的值，关键帧已经算进去。不写 `seconds` 是现在。每次返回同一个对象，下次调用会改它的值。
- 同一个 ID 再登记一次，描述一样时什么都不变，可以在 `aq.frame` 里调用；描述不一样时换成新的。描述一直在变的对象，变过几次以后不再告诉编辑器，问题选项卡里有提示：会变的值写成关键帧或参数。
- 在加载时或第一帧里登记全部对象。第一帧之后才登记的对象照样能用，但编辑器从此不知道还会不会有别的，问题选项卡里有提示。
- 坐标用场景坐标：原点在片段框中心，y 向下，单位是世界单位，所以横屏竖屏用同一份关键帧。
- 登记的内容是普通数据，编辑器会检查：ID 和属性名不合规、类型写错、默认值和类型对不上的，那一项不生效，并列进问题选项卡，能定位到调用 `aq.object` 的那一行。值的类型和登记的不一样时用默认值，也列进问题选项卡。`aliases` 不能是自己别的属性或别的对象已经用了的 ID，这样的不生效。最多 2000 个对象、一共 10000 个属性、每个对象 256 个属性，写成 JSON 一共最多 150 万个字符。超出的部分不生效，问题选项卡里有提示。
- 登记的内容按场景的状态和代码读到的参数值记下：同一个场景，参数不同的片段各有各的登记，比如按参数 `count` 生成几个对象。
- 还可以写 `bounds`、`handles` 和 `zIndex`，让对象能在预览画面上拖动，见下面[画面上的手柄](#画面上的手柄)。

### 画面上的手柄

```js
const arm = aq.object("arm", {
  name: "手臂",
  properties: {
    x: { type: "number", unit: "world", default: 0 },
    y: { type: "number", unit: "world", default: 0 },
    rotation: { type: "angle", default: 0 },
    length: { type: "number", unit: "world", default: 200, min: 0 },
  },
  bounds: (v) => [v.x - 60, v.y - 60, 120, 120],
  handles: (v) => [
    { kind: "move", id: "base", at: [v.x, v.y], bind: { x: "x", y: "y" } },
    { kind: "rotate", id: "turn", at: [v.x, v.y], radius: 80, bind: "rotation" },
    { kind: "scale", id: "tip", at: [v.x + v.length, v.y], center: [v.x, v.y], bind: "length" },
  ],
});
```

`bounds` 和 `handles` 是函数，拿到对象这一刻的值（和 `at()` 一样，关键帧、试改和正在拖动的值都算进去），返回普通数据。坐标都是场景坐标：原点在片段框中心，y 向下，世界单位。

片段在时间轴上选中、没在播放时，预览画面上显示它的手柄。手柄由编辑器画，鼠标点在哪个手柄上、拖动后属性变成多少也由编辑器算，场景收不到鼠标事件，场景卡住时手柄也不会跟着卡。拖动时值实时送进场景，场景改了画面后再告诉编辑器手柄的新位置。松手才写入，和属性选项卡一样：先进试改，属性有关键帧时在播放头写关键帧，一次拖动是一步撤销。

| `kind` | 字段 | 拖动的结果 |
| --- | --- | --- |
| `move` | `at`，`bind: { x?, y? }` | 指针移动了多少，就给 `x`、`y` 绑定的属性加多少。按住 Shift 只沿移动多的方向 |
| `rotate` | `at`（中心），`radius`，`bind` | 指针绕中心转了多少度，就给属性加多少度，可以转好几圈。手柄画在半径 `radius` 的圆上，方向是属性现在的角度（0 度朝右，顺时针为正）。按住 Shift 每次 15 度 |
| `scale` | `at`，`center`，`bind` | 指针沿 `center` 到 `at` 的方向离中心远了几倍，属性就乘几倍，最少缩到原来的 1%。`bind` 写成 `{ x, y }` 时两个方向各算各的，按住 Shift 一起变。手柄放在离中心“属性那么远”的地方时，拖动的就是这个长度本身 |
| `line`、`polyline` | `points` | 只显示，比如骨骼的连线 |
| `circle` | `at`，`radius` | 只显示 |

- `bind` 只能写这个对象自己的 `number` 或 `angle` 属性的名字。写别的对象、片段的变换（比如 `transform.x`）或者别的类型，这个手柄不显示，并列进问题选项卡。
- 拖动写的是这个属性自己的路径 `object.<对象>.<属性>`。关键帧还在改名前的路径上时（见[改名](#改名)）写那个旧路径，不生效的 `aliases`（见上面）不算。所以手柄改不了现在登记的别的对象，也改不了片段的变换和别的片段。
- 能拖动的手柄要有 `id`，规则和属性名一样，同一个对象里不能重复。
- `bounds` 是 `[x, y, 宽, 高]`，或者 `[x, y, 宽, 高, 圆角半径]`，在画面上画成对象的虚线框，人在框里就能抓住它。圆角半径和画布的 `roundRect` 一个意思：不写是 0，整个框都算它；比短边的一半还大时按一半算。它只管抓到谁，虚线框总是方的。对象只有一个 `move` 手柄、位置又在框里时，在框里按住一拖就是拖这个手柄，不用先找到它；点一下，属性选项卡翻到这个对象的那一组。框住整个片段的对象（比如背景）不这样，在它上面拖的还是片段，它自己用手柄拖。
- 几个框叠着时，抓到的是前面的那个，圆角切掉的四个角让给后面的。手机、卡片这样方的不写圆角，人、气球、灯泡这样圆的写短边的一半：`[x, y, w, h, Math.min(w, h) / 2]`。
- `zIndex` 说谁在前面，和 CSS 的一个意思：大的在前，不写是 0，一样大时后登记的在前。写一个数，或者和 `bounds` 一样的函数，比如 `zIndex: (v) => v.y`。它只管抓到谁，画的先后还是代码自己定，两者要一致。
- 整个在前面那个的框里的小东西（手里的杯子、脸上的口罩），`zIndex` 和它一样大时（比如都没写）小的先，指着就能抓到。`zIndex` 比它小，就是被它挡住了，抓到的是前面那个。
- 场景透明的地方点得穿，点到的是它后面的东西，什么都不用登记。对象的 `bounds` 里算有东西，哪怕那一点是透明的；框住整个片段的对象除外。
- 位置和大小都要是有限的数字，离场景中心不超过场景画面长边的 10 倍，圆的半径也一样。画面外的部分不画。
- 一次最多 64 个对象、一共 64 个手柄、所有线一共 256 个点，多出来的不显示，并列进问题选项卡。
- 函数出错时，这一次没有它算的那部分，错误列进问题选项卡。
- 片段自己的框、缩放和旋转手柄也在画面上，代码对象的手柄在它们上面，两个重叠时拖的是代码对象的。
- 只有选中的片段和鼠标指着的片段会算手柄，算的次数跟着值和播放头的变化，最多每 40 毫秒一次。代码自己给编辑器发这类消息、每秒超过 40 条时，多出来的不用，并列进问题选项卡。
- 设计里的 `custom` 手柄（由对象自己算拖动的结果，比如 IK）和 3D 手柄还没有做，写了会列进问题选项卡，以后做的时候不改上面这些写法。

### 参数

```js
aq.frame((seconds) => {
  title.textContent = aq.param("title", seconds);
  title.style.fontSize = `${aq.param("size", seconds)}px`;
});
```

参数在 `scene.json` 里声明，片段用 `param.<id>` 赋值或打关键帧。ID 只能用英文字母、数字、下划线和连字符，否则片段不能给它赋值，问题选项卡里有提示。场景打开时就能读到片段的值。只在打开时读一次的参数，之后的修改和关键帧不会显示，问题选项卡里会提示，要在 `aq.frame` 里读。`asset` 参数的值是 `{ "asset": "<id>" }`，原样返回。

### 页面元素

有 `id` 的元素自动进属性树，`id` 要是一段 ID：英文字母、数字、下划线和连字符，不能有点。

| 属性 | HTML 元素 | SVG 元素 | 写到哪里 |
| --- | --- | --- | --- |
| `x`、`y` | 有 | 有 | CSS `translate`，相对元素原来的位置，世界单位 |
| `scale` | 有 | 有 | CSS `scale` |
| `rotation` | 有 | 有 | CSS `rotate`，度 |
| `opacity` | 有 | 有 | CSS `opacity` |
| `blur` | 有 | 没有 | CSS `filter: blur()`，世界单位 |
| `color`、`background` | 有 | 没有 | CSS `color`、`background-color` |
| `fill`、`stroke` | 没有 | 有 | CSS `fill`、`stroke` |

- 没有值时元素保持页面里的样子。有值时写成元素自己的样式，带 `!important`，所以压过样式表、CSS 动画和代码里不带 `!important` 的写法。值都在 `aq.frame` 的回调和动画之后写上去。值拿掉以后，元素自己原来写在 `style` 里的样式原样回来。
- 页面给这些 CSS 属性写的过渡不起作用：每一帧都是这一帧的值，不是过渡到一半的值。别的属性的过渡照常。
- `translate`、`rotate`、`scale` 是单独的 CSS 属性，和元素自己的 `transform` 叠加，不会替换它。有值的那个会替换元素自己的同名属性：`x`、`y` 替换 `translate`，`rotation` 替换 `rotate`，`scale` 替换 `scale`，`blur` 替换 `filter`。
- 旋转和缩放绕元素看上去的中心，元素自己的 `transform`、`transform-origin`、`transform-box` 都不变：运行时算出中心在哪里，用 `translate` 补上，所以这时 `translate` 也由运行时写。只有旋转或缩放有值时，元素自己的 `translate` 照样算进去。SVG 元素也一样，它的 `transform` 属性照样生效。
- 行内元素（比如 `<span>`）不能移动、旋转和缩放，问题选项卡里有提示，给它加上 `display: inline-block`。
- 编辑器列出场景打开时页面上的元素，最多 1000 个。代码后来加的元素，片段给它设了值以后也会列出。

### 改名

改了对象或属性的 ID，旧的关键帧还在片段上，但没有对象认领，不起作用。它们放在关键帧编辑器的“未连接”组里，也列进问题选项卡，可以连接到别的属性，也可以删除。任何时候编辑器都不会自己删除或改写它们。

在代码里写 `aliases`，旧的关键帧就照样生效：

```js
aq.object("arm_l", {
  aliases: ["arm"],
  properties: { angle: { type: "angle", aliases: ["rotation"] } },
});
```

`object.arm.rotation` 上的关键帧会给 `arm_l` 的 `angle` 用。这时问题选项卡里有“迁移”，点了把关键帧移到新路径上，是一步，可以撤销。AI 用 `property.rename` 命令做同样的事，可以一次改整个对象，比如 `object.arm.*` 换成 `object.arm_l.*`，还可以带单位换算。

编辑器只在知道场景登记了全部内容时，才说哪些关键帧没有对象认领。这些情况下它不知道，代码对象和元素上没人认领的关键帧放在“未运行”组里，场景跑过的话叫“未确定”，都不算没有对象认领：

- 场景还没跑完第一帧，或者代码抛过错，不管是加载时还是在 `aq.frame` 里。
- 登记超出上面的上限，或者有对象一直在变、在第一帧之后才登记。
- 登记变得太频繁，还没全部告诉编辑器。
- 这个片段的参数值，场景还没有用它跑过。

元素可以由代码在任何时候加上，所以页面上找不到元素的关键帧，问题选项卡里只说暂时不起作用、元素出现后会连上，不建议删除。

## 时间

场景里的时间由时间轴决定，按帧走，不走真实时钟。场景打开时停在 0 时刻。同一个项目、同一帧，结果总是相同。

这些都跟着时间轴：

- CSS 动画、CSS 过渡、Web Animations，包括 `finished`、`finish` 事件和 `play`、`pause` 这些操作。shadow DOM 里的一样，不管是代码建的还是页面里写的，`adoptedStyleSheets` 里的也一样
- SMIL
- `requestAnimationFrame`、`setTimeout`、`setInterval`、`requestIdleCallback`、`AbortSignal.timeout`、`scheduler.postTask`
- `Date`、`performance.now`、`performance.timeOrigin`、`performance.mark`、`performance.measure`、`performance.timing`、`document.lastModified`、`document.timeline`、`Event.timeStamp`、`Temporal.Now`、`Intl.DateTimeFormat` 的默认时刻
- `Math.random`、`crypto.getRandomValues`、`crypto.randomUUID`，种子固定

### 片段变速时

片段可以按别的速度放。场景里的时间就按那个速度走，代码不用管：

- CSS 动画、Web Animations、SMIL 和 `aq.frame` 停在那一刻，可以在两帧之间，所以慢放是平滑的。
- 定时器和 `requestAnimationFrame` 的代码只在场景自己的整帧上执行，和原速时一帧不差，所以慢到 0.5 倍时每帧停两次，不会更平滑。快放时每一帧照样都执行，只是不都显示。
- 快到、慢到多少，同一个场景时刻的样子都相同。
- 倒放时按帧往回走。只有定时器和 `requestAnimationFrame` 的代码不能往回：场景从头跑到要的那一段，留下这一段每一帧的画面倒着用，所以预览里要等一下才接上。能用 `aq.frame` 或 CSS 动画写的就用它们写。
- 参数、对象和元素的关键帧在片段时钟上，`aq.param(id, seconds)` 的 `seconds` 仍然是场景的时间，运行时自己换算。
- 片段循环（`loop`）时，场景放满参数 `duration` 那么多秒就回到第 0 帧，代码也从头执行，不用自己取余。结尾和开头画得一样，就看不出接缝。

### 定位快不快

往后走时，用到定时器和 `requestAnimationFrame` 的代码逐帧执行，所以结果和实际播放时一样。

往前走时分两种：

| 代码 | 往前走 |
| --- | --- |
| 只有 CSS、Web Animations、SMIL、`aq.frame` | 直接到位，任意顺序 |
| 目标帧之后跑过定时器或 `requestAnimationFrame` | 重开场景，从头走到目标帧，这段时间先留着旧画面 |

运行时看不出 `requestAnimationFrame` 里的代码是不是只看时刻，所以都按第二种处理。结果是对的，只是往回拖时慢一些。只依赖时刻的绘制写进 `aq.frame`，就能任意定位：

```js
aq.frame((seconds) => {
  draw(seconds);
});
```

回调必须是同步的，只能依赖传进来的时刻。它可能跳着执行、重复执行。里面的 `Math.random()` 每帧结果固定，同一帧重复执行时得到同样的数字。

### 图片和字体

字体在 CSS 里直接写名字，比如 `font-family: "得意黑"`，不用写 `@font-face`：项目里的字体和编辑器自带的字体（名单见[项目格式](project-format.md#字体)）都这样用。名字要整个写在代码、样式或者参数的值里（默认值，或者片段给的值），编辑器才找得到，拼出来的名字找不到。字体里没有的字用思源黑体画。没有写字体名的文字用电脑上的默认字体，每台电脑可能不一样，所以最好都写上。

到达一帧之前，运行时等这一帧的图片和字体就绪，图片还要解码完。最多等三秒，超时后继续，并提示 `content-timeout`。

`loading="lazy"` 不起作用，所有图片都立即加载：场景里没有人滚动，懒加载的图片可能永远不会出现。

## 做不到确定的事

下面这些运行时管不到。用了它们的场景，结果可能因机器或每次运行而不同。

| 内容 | 情况 |
| --- | --- |
| 本地时间和语言 | 场景的“现在”是固定的时刻，但 `getHours()`、`toLocaleString()`、`navigator.language`、`Intl` 的默认语言跟着这台机器走。要固定就写明时区和语言，比如 `{ timeZone: "UTC" }` |
| `<video>`、`<audio>`、Web Audio | 按真实时间走，不跟时间轴 |
| GIF、APNG、作为图片引入的动画 SVG | 按真实时间走 |
| 运行中改 `animation-play-state` | 不起作用。一开始就是 `paused` 的动画保持不动 |
| `PerformanceObserver` | 给的是真实时间 |
| `crypto.subtle` 生成的密钥 | 每次不同 |
| 项目自己开的 `<iframe>` | 里面有自己真实的时钟。内容只能写在 `srcdoc` 里，里面的脚本不运行，用了时问题选项卡里有提示 `frame-scripts`。要运行的代码写在场景自己的页面里 |
| Paint Worklet、Audio Worklet | 运行时进不去，里面的 `Date`、`Math.random` 都是真实的。用了时问题选项卡里有提示 `worklet` |
| 主线程上等时间的循环 | 比如 `while (Date.now() < end)`：时钟不走，循环不结束，场景会被当成卡死 |

**Worker 只有一部分确定。** Worker 里的 `Date`、`performance`、`Event.timeStamp`、`Math.random`、`crypto`、定时器和 `requestAnimationFrame` 有自己的一套时钟，所以 Worker 内部每次做的事相同，不管是文件 Worker、代码生成的 Blob Worker，还是 Worker 里再开的 Worker。但它的消息什么时候到达场景，是真实时间，运行时控制不了，这个时钟也和时间轴无关。靠 Worker 的结果决定画面的场景，每次运行可能不同。用了 Worker 时问题选项卡里有提示 `worker-timing`。`SharedWorker` 不能用，沙箱里的页面没有来源。

同样，时间往前走时，运行时等读文件、动态导入这类事最多等一秒，超时后不再等，同时提示 `slow-work`。

## 改了代码之后

保存后场景换新：新场景在旁边打开，走到当前时刻，有画面后才接管，播放头不动，这段时间旧画面一直在。

新代码解析不了（`SyntaxError`）时不接管：画面停在上一个能用的版本，错误列进问题选项卡，能跳到那一行。代码跑起来才报错的场景照常接管，因为它可能只坏了一小部分。第一次打开就解析不了的场景没有上一版可用，能跑多少跑多少。

## 限制

- 场景不能给外面的页面写消息。写得太多、单条太大时，场景会被移除，不会重试。
- 场景收不到键盘和鼠标，编辑器的键盘也不能拿走。`focus()` 不起作用，并列进问题选项卡。其他方式抢走焦点时，编辑器会拿回来，反复抢的场景会被移除，不会重试。
- 场景的代码卡死一次就不再自动重开，等用户手动重试或者代码改了。可能是被同一个站点上别的场景带着卡住的，或者代码还没开始运行的，会重开；导出时卡死的也会重开。最多三次。
- 卡死的进程可能在框架移除后还留很久，所以卡死过、被移除过的站点这次打开不再使用。全部用完后场景不再运行，要刷新页面。
- 定位时一直没有进展的场景按卡死处理。一直在走、只是走得慢的场景不算。
- 没有闭合的 `<script>` 不运行，并列进问题选项卡。
- `showModal`、popover 和全屏捕获不到，会列进问题选项卡。
- 页面里的 `<canvas>`，包括 WebGL，单独合成，见上面 [canvas](#canvas)。WebGL 的 `preserveDrawingBuffer` 总是打开。
- 发给合成器的画面大小不对，或者多到屏幕来不及显示，场景会被移除，不会重试。
- 场景的文件夹只放文本，图片这些放进素材，用 `aq.asset(id)`；字体直接写名字。
- 场景拿到的是它自己的文件夹、`code/` 和它用到的素材。别的场景的文件它拿不到。
- 写给比这个编辑器更新的运行时版本的场景不运行，预览里显示占位。
- 地址要在页面、样式表和脚本里写成项目里的路径。代码拼出来的 CSS `url()`、`innerHTML` 里的相对路径改写不到，会被挡，并列进问题选项卡。素材用 `aq.asset(id)`。
- `history.pushState` 不生效，`history.back` 这类操作也不做事。`location.hash` 改了会进标签页的历史记录，不要用。

## 声音

声音的代码和场景用同一个运行时版本（`sound.json` 里的 `runtime`），也在沙箱里，但没有页面：入口是一个 ES 模块，跑在 Worker 里，没有 `document`，也不会给时间轴的每一帧运行。它只运行一次，算出整段声音。

```js
aq.sound(({ duration, frames, sampleRate, seed, params, output }) => {
  const samples = new Float32Array(frames);
  for (let at = 0; at < frames; at += 1) {
    samples[at] = 0.5 * Math.sin((2 * Math.PI * 440 * at) / sampleRate);
  }
  return samples;
});
```

| 接口 | 含义 |
| --- | --- |
| `aq.runtime` | 运行时接口版本 |
| `aq.sound(callback)` | 登记生成声音的函数，模块运行完后调用一次。多次调用时用最后一个。回调可以是 `async` |

回调拿到的内容：

| 字段 | 含义 |
| --- | --- |
| `duration` | 要多长，秒 |
| `frames` | 每个声道多少个样本，就是 `duration × sampleRate` 取整 |
| `sampleRate` | 每秒多少个样本。现在总是 48000，代码不要写死 |
| `seed` | `param.seed`，整数 |
| `params` | 全部 `param.<id>` 的值，`duration` 和 `seed` 也在里面 |
| `output` | 片段选的输出，没有时是 `undefined` |

返回一个 `Float32Array` 是单声道，返回两个一样长的 `Float32Array` 组成的数组是立体声，第一个是左声道。比 `frames` 短没关系，后面是静音。比 `frames` 长、声道多于两个、数组类型不对都算失败。样本在 -1 到 1 之间，超出的部分被削掉，不是数字的样本算 0。

### 确定性

同样的代码、参数、种子、采样率和时长，算出来的样本相同。`Math.random`、`crypto.getRandomValues`、`crypto.randomUUID` 来自种子，`Date`、`performance.now` 这些是固定的时钟，定时器按这个时钟走。

结果按这些内容存起来，刷新后不重算。项目里不再用到的结果，超过 7 天没用过，或者全部结果超过 500 MB 时，在打开项目时清掉，最久没用的先清。导入的素材不会被清。`sounds/<id>/` 或 `code/` 里任何文件变了都算新的声音。跨浏览器时 `Math.sin` 这类函数的最后几位可能不同，运行时管不到。

### 限制

- 编辑器自带配乐和音效（素材面板“内置 › 声音”），用的时候是抄一份进项目；AI 用 `sound.add` 的 `template`。
- 能读到的文件是自己的文件夹和 `code/`。不能用素材，`aq.asset` 不存在。
- 代码最多运行 60 秒，超时被停止。死循环只占一个 CPU 核，影响不到编辑器和播放。
- 声音最长 300 秒。
- 向外发太多消息的代码会被停止。
- 没算好的声音不挡播放：片段上显示状态，时间照常走，算好后从当时的位置响起来。
- 失败的声音不自动重试。属性选项卡和片段的右键菜单里有“重试”，改代码或者刷新页面也会再算一次。
