# 组装成网页应用（web）

页面、`startEditor`、站点（`Sites`）和各站点的响应头（`siteHeaders`）。静态网页版和 `npx animaquill` 都从这里来。

- **编辑器、合成器和每个场景必须是不同的来源**：场景和合成器跑项目里的代码，不能碰到编辑器存的项目和 key。
- 响应头只在 `src/sites.ts` 里写。静态站点的 `Caddyfile`（`src/caddyfile.ts`，随 `pnpm --filter @animaquill/web build` 生成，镜像是 `Dockerfile`）和本机服务器（`src/serve.ts`）都从它来，不要在别处另写一份。
- 编辑器只有一个页面，地址是 `/` 和 `/p/<id>`。`/offline` 下的是旧地址，照样能打开。
- 每个构建都带 `THIRD_PARTY_LICENSES.txt`（`src/licenses.ts`）：主包、所有 worker 和场景运行时里别人的代码都列上。许可证不在 `ALLOWED` 里就构建失败。包里抄进来的别人的代码，声明从包的 `LICENSES/`、代码所在的目录和 `src/` 下对应的目录里自动收；包自己没带、漏了抄来的那份、或者我们改编了别人的代码时，把全文放进根目录的 `LICENSES/`（给包补的文件叫 `<包名>.txt`，`/` 写成 `__`）。
- 正在运行的这一版的源码地址由 `AQ_SOURCE_URL` 和版本号算出（`src/source.ts`），`startEditor` 传给界面：AGPL 要求改过的网站给用它的人提供自己的源码。
- 编辑器的 CSP `img-src` 放行 `raw.githubusercontent.com`，是为了显示适配包 README 里的图片。
- 源码映射放在 `dist/maps`，不进站点，代码里也不提它们；构建会核对。
- 示例和模板是 `examples/` 里的项目文件夹，格式见那里的 README；`src/examples.ts` 在构建时核对它们，出 `/examples/index.json`。
