# Spec: 以色彩找图与 Web 端色卡导出（阶段 1-2）

> **状态**：已通过产品评审修订定稿（Reviewed & Approved）

## 1. 背景与目标

后端已完成按每张媒体独立提取并持久化最多 5 个真实主色 HEX（`media.swatches`），移动端详情页已接入展示。但目前色卡仍存在两大价值断层：

1. **只看不能搜**：用户看到喜欢的配色或想找某个色系的参考图时，无法按颜色筛选全库作品。
2. **Web 端未露出且缺少设计师复用能力**：Web 公开画廊与管理台灯箱尚未展示后端真实色卡，也无法一键导出为设计师日常使用的格式（CSS 变量 / Tailwind / SVG 色板）。

本功能旨在打通「**真实色卡展示 → 一键导出复用 → 以色找图**」的完整闭环，覆盖后端、Web（公开画廊 + 管理台）及移动端（Expo App，保持纯 JS 兼容 EAS OTA 热更新）。

---

## 2. 范围与非目标

### In Scope（本期范围）

1. **后端按颜色相似度检索与排序**：
   - `GET /public/posts` 与 `GET /api/posts` 新增 `color`（及可选 `color_threshold`）查询参数，并扩展 `sort` 支持 `color`（按配色相似度排序）。
   - 基于 redmean 感知色差算法 + **中性色低饱和度守卫** 匹配推文下任意媒体的 `swatches`，与现有 `tag`、`q`、`kind`、`author`、分页参数无缝组合。
   - `PostsPage` 响应新增可选字段 `color_applied: str | None = None`，标识后端实际生效的规范化色值（用于兼容旧版后端检测）。
2. **Web 端色卡展示与一键导出**：
   - 公开画廊灯箱（[PublicLightbox.tsx](../../web/src/public/PublicLightbox.tsx)、[PublicMobileFeed.tsx](../../web/src/public/PublicMobileFeed.tsx)）与管理台灯箱（[PostLightbox.tsx](../../web/src/components/board/PostLightbox.tsx)）展示当前媒体的真实 1–5 色色卡（多图切换时实时联动，含移动 Web 滑块当前 `mediaIndex`）。
   - 明确交互分层：默认自动选中饱和度最高的色块作为 `activeHex`（全灰阶取中间项）；桌面端点击色块设为主色并复制 HEX，右侧独立提供 `[● 找相似]` 与 `导出 ▾（CSS / Tailwind / SVG）`；移动 Web 与原生 App 采用两行结构，避免窄屏误触和被动覆盖剪贴板。
3. **Web 端 & 移动端按色系筛选 UI**：
   - 统一 12 色预设色盘（彩色预设透传宽松色系阈值 `125.0`，中性色透传 `60.0`）+ Web 端自定义取色器（`<input type="color">`）。
   - 激活颜色筛选时排序自动切换为 `color`（「配色最接近」），用户可手动改回其他排序；清除颜色筛选时自动恢复原排序。
   - 公开画廊、管理台、移动端 `FilterSheet` / `DetailModal` / `DiscoverTab` / `FeedHeader` 全部打通颜色筛选态展示、清除与重置。
4. **双语国际化（中/英）** 与完整自动化测试。

### Non-Goals（明确不做）

- 不引入外部向量库或独立搜索引擎，保持单进程 FastAPI + SQLite 架构。
- 不支持同时多色组合（AND 多色条件）检索，本期仅支持单目标色筛选。
- 不新增移动端原生依赖，确保可继续走 EAS OTA 热更新。
- 不在列表卡片（缩略图瀑布流）上平铺色条，保持画廊视觉纯净。

---

## 3. 接口与数据结构契约

### 3.1 后端色彩匹配算法（`core/palette.py`）

- 复用 `_perceptual_distance(rgb_a, rgb_b)`（redmean 加权 RGB 距离，范围 `[0, ~765]`）与 `_saturation(r, g, b)`。
- 常量定义：
  - `DEFAULT_COLOR_THRESHOLD = 95.0`（精确找相似 / 自定义取色默认阈值）
  - `NEUTRAL_TARGET_SAT_MAX = 0.15`（目标色判定为中性黑/白/灰的 HSL 饱和度上限）
  - `NEUTRAL_MATCH_SAT_MAX = 0.18`（中性色目标仅匹配 HSL 饱和度 `< 0.18` 的中性色块，避免浅粉 `#FCE7F3` / 浅蓝 `#DBEAFE` 这类高明度淡彩色被误判为灰白）
  - `NEUTRAL_COLOR_THRESHOLD_MAX = 60.0`（中性色目标有效阈值上限）
