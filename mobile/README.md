# Keptra 移动端客户端（Expo / React Native）

独立于 Web 前端的原生移动端客户端，支持配置多台 Keptra 后端服务地址（局域网 / Tailscale /
HTTPS / 隧道），采用纯白/深色跟随系统的极简画廊风格与竖向跟手滑切（类似刷抖音）浏览设计灵感，
支持 X、Threads 与小红书（RedNote）链接入库。

## 功能

- **底部 4 Tab 导航**：`刷设计`（全屏竖滑灵感流）/ `发现`（双列画廊 + 搜索 + 标签横轨）/
  `入库`（粘贴 X / Threads / 小红书链接与任务进度）/ `我的`（多服务器管理 + 主题与静音设置）。
- **多服务器管理与双线路自动切换**：首次启动填写后端地址（可填 `http://192.168.x.x:8765`、
  `http://100.x.x.x:8765`、HTTPS 域名或隧道地址），支持「测试连接」、延迟显示与 Token 状态校验，
  多台服务器随时切换。局域网请求 3 秒超时 / 网络错误 / 网关错误时自动切换到穿透隧道并重试一次；
  已加载推文的媒体 URL 会同步重写并自动重载；回到前台或下拉刷新时会重新探测线路，局域网恢复后自动切回。
- **竖滑刷设计**：原生全屏分页滑切，接近末尾自动加载更多；切换底部 Tab 自动暂停视频，返回保持浏览位置；视频滑入自动静音循环播放，点一次开声后跨视频保留偏好。
- **双列发现与筛选**：双列网格快速浏览全部藏品，点击任意卡片直达对应竖滑详情页；支持关键词搜索、媒体类型、主题标签与排序筛选。
- **多图横滑与详情**：多图帖子支持左右横滑 + 底部缩略条联动；底部画签展示作者（点击筛选）、
  主题标签与核心参数，点「展开全文」查看完整文案与快捷操作；作者/主题/外链按钮会按 X、Threads、
  小红书显示对应平台。
- **图片缩放查看细节**：全屏图片查看器支持双指捏合缩放（最高 5×、以两指中心为锚点）、
  双击缩放（2.5× / 还原）和放大后单指拖动；长图同样支持缩放。在帖子页图片区域放上两指也会直接打开
  全屏查看器；1× 时保留左右滑切图、下滑关闭和翻页手势。
- **快速入库（选填 API Token）**：配置 Token 后可一键识别剪贴板 / 多行文本中的 X、Threads、小红书链接（含 `threads.com/share`、`threads.net/t`、`xhslink.com` 分享链接与中文分享文案）提交下载、按状态筛选近期任务并重试失败任务；留空则为只读浏览模式。
- **快捷指令自动导入**：支持 iOS 快捷指令与 Android URL Launcher 通过 `keptra://` 自动识别链接并创建下载任务，也提供后台静默 HTTP 接口；在「入库」页或「设置 → 快捷指令自动导入」可一键复制配置。
  - `keptra://ingest` — 读取剪贴板链接并自动入队（可绑定轻点背面或操作按钮）。
  - `keptra://ingest?text=<URL编码分享文本或链接>` — 从系统分享菜单直接唤起并识别入队（支持 `&autoTag=0`、`&tab=feed`、`&server=<名称>`、`&autoSubmit=0`）。
  - `keptra://x-callback-url/ingest?text=<编码内容>` — 支持 `x-success` / `x-error` 回调至 `shortcuts://`。
  - 后台静默调用：`POST /api/download`，请求头携带 `Authorization: Bearer <API_TOKEN>`，JSON Body 传
    `{"text": "<快捷指令输入>", "auto_tag": true}`（服务端自动提取链接并忽略文案中的逗号）。
- **保存素材**：原生端保存原图/视频到系统相册（权限不足时自动回退系统分享），Web 预览端直接触发下载；图片加载失败会自动探测并切换到可用线路。

## 快速开始

```bash
cd mobile
npm install
npx expo start --lan
```

