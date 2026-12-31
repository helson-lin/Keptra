<!-- markdownlint-disable MD041 -->
<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/banners/keptra-readme-banner-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/banners/keptra-readme-banner-light.png">
  <img
    src="docs/banners/keptra-readme-banner-light.png"
    alt="Keptra — 自托管的 X / Threads / 小红书帖子归档工具"
    width="100%"
  >
</picture>

# Keptra

> 自托管的 X（Twitter）、Threads 与小红书（RedNote）帖子归档工具：把正文、图片和视频保存到自己的服务器，
> 随时浏览与下载。

<p align="center">
  <a href="README.md">English</a> ·
  <a href="README.zh-CN.md"><strong>简体中文</strong></a>
</p>

<p align="center">
  <a href="https://github.com/helson-lin/Keptra">GitHub 仓库</a> ·
  <a href="https://testflight.apple.com/join/RHzSYzmf">iOS 测试版（TestFlight）</a> ·
  <a href="https://github.com/helson-lin/Keptra/releases">Android APK</a> ·
  <a href="mobile/README.md">移动端</a> ·
  <a href="extension/README.txt">浏览器插件</a> ·
  <a href="DOCKER-DEPLOY.md">Docker 部署</a>
</p>

<p align="center">
  <a href="LICENSE">
    <img
      src="https://img.shields.io/badge/license-PolyForm--Noncommercial--1.0.0-orange"
      alt="License: PolyForm Noncommercial 1.0.0"
    >
  </a>
  <a href="https://github.com/helson-lin/Keptra/releases/latest">
    <img src="https://img.shields.io/github/v/release/helson-lin/Keptra?color=brightgreen" alt="release">
  </a>
  <a href="https://github.com/helson-lin/Keptra/releases">
    <img src="https://img.shields.io/github/downloads/helson-lin/Keptra/total?color=blue" alt="downloads">
  </a>
  <a href="https://github.com/helson-lin/Keptra/stargazers">
    <img src="https://img.shields.io/github/stars/helson-lin/Keptra?color=yellow" alt="stars">
  </a>
</p>

<p align="center">
  <a href="#-截图">截图</a> •
  <a href="#-亮点">亮点</a> •
  <a href="#-快速开始">快速开始</a> •
  <a href="#-部署">部署</a> •
  <a href="#-使用">使用</a> •
  <a href="#-配置">配置</a> •
  <a href="#-开发">开发</a>
</p>

</div>