- 新增纯函数：
  - `normalize_hex_color(value: str | None) -> str | None`：接受 `#RRGGBB` 或 `RRGGBB`（忽略首尾空格与大小写），非法返回 `None`，合法返回大写 `#RRGGBB`。
  - `min_color_distance(target_hex: str, swatches: list[str] | None, *, threshold: float = DEFAULT_COLOR_THRESHOLD) -> float | None`：
    - 若 `swatches` 为空返回 `None`。
    - 计算目标色 HSL 饱和度 `target_sat`：
      - 若 `target_sat < 0.15`（中性色守卫）：`effective_threshold = min(threshold, 60.0)`，且只考量 HSL 饱和度 `< 0.18` 的候选色块。
      - 否则：`effective_threshold = threshold`，考量所有候选色块。
    - 返回所有满足条件的候选色块中与目标色的最小 redmean 距离；若最小距离 `<= effective_threshold` 则返回该距离，否则返回 `None`（未命中）。

### 3.2 HTTP API 契约

#### 列表接口扩展：`GET /public/posts` 与 `GET /api/posts`

| 参数 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `sort` | `string` | 否 | `new`（未显式传且带 `color` 时默认 `color`） | 支持 `new \| old \| added \| size \| duration \| color` |
| `color` | `string` | 否 | `null` | 目标颜色 HEX，支持 `#RRGGBB` 或 `RRGGBB`（正则 `^#?[0-9A-Fa-f]{6}$`）；非法返回 `422` |
| `color_threshold` | `float` | 否 | `95.0` | 最大 redmean 感知色差阈值，范围 `20.0` ~ `260.0`；越界返回 `422` |

**筛选与排序语义**：
1. 先应用现有过滤条件（`only_ready`、`tag`、`q`、`kind`、`author`）。
2. 当 `color` 非空时：
   - 仅保留关联媒体中存在至少一个有效 `swatches` 且 `min_color_distance(color, swatches, threshold=color_threshold) is not None` 的推文（多图推文任意一张图命中即召回；纯文字帖、`swatches` 为 `None`/`[]` 的素材不召回）。
   - `total` 为颜色过滤后的真实命中总数，分页切片（`limit` / `offset`）作用在过滤并排序后的结果上。
   - **排序规则**：
     - 当 `sort == "color"`（或请求带 `color` 且未显式指定 `sort`）：按推文最小色差升序排列，色差相同按 `COALESCE(created_at, added_at) DESC` 打破平局。
     - 当用户显式传入其他 `sort`（`new`/`old`/`added`/`size`/`duration`）：严格遵守该 `sort` 排序，仅做颜色过滤。
     - 当 `color` 为空但传入 `sort=color`：退化为 `new` 排序。
   - 返回体 `PostsPage` 中 `color_applied` 字段回传规范化后的 `#RRGGBB`（无颜色筛选时为 `None`）。
3. `PUBLIC_CACHE` 缓存键必须包含 `color`、`color_threshold`、`sort`，避免不同筛选/排序间串缓存。

#### DTO 契约更新（`core/schemas.py` + `scripts/gen_ts_types.py`）

- `SortKey = Literal["new", "old", "added", "size", "duration", "color"]`
- `PostsPage` 增加 `color_applied: str | None = None`
- 执行 `python scripts/gen_ts_types.py` 同步 `web/src/lib/api-types.generated.ts` 和 `mobile/src/api-types.generated.ts`。

#### 按需单媒体色卡接口（已存在，Web 端复用）

- `GET /public/media/{media_id}/swatches` → `{ "id": number, "swatches": string[] }`
- 仅在 `post.status === 'ready'`、`currentMedia.swatches == null` 且 `currentMedia.id != null` 时尝试拉取；任何错误（401 / 404 / 断网）必须静默降级为隐藏色卡条，不得阻塞灯箱渲染或触发全局登出。

### 3.3 前端色卡工具与导出格式契约

- **默认高亮色算法**（Web `web/src/lib/palette.ts` 与 Mobile `mobile/src/paletteExtract.ts` 保持一致）：
  - `pickDefaultActiveSwatch(swatches: string[]): string | null`
  - 若 `swatches` 为空返回 `null`；否则挑选 HSV 饱和度最高的色块（过滤 `sat >= 0.12` 中饱和度最大者；若全部色块均为无彩色灰阶 `sat < 0.12`，则取中间项 `swatches[Math.floor(swatches.length / 2)]`）。
