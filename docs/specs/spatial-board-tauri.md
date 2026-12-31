# Spec: Keptra 空间画板重构与 Tauri 桌面客户端（Web + Tauri）

> **状态**：已确认（Approved）
> **交互设计稿**：[spatial-redesign-mockup.html](../../design/spatial-redesign-mockup.html)

## 1. 背景与目标

Keptra 现有的 Web 管理台以传统顶部导航 + 卡片瀑布流为主，适合基础浏览与检索，但在高频「视觉灵感整理与拆解」场景下存在三个体验瓶颈：

1. **视觉噪音偏多**：卡片下方常驻作者/标题/标签栏，且顶部导航与筛选栏占去较高垂直空间，削弱了视觉画板本身的沉浸感。
2. **缺少空间浏览与思维整理维度**：仅有线性瀑布流与列表，无法按空间聚簇归类（自由画布），也缺少沉浸式纵深漫游体验。
3. **详情批注颗粒度粗**：当前仅有整条推文级纯文本 `note`，无法像设计评审一样在图片具体局部打点、框选或划波浪线并联动右侧笔记，也缺少桌面原生窗口/托盘/快捷键体验。

本规格定义 **Web + Tauri 稳步落地** 的全套重构方案，在保持现有 FastAPI + SQLite + R2 后端架构与公开画廊兼容的前提下，分 4 期交付：

- **Phase 1**：极简空间桌面壳 + 瀑布流精修 + 软删除回收站 + 详情页「图文区域标注」与「发给我的 AI」。
- **Phase 2**：`Depth` 3D Z 轴纵深空间浏览视图。
- **Phase 3**：`Canvas` 无限画布（自由拖拽、色系/标签自动聚类、画布自由文本便签）。
- **Phase 4**：Tauri v2 桌面端外壳（`desktop/`），复用 `web/` 产物，支持远程服务器（NAS / VPS / CF Tunnel）连接、原生窗口拖拽、系统托盘与快捷入库。

---

## 2. 范围与非目标

### In Scope（规划范围）

1. **数据库 Schema v5 迁移（`core/db.py`）**：
   - `posts` 新增 `deleted_at TEXT`（软删除时间戳，默认 `NULL`）。
   - 新增 `media_annotations` 表：持久化图片局部坐标标注（`pin` / `rect` / `wave`）。
   - 新增 `canvas_nodes` 与 `canvas_notes` 表：持久化画布卡片位置与自由文本便签。
2. **后端 API 扩展（`core/api/`、`core/schemas.py`、`core/services/`）**：
   - 软删除回收站：`DELETE /api/posts/{id}` 默认软删除，`?permanent=true` 彻底删除；
     新增 `POST /api/posts/{id}/restore` 与 `POST /api/posts/trash/empty`；
     `GET /api/posts` 支持 `deleted=exclude|only` 及 `since=today`（今日入库快捷筛选）。
   - 图文区域标注 CRUD：`GET/POST /api/posts/{id}/annotations`、`PATCH/DELETE /api/posts/{id}/annotations/{ann_id}`。
   - 空间画布 API：`GET /api/canvas`、`PUT /api/canvas/nodes`、`POST/PATCH/DELETE /api/canvas/notes`。
   - 同步运行 `scripts/gen_ts_types.py` 更新 `web/src/lib/api-types.generated.ts`。
3. **Web 端重构（`web/`）**：
   - 遵循 [UI 精修规范文档](../ui-refinement-guide.md)（4/8px 间距阶梯、同心圆角、统一垂直对齐轴线、Light/Dark 双主题验证）。
   - 左侧悬浮毛玻璃侧边栏（今日入库、全部收藏、视觉品味、标签合集、插件连接态、最近删除、任务与设置入口；移动端自适应抽屉）。
   - 顶部紧凑上下文栏（问候 + 今日新增叠片 + `Grid | Canvas | Depth` 分段切换器）与底部悬浮搜索/筛选胶囊（`⌘K`/`Ctrl+K`、颜色筛选、平台与比例筛选）。
   - `PostLightbox` 升级为左右双栏图文标注视图：左侧多图竖向浏览 + SVG 归一化坐标标注层；
     右侧总评笔记 + 局部批注列表（hover/click 双向联动高亮）+ 主色板 + VLM 摘要 + 「发给我的 AI」一键复制结构化 Markdown。
   - `DepthView`（Phase 2）与 `CanvasView`（Phase 3）高性能视口裁剪视图。