1. 手机安装 **Expo Go**（iOS App Store / Android Google Play）。
2. 确保手机与电脑处于同一局域网（或已连接 Tailscale）。
3. 扫描终端二维码即可在真机上体验。
4. 在应用内填入你的 Keptra 后端地址（例如 `http://192.168.6.223:8765`），如需在手机端粘贴链接入库，选填后台设置的 **API Token**。
5. 在 Expo Go 中修改代码后，摇一摇手机点 **Reload**（或在 `expo start` 终端按 `r`）；Expo Go 不会拉取 EAS Update。

> 注意：若你的机器无法访问 `registry.npmjs.org`，安装依赖前可设置：
>
> - PowerShell: `$env:NPM_CONFIG_REGISTRY = "https://registry.npmmirror.com"`
> - bash: `export NPM_CONFIG_REGISTRY=https://registry.npmmirror.com`

## 下载或打包独立 APK

- **直接安装（Android）**：前往 [GitHub Releases](https://github.com/helson-lin/Keptra/releases) 下载
  `Keptra-<tag>-android.apk` 及对应的 `.sha256` 校验文件。安装包不含默认服务器地址或 API Token，安装后填写
  自己的服务端地址或扫码配对即可使用。
- **手动打包（EAS Cloud Build）**：在 [eas.json](eas.json) 中，公开发布请使用 `release` profile（继承
  `production` 渠道与 `autoIncrement`，与日常测试的 `preview` 渠道隔离）：

```bash
cd mobile
npx eas-cli@latest login
npx eas-cli@latest build -p android --profile release
```

- **自动发版（GitHub Actions）**：在仓库 **Settings → Secrets and variables → Actions** 中配置
  `EXPO_TOKEN` 后，推送 `v*` 标签（如 `v1.0.0`）或在 Actions 页面手动运行
  [Android APK Release](../.github/workflows/android-release.yml)，即可自动通过 EAS 构建签名 APK、生成
  `.sha256` 校验并上传至对应 GitHub Release。

安装包配置位于 [eas.json](eas.json)，Android 已开启 `usesCleartextTraffic` 以直连局域网 / Tailscale `http://`
服务；iOS 已配置 `NSAllowsArbitraryLoads`。

## OTA 热更新

运行时版本策略为 `appVersion`（当前 `1.0.0`），EAS 上维护两个更新渠道，请按目标用户选择：

| 渠道 | 用途 | 发布命令（在 `mobile/` 下执行） |
| --- | --- | --- |
| `preview` | 内测预览包、日常测试 | `npx eas-cli update --branch preview --environment preview --message "..."` |
| `production` | 正式 APK、iOS TestFlight / App Store | `npx eas-cli update --branch production --environment production --message "..."` |

- 独立安装包：启动时静默拉取更新，下载完成后需**完全退出并重启两次**（或到「我的 → 在线热更新」手动检查并重启）。
- Expo Go：不消费 EAS Update，直接 Reload 本地 dev server 即可。
- 仅修改 JS/TS 代码可走热更新；新增原生模块或修改 `app.json` 原生权限/插件配置需要重新构建安装包。

## iOS 发布（TestFlight / App Store）

- **自动发版（GitHub Actions）**：推送 `v*` 标签或在 Actions 页面手动运行
  [iOS TestFlight Release](../.github/workflows/ios-release.yml)，会先通过 EAS `production` profile（独立
  `production` OTA 渠道）构建 iOS 包，再调用 `eas submit` 自动上传至 App Store Connect / TestFlight。
- **前置配置**：
  1. 在 Expo 控制台（Project → Credentials → iOS → `com.jarinhe.keptra`）关联 App Store 分发证书、描述文件与
     App Store Connect API Key。
  2. 将 App Store Connect 中该应用的纯数字 Apple ID 写入 [eas.json](eas.json) 的
     `submit.production.ios.ascAppId`，或配置为 GitHub 仓库变量 **Settings → Secrets and variables → Actions →
     Variables → `ASC_APP_ID`**。
  3. 首次构建送达 TestFlight 后，在 App Store Connect 中创建外部测试群组并开启 **公开链接（Public Link）**，
     通过一次 TestFlight 审核后其他 iOS 用户即可直接点击安装（单个构建 90 天有效，到期前手动重跑工作流即可续期）。
- **手动命令**：

```bash
cd mobile
npx eas-cli@latest build -p ios --profile production --auto-submit
```