- **导出格式**（`web/src/lib/palette.ts`）：
  1. **CSS Variables (`formatSwatchesAsCss`)**：
     ```css
     :root {
       --palette-1: #181C24;
       --palette-2: #4A6178;
       --palette-3: #8B9EB0;
     }
     ```
  2. **Tailwind v4 `@theme` (`formatSwatchesAsTailwind`)**：
     ```css
     @theme {
       --color-palette-1: #181C24;
       --color-palette-2: #4A6178;
       --color-palette-3: #8B9EB0;
     }
     ```
  3. **SVG 色板 (`formatSwatchesAsSvg`)**：
     - 标准 `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W 120" width="W" height="120">`（每块 `120 × 120` 水平拼接，共 `N` 个 `<rect fill="#RRGGBB" />`），复制文本后可直接粘贴进 Figma 生成独立矢量矩形。

### 3.4 统一 12 色预设色盘（Web & Mobile 共享）

| Key | HEX | 透传阈值 (`threshold`) | 中文名 | English |
| --- | --- | --- | --- | --- |
| `crimson` | `#DC2626` | `125` | 绯红 | Red |
| `orange` | `#EA580C` | `125` | 暖橙 | Orange |
| `amber` | `#EAB308` | `125` | 琥珀黄 | Yellow |
| `emerald` | `#16A34A` | `125` | 翠绿 | Green |
| `teal` | `#0D9488` | `125` | 青绿 | Teal |
| `sky` | `#0284C7` | `125` | 天蓝 | Sky |
| `cobalt` | `#2563EB` | `125` | 钴蓝 | Blue |
| `violet` | `#7C3AED` | `125` | 紫罗兰 | Purple |
| `rose` | `#EC4899` | `125` | 玫粉 | Pink |
| `earth` | `#92400E` | `125` | 焦糖棕 | Brown |
| `charcoal` | `#18181B` | `60` | 深炭黑 | Dark |
| `ivory` | `#F4F4F5` | `60` | 浅灰白 | Light |

> 说明：从详情页色卡点「找相似」或使用 Web 自定义取色器时，使用精确默认阈值 `95`（不传或传 `95`）；点选 12 个预设色盘时按上表透传 `colorThreshold`，既提升彩色预设召回率，又防止黑白预设召回浅彩/深彩图。

### 3.5 前端 Filters 类型扩展

- Web 管理台 `Filters`、公开画廊 `PublicFilters`、移动端 `Filters` 统一新增：
  ```ts
  color?: string | null
  colorThreshold?: number | null
  ```
- 初始化均为 `null`，`reset` / `clearFilters` 时重置为 `null` 并恢复之前选中的非 `color` 排序。

---

## 4. 关键交互与边界条件

### 4.1 色卡交互分层
- **桌面 Web（`PublicLightbox`、`PostLightbox`）**：
  - 打开或切图时自动以 `pickDefaultActiveSwatch(swatches)` 初始化 `activeHex`（用户一眼可见当前主色，而非默认选中首位的阴影黑）。
  - 点击任意色块 = 切换 `activeHex` 并复制该 HEX（弹出 Toast）。
  - 右侧独立操作区提供：带当前色点的 `[● 找相似]` 按钮 + `导出 ▾` 下拉菜单（复制 CSS 变量 / 复制 Tailwind `@theme` / 复制 SVG 色板）。
  - `PublicLightbox` 桌面端置于底部信息卡独立紧凑行（不挤占作者行与两行正文）；`PostLightbox` 置于右侧信息面板独立「色彩」区块。
- **移动端 App（`DetailModal`）与移动 Web（`PublicMobileFeed`）**：
  - 采用**两行结构**：
    - 上行：1–5 个 ≥32px 触摸热区的色圆点，点击**仅切换 `activeHex`**（不覆盖剪贴板，不误触找相似）；
    - 下行：左侧为可点击的 HEX 胶囊（点击复制 `activeHex` 并反馈 `✓ 已复制`），右侧为带当前色点的 `[● 找相似]` 胶囊按钮（移动 Web 端另附导出菜单）。
- **多图联动**：`PublicMobileFeed`、`PublicLightbox`、`PostLightbox`、`DetailModal` 均严格绑定当前滑块 `mediaIndex` 对应的媒体 `swatches`。纯文字帖或 `swatches` 为空时隐藏色卡区。

