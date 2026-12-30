# Spec: 平台来源与画幅比例筛选 + 设置页重算全库配色（阶段 1-3）

> **状态**：已通过产品评审修订定稿（Reviewed & Approved）

## 1. 背景与目标

Keptra 已支持 X、Threads、小红书三平台归档，且数据库已持久化每条媒体的 `width / height` 与每张图的真实 5 色 `swatches`，后端也已提供 `POST /api/posts/recompute-palettes`。但目前还存在两个体验缺口：

1. **已有元数据未暴露为筛选维度**：用户在找「桌面横版壁纸」「手机竖屏 UI」「长信息图」或单独查看「小红书 / Threads / X」收藏时，无法按平台来源或画幅比例筛选。
2. **配色维护缺少可视化入口**：存量库迁移、算法优化或局部文件修复后，管理台「设置」页缺少一键重算全库配色的入口。

本功能以零数据库 Schema 变更补齐：
- **后端**：`GET /public/posts` 与 `GET /api/posts` 新增 `platform` 与 `aspect` 筛选参数；新增 `GET /api/posts/palette-stats`（含 4 项守恒统计与后台重算任务态），`POST /api/posts/recompute-palettes` 向后兼容新增 `background=true` 单飞后台重算。
- **Web 端（公开画廊 + 管理台 + 设置页）**：筛选栏/搜索弹窗支持按平台与画幅筛选并做好多维筛选防溢出；设置页接入后台重算全库配色（补算缺失 / 二次确认强制全库重算 + 实时进度）。
- **移动端（Expo App，纯 JS 兼容 EAS OTA）**：`FilterSheet`、`DiscoverTab`、`FeedHeader`、`FeedScreen`、`api.ts` 完整支持 `platform` 与 `aspect` 筛选、多条件防拥挤展示与单条件清除。

---

## 2. 范围与非目标

### In Scope（本期范围）

1. **平台来源筛选（`platform`）**：
   - 枚举：`x | threads | xiaohongshu`（空/省略表示全部平台）。
   - 三平台严格互斥，且 `platform=x` 对空 `source`（`NULL` 或 `''`）仅在具备 X 特征（纯数字 ID 或 `x.com`/`twitter.com` URL）时兜底，**严格隔离 `source='local'` 或其他未知平台**：
     - `threads`：`LOWER(COALESCE(p.source, '')) = 'threads' OR p.id LIKE 'threads_%'`
     - `xiaohongshu`：`LOWER(COALESCE(p.source, '')) = 'xiaohongshu' OR p.id LIKE 'xhs_%'`
     - `x`：`p.id NOT LIKE 'threads_%' AND p.id NOT LIKE 'xhs_%' AND (LOWER(COALESCE(p.source, '')) IN ('syndication', 'ytdlp', 'x') OR (TRIM(COALESCE(p.source, '')) = '' AND ((p.id != '' AND p.id NOT GLOB '*[^0-9]*') OR LOWER(COALESCE(p.url, '')) LIKE '%x.com/%' OR LOWER(COALESCE(p.url, '')) LIKE '%twitter.com/%')))`
2. **画幅比例筛选（`aspect`）**：
   - 枚举：`landscape | portrait | square | tall`（空/省略表示全部画幅）。
   - 四档精准区间（采用整数乘法不等式避免 SQLite 整数除法截断与浮点精度抖动，让 `9:16 = 0.5625`、`19.5:9 = 0.462`、`20:9 = 0.450` 等手机竖屏 UI/壁纸均稳健归入 `portrait`，仅超过 2.22 倍高宽比的长信息图归入 `tall`）：
     - `landscape`（横图）：`w * 100 > h * 118`（`ratio > 1.18`）
     - `square`（方图）：`w * 100 >= h * 85 AND w * 100 <= h * 118`（`0.85 <= ratio <= 1.18`）
     - `portrait`（竖图）：`w * 100 >= h * 45 AND w * 100 < h * 85`（`0.45 <= ratio < 0.85`）
     - `tall`（长图）：`w * 100 < h * 45`（`ratio < 0.45`）
   - 匹配语义：
     - 优先检查 `EXISTS (SELECT 1 FROM media m WHERE m.post_id = p.id AND m.width > 0 AND m.height > 0 AND <ratio_cond>)`；
     - 仅当推文在 `media` 中**不存在任何有效宽高（`width > 0 AND height > 0`）记录**且 `p.media_kind != 'text'` 时，回退校验 `p.width > 0 AND p.height > 0 AND <ratio_cond>`；
     - 纯文字帖与 `width <= 0 / height <= 0` 不命中且不触发除零异常。
