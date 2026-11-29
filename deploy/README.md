# 给团队部署 AnimaQuill（Docker）

这里是一个团队用的 AnimaQuill 服务器：大家在浏览器里打开同一个网址，用 GitHub 登录，名单里的人能看能改所有项目，项目存到 GitHub。一个人在自己电脑上用不需要这些，直接 `npx animaquill`。

`compose.yaml` 起这几个容器：

- `postgres`：数据库（PostgreSQL 18）。
- `api`：编辑器的网页和 API，都在容器的 7651 端口上，按访问的域名区分是哪个站点。
- `worker`：后台任务（存档到 GitHub、大文件），和 `api` 是同一个镜像、同一份设置。
- `caddy`（默认开着，`.env` 里的 `COMPOSE_PROFILES=caddy`）：申请 HTTPS 证书，把请求原样转给 `api`。已经有自己的反向代理就把这一项清空。

镜像由这个仓库的 `deploy/Dockerfile` 构建，进程用普通用户（uid 1000）运行。

## 要准备什么

1. 一台 Linux 服务器，装好 Docker 和 Docker Compose（`docker compose version` 能运行）。用 Caddy 时 80 和 443 端口要能从外网访问。
2. 两个域名（可注册的域名，比如 `example.com` 和 `example-scenes.net`），DNS 都指到这台服务器：
   - 编辑器一个名字，比如 `animaquill.example.com`，这是大家打开的网址。
   - 合成器一个名字，比如 `sandbox.example-scenes.net`。
   - 场景 8 个名字，比如 `scene-0.example-scenes.net` 到 `scene-7.example-scenes.net`（也可以给 `*.example-scenes.net` 一条通配的记录）。

   合成器和场景运行项目里的代码，所以每个都要单独的网址。**最好放在和编辑器不同的域名下**：在同一个域名下（比如都在 `example.com` 下），场景里的代码能给编辑器的网址写 cookie，浏览器也会把它发往编辑器的请求当成同一个站点的。这样也能启动，但启动日志和“设置 › 服务器”会一直提醒。
3. 一个 GitHub App（下一节）。
4. 名单：能登录的人的 GitHub 用户名。第一个是部署的人，只有他能在“设置 › 服务器”里加人、删人。

## 建 GitHub App

在 GitHub 上打开 Settings › Developer settings › GitHub Apps › New GitHub App（要建在组织下，就在组织的 Settings 里建）。下面的 `https://animaquill.example.com` 换成你的编辑器网址。

- GitHub App name：随便起，比如 `AnimaQuill of our team`。
- Homepage URL：`https://animaquill.example.com`
- Callback URL：`https://animaquill.example.com/api/auth/github/callback`（服务器启动时也会把这个地址打印出来，“设置 › 服务器”里也能复制）。
- 不要勾 “Request user authorization (OAuth) during installation”。
- Setup URL：同 Callback URL，勾上 “Redirect on update”。
- Webhook：取消 “Active”。服务器会定时去 GitHub 查分支，不需要 GitHub 能访问它。
- Repository permissions：Administration 选 Read and write，Contents 选 Read and write，Metadata 是 Read-only。其他都不要。
- Where can this GitHub App be installed：大家要把项目存到各自的账号下，选 “Any account”；只存到建 App 的账号（或组织）下，选 “Only on this account”。

建好以后在 App 的页面上：

- 记下 App ID 和 Client ID；App 的网址 `https://github.com/apps/<slug>` 里的 `<slug>` 也要用。
- Generate a new client secret，记下来。
- Generate a private key，下载的 `.pem` 文件放到 `deploy/` 下，改名为 `github-app.pem`，只给容器里的用户读：

  ```bash
  sudo chown 1000:1000 github-app.pem
  chmod 600 github-app.pem
  ```

名单里的人第一次存项目前，要把 App 装到自己要存项目的账号（或组织）上：App 页面上的 Install App。

## 填 `.env`

```bash
cd deploy
cp .env.example .env
```

每一项的说明都在 `.env.example` 里，要填的有：

| 设置 | 填什么 |
| --- | --- |
| `POSTGRES_PASSWORD` | 数据库密码，只有容器之间用。只用字母和数字，比如 `openssl rand -hex 24` 的结果 |
| `AQ_SITE_EDITOR` | 编辑器的网址，比如 `https://animaquill.example.com` |
| `AQ_SITE_COMPOSITOR` | 合成器的网址，比如 `https://sandbox.example-scenes.net` |
| `AQ_SITE_SCENE` | 场景的网址，名字里带 `{n}`（0 到 7），比如 `https://scene-{n}.example-scenes.net` |
| `AQ_ALLOW` | 名单，GitHub 用户名用逗号隔开，第一个是部署的人 |
| `GITHUB_APP_ID`、`GITHUB_APP_SLUG`、`GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET` | 上一节记下的 |
| `GITHUB_APP_KEY_FILE` | 私钥文件，默认 `./github-app.pem` |
| `COMPOSE_PROFILES` | 默认 `caddy`（用 Caddy）；用自己的反向代理就清空。里面不止 `caddy` 一个 profile 时，要手动填 `TRUSTED_PROXIES=caddy` |
| `TRUSTED_PROXIES` | 用 Caddy 时空着（自动是 `caddy`）；用自己的反向代理时填 API 看到的代理地址（见下面） |
| `AQ_CADDY_EMAIL` | 用 Caddy 时可选：Let's Encrypt 发证书相关通知的邮箱 |

