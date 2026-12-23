# 示例和模板

开始页上的“从示例开始”和“模板”。每个文件夹是一个，构建站点和开发时由 [`src/examples.ts`](../src/examples.ts) 收进 `/examples/`，连同一份目录 `/examples/index.json`。开始页只读目录和封面，用户点开才取项目的文件，点开得到的是自己的一份。文件夹删光了，开始页上就没有这两块。

```
examples/<id>/example.json    这一项的名字、封面和时长
examples/<id>/cover.webp      封面，从项目里真实渲染的一帧
examples/<id>/preview.webm    可选：指着封面时播放的短片，没有声音，也可以是 .webp 动图
examples/<id>/project/        项目文件夹，和从编辑器导出的一样
```

| `example.json` 的字段 | 含义 |
| --- | --- |
| `kind` | `example` 是给人看能做成什么样的，`template` 是换上自己的内容就能用的 |
| `name` | 封面下面的名字，也是打开以后的项目名 |
| `order` | 排第几，小的在前 |
| `seconds` | 片子多长，单位秒 |
| `width`、`height` | 画幅，封面按这个比例显示 |
| `cover`、`preview` | 封面和短片的文件名 |

加一个的时候：

- 项目里的素材要能随 AGPL-3.0 的程序一起分发，在项目的 `credits` 里写明来源。
- 封面长边 640 像素左右，50 KB 以内；短片 3 到 5 秒，300 KB 以内。所有示例加起来不超过 3 MB，都会进 `npx animaquill` 的包。
- `packages/ui/src/start/examples.test.ts` 会把这里的每个项目读一遍，不能有错误。