3. **设置页「全库配色维护」（单飞后台重算 + 4 项守恒统计）**：
   - `GET /api/posts/palette-stats`（需鉴权，仅统计 `posts.status = 'ready'` 媒体）：
     - `total_media`、`with_swatches`（有效非空数组）、`empty_swatches`（`'[]'`，已处理无可用色板）、`missing_swatches`（`NULL` 或 `''`，与 `force=false` 对齐），严格满足 `with_swatches + empty_swatches + missing_swatches == total_media`；
     - 附带后台任务状态：`running`, `total`, `processed`, `updated`, `failed`, `force`。
   - `POST /api/posts/recompute-palettes?force=false|true&background=false|true`：
     - 默认 `background=false` 保持原同步行为（100% 向后兼容既有测试与脚本）；
     - `background=true` 启动进程内**单飞（single-flight）**后台线程立即返回 `{ started, running, total, processed, updated, failed, force }`（运行中重入返回 `started: false` 防并发重复下载/写锁争用），完成后清 `PUBLIC_CACHE`。
   - Web [SettingsPage.tsx](../../web/src/pages/SettingsPage.tsx) 在「下载与归档」卡片（或独立维护区）展示配色覆盖统计、实时进度条、「补算缺失配色」按钮及带二次确认的「强制重算全库配色」按钮（统一走 `background=true` 避免反代/Tunnel 504）。
4. **四端多维筛选 UI 防拥挤与防溢出**：
   - **Web 公开画廊**：
     - [PublicSearchModal.tsx](../../web/src/public/PublicSearchModal.tsx)：主体加 `max-h-[calc(85svh-120px)] overflow-y-auto`；新增「平台来源」与「画幅比例」Pill 筛选组，点选原地切换不自动关闭弹窗（方便一次组合多条件）。
     - [PublicHome.tsx](../../web/src/public/PublicHome.tsx)：`platform || aspect` 纳入 `hasFilters` 与 `hasSecondaryChips`；所有已选可清除 Chip（`color / platform / aspect / author / q`）前置到 `topicTags` 之前，无需横滑即可看见和单点清除。
   - **Web 管理台**：
     - [TagFilterBar.tsx](../../web/src/components/board/TagFilterBar.tsx)：筛选下拉菜单加宽至 `w-72` 并加 `max-h-[min(78vh,560px)] overflow-y-auto`，平台与画幅使用紧凑 Pill 按钮组（替代长列表 Radio）；顶部轨中已选 `color / platform / aspect` Chip 紧邻「全部」之后固定顺序展示，同步纳入 `dirty` 与 `activeFilterCount`。
   - **移动端（Expo App）**：
     - [FilterSheet.tsx](../../mobile/src/components/FilterSheet.tsx)：新增「平台来源」与「画幅比例」Chip 组（支持再次点击取消与一键重置）。
     - [FeedHeader.tsx](../../mobile/src/components/feed/FeedHeader.tsx) & [FeedScreen.tsx](../../mobile/src/screens/FeedScreen.tsx)：左侧单槽位仅 1 个次级筛选时显示该项标签，当次级筛选 `>= 2` 项时聚合展示「已选 N 项 ×」（不挤压中间 `全部/图片/视频` 子标签），右侧筛选图标亮激活圆点。
     - [DiscoverTab.tsx](../../mobile/src/components/DiscoverTab.tsx)：仅当存在次级已选条件（`color / platform / aspect / author`）时，在 `SegmentedControl + Topic` 轨下方条件渲染紧凑 32px「已选条件条」，展示各维度独立可清除 Chip（`>= 2` 项附带「重置」），无筛选时零额外高度。

