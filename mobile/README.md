# XBoard 移动端客户端（Expo / React Native）

独立于 Web 前端的原生移动端客户端，支持配置多台 XBoard 后端服务地址（局域网 / Tailscale / HTTPS），采用纯白/深色跟随系统的极简画廊风格与竖向跟手滑切（类似刷抖音）浏览设计灵感。

## 功能

- **底部 4 Tab 导航**：`刷设计`（全屏竖滑灵感流）/ `发现`（双列画廊 + 搜索 + 标签横轨）/ `入库`（粘贴 X 链接与任务进度）/ `我的`（多服务器管理 + 主题与静音设置）。
- **多服务器管理**：首次启动填写后端地址（可填 `http://192.168.x.x:8765`、`http://100.x.x.x:8765` 或 HTTPS 域名），支持「测试连接」、延迟显示与 Token 状态校验，多台服务器随时切换。
- **竖滑刷设计**：原生全屏分页滑切，接近末尾自动加载更多；切换底部 Tab 自动暂停视频，返回保持浏览位置；视频滑入自动静音循环播放，点一次开声后跨视频保留偏好。
- **双列发现与筛选**：双列网格快速浏览全部藏品，点击任意卡片直达对应竖滑详情页；支持关键词搜索、媒体类型、主题标签与排序筛选。
- **多图横滑与详情**：多图推文支持左右横滑 + 底部缩略条联动；底部画签展示作者（点击筛选）、主题标签与核心参数，点「展开全文」查看完整文案与快捷操作。
- **快速入库（选填 API Token）**：配置 Token 后可一键粘贴剪贴板 X 链接提交下载、按状态筛选近期任务并重试失败任务；留空则为只读浏览模式。
- **保存素材**：原生端保存原图/视频到系统相册（权限不足时自动回退系统分享），Web 预览端直接触发下载。

## 快速开始

```bash
cd mobile
npm install
npx expo start --lan
```

1. 手机安装 **Expo Go**（iOS App Store / Android Google Play）。
2. 确保手机与电脑处于同一局域网（或已连接 Tailscale）。
3. 扫描终端二维码即可在真机上体验。
4. 在应用内填入你的 XBoard 后端地址（例如 `http://192.168.6.223:8765`），如需在手机端粘贴链接入库，选填后台设置的 **API Token**。

> 注意：若你的机器无法访问 `registry.npmjs.org`，安装依赖前可设置：
>
> - PowerShell: `$env:NPM_CONFIG_REGISTRY = "https://registry.npmmirror.com"`
> - bash: `export NPM_CONFIG_REGISTRY=https://registry.npmmirror.com`

## 下载或打包独立 APK

- **直接安装（Android）**：前往 [GitHub Releases](https://github.com/helson-lin/xboard/releases) 下载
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
服务；iOS 已配置 `NSAllowsArbitraryLoads`。后续若向公开发布包推送 OTA 热更新，请仅发布到 `production` 渠道。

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