### 4.2 排序自动切换与恢复
- 当用户从无色态激活颜色筛选（点预设色 / 自定义取色 / 「找相似」）：保存切换前的 `sort`（如 `new`），并将 `sort` 自动切为 `color`（「配色最接近」）。
- 颜色筛选生效期间，排序下拉框/选项中显示「配色最接近」，用户可随时手动切回「最新发布」「文件最大」等其他排序，后端与列表立即按所选排序重新排列。
- 当用户清除颜色筛选或点击重置：若当前 `sort === 'color'`，自动恢复切换前的 `sort`（或默认排序）。

### 4.3 筛选态展示与边界处理
- **移动端 `FeedHeader` 与 `DiscoverTab`**：`filters.color` 计入 `activeFilterCount`、`hasSecondaryFilters`、`hasDiscoverFilters`。`DiscoverTab` 筛选条展示带色点的颜色 Chip 可单独清除；`FeedHeader` 展示颜色筛选 Chip（带色点与 HEX）或在多条件叠加时明确保留颜色可见性与筛选计数。
- **重复点击预设色**：再次点击已选中的预设色点，直接取消颜色筛选（toggle）。
- **空态说明**：当 `color` 筛选生效且返回 0 条结果时，空态提示包含「当前颜色暂无匹配作品（纯文字或未提取色卡的素材不参与颜色检索）」并保留「重置筛选」按钮。
- **旧版后端兼容 & 断网保留**：移动端若携带 `color` 请求但服务端响应缺少 `color_applied`，弹出轻量 Toast 提示「当前服务端暂不支持按色筛选，请升级后端」；断网时点击「找相似」跳转发现页仍保留 `filters.color`，用户恢复网络点击重试后直接按该颜色加载。

---

## 5. BDD 验收场景（Given / When / Then）

### 场景 1：后端按颜色检索仅召回相近配色且按相似度排序
- **Given** 数据库存在 3 条 `ready` 推文：Post A（`#DC2626`, `#F5D0C5`）、Post B（`#B91C1C`, `#222222`）、Post C（`#1D4ED8`, `#DBEAFE`）
- **When** 调用 `GET /public/posts?color=%23DC2626` 与 `GET /api/posts?color=DC2626`
- **Then** 均返回 `200`，`total == 2`，`color_applied == "#DC2626"`，仅包含 Post A 与 Post B（不含 Post C），且 Post A 排在 Post B 之前。

### 场景 2：多图推文任意一张图命中即召回
- **Given** Post D 含 2 张图：第 1 张全灰（`#202020`, `#EAEAEA`），第 2 张含翠绿（`#16A34A`）
- **When** 调用 `GET /public/posts?color=%2316A34A`
- **Then** 结果包含 Post D，且 2 张媒体仍保留各自独立的 `swatches`。

### 场景 3：中性色低饱和度守卫防过召回 + 无色卡素材不召回 + 越界参数拒绝
- **Given** 库中有纯文字帖（无媒体）、未回填图（`swatches=None`）、浅粉图（`#FCE7F3`）、浅灰白图（`#F4F4F5`）、深海蓝图（`#102040`）、深炭黑图（`#18181B`）
- **When**
  1. 调用 `GET /public/posts?color=%23F4F4F5&color_threshold=60`
  2. 调用 `GET /public/posts?color=%2318181B&color_threshold=60`
  3. 调用 `GET /public/posts?color=not-a-hex` 及 `GET /public/posts?color=%2316A34A&color_threshold=500`
- **Then**
  1. `#F4F4F5` 仅召回浅灰白图，不召回浅粉图、纯文字帖与未回填图；
  2. `#18181B` 仅召回深炭黑图，不召回深海蓝图；
  3. 非法颜色与越界阈值均返回 `422`。

### 场景 4：排序联动与组合分页
- **Given** 库中有 3 条带蓝色配色的推文（Post 1 色差最小但发布最早，Post 2 色差次小且发布最新，均带标签 `UI`；Post 3 带标签 `摄影`）
- **When**
  1. 调用 `GET /public/posts?color=%232563EB&tag=UI&sort=color&limit=1&offset=0` 与 `offset=1`
  2. 调用 `GET /public/posts?color=%232563EB&tag=UI&sort=new`
- **Then**
  1. 两次分页 `total` 均为 `2`，分别返回 Post 1（色差更近）与 Post 2，不重复；
  2. 显式 `sort=new` 时尊重排序返回 Post 2 在前、Post 1 在后。

### 场景 5：公开鉴权与缓存隔离
- **Given** 先无色请求 `GET /public/posts` 写入 `PUBLIC_CACHE`；另测开启 `public_require_auth=true`
- **When**
  1. 无鉴权模式下紧接着请求 `GET /public/posts?color=%2316A34A`
  2. 开启 `public_require_auth=true` 后匿名请求 `GET /public/posts?color=%2316A34A` 与 `GET /public/media/{id}/swatches`