4. **Tauri v2 桌面端（`desktop/`，Phase 4）**：
   - 复用 `web/dist` 构建产物，不维护第二套前端 UI。
   - 支持配置远程后端地址（如本地 8765、NAS、CF Tunnel 域名）与 API Bearer Token / 登录态持久连接。
   - 桌面原生集成：自定义可拖拽标题栏（macOS overlay / Windows custom frame）、系统托盘、剪贴板一键入库、全局唤起快捷键。

### Non-Goals（明确不做）

- 不重写或替换 `mobile/`（Expo / RN），不引入 NSH 等第三套 UI 框架。
- 不修改现有公开画廊（`/public/*`）的隐私边界：公开画廊**绝不暴露** `media_annotations`、`canvas_notes`、`note` 或软删除推文。
- 不引入外部向量数据库做视觉聚类；Phase 3 自动聚类优先基于现有主色板 `swatches`（色相/明度）与标签分组实现。
- 不在视频逐帧时间轴上做动态追踪标注（图片支持精确坐标标注；视频标注锚定在封面帧 `media_position`）。

---

## 3. 接口与数据结构契约

### 3.1 数据库 Schema v5（`core/db.py`）

- `SCHEMA_VERSION = 5`
- `posts` 新增列：`deleted_at TEXT`（索引 `idx_posts_deleted ON posts(deleted_at)`）。
- 新增表：

```sql
CREATE TABLE IF NOT EXISTS media_annotations (
    id             TEXT PRIMARY KEY,
    post_id        TEXT NOT NULL,
    media_position INTEGER NOT NULL DEFAULT 0,
    shape          TEXT NOT NULL DEFAULT 'pin',   -- 'pin' | 'rect' | 'wave'
    x              REAL NOT NULL,                 -- 归一化 [0.0, 1.0]
    y              REAL NOT NULL,                 -- 归一化 [0.0, 1.0]
    w              REAL NOT NULL DEFAULT 0.0,     -- rect/wave 宽度 [0.0, 1.0]
    h              REAL NOT NULL DEFAULT 0.0,     -- rect 高度 [0.0, 1.0]
    text           TEXT NOT NULL DEFAULT '',
    color          TEXT DEFAULT '#ffffff',
    created_at     TEXT NOT NULL,
    updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_media_annotations_post
    ON media_annotations(post_id, media_position, created_at);

CREATE TABLE IF NOT EXISTS canvas_nodes (
    board_key   TEXT NOT NULL DEFAULT 'all',
    post_id     TEXT NOT NULL,
    x           REAL NOT NULL,
    y           REAL NOT NULL,
    z_index     INTEGER NOT NULL DEFAULT 0,
    updated_at  TEXT NOT NULL,
    PRIMARY KEY (board_key, post_id)
);

CREATE TABLE IF NOT EXISTS canvas_notes (
    id          TEXT PRIMARY KEY,
    board_key   TEXT NOT NULL DEFAULT 'all',
    x           REAL NOT NULL,
    y           REAL NOT NULL,
    text        TEXT NOT NULL DEFAULT '',
    color       TEXT DEFAULT '#ffffff',
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_canvas_notes_board
    ON canvas_notes(board_key, created_at);
```

- 级联清理：当推文执行**彻底删除**（`permanent=true`）时，同步删除对应 `media_annotations`、`canvas_nodes`、`post_tags`、
  `media` 及媒体文件；软删除仅置 `posts.deleted_at = now_iso()`，保留所有标注与画布坐标以便恢复。

### 3.2 REST API 契约

#### 3.2.1 列表筛选与软删除回收站（Phase 1）