Keptra 是自托管的 **X（Twitter）、Threads 与小红书（RedNote）** 帖子归档工具。粘贴链接或点击浏览器插件里的
K 图标，就能把帖子正文、图片和视频保存到自己的服务器。仓库：[helson-lin/Keptra](https://github.com/helson-lin/Keptra)
· 容器镜像：`ghcr.io/helson-lin/keptra:latest`

## Keptra 是什么

- **支持平台：** X、Threads（含 `/t/`、`/share/` 链接）与小红书（含 `xhslink.com` 分享链接）。
- **存储方式：** 默认本地 `data/`，也可切换到 Cloudflare R2，适合多机、CDN 或公开前端分离部署。
- **使用界面：** Web 管理台与公开画廊、Chrome/Edge 浏览器插件、Android/iOS Expo 移动端。
- **内容类型：** 视频、单条最多 20 张图片、混合媒体和纯文字帖子，支持自动归类、手动标签和备注。
- **分发方式：** 预构建 Android APK、iOS TestFlight/App Store、GHCR 镜像，以及 EAS OTA 热更新。

## 📸 截图

### Android 客户端

以下截图来自 Android 模拟器，运行的是仓库中的 [Expo 客户端](mobile/README.md)，分辨率为 1080 × 2400。

| 发现 | 竖滑浏览 | 筛选与搜索 | 帖子详情 |
| --- | --- | --- | --- |
| ![双列收藏画廊](docs/images/android-discover.webp) | ![带缩略图条的多图帖子](docs/images/android-carousel.webp) | ![关键词、媒体、排序和主题筛选](docs/images/android-filters.webp) | ![帖子正文、配色、尺寸和下载选项](docs/images/android-detail.webp) |

### 网页画廊与管理台

| 深色画廊 | 纯图模式 |
| --- | --- |
| ![深色画廊和主题筛选](docs/images/public-dark.webp) | ![隐藏文字的纯图模式](docs/images/public-wall.webp) |

| 快捷搜索 | 多图预览 |
| --- | --- |
| ![按关键词、媒体类型和主题搜索](docs/images/public-search.webp) | ![带缩略图条的公开详情灯箱](docs/images/public-detail.webp) |

<details>
<summary>管理看板、帖子入库与设置</summary>

| 管理看板（浅色） | 管理看板（深色） |
| --- | --- |
| ![浅色管理看板](docs/images/board-light.webp) | ![深色管理看板](docs/images/board-dark.webp) |
| **批量添加帖子** | **帖子详情** |
| ![粘贴链接并选择是否自动归类](docs/images/add-post.webp) | ![预览媒体、编辑标签和备注](docs/images/detail.webp) |
| **标签管理** | **下载任务** |
| ![已创建的标签和规则预设](docs/images/tags.webp) | ![下载状态和归档入口](docs/images/jobs.webp) |
| **设置** | **管理员登录** |
| ![下载和自动归类设置](docs/images/settings.webp) | ![管理台登录页](docs/images/login.webp) |

</details>

<details>
<summary>手机浏览器界面</summary>

| 公开画廊 | 管理看板 |
| --- | --- |
| ![手机上的公开画廊](docs/images/public-mobile.webp) | ![手机上的管理看板](docs/images/mobile.webp) |

</details>

## ✨ 亮点

- **多平台归档**：支持 X、Threads（含 `/t/`、`/share/` 链接）和小红书（含 `xhslink.com` 分享链接），
  兼容多行粘贴与中文分享文案解析。
- **单进程后端**：FastAPI + SQLite，媒体默认保存在本地，也可存入 Cloudflare R2。
- **管理台**：登录、批量添加、下载任务、自动归类、手动标签和备注，浏览器插件与移动端可通过 API Token 入库。
- **公开画廊**：深浅色主题、纯图模式、快捷搜索、多图预览，可单独部署，也可开启访问鉴权。
- **浏览器插件与移动端**：Chrome/Edge 的 **Keptra Saver** 与 Android/iOS 的 Expo 客户端，支持双指/双击
  图片缩放，以及局域网 / Tailscale ↔ 隧道的自动故障转移。

## 🚀 快速开始

在 Linux 主机上使用 Docker Compose v2。镜像包含 Python 3.12、ffmpeg、yt-dlp、已构建的 Web 前端和 R2 支持。
容器以 UID/GID `10001` 运行，需要对 `data/` 与 `config/` 有写权限。

```bash
git clone https://github.com/helson-lin/Keptra.git
cd Keptra
cp .env.example .env
sed -i 's|^KEPTRA_IMAGE=.*|KEPTRA_IMAGE=ghcr.io/helson-lin/keptra:latest|' .env
sudo install -d -o 10001 -g 10001 -m 700 data config
docker compose pull api
docker compose up -d --no-build api
docker compose logs api
```

1. 用 `admin` 登录[管理台](http://127.0.0.1:8765/admin)。首次启动会在日志中打印生成的密码和 API Token，
   且只打印一次，请妥善保管日志。
2. 点击 **＋ 添加推文**，每行粘贴一条链接，支持 `x.com` / `twitter.com`、`threads.com` / `threads.net`
   以及 `xiaohongshu.com` / `xhslink.com`。按需打开本批自动归类后点击加入队列。
3. 在 **任务** 页查看下载进度、重试失败任务或打开已完成帖子；在 **标签** 页整理分类。点击看板卡片可编辑
   标签或添加备注。
4. 访问[公开只读画廊](http://127.0.0.1:8765/)，按 `/` 搜索，按 `W` 隐藏文字。

> [!WARNING]
> Compose 默认只监听宿主机 `127.0.0.1:8765`，任何能访问该地址的人都可以浏览和下载归档媒体。
> 如需限制访问，请在对外开放前进入 **设置 → 内网穿透与移动端配对**，开启 **公开画廊需鉴权** 并保存。

本地构建镜像时可执行 `docker compose up -d --build api` 代替拉取；若 GHCR 包为私有，请使用带
`read:packages` 权限的 Token 执行 `docker login ghcr.io`。

## 📦 部署

### Docker 镜像发布

[镜像工作流](.github/workflows/docker.yml) 会运行后端测试、对 amd64 容器做冒烟检查，并把多架构镜像发布到 GHCR：

| 触发 | 标签 |
| --- | --- |
| 推送默认分支 | `latest`、`sha-<commit>` |
| 推送其他分支 | 分支名、`sha-<commit>` |
| 推送 `v1.2.3` 形式的版本标签 | `1.2.3`、`sha-<commit>` |
| Pull Request | 只测试构建，不推送 |

### 飞牛 NAS（fnOS）安装

1. 在文件管理中新建共享文件夹 `keptra`（例如真实路径 `/vol1/1000/keptra`，以 NAS 编号为准），并在其中创建
   `data/` 与 `config/` 两个子目录。
2. 用 fnOS 终端或 SSH 授予容器用户权限：

   ```bash
   sudo chown -R 10001:10001 /vol1/1000/keptra/data /vol1/1000/keptra/config
   ```

3. 在应用中心 → Docker → **项目 → 新增** 中创建名为 `keptra` 的项目，路径选 `/vol1/1000/keptra`，粘贴并部署：

   ```yaml
   services:
     keptra:
       image: ghcr.io/helson-lin/keptra:latest
       container_name: keptra
       restart: unless-stopped
       ports:
         - "8765:8765"
       environment:
         PORT: "8765"
         KEPTRA_DATA_DIR: /var/lib/keptra
         KEPTRA_CONFIG_DIR: /etc/keptra
       volumes:
         - /vol1/1000/keptra/data:/var/lib/keptra
         - /vol1/1000/keptra/config:/etc/keptra
       stop_grace_period: 2m
   ```

4. 查看容器日志获取首次生成的密码与 API Token，打开 `http://<NAS内网IP>:8765/admin` 登录管理台，公开画廊为
   `http://<NAS内网IP>:8765/`。

以上配置将 `8765` 绑定到所有网卡；只通过反代访问时可改成 `127.0.0.1:8765:8765`。升级时拉取新镜像 tag
并以相同挂载重新部署即可。若 fnOS 拉取 GHCR 失败，可在 Docker → 仓库/注册表添加 `ghcr.io` 凭据，或先执行
`docker login` 后重试。反向代理、搬迁已有数据和公开前端分离部署见 [DOCKER-DEPLOY.md](DOCKER-DEPLOY.md)。

### 本机源码运行

依赖 Python 3.10+（推荐 3.12）、ffmpeg 与 Node.js 22.12+（CI 使用 24）。在仓库根目录执行：

```bash
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
bash build.sh
bash run.sh
```

`run.sh` 默认监听 `0.0.0.0:8765`，可用 `PORT=9000 bash run.sh` 修改端口。Windows 下确保 `ffmpeg` 在 `PATH`
中，构建前端后用以下命令启动：

```powershell
.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8765
```

### 仅前端开发

```bash
cd web && npm install && npm run dev   # http://127.0.0.1:5173，/api 自动代理到 8765
```

`npm run build` 产物在 `web/dist`；`bash build.sh` 会重新构建并同步到 `static/`。

### AI 一键部署

复制下方提示词发给任意 AI 编程助手（Claude Code、Codex、Cursor、Windsurf 等），让 AI 根据你的环境完成安装、
校验并带你上手：

```text
请帮我安装、部署并上手使用 Keptra，项目地址：https://github.com/helson-lin/Keptra。

1. 先检测我当前环境（操作系统、Docker Compose v2、Python 3.10+、Node.js 22.12+、ffmpeg），然后用尽量简短的问题向我确认：
   - 部署方式：Docker Compose 预构建镜像 ghcr.io/helson-lin/keptra:latest（推荐）、飞牛 NAS（fnOS）Compose，还是本机源码直跑。
   - 监听地址与端口（默认 127.0.0.1:8765；局域网访问可改 0.0.0.0:8765）。
   - 公开只读画廊 `/` 是否开启鉴权（对外网暴露前建议开启「公开画廊需鉴权」）。
   - 媒体存储方式：默认本地 `./data`，还是可选的 Cloudflare R2。

2. 严格按仓库规范完成部署：
   - Docker Compose：克隆仓库，基于 `.env.example` 生成 `.env`，将 `KEPTRA_IMAGE` 设为 `ghcr.io/helson-lin/keptra:latest`（按需改 `KEPTRA_BIND_IP` / `KEPTRA_PORT`），提前创建 `data/` 与 `config/` 目录并授权给 UID:GID `10001:10001`（权限 `700`），执行 `docker compose pull api && docker compose up -d --no-build api`（拉取受限时回退 `--build`），并保持单进程/单副本运行。
   - 本机源码运行：创建 `.venv` 并安装 `requirements.txt`，运行 `bash build.sh` 构建部署前端，再运行 `bash run.sh` 启动（Windows 下使用 `.venv\Scripts\python.exe -m uvicorn app:app`）。

3. 启动验收并带我完成首次使用：
   - 验证 `GET /healthz` 返回 `{"ok":true}`。
   - 告诉我如何从首次启动日志（`docker compose logs api`）获取一次性生成的 `admin` 密码与 API Token，并提醒我不要泄露或提交 `.env`、`data/`、`config/`。
   - 一步步带我完成：
     a) 登录 `/admin` 管理台并访问 `/` 公开画廊。
     b) 如需对外开放，先在「设置 → 内网穿透与移动端配对」按需开启「公开画廊需鉴权」。
     c) 通过右上角「添加推文」粘贴 X / Threads / 小红书链接测试归档并在「任务」页查看进度。从「设置 → 浏览器插件」下载安装 Keptra Saver 插件。iOS 通过 TestFlight 安装测试版，Android 从 GitHub Releases 下载 APK，也可按 mobile/README.md 运行 Expo 客户端。安装后扫描配对二维码连接。
     d) 如需归档受限/需登录的帖子，再指导我放置 Netscape 格式的 `config/cookies.txt`。
```

## 🧭 使用

1. 管理台右上角 **＋ 添加推文**，粘贴一条或多条链接（支持单次开关自动归类），每行一个：
   - `https://x.com/SpaceX/status/1481651037291225113`
   - `https://twitter.com/NASA/status/755762873331089410`
   - `https://www.threads.com/@user/post/C8H5FiCtESk`
   - `https://xhslink.com/o/97LvNxmEgAw`
2. 在 **任务** 页按状态筛选（`全部 / 进行中 / 失败 / 已完成`）并查看进度，已完成任务可一键打开归档帖子，
   失败可单条重试。
3. 在 **标签** 页区分「已创建」与「规则预设」，支持重命名与修改颜色；下载完成后标签出现在顶部 **分类栏**，
   点击即可筛选。
4. 点击卡片打开帖子详情：内嵌播放器、图片缩放与多图缩略图条、备注、手动标签、重新归类与删除。

### 支持的内容与元数据来源

元数据来源：X 依次尝试 `FxTwitter → VxTwitter → Syndication`；Threads 读取页面内嵌数据并支持 Open Graph
回退；小红书读取笔记页面数据。任一来源不可用时尝试下一个。Keptra 不抓取整条时间线，批量导入请一次粘贴多条链接。

| 类型 | 处理方式 |
| --- | --- |
| 含视频帖子 | X 使用 `yt-dlp` 下载（`ffmpeg` 合并音视频），失败时回退元数据直链；Threads / 小红书直接下载可用的最佳 MP4 |
| 纯图文帖子 | 抓取原图，单条最多 20 张，支持 Threads 轮播图与小红书图文笔记 |
| 视频 + 图片 | 两者都下，标记为 `视频+图片` |
| 纯文字帖子 | 只存文本，标记为 `纯文字` |

公开帖子无需登录。遇到受限 X 帖子、或需要登录会话的小红书笔记时，把 Netscape 格式 cookies 导出到
`config/cookies.txt`（容器内 `/etc/keptra/cookies.txt`），保存后自动生效，设置页会显示检测状态。部分小红书
笔记需要分享链接里携带的 `xsec_token` 才能正常读取。上游页面或接口变更仍可能导致下载失败，详情见任务页。

### 键盘快捷键

| 操作 | 快捷键 |
| --- | --- |
| 搜索看板或画廊 | `Cmd+K` 或 `Ctrl+K` |
| 打开画廊搜索 | `/` |
| 切换画廊 / 纯图模式 | `W` |
| 灯箱切换上/下一篇帖子 | `←` / `→` |
| 切换帖子内上/下一个媒体 | `[` / `]` |
| 跳转到指定媒体 | `1`–`9` |
| 收起/展开画廊信息卡 | `I` |
| 关闭弹窗或灯箱 | `Esc` |

## 🧩 浏览器插件与移动端

- **Chrome / Edge**：在管理台 **设置 → 浏览器插件** 下载 **Keptra Saver** ZIP 并解压，到
  `chrome://extensions` 或 `edge://extensions` 开启开发者模式后选择 **加载已解压的扩展程序**。在插件中填入
  Keptra 地址和 **API Token**：在 X / Threads 帖子操作栏点击 K 图标即可一键入队；在 X / Threads / 小红书
  页面也可通过弹窗或右键「保存到 Keptra」提交。首次安装或更新后请刷新已打开的页面。详见
  [插件指南](extension/README.txt)。
- **iOS** — 先从 [App Store 安装 TestFlight](https://apps.apple.com/app/testflight/id899247664)，
  再在同一设备上打开 [Keptra 测试邀请](https://testflight.apple.com/join/RHzSYzmf)并安装测试版。
- **Android** — 从 [GitHub Releases](https://github.com/helson-lin/Keptra/releases) 下载 APK 和
  `.sha256` 校验文件。APK 不包含默认服务器地址或令牌。
- **开发调试** — 按[移动端指南](mobile/README.md)在 iOS 或 Android 上运行 Expo 客户端。

安装后手动填写服务器地址，或扫描 **设置 → 内网穿透与移动端配对** 中的二维码即可连接。提交
X / Threads / 小红书链接或访问已开启鉴权的画廊需要 API Token。含 Token 的配对二维码请勿分享。

移动端支持双指或双击缩放图片、放大后拖动、下滑关闭，以及网络切换时在局域网 / Tailscale 与隧道之间自动故障转移。
也支持通过快捷指令自动识别并导入 X / Threads / 小红书链接：`keptra://ingest`（剪贴板）、
`keptra://ingest?text=<编码分享内容>`、`keptra://x-callback-url/ingest?text=...`，或后台静默调用
`POST /api/download`（携带 Bearer Token 与 `{"text": "..."}`）。详见 [mobile/README.md](mobile/README.md)。

### 移动端发布与 OTA 热更新

Expo 客户端使用 Runtime Version `1.0.0`，通过 EAS 维护两个更新渠道：

- `preview`：内测预览包与日常测试。
- `production`：正式 APK、iOS TestFlight 与 App Store 构建。

在 `mobile/` 目录运行 `npx eas-cli update --branch preview --environment preview` 或
`npx eas-cli update --branch production --environment production` 即可发布热更新。独立安装包启动时会拉取更新
（下载后需完全退出重启一次生效）；Expo Go 不会拉取 EAS Update，请在 Expo Go 开发者菜单中 Reload。更多说明见
[mobile/README.md](mobile/README.md)。

## 🔧 配置

### 环境变量

Compose 从 `.env` 读取 `KEPTRA_IMAGE`、`KEPTRA_BIND_IP` 和 `KEPTRA_PORT`。下表中的服务端变量需通过服务的
`environment` 或私有 Compose 覆盖文件传入；路径默认值按源码运行列出。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8765` | 监听端口 |
| `KEPTRA_DATA_DIR` | `./data` | SQLite、媒体、任务数据 |
| `KEPTRA_CONFIG_DIR` | `./config` | 凭据、设置、规则、cookies |
| `KEPTRA_USERNAME` | `admin` | 登录名（与密码一起设置时覆盖 `auth.json`） |
| `KEPTRA_PASSWORD` | 首次随机生成 | 登录密码（不落盘） |
| `KEPTRA_API_TOKEN` | 首次随机生成 | 插件/脚本/移动端用的 Bearer Token |
| `KEPTRA_STORAGE_CONFIG` | `$KEPTRA_CONFIG_DIR/storage.json` | 存储配置文件路径 |
| `KEPTRA_STORAGE_BACKEND` | `local` | `local` 或 `r2` |
| `KEPTRA_STORAGE_ENDPOINT` | — | R2 的 `https://<account>.r2.cloudflarestorage.com` |
| `KEPTRA_STORAGE_BUCKET` | — | R2 桶名 |
| `KEPTRA_STORAGE_ACCESS_KEY_ID` | — | R2 访问密钥 ID |
| `KEPTRA_STORAGE_SECRET_ACCESS_KEY` | — | R2 访问密钥 |
| `KEPTRA_STORAGE_PREFIX` | `keptra` | 对象前缀 |
| `VITE_PUBLIC_API_BASE_URL` | 空（同源） | **构建期**变量，公开前端指向远端 API 时设置 |

### 设置项（`config/settings.json`）

常用选项也可在管理台「设置」页面修改。服务端从 `config/settings.json` 读取以下键：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `max_height` | `1080` | 视频分辨率上限（0 = 原始） |
| `concurrent_downloads` | `2` | 并发下载数，范围 1–8 |
| `auto_tag` | `true` | 下载后是否自动归类 |
| `max_auto_tags` | `6` | 每篇最多几个分类标签 |
| `write_thumbnail` | `true` | 是否保留封面图 |
| `keep_ytdlp_json` | `true` | 是否保留 yt-dlp 原始元数据 |
| `public_require_auth` | `false` | 是否要求访问画廊数据和媒体时提供凭据 |

### 自动归类（`config/tag_rules.json`）

可在「设置 → 自动归类」里直接编辑保存，立即生效，无需重启。三层信号：

1. **分类关键词**（权重 10+）：内置 24 个分类，如 `AI`、`科技`、`太空`、`财经`、`加密货币`、`游戏`、
   `影视`、`音乐`、`体育`、`搞笑`、`时事`、`政治`、`军事`、`科学`、`健康`、`美食`、`旅行`、`汽车`、
   `动物`、`设计`、`教程`、`职场`、`教育`、`购物`。
2. **作者话题标签**（权重 5）：帖子里的 `#xxx` 直接成为标签。
3. **语言与媒体形态**（权重 2–3）：`中文`/`英文`、`视频`/`图片`/`纯文字`、`短视频`/`长视频`、`1080P`/`4K`。

英文关键词按词边界匹配，避免 `ai` 误命中 `said`。修改规则后可点 **全部重新归类** 批量重算，手动标签不会
被覆盖。

### 本地存储与 Cloudflare R2

**R2 不是必需的。** 不配置任何存储项时走 `local`：媒体写入 `data/media/`，由 `/media/` 直接托管，数据库只存
相对路径。需要对象存储（多机、CDN、公开前端分离）时，复制 `config/storage.example.json` 为
`config/storage.json`（`chmod 600`）并填写：

```json
{
  "backend": "r2",
  "endpoint": "https://<ACCOUNT_ID>.r2.cloudflarestorage.com",
  "bucket": "<BUCKET>",
  "access_key_id": "<KEY>",
  "secret_access_key": "<SECRET>",
  "prefix": "keptra",
  "url_ttl": 3600
}
```

- 等价于环境变量 `KEPTRA_STORAGE_*`，环境变量优先。
- 数据库里存 `r2://` 引用，签发的下载 URL 只临时使用，不落库。
- 从本地切到 R2 且要搬历史媒体：`python3 migrate_r2.py`（预览）→ `--apply`（上传并更新数据库，保留本地
  原文件）→ `--verify` 复核。细节见 [R2-MIGRATION.md](R2-MIGRATION.md)。
- 回退时先保留迁移后的新增数据，停服并恢复迁移前的数据库备份，再把 `backend` 改回 `local`。

### 路由与鉴权

| 路由 | 访问方式 |
| --- | --- |
| `/` | 公开只读画廊 |
| `/admin` | 需要登录的管理台 |
| `/public/*`、`/media/*` | 限流只读；默认匿名，开启 `public_require_auth` 后需鉴权 |
| `/api/*` | 接受登录 Cookie 或 `Authorization: Bearer <API_TOKEN>` |
| `/healthz` | 探活接口，返回 `{"ok":true}` |

浏览器登录会话有效期为 7 天。密码以 PBKDF2-SHA256（26 万轮）加盐哈希存于 `config/auth.json`，生成的
API Token 存于 `config/api_token.json`；可在「设置 → 浏览器插件」查看或轮换，或携带浏览器登录会话调用
`POST /api/auth/token/rotate`。请不要提交或贴出这些文件。设置 `KEPTRA_API_TOKEN` 环境变量可覆盖已保存的
Token，需同步更新环境变量。

想把公开前端放到其他域名（如 Cloudflare Pages），构建时设置
`VITE_PUBLIC_API_BASE_URL=https://api.example.com`，详见 [DOCKER-DEPLOY.md](DOCKER-DEPLOY.md)。

## 🔐 安全、备份与升级

- 登录使用无状态 HMAC 会话 Cookie（7 天）；`/docs` 与 `/openapi.json` 在运行环境中默认关闭。
- 妥善保管 `config/`：其中可能包含 `auth.json`、`api_token.json`、`secret.key`、`settings.json`、
  `storage.json`、`tunnel.json`、`cookies.txt`，均已被 `.gitignore` 排除；不要提交或贴到 issue。
  GitHub Actions 仅使用内置 `GITHUB_TOKEN` 推送镜像，不需要 R2 密钥。
- 备份前先执行 `docker compose stop api`，再打包 `data/`（含 `keptra.db` 与媒体）和 `config/`；R2 对象需
  单独备份。SQLite 热备可使用 `sqlite3 data/keptra.db ".backup keptra-backup.db"`。
- 升级：修改 `.env` 中的镜像 tag 后运行 `docker compose pull api && docker compose up -d --no-build api`；
  数据库结构由程序启动时自动迁移。
- 请保持单进程/单副本：SQLite、进程内任务队列和内存限流不支持多副本，`uvicorn --workers` 必须为 1。

## 🛠 开发

后端入口为 `app.py`。路由在 `core/api/`，业务逻辑在 `core/services/`，SQLite、存储、下载、自动归类、任务和
隧道在 `core/`。前端位于 `web/`（Vite + React 19 + TypeScript + Tailwind CSS v4），浏览器插件和 Expo 客户端
分别位于 `extension/` 和 `mobile/`。

前端开发时先启动 8765 端口的后端，安装依赖后运行 `npm --prefix web run dev`；Vite 会把 API 和媒体请求代理到
后端。执行 `bash build.sh` 可重新构建 `web/dist/` 并复制到 `static/` 供 FastAPI 托管。

### 测试与检查

```bash
npm --prefix web run lint                   # oxlint
npm --prefix web test                       # 前端测试
npm --prefix web run build                  # 类型检查和构建
python3 -m unittest discover -s tests -v    # 后端离线测试
npx markdownlint-cli2 "*.md"                # 文档格式
```

[质量工作流](.github/workflows/ci.yml) 还会检查生成的 TypeScript API 类型、覆盖率和移动端客户端。界面截图与
归档素材管理约定见 [AGENTS.md](AGENTS.md)。不依赖外网的测试都在 `tests/`；`test_r2.py` 使用假的 S3 客户端，
不会访问真实桶。

### 持续集成与发布

- [Docker 镜像工作流](.github/workflows/docker.yml)：后端测试 → 构建 amd64 镜像并冒烟测试 → 发布多架构镜像
  （`linux/amd64` + `linux/arm64`）到 GHCR。PR 只测试不推送，无需配置 secrets。
- [Android 发布工作流](.github/workflows/android-release.yml)：推送 `v*` 标签或手动触发时，先运行移动端类型
  检查与单测，再通过 EAS `release` profile（`production` OTA 渠道）构建签名 APK，生成 `.sha256` 校验文件并
  自动上传到 GitHub Release。需在仓库 Secrets 中配置 `EXPO_TOKEN`。
- [iOS 发布工作流](.github/workflows/ios-release.yml)：推送 `v*` 标签或手动触发时，先运行移动端类型检查与
  单测，再通过 EAS `production` profile 构建 iOS 归档并自动提交到 App Store Connect / TestFlight。需
  `EXPO_TOKEN`、Expo 中已配置 Apple 凭据，以及 `mobile/eas.json` 或仓库变量 `ASC_APP_ID`。

### 目录结构

```text
keptra/
├── app.py                 FastAPI 应用入口与鉴权中间件
├── run.sh / build.sh      启动服务 / 构建并部署前端
├── migrate_r2.py          本地 → R2 媒体迁移（预览 / --apply / --verify）
├── core/
│   ├── api/               FastAPI 路由模块（auth / posts / tags / jobs / settings / public / tunnel / events）
│   ├── services/          帖子与业务逻辑服务
│   ├── config.py          路径、默认设置
│   ├── db.py              SQLite 存储
│   ├── auth.py            密码哈希、会话、API Token
│   ├── storage.py         本地 / R2 媒体存储
│   ├── downloader.py      元数据抓取 + 媒体下载
│   ├── tagger.py          自动归类引擎
│   ├── jobs.py            后台任务流水线
│   ├── tunnel.py          Cloudflare Tunnel、FRP 与移动端配对
│   ├── events.py          SSE 事件总线
│   └── schemas.py         数据模型
├── web/                   前端（Vite + React 19 + TS + Tailwind v4）
│   ├── src/components/    UI 基础组件、看板、登录、布局
│   ├── src/pages/         看板 / 标签 / 任务 / 设置
│   └── src/public/        公开画廊（画廊 / 纯图 / 搜索 / 灯箱）
├── extension/             浏览器插件（Manifest V3）
├── mobile/                移动端（Expo / React Native）
├── static/                构建产物（app.py 托管）
├── docker/entrypoint.sh   容器启动脚本
├── tests/                 后端离线测试
├── config/                auth / token / settings / rules / storage / cookies
└── data/                  keptra.db + media/<帖子ID>/
```

## 🐛 已知限制

- **不从时间线批量抓取**：X 的时间线接口需要登录且反爬严格，Keptra 按链接逐条下载；批量请一次性粘贴多条
  链接。
- **单进程设计**：SQLite + 进程内任务队列 + 内存限流要求单 worker/单副本，不要横向扩容或设置
  `uvicorn --workers` 大于 1。
- **上游元数据变化**：平台页面和接口可能随平台调整而变化；失效时下载会失败并在任务页报错。
- **前端是构建产物**：修改 `web/src` 后必须重跑 `bash build.sh`（或重建镜像），否则页面不会更新。

## 🙏 许可证

[PolyForm Noncommercial 1.0.0](LICENSE) © 2026 JarinHe

本项目仅限个人及非商业用途免费使用、修改与非商业分发；未经版权方书面授权，禁止任何形式的商业使用、转售或商业托管服务。