`.env` 里有密码和密钥，不要提交到 Git（仓库的 `.gitignore` 已经忽略它和 `*.pem`）。

## 启动

```bash
docker compose up -d --build
```

`.env` 里 `COMPOSE_PROFILES=caddy`（默认）时 Caddy 一起起来，申请证书、监听 80 和 443，API 也自动信任它转来的访问者地址。

用自己的反向代理时，把 `.env` 里的 `COMPOSE_PROFILES` 清空。这时 API 只在这台电脑的 `127.0.0.1:7651` 上（`AQ_BIND`、`AQ_PORT` 可以改）。反向代理要：

- 把编辑器、合成器和 8 个场景的名字都转到 `127.0.0.1:7651`，**保留原来的 `Host`**（API 按它区分站点，不认识的名字一律回 421）；
- 支持 WebSocket（`/api/sync` 等）；
- 不限制请求体大小（素材文件经它上传）；
- 不要自己加或改 `Content-Security-Policy` 这类响应头，API 已经按每个站点发好了；
- 在 `X-Forwarded-For` 里写上访问者的地址，并把代理连 API 时的地址填进 `TRUSTED_PROXIES`（Docker 发布的端口一般是 Docker 网桥的网关地址，可以在 `docker compose logs api` 的 `remoteAddress` 里看到），每个人的请求限额才按各自的地址算。

起来以后：

```bash
docker compose ps                # api、worker 是 healthy / running
docker compose logs -f api worker
```

API 启动时会打印 GitHub App 要填的回调地址；合成器或场景和编辑器在同一个域名下时也会提醒。然后在浏览器里打开编辑器的网址，部署的人用 GitHub 登录，在“设置 › 服务器”里可以加人、删人。不在名单里的人登录后会看到该找谁加。

## 升级

先备份（下一节），再换到新的版本重新构建：

```bash
git pull                         # 或者 git checkout 到新的发布版本
cd deploy
docker compose up -d --build
```

数据库结构在 API 启动时自动更新。更新过的数据库，旧版本打不开（API 会拒绝启动并说明），所以不能直接退回旧版本，要退回就用升级前的备份。

PostgreSQL 的大版本（18）跟着 `compose.yaml` 走，`docker compose pull` 只会拿到 18 的小版本更新。

## 备份

要备份的有两样：

1. **主密钥** `master.key`：服务器存的 AI key、GitHub 令牌是用它加密的，备份里没有它。第一次启动后就另存一份，放在这台服务器以外的地方（密码管理器、离线的 U 盘）：

   ```bash
   docker compose cp api:/data/master.key ./master.key.backup
   ```

2. **数据**：账号、设置和 AI key（加密的）、对话和图片、项目清单和服务器上的仓库。服务器在运行时也可以导出（导出期间编辑器会短暂连不上，导完自动恢复）：

   ```bash
   docker compose exec api node /app/dist/cli.js server export /tmp/backup-2026-01-31
   docker compose cp api:/tmp/backup-2026-01-31 ./backup-2026-01-31
   docker compose exec api rm -r /tmp/backup-2026-01-31
   ```

   导出先写在容器里（不能写进数据目录 `/data`），再拷出来；容器所在的磁盘要放得下一份。

存到 GitHub 的项目，GitHub 上也有一份。

### 从备份恢复

只能恢复到一个全新的部署（空的数据库和数据卷）。在新的服务器上照上面准备好 `.env` 和 `github-app.pem`，把备份的文件夹和主密钥放到 `deploy/` 下，给容器里的用户读：

```bash
sudo chown -R 1000:1000 backup-2026-01-31 master.key.backup
docker compose up -d --wait postgres
docker compose run --rm --no-deps \
  --volume "$PWD/backup-2026-01-31:/backup:ro" --volume "$PWD/master.key.backup:/master.key:ro" \
  api server import /backup --master-key /master.key
docker compose up -d --build
```

导入完会逐表核对，并说有多少加密的 key 用这个主密钥能打开。

不要在 api 还在运行时对同一个数据卷 `docker compose run` 另一个 api 容器（它会另起一个后端）：对正在运行的服务执行命令要用 `docker compose exec`。数据目录被另一个容器占着时，新起的会拒绝启动并说明。数据目录的锁按容器的主机名区分是谁拿着：不要给这些容器设同一个 `hostname:`，也不要用 `--uts=host`。拿着锁的 api 被暂停或机器休眠超过 1 分钟、锁被别的容器接走时，它醒来会马上停下（不再写数据，日志里说明），然后退出。

## 常见问题

- **启动时说 secret 文件不存在**：`GITHUB_APP_KEY_FILE`（默认 `deploy/github-app.pem`）这个文件还没放好。
- **打开网址是 421**：访问的名字不是 `AQ_SITE_*` 里的，或者反向代理没有保留 `Host`。
- **用 GitHub 登录后回不来**：GitHub App 的 Callback URL 里没有 `<编辑器网址>/api/auth/github/callback`。
- **api 一直不 healthy**：`docker compose logs api` 看原因。少了设置时它会一次说全缺什么后退出。
- **存档失败**：名单里的人要把 App 装到存项目的账号上；`docker compose logs worker` 里有详细原因。