- `GET /api/posts` 新增可选查询参数：
  - `deleted: Literal["exclude", "only"] = "exclude"`（默认排除已删除；`only` 用于回收站视图）。
  - `since: Literal["today", "7d"] | None = None`（按 `added_at` 过滤「今日入库」或「近 7 天」）。
- 响应中每条 `Post` 新增可选字段：`deleted_at: str | None = None`、`annotation_count: int = 0`。
- `DELETE /api/posts/{post_id}`：
  - 默认（`permanent=false`）执行软删除，返回 `{"deleted": true, "soft": true, "id": post_id}`。
  - 传入 `?permanent=true` 执行物理删除并清理文件与关联表，返回 `{"deleted": true, "soft": false, "id": post_id}`。
- `POST /api/posts/{post_id}/restore`：将 `deleted_at` 置 `NULL`，返回恢复后的 `Post`。
- `POST /api/posts/trash/empty`：物理清空所有 `deleted_at IS NOT NULL` 的推文，返回 `{"purged": count}`。

#### 3.2.2 图文区域标注 API（Phase 1）

- `GET /api/posts/{post_id}/annotations` → `{"annotations": MediaAnnotation[]}`
- `POST /api/posts/{post_id}/annotations`：
  - 请求体：`{ media_position: int >= 0, shape: "pin" | "rect" | "wave", x: float [0,1], y: float [0,1],`
    `w?: float [0,1], h?: float [0,1], text: str, color?: str }`
  - 校验：`x + w <= 1.001`、`y + h <= 1.001`（自动 clamp 到 `[0, 1]`）；`text` 允许创建时为空以便先画后填，编辑时最大 1000 字符。
  - 返回：`201` + 创建后的 `MediaAnnotation`。
- `PATCH /api/posts/{post_id}/annotations/{ann_id}`：更新坐标、形状、颜色或文本，返回更新后的 `MediaAnnotation`。
- `DELETE /api/posts/{post_id}/annotations/{ann_id}`：删除单条标注，返回 `{"deleted": true, "id": ann_id}`。

#### 3.2.3 无限画布 API（Phase 3）

- `GET /api/canvas?board_key=all` → `{"board_key": str, "nodes": CanvasNode[], "notes": CanvasNote[]}`
- `PUT /api/canvas/nodes`：批量 upsert 节点坐标 `{ board_key: str, nodes: [{ post_id, x, y, z_index? }] }`
  （单次最多 500 条），返回 `{"updated": count}`。
- `POST /api/canvas/notes` / `PATCH /api/canvas/notes/{note_id}` / `DELETE /api/canvas/notes/{note_id}`：画布自由文本便签 CRUD。

### 3.3 前端与 Tauri 通信契约（Phase 4）

- `web/src/lib/api.ts` 抽象 `API_BASE`：
  - 浏览器同源部署时保持 `""`（相对路径 + Cookie 鉴权，100% 向后兼容）。
  - Tauri 桌面运行时（检测 `window.__TAURI_INTERNALS__`）读取持久化配置中的 `serverUrl` 与 `apiToken`（请求头附带 `Authorization: Bearer <token>`）。
- Tauri 端开启独立 CORS/HTTP 权限与系统托盘菜单，不修改后端鉴权安全模型。

---

## 4. 关键交互与边界约定

### 4.1 视觉规范与降噪边界（Phase 1）

- **同心圆角阶梯**：悬浮侧栏 `16px`（内边距 `8px` → 选中项 `8px`）、网格卡片 `14px`、分段切换器 `10px`（内边距 `3px` → 选中 Tab `7px`）。
- **卡片极简展示**：Grid 模式下卡片默认以媒体铺满，不展示冗余外框与多行正文；仅有标注时在右上角展示轻量标注数胶囊，hover 时浮现轻量作者/来源信息与快捷删除。
- **侧栏导航映射**：
  - `今日入库` → `since=today`
  - `全部收藏` → 默认全量
  - `合集 · Folders` → 映射现有用户标签（`tags`），点击按标签过滤，保留标签页与任务/设置完整入口
  - `最近删除` → `deleted=only`（支持单条恢复、永久删除、清空回收站）