- **Then**
  1. 合法颜色请求不串味，返回颜色过滤结果而非缓存全量列表；
  2. 开启鉴权后匿名访问均返回 `401`。

### 场景 6：默认高亮色选择与 Web 色卡导出格式准确
- **Given** 某媒体色卡为 `["#181C24", "#4A6178", "#E6EDF2"]`（首尾分别为暗灰与浅灰，中间为饱和度更高的蓝灰），另有一组全灰阶色卡 `["#111111", "#666666", "#EEEEEE"]`
- **When** 调用 `pickDefaultActiveSwatch` 及 CSS / Tailwind / SVG 导出函数
- **Then**
  - 前者默认高亮选中 `#4A6178`（非阴影黑 `#181C24`），全灰阶选中中间项 `#666666`；
  - CSS 输出标准 `:root { --palette-1..3 }`；
  - Tailwind 输出标准 `@theme { --color-palette-1..3 }`；
  - SVG 输出合法 `<svg xmlns="http://www.w3.org/2000/svg" ...>` 且含 3 个对应 `fill` 的 `<rect>`。

### 场景 7a：Web 桌面端公开画廊与管理台灯箱色卡、导出与筛选闭环
- **Given** 公开画廊（`/`）与管理台（`/admin`）已加载含真实 `swatches` 的多图推文
- **When**
  1. 打开灯箱并切换多图第 1 张 / 第 2 张，验证色卡随图联动及默认选中高饱和色；
  2. 点击色块复制 HEX，再通过导出菜单复制 CSS / Tailwind / SVG；
  3. 点击 `[● 找相似]` 按钮；
  4. 在搜索弹窗 / 筛选菜单点击已选中的预设色取消，或点颜色 Chip 的清除按钮。
- **Then**
  1. 每张图显示各自真实色卡，纯文字或按需补全失败时静默隐藏色卡条不报错；
  2. HEX 与各格式导出正确写入剪贴板并弹 Toast；
  3. 点「找相似」关闭灯箱，画廊/看板按该色过滤，排序自动切为「配色最接近」并显示颜色 Chip；
  4. 清除颜色筛选后恢复原排序与完整列表。

### 场景 7b：Web 移动视口（`<768px` `PublicMobileFeed`）两行色卡与多图联动
- **Given** 公开画廊在移动视口下打开一条多图推文并横向滑到第 2 张图
- **When** 展开底部详情抽屉查看色卡，点选色块、点击 HEX 胶囊、点击「找相似」
- **Then**
  - 展示的是第 2 张图（而非第 1 张图）的真实色卡，采用两行布局；
  - 点选圆点仅切换高亮色，点击 HEX 胶囊才复制，点击「找相似」关闭详情并按该色筛选画廊。

### 场景 8：移动端 App 按色筛选、详情页两行色卡与「找相似」闭环
- **Given** 移动端 App 已连接后端并加载包含 `swatches` 的推文
- **When**
  1. 在 `FilterSheet` 点选预设色 → 应用（再重开点同一预设色验证 toggle 取消 / 点重置）；
  2. 在 `DetailModal` 切换色圆点、点击 HEX 胶囊复制、点击 `[● 找相似]`；
  3. 验证 `FeedHeader` 与 `DiscoverTab` 的颜色筛选 Chip 展示与清除；
  4. 模拟旧后端未返回 `color_applied` 与断网重试场景。
- **Then**
  1. `fetchPosts` 携带 `color`、`color_threshold`、`sort=color` 请求后端，重复点击预设色或重置后恢复 `color=null` 与原排序；
  2. `DetailModal` 点圆点不误触发找相似或复制，点 HEX 复制，点「找相似」关闭弹窗并切到「发现」页按该色筛选；
  3. `FeedHeader` 与 `DiscoverTab` 清晰展示带色点 Chip 且支持清除；
  4. 旧后端触发轻量升级提示，断网重试保持 `filters.color` 不丢失。

### 场景 9：全套静态检查、构建、类型同步与自动化测试通过
- **Given** 全部代码与对应测试编写完毕
- **When** 运行 `scripts/gen_ts_types.py --check`、后端单测与覆盖率、`web` lint / tsc / test / build（同步到 `static/`）、`mobile` typecheck / test:coverage
- **Then** 全部零错误通过，且在本地真实服务（`127.0.0.1:8765`）端到端验证通过。