### Non-Goals（明确不做）

- 不做多平台多选或多画幅多选（本期单选 + toggle 取消）。
- 不改动数据库表结构。
- 不做自定义数值宽高比滑块。

---

## 3. 接口与数据结构契约

### 3.1 列表接口扩展：`GET /public/posts` 与 `GET /api/posts`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `platform` | `string` | 否 | `null` | 正则 `^(x\|threads\|xiaohongshu)$`；非法返回 `422` |
| `aspect` | `string` | 否 | `null` | 正则 `^(landscape\|portrait\|square\|tall)$`；非法返回 `422` |

- `PUBLIC_CACHE` 缓存键：无新增参数时保持原格式不变；若 `platform` 或 `aspect` 非空，分别追加 `:p={platform}`、`:a={aspect}`，杜绝不同筛选间串缓存。

### 3.2 配色维护接口

- `GET /api/posts/palette-stats`（需鉴权）：
  ```json
  {
    "total_media": 161,
    "with_swatches": 160,
    "empty_swatches": 1,
    "missing_swatches": 0,
    "running": false,
    "total": 0,
    "processed": 0,
    "updated": 0,
    "failed": 0,
    "force": false
  }
  ```
- `POST /api/posts/recompute-palettes?force=false&background=false`（需鉴权）：
  - `background=false`：同步返回 `{ processed, updated, failed }`（保持旧契约兼容）。
  - `background=true`：启动单飞后台任务并立即返回 `{ started, running, total, processed, updated, failed, force }`。

### 3.3 Schema 与 TypeScript 类型（`core/schemas.py` + `scripts/gen_ts_types.py`）

- 新增类型别名：`PlatformKey = Literal["x", "threads", "xiaohongshu"]`、`AspectKey = Literal["landscape", "portrait", "square", "tall"]`。
- 新增 DTO 模型：`PaletteStats`、`PaletteRecomputeResult`。
- Web `Filters` / `PublicFilters` 与 Mobile `Filters` 统一新增 `platform?: PlatformKey | null`、`aspect?: AspectKey | null`。

---

## 4. BDD 验收场景（Given / When / Then）

### 场景 1：按平台来源筛选（历史 source 兼容 + 严格隔离 `local`）
- **Given** 数据库存在 6 条 `ready` 推文：
  - `X1(id='101', source='syndication')`、`X2(id='102', source='ytdlp')`、`X3(id='103', source=NULL)`、`X4(id='104', source='')`
  - `TH1(id='threads_abc', source='threads')`
  - `XHS1(id='xhs_def', source='xiaohongshu')`
  - `L1(id='local_1', source='local')`
- **When** 分别调用 `GET /public/posts?platform=x`、`threads`、`xiaohongshu`、`invalid`（及 `/api/posts`）
- **Then**
  - `platform=x` 返回 `[X1, X2, X3, X4]`（`total == 4`），**绝不包含 `L1`、`TH1`、`XHS1`**；
  - `platform=threads` 返回 `[TH1]`；`platform=xiaohongshu` 返回 `[XHS1]`；`L1` 在三者下均不命中；
  - `platform=invalid` 返回 `422`。

### 场景 2：按画幅比例筛选（含 9:16 / 19.5:9 临界、旧视频回退与 0 宽高容错）
- **Given** 数据库存在以下 `ready` 推文：
  - `P_LAND`（`1920×1080`, 1.78）、`P_SQ`（`1000×1000`, 1.00）
  - `P_PORT_34`（`900×1200`, 0.75）、`P_PORT_916`（`1080×1920`, 0.5625）、`P_PORT_916_CROP`（`1072×1920`, 0.5583）、`P_PORT_PHONE`（`1170×2532`, 0.462）
  - `P_TALL`（`800×2200`, 0.364）
  - `P_MIX`（2 张图：`1920×1080` + `800×2200`）
  - `P_OLD_VID`（`media` 行 `width=NULL, height=NULL`，但 `posts.width=1920, posts.height=1080`）
  - `P_ZERO`（`media` 行 `width=0, height=0`）、`P_TEXT`（纯文字无媒体）