- **桌面侧栏收起与分组折叠**：
  - 桌面端（`>= 1024px`）侧边栏品牌区右侧提供克制的收起按钮（细描边 + 同心圆角 `7px`），支持点击或快捷键
    `⌘\` / `Ctrl+\` 切换整体收起态并持久化于 `localStorage`（`keptra.sidebar.collapsed`）；收起后主舞台平滑
    扩展至全宽（`lg:pl-0`），底部悬浮搜索胶囊自动居中至视口中心（`lg:left-1/2`），顶部栏最左侧浮现展开按钮。
  - 侧边栏 `合集 · Folders` 分组标题支持点击折叠/展开（轻量 chevron 旋转指示 + `aria-expanded`，状态持久化于
    `localStorage` `keptra.sidebar.foldersCollapsed`），右侧 `+` 管理标签按钮独立可用，收起时底部菜单保持贴底。
- **窄屏响应式**：视口 `< 1024px` 时悬浮侧边栏收起为左上角菜单抽屉，底部搜索胶囊自适应留出安全边距；详情双栏在 `< 768px` 时切换为「上图下笔记」纵向堆叠。

### 4.2 图文区域标注交互（Phase 1）

- **三种标注工具**：
  - `Pin（图钉）`：在图片任意位置单击落点，右侧立即新增一条聚焦输入框。
  - `Rect（框选）`：按住拖拽拉出归一化矩形区域，松手后在右侧聚焦输入批注。
  - `Wave（波浪线）`：按住水平拖拽拉出波浪强调线（适合标注分割线/标题排版）。
- **双向联动高亮**：
  - 鼠标悬停或点击右侧某条批注 → 左侧自动滚动至对应 `media_position` 图片并高亮该标注图形（其余标注降透明至 `0.25`）。
  - 鼠标悬停或点击左侧图片标注图形 → 右侧对应批注卡片高亮并滚动可见。
- **发给我的 AI（Share with your AI）**：
  - 一键生成包含「原帖链接、作者、原文、VLM 摘要、总评 `note`、全部局部标注（附坐标区域与批注文本）、主色板 HEX」的结构化 Markdown，复制到剪贴板并弹出 Toast 提示。

### 4.3 `Depth` 3D 纵深视图（Phase 2）

- 卡片按时间/排序沿 Z 轴阶梯排布（螺旋或散点防遮挡算法），滚轮/触控板/底部滑块平滑推进或后退。
- **性能保护**：仅挂载当前 Z 焦点前后 `±24` 张卡片到 DOM；超出焦距的卡片随距离线性增加 `blur`（上限 `6px`）并降低 `opacity`。
- **无障碍降级**：系统开启 `prefers-reduced-motion: reduce` 时禁用 3D 透视与模糊滤镜，退化为平滑缩放卡片流。
- 点击任意卡片打开详情，关闭详情后精确保持关闭前的 Z 轴偏移位置。

### 4.4 `Canvas` 无限画布（Phase 3）

- 支持空格+拖拽或空白处拖拽平移、滚轮/双指/右下角 `−/+` 缩放（`35%–200%`）。
- 未持久化坐标的推文按**自动布局策略**生成初始坐标（支持切换「按主色板色相聚簇」或「按标签聚簇」）；拖拽任意卡片后通过 `PUT /api/canvas/nodes` 防抖（`400ms`）持久化。
- 双击画布空白处可在当前画布坐标创建自由文本便签，支持失焦自动保存与删除。

### 4.5 P0 + P1 视觉质感与空间动效精修

- **Grid 卡片降噪与光影收敛（P0）**：
  - 视频卡片播放按钮改为自适应液态玻璃圆环（`36px`、`bg-black/35 backdrop-blur-md ring-1 ring-white/25`），
    hover 预览播放时平滑淡出，不再用实心白球遮挡画面焦点。
  - 多图卡片静息态隐藏黑底 `1/N` 文字角标，改为底部/左上极克制圆点指示；hover 或聚焦时浮现 `1 / N` 计数与左右切换。
  - Dark 模式下卡片统一加 `ring-1 ring-inset ring-white/[0.08]`，浅色图片默认微压亮度（`brightness-[0.96]`，hover 恢复 `1.0`）。
  - 顶栏与底栏下方各增加无硬分割线的渐隐羽化遮罩（Top / Bottom Scrim），滚动穿过时文字与图片不穿帮。
- **Detail 双栏编辑感去噪与工具解耦（P0）**：
  - 右侧总评改为无边框大字号编辑标题输入框（聚焦时微亮底色，失焦或 `⌘/Ctrl+Enter` 自动保存，去掉沉重外框与冗余状态文案）。
  - 局部标注列表**去除机器坐标百分比展示**，仅展示形状图标、批注文本与多图时的极轻 `图 N` 徽标（坐标仍保留在 `title` 与导出 Markdown 中）。
  - 推文原文、标签编辑、VLM 摘要与统计元信息收进可折叠的「详情与元信息」区块；「重新归类 / 视觉分析 / 删除」收纳至顶部更多菜单 `···`，
    底部仅保留色板圆点与「发给我的 AI」胶囊。
  - 左侧解除底部双胶囊重叠：将 `浏览 | 图钉 | 框选 | 波浪线` 标注工具条提升至顶部工具栏居中位置，底部仅留唯一的多图缩略图切换条。
- **Depth 3D 疏朗纵深、惯性阻尼与极简 HUD（P1）**：
  - 增大黄金角螺旋外扩分布，中心视野留出空气感走廊，避免远景卡片在中心堆叠糊成灰块。
  - 滚轮/触控板推进增加平滑弹簧插值阻尼（`requestAnimationFrame` lerp，遵循 `prefers-reduced-motion: reduce` 直达目标），
    加入微弱鼠标位置视差（`±2°`）；鼠标悬停中景卡片时柔和去模糊并微抬放大。
  - 精简 HUD：移除常驻底部教学提示（首次进入淡显 2.5s 后淡出），焦点计数与作者收敛到轻盈顶部胶囊。
- **空间连续性动效与快捷视图切换（P1）**：
  - 使用 `motion` 为卡片打开 `PostLightbox` 增加源自点击卡片位置（`DOMRect`）的弹性展开过渡，右侧笔记栏微延迟滑入；
    `Grid / Canvas / Depth` 视图切换增加平滑交叉渐入与微位移；支持键盘 `1 / 2 / 3` 快速切三视图（非输入态）。

### 4.6 P2 情绪板生产力与桌面交互闭环

- **Canvas 有机情绪板与无框旁注**：
  - `getCardSize` 依据横图/方图/竖图真实宽高比分配差异化宽度与高度，按有机错落节奏紧凑排布各色系/标签簇，
    保持两两零重叠。
  - 双击画布空白处创建的自由文字便签默认呈**无框画册旁注**形态（透明无外框），仅在 hover、编辑或内容为空时浮现
    极轻底框、拖拽手柄与删除按钮。
  - 支持空白处框选多选（工具栏切换框选模式或按住 `Shift` 拖拽空白处），拖动任意选中卡片同步平移全部选中项并批量
    持久化至 `PUT /api/canvas/nodes`；按 `Esc` 或点击空白清除多选。
  - 新增「适应全画布（Fit to Screen）」按钮及 `Cmd/Ctrl + 0` 快捷键，自动计算所有卡片与便签包围盒并居中缩放适配当前视口。
- **侧栏拖拽归类与边缘悬停窥视（Edge Peek）**：
  - Grid 卡片支持拖拽（携带 `application/x-keptra-post-id`）；拖至侧栏任意标签合集松手立即追加该标签，
    拖至「最近删除」松手立即执行软删除并弹 Toast。
  - 桌面端侧栏收起态（`sidebarCollapsed = true`）下，窗口最左边缘 `14px` 提供不可见热区；鼠标移入或拖拽卡片贴近
    左边缘时，侧栏以悬浮玻璃抽屉形态平滑滑出窥视，移出后短延迟自动收回。
- **全局拖拽链接入库**：
  - 从外部拖入合法 X / Threads / 小红书链接至窗口任意位置时，弹出全屏磨砂拖拽接收浮层，松手后调用 `POST /api/download`
    提交入库并弹 Toast（内部卡片拖拽不误触发入库浮层）。

---

## 5. BDD 验收场景（Given / When / Then）

### Phase 1：空间桌面壳、软删除与图文区域标注

#### Scenario 1.1：软删除与回收站恢复

- **Given** 用户已登录管理台且存在一条 `status='ready'` 的推文 `P1`（附带 1 条局部标注）
- **When** 用户在画板中删除 `P1`（默认软删除）
- **Then** `P1` 立即从「全部收藏」与公开画廊 `/public/posts` 中消失，且出现在侧边栏「最近删除」列表中
- **When** 用户在「最近删除」中点击恢复 `P1`
- **Then** `P1` 重新回到「全部收藏」，且原有的 `note` 与局部标注完整保留

#### Scenario 1.2：彻底删除级联清理

- **Given** 推文 `P1` 处于「最近删除」状态并拥有 `media_annotations` 记录
- **When** 用户在「最近删除」中确认永久删除 `P1`（`DELETE /api/posts/{id}?permanent=true`）
- **Then** `posts` 中 `P1` 被物理删除，关联的 `media_annotations` 与 `canvas_nodes` 记录同时被清除

#### Scenario 1.3：创建与编辑图片局部标注（Pin / Rect / Wave）

- **Given** 用户打开包含 2 张图片的推文详情页
- **When** 用户选择 `Rect` 工具在第 1 张图 `(0.2, 0.3)` 到 `(0.6, 0.5)` 拖出框选并输入「双维度柱状图」后保存
- **Then** `POST /api/posts/{id}/annotations` 返回 201，刷新页面后该框选仍准确渲染在图片相对位置（无论窗口如何缩放）

#### Scenario 1.4：图文标注双向高亮联动

- **Given** 某推文详情页已有 2 条不同位置的局部标注 `A1` 与 `A2`
- **When** 用户鼠标悬停在右侧笔记列表中的 `A2`
- **Then** 左侧图片上的 `A2` 图形进入高亮态，`A1` 降低透明度；反向点击左侧 `A1` 时右侧 `A1` 笔记进入激活态

#### Scenario 1.5：发给我的 AI 与公开画廊隐私隔离

- **Given** 推文 `P1` 已有总评 `note` 与 2 条局部标注
- **When** 用户点击详情页「发给我的 AI」
- **Then** 剪贴板写入包含原帖元信息、主色板及 2 条局部标注文本的 Markdown
- **When** 未登录访客请求 `GET /public/posts` 与 `GET /public/posts/{id}`
- **Then** 响应不包含 `annotations`、`note` 或任何 `deleted_at` 非空的推文

#### Scenario 1.6：桌面视觉壳与双主题精修验收

- **Given** 在 1440px 桌面端与 390px 移动端分别打开 Light 与 Dark 主题
- **When** 切换侧栏「今日入库 / 全部收藏 / 标签合集 / 最近删除」并使用底部搜索胶囊搜索关键词
- **Then** 列表准确筛选，同心圆角与对齐无错位，窄屏侧栏正确收起为抽屉且无横向溢出

#### Scenario 1.7：侧边栏整体收起/展开与合集分组折叠

- **Given** 用户在 `>= 1024px` 桌面端打开空间看板，左侧悬浮侧边栏处于默认展开态
- **When** 用户点击侧栏 `合集 · Folders` 分组标题
- **Then** 合集标签列表收起、chevron 旋转至折叠态（`aria-expanded="false"`），底部入口保持贴底，刷新后状态保持
  （`keptra.sidebar.foldersCollapsed`）
- **When** 用户点击侧栏品牌行右侧的收起按钮
- **Then** 桌面侧栏平滑隐藏，主舞台扩展至全宽（`padding-left: 0px`），底部搜索胶囊居中至视口 `50%`，顶部栏最左侧
  显示展开侧栏按钮，刷新后收起状态保持（`keptra.sidebar.collapsed`）
- **When** 用户点击顶部栏展开侧栏按钮（或按下 `Ctrl+\` / `⌘\` 快捷键）
- **Then** 左侧悬浮侧边栏恢复展开，Grid / Canvas / Depth 三种视图下均无布局错位或控制台报错

### Phase 2：`Depth` 3D 纵深视图

#### Scenario 2.1：Grid 与 Depth 视图切换及 Z 轴穿梭

- **Given** 看板中有至少 15 条推文
- **When** 用户点击右上角分段控件切换到 `Depth` 并滚动鼠标滚轮（或拖动 Z 轴滑块）
- **Then** 卡片沿 Z 轴平滑推进/后退，近焦点卡片清晰锐利、远离焦点卡片自动模糊淡出，且 DOM 中同时渲染的卡片数受视口窗口限制

#### Scenario 2.2：Depth 点击进详情并保持深度位置

- **Given** 用户在 `Depth` 视图中将 Z 轴推进到 `+120` 并点击某张焦点卡片
- **When** 详情页打开后再关闭返回
- **Then** 视图停留在 `Depth` 且 Z 轴位置仍保持在 `+120`

### Phase 3：`Canvas` 无限画布

#### Scenario 3.1：卡片自由拖拽与坐标持久化

- **Given** 用户切换到 `Canvas` 视图
- **When** 用户拖动推文 `P1` 到新坐标 `(320, 180)` 并松手等待防抖保存
- **Then** `PUT /api/canvas/nodes` 成功返回，刷新页面重新进入 `Canvas` 后 `P1` 仍位于 `(320, 180)`

#### Scenario 3.2：画布自由文本便签与缩放平移

- **Given** 用户处于 `Canvas` 视图
- **When** 用户双击空白处输入「Clean UI 参考」并点击缩放控件将画布缩放到 `125%`
- **Then** 便签通过 `POST /api/canvas/notes` 持久化，刷新后仍在原相对坐标可见，且缩放/平移过程无错位

### Phase 4：Tauri v2 桌面端外壳

#### Scenario 4.1：连接远程 Keptra 服务并正常鉴权

- **Given** Tauri 桌面端首次启动，本地无已配置服务地址
- **When** 用户输入远程 Keptra 地址（如 `https://keptra.example.com`）与有效 API Token 并保存
- **Then** 桌面端复用 `web/dist` 界面成功拉取看板数据，且在应用重启后自动恢复连接