- **When** 分别请求 `aspect=landscape`、`square`、`portrait`、`tall` 与非法值 `aspect=wide`
- **Then**
  - `landscape` 命中 `P_LAND, P_MIX, P_OLD_VID`；
  - `square` 命中 `P_SQ`；
  - `portrait` 命中 `P_PORT_34, P_PORT_916, P_PORT_916_CROP, P_PORT_PHONE`；
  - `tall` 命中 `P_TALL, P_MIX`；
  - `P_ZERO` 与 `P_TEXT` 均不命中且不抛除零异常；`aspect=wide` 返回 `422`。

### 场景 3：多维组合查询（平台 + 画幅 + 颜色 + 分页）与 `PUBLIC_CACHE` 隔离
- **Given** 先无参请求 `GET /public/posts`、再请求 `platform=x` 与 `platform=threads` 写入 `PUBLIC_CACHE`
- **When** 请求 `GET /public/posts?platform=x&aspect=landscape&color=%232563EB&limit=1&offset=0` 以及 `GET /public/posts?aspect=tall`
- **Then** 各次请求互不串缓存，返回精确交集与准确 `total`。

### 场景 4：配色覆盖统计守恒（含 `swatches='[]'` 与非 `ready` 排除）与后台单飞重算
- **Given** 库中有 4 条媒体：
  - M1（`ready`, 有效 `swatches`）
  - M2（`ready`, `swatches='[]'`）
  - M3（`ready`, `swatches=NULL`）
  - M4（`status='downloading'`, `swatches=NULL`）
- **When**
  1. 调用 `GET /api/posts/palette-stats`
  2. 调用 `POST /api/posts/recompute-palettes?background=true`，并在运行期间并发再调一次验证单飞防重入
  3. 等待完成后再查 `GET /api/posts/palette-stats`
- **Then**
  1. 首次统计 `total_media == 3, with_swatches == 1, empty_swatches == 1, missing_swatches == 1`（排除非 `ready` 的 M4，且 3 项之和严格等于 `total_media`）；
  2. 首次后台启动 `started == True`，运行中并发调用 `started == False`；
  3. 完成后 `missing_swatches == 0`、`running == False`。

### 场景 5：Web 端与移动端多条件筛选（`tag + color + platform + aspect`）交互闭环
- **Given** Web（公开画廊 + 管理台）与移动端加载带多平台、多画幅、多配色的推文
- **When**
  1. 同时叠加 `platform`、`aspect`、`color`、`tag` 筛选，校验请求 URL 携带全部参数；
  2. 单独清除其中 1 个条件（如点 `小红书 ×`）并验证其余条件保留；
  3. 点击一键重置清空全部条件；
  4. 移动端 `FeedHeader` 在多于 1 个次级筛选时聚合显示 `已选 N 项`。
- **Then** 所有筛选参数准确透传、单条件清除互不影响、一键重置全清空、移动端头栏与发现页不拥挤不遮挡子标签。

---

## 交付检查清单（DoD）
- `python scripts/gen_ts_types.py --check` 通过
- `python scripts/run_coverage.py --min 85` 通过（后端单测全绿且覆盖率 ≥ 85%）
- `npm --prefix web run lint`、`npm --prefix web run test:coverage`、`npm --prefix web run build` 通过并同步至 `static/`
- `npm --prefix mobile run typecheck`、`npm --prefix mobile run test:coverage` 通过
- 本地服务重启后对真实 `data/keptra.db` 执行端到端校验通过