#### Scenario 4.2：桌面托盘与剪贴板快捷入库

- **Given** Tauri 桌面端运行中且系统剪贴板包含一条合法的 X / Threads / 小红书链接
- **When** 用户点击系统托盘「快捷入库剪贴板链接」
- **Then** 桌面端调用 `POST /api/download` 提交入库任务并弹出成功提示

### Phase 5：P0 + P1 视觉质感与空间动效精修

#### Scenario 5.1：Grid 卡片降噪、玻璃播放钮与渐隐羽化遮罩

- **Given** 用户在 1440px 桌面端（Light 与 Dark 主题）浏览包含多图与视频的瀑布流
- **When** 页面处于静息态（未悬停卡片）并向下滚动看板
- **Then** 多图卡片不常驻显示黑底 `1/N` 文字角标（悬停后浮现），视频卡片显示半透明玻璃播放环而非实心白球，
  顶栏存在渐隐羽化遮罩防止文字与滚动图片穿帮

#### Scenario 5.2：Detail 右侧编辑去噪与左侧底栏解耦

- **Given** 用户打开包含多图与 2 条局部标注的推文详情页
- **When** 观察左右两栏布局并悬停右侧局部标注
- **Then** 右侧标注行不再展示 `(x%, y%)` 坐标机器码，总评为无边框标题式编辑器，正文/VLM/元信息默认折叠收纳，
  顶部 `···` 菜单包含重新归类/视觉分析/删除；左侧标注工具条与底部多图缩略条分离不重叠，双向高亮联动仍完全生效

#### Scenario 5.3：Depth 疏朗纵深、惯性阻尼与中景悬停对焦

- **Given** 看板有至少 15 条推文且处于 `Depth` 视图
- **When** 用户滚动鼠标滚轮推进 Z 轴，并将鼠标悬停在某张中景模糊卡片上
- **Then** Z 轴平滑推进（开启 `prefers-reduced-motion: reduce` 时跳过缓动与模糊），中景卡片悬停时立即去模糊并微抬放大，
  无常驻左下角静态教学条占位

#### Scenario 5.4：卡片至详情弹性展开与 `1 / 2 / 3` 视图快捷键

- **Given** 用户在看板处于非输入聚焦态
- **When** 用户依次按下键盘 `2`、`3`、`1` 并点击某张卡片打开详情页
- **Then** 视图依次平滑切换至 `Canvas`、`Depth`、`Grid`，点击卡片时详情主图带弹性入场动画打开，按 `Esc` 正常关闭且无控制台错误

### Phase 6：P2 情绪板生产力与桌面交互闭环

#### Scenario 6.1：Canvas 有机比例聚类、无框画册旁注与一键适应视图

- **Given** 用户进入包含多张不同宽高比推文的 `Canvas` 视图
- **When** 点击「按色系聚簇」、双击空白处写入旁注「Clean UI」后失焦，再点击「适应视图」（或按 `Ctrl+0`）
- **Then** 横图/方图/竖图呈现真实比例零重叠排布，失焦后的旁注呈无边框透明排版态，适应视图后所有内容完整居中落入当前视口

#### Scenario 6.2：Canvas 框选多选与批量拖拽持久化

- **Given** 用户在 `Canvas` 视图中按住 `Shift`（或切换至框选工具）拖拽拉出覆盖至少 2 张卡片的矩形选区
- **When** 松手完成多选，并拖动其中任意 1 张被选中卡片位移 `(80, 60)`
- **Then** 全部被选中的卡片同步移动相同增量并通过 `PUT /api/canvas/nodes` 批量保存，刷新后均保持新位置

#### Scenario 6.3：侧栏收起态左边缘悬停窥视（Edge Peek）与拖拽卡片归类

- **Given** 桌面端侧栏处于收起态（`sidebarCollapsed = true`）
- **When** 用户将鼠标移至窗口最左边缘 `14px` 热区
- **Then** 侧边栏以悬浮玻璃抽屉形态平滑滑出（`data-sidebar-peeking="true"`），移开鼠标后自动收回
- **When** 用户在 Grid 中将一张卡片拖拽至侧栏某个标签合集松手
- **Then** 系统为该推文追加对应标签并弹出成功提示，卡片不误触发全局链接入库浮层

#### Scenario 6.4：全局拖拽外部链接入库

- **Given** 用户处于 Keptra 管理台看板页
- **When** 将一条合法的 X / Threads / 小红书链接拖入浏览器窗口并松手
- **Then** 拖拽过程中显示磨砂入库浮层，松手后自动调用 `POST /api/download` 提交入库任务并弹 Toast 反馈

---

## 6. 交付计划与检查清单

| 阶段 | 交付内容 | 自动化验证 |
| :--- | :--- | :--- |
| **Phase 1** | Schema v5 迁移 + 回收站/标注 API + 极简空间桌面壳 + 双栏图文标注详情页 | `python3 -m unittest`、`npx tsc -b`、`npm run lint`、`npm test`、重跑 `design:shots` 前后视觉对比 |
| **Phase 2** | `Depth` 3D 纵深空间视图 + 无障碍降级 | 单元测试（布局/视口裁剪逻辑）+ 真实浏览器动效与帧率验证 |
| **Phase 3** | `Canvas` 无限画布 + 聚类初始布局 + 画布便签持久化 | 后端画布 API 集成测试 + 前端拖拽/缩放交互验收 |
| **Phase 4** | `desktop/` Tauri v2 外壳（远端连接、自定义标题栏、托盘、快捷入库） | `cargo check` / `tauri build` 桌面端打包与真机联调 |
