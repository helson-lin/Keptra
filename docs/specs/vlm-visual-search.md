# Spec: 可选 VLM 视觉理解与语义搜索（阶段 3-A）

> **状态**：已通过产品评审修订定稿（Reviewed & Approved）

## 1. 背景与目标

Keptra 当前的全文搜索依赖 SQLite FTS5 trigram 索引，仅索引 `text`、`author_handle`、`author_name`。但大量来自 X、Threads、小红书的视觉灵感与设计推文正文极短（如只有表情符号或「new work」），导致用户后续根本搜不到画面里的主体、风格、构图或文字内容（OCR）。

本功能旨在利用 Keptra 已预留的 `llm_base_url / llm_api_key / llm_model` 配置，接入任意 OpenAI 兼容多模态视觉大模型（云端 API 或局域网 Ollama），以**零额外基础设施（不引入向量库）**的方式实现：

1. **视觉摘要与 OCR 入索引**：将模型生成的双语视觉描述与画面文字持久化到 `posts.visual_caption`，并纳入 SQLite FTS5 trigram 索引，使现有 Web 公开画廊、管理台与移动端搜索框**立即可搜纯图内容**。
2. **防污染的词表优先打标**：默认仅从现有分类/标签词表挑选 0–3 个标签以 `source='vlm'` 写入 `post_tags`，绝不生成海量零散一次性标签污染标签栏，且永不覆盖 `source='manual'` 手动标签。
3. **可控成本、防超时与零宿主机算力压力**：图片在服务端用 Pillow 缩至 `≤ 768px` JPEG，多图推文拼为单张 2×2 缩略拼图（每帖只调 1 次 API）；默认关闭自动分析；批量回填走单实例后台异步任务（防反代/Tunnel 504、防重复扣费、可随时中止）。

---

## 2. 范围与非目标

### In Scope（本期范围）

1. **数据库 Schema v4 迁移（`core/db.py`）**：
   - `posts` 表新增 `visual_caption TEXT DEFAULT ''`、`vlm_analyzed_at TEXT`。
   - 重建 `posts_fts` 虚拟表及 `ai / ad / au` 触发器，纳入 `visual_caption` 并 `rebuild`。
   - `query_posts_rows` 短词（`< 3` 字符）LIKE 回退分支同样匹配 `LOWER(p.visual_caption)`。
   - `upsert_post` 保护已有 `visual_caption` / `vlm_analyzed_at` 不在普通更新或重试中被清空。
2. **VLM 视觉分析模块（新建 `core/vlm.py`）**：
   - 使用标准库 `urllib.request` 调用任意 OpenAI 兼容 `/chat/completions`，显式携带 `User-Agent: Keptra/1.0`。
   - 智能 URL 解析（兼容纯域名、`/v1`、`/v1beta/openai`、`/compatible-mode/v1`、`/api/paas/v4` 及完整 `/chat/completions`）。
   - 图片预处理（Pillow）：单图缩至长边 `≤ 768px` JPEG（quality=80）；多图（2–4+ 张）拼为单张 `768×768` 2×2 拼图；视频优先取封面 `poster_path`（缺失时本地用 `ffmpeg` 抽 1 帧）；支持本地与 R2 临时下载。
   - 健壮输出解析：不强传易报 400 的 `response_format`；强 Prompt + 剥离 Markdown 围栏提取 JSON；遇到非 JSON 纯文本时降级截断保存为 `visual_caption`，不浪费 Token。
   - 多模态连通性探针 `test_vlm_connection`：发送内置 `16×16` 纯色 JPEG + `max_tokens=64`，误填纯文本模型可当场识别报错。
3. **设置项与安全校验（`core/config.py` / `core/schemas.py` / `core/api/settings.py`）**：
   - 复用 `llm_base_url`、`llm_api_key`、`llm_model`，新增：
     - `vlm_auto_analyze: bool = False`
     - `vlm_only_sparse_text: bool = False`
     - `vlm_tag_mode: Literal["existing_only", "allow_new", "off"] = "existing_only"`
   - `GET /api/settings` 脱敏返回 `llm_api_key: "***"`（有值时）并附带 `vlm_configured: bool`。
   - `POST /api/settings/test-llm`：支持用表单草稿或已保存配置探测多模态连通性。
4. **单条分析、自动异步分析与单实例后台批量回填**：
   - 下载完成置 `ready` 后，若 `vlm_auto_analyze=true` 且已配置 VLM，投递到独立单线程队列异步分析，绝不阻塞下载或令任务失败。
   - `POST /api/posts/{post_id}/analyze-visual`：管理台单条分析/重算。
   - `POST /api/posts/analyze-visual-batch`：单实例后台异步批处理，立即返回状态，运行期间防并发重入。
   - `GET /api/posts/analyze-visual-batch/status`：返回运行进度与全库待分析数量 `remaining`。
   - `POST /api/posts/analyze-visual-batch/stop`：优雅中止当前批量任务。
   - 每完成一条通过 SSE 推送 `vlm_batch` 进度事件。
5. **公开画廊隐私边界**：
   - `GET /public/posts` 与 `GET /public/posts/{post_id}` **剥离** `visual_caption` 与 `vlm_analyzed_at`（与 `note` 一致），但 `GET /public/posts?q=...` 照常搜索命中 `visual_caption`。
   - `/api/posts/{id}/download` 与 `/public/posts/{id}/download` 打包的 `tweet.txt` **不混入** `visual_caption`。
   - 仅鉴权管理台接口 `GET /api/posts` 与 `GET /api/posts/{id}` 返回 `visual_caption` 与 `vlm_analyzed_at`。
6. **Web 管理台 UI（`web/`）**：
   - [SettingsPage.tsx](../../web/src/pages/SettingsPage.tsx)：新增「AI 视觉理解（VLM）」可折叠配置卡片，含 Base URL、API Key、Model、标签模式（`existing_only / allow_new / off`）、自动分析开关、仅短文案开关、「测试连接」（支持未保存草稿）、剩余待分析数、实时进度条、「开始批量分析 / 停止」按钮（表单有未保存改动时禁用批量按钮提示先保存）。
   - [PostLightbox.tsx](../../web/src/components/board/PostLightbox.tsx)：展示可折叠的「AI 视觉摘要」与「视觉分析 / 重新分析」按钮。

### Non-Goals（明确不做）

- 不引入本地 CLIP / Embedding 模型或外部向量数据库。
- 不做逐帧视频理解（视频仅分析封面或单帧）。
- 未配置 VLM 时保持零后台消耗、不影响任何现有功能。
- 移动端本期无需新增 VLM 设置页，现有搜索框自动获得纯图语义与 OCR 搜索能力。

---

## 3. 接口与数据结构契约

### 3.1 数据库 Schema v4（`core/db.py`）

- `SCHEMA_VERSION = 4`
- `posts` 表新增列：
  - `visual_caption TEXT DEFAULT ''`
  - `vlm_analyzed_at TEXT`
- Migration 4：
  1. 若 `posts` 缺少 `visual_caption` / `vlm_analyzed_at`，执行 `ALTER TABLE posts ADD COLUMN ...`。
  2. 若 `version < 4` 或 `posts_fts` 缺少 `visual_caption` 列：删除旧 `posts_fts_ai / ad / au` 触发器与旧 `posts_fts` 虚拟表，按新 `FTS_SCHEMA`（`id, text, author_handle, author_name, visual_caption`）重建并执行 `INSERT INTO posts_fts(posts_fts) VALUES('rebuild')`。
- `upsert_post` 保护：SQL `ON CONFLICT(id) DO UPDATE` 中对 `visual_caption` 与 `vlm_analyzed_at` 使用 `CASE WHEN excluded.visual_caption IS NOT NULL THEN excluded.visual_caption ELSE posts.visual_caption END`（同理 `vlm_analyzed_at`），普通元信息更新若不传这两个字段（为 `None`）则保留库中原值。
- 专用写入函数：`update_post_visual_analysis(post_id, visual_caption, analyzed_at)`。
- 孤立 VLM 标签清理：`set_post_tags(..., source="vlm", replace_source=True)` 后，清理不再被任何推文引用且 `kind='vlm'` 的空标签。

### 3.2 `core/vlm.py` 契约

- **URL 解析**：`resolve_chat_completions_url(base_url: str) -> str`
  1. 去除首尾空白和末尾 `/`；协议仅允许 `http` / `https`，否则抛出 `ValueError`。
  2. 路径已以 `/chat/completions` 结尾 → 原样返回。
  3. 路径为空（仅 `scheme://host[:port]`，如 `http://127.0.0.1:11434`）→ 追加 `/v1/chat/completions`。
  4. 路径非空（如 `/v1`、`/v1beta/openai`、`/compatible-mode/v1`、`/api/paas/v4`）→ 追加 `/chat/completions`。
- **配置校验**：`is_vlm_configured(settings: dict) -> bool`
  - `llm_base_url` 合法且 `llm_model` 非空；
  - 若主机非本地回环（`localhost`、`127.0.0.1`、`::1`），同时要求 `llm_api_key` 非空。
- **图片预处理**：`build_vlm_image_jpeg(image_paths: list[Path], max_side: int = 768) -> bytes | None`
  - 1 张图：等比缩放长边 `<= 768px` 转 RGB 输出 JPEG（quality=80）。
  - 2–4+ 张图（取前 4 张）：生成 `768×768` 深色画布 2×2 居中拼图 JPEG（Prompt 注明忽略“拼图/四宫格”构图本身）。
- **提示词与标签防污染**：
  - `vlm_tag_mode = "existing_only"`（默认）：把现有 `tag_rules.json` 分类名 + 已建非系统标签名注入 Prompt，要求只从中选 0–3 个；后端做严格白名单过滤，未在词表中的词不写入 `post_tags`（但仍可保留在 `visual_caption` 关键词中供 FTS5 检索）。
  - `vlm_tag_mode = "allow_new"`：最多允许词表外新增 2 个概念词（长度 2–10，过滤 `SYSTEM_TAGS` 及「拼图/四宫格/截图/图片/照片/视频/image/photo/screenshot/collage」等通用噪音词），单帖总计 `<= 3`。
  - `vlm_tag_mode = "off"`：不写 `post_tags`，仅落 `visual_caption`。
- **非 JSON 降级**：
  - `parse_vlm_response(raw_text)` 先剥离 Markdown 代码块并截取首尾 `{...}` 解析 JSON；
  - 若无法解析为 JSON，将清洗后的原始纯文本截断至 1500 字符作为 `visual_caption` 返回（`tags=[]`），不丢弃已消耗的推理结果。
- **多模态连通测试**：`test_vlm_connection(settings: dict) -> dict`
  - 携带内置 `16×16` 纯色 JPEG data URI + 简短文本指令 + `max_tokens=64`（超时 15s），返回 `{ ok, latency_ms, model, endpoint, message }`；错误消息绝不回显 `llm_api_key`。

### 3.3 HTTP API 契约

1. **`GET /api/settings` & `POST /api/settings`**
   - 扩展设置键：`vlm_auto_analyze`（bool，默认 `False`）、`vlm_only_sparse_text`（bool，默认 `False`）、`vlm_tag_mode`（`existing_only | allow_new | off`，默认 `existing_only`）。
   - `GET /api/settings` 返回 `vlm_configured: bool`，非空 `llm_api_key` 返回 `"***"`。
2. **`POST /api/settings/test-llm`**（需鉴权）
   - Body：`{ llm_base_url?, llm_api_key?, llm_model? }`（缺省或 `"***"` 回退已保存配置）。
   - 返回 `200` + `{ ok: bool, latency_ms: int, model: str, endpoint: str, message: str }`。
3. **`POST /api/posts/{post_id}/analyze-visual`**（需鉴权）
   - `404` 推文不存在；`400` 未配置 VLM 或纯文字无可用图像；`502` 上游请求失败（消息脱敏）。
   - 成功落库 `visual_caption`、`vlm_analyzed_at` 与（按 `vlm_tag_mode`）`source='vlm'` 标签，清理 `PUBLIC_CACHE`，推送 SSE `post:updated`，返回 `Post`。
4. **`POST /api/posts/analyze-visual-batch`**（需鉴权）
   - Body：`{ limit?: int (1..200, default 20), force?: bool (default false), only_sparse_text?: bool | None }`
   - 未配置 VLM 返回 `400`；否则启动单实例后台线程并**立即返回** `{ running, started, total, processed, updated, skipped, failed, remaining, error }`（若已在运行返回 `started: false` 及实时进度）。
5. **`GET /api/posts/analyze-visual-batch/status`**（需鉴权）
   - 返回实时批处理状态与全库待分析数 `remaining`。
6. **`POST /api/posts/analyze-visual-batch/stop`**（需鉴权）
   - 请求优雅中止当前批处理任务，返回当前状态。

### 3.4 DTO 契约同步（`core/schemas.py` + `scripts/gen_ts_types.py`）

- `VlmTagMode = Literal["existing_only", "allow_new", "off"]`
- `Post` 新增：`visual_caption: str | None = None`、`vlm_analyzed_at: str | None = None`
- `Settings` & `SettingsUpdateRequest` 新增：`llm_base_url`、`llm_model`、`vlm_auto_analyze`、`vlm_only_sparse_text`、`vlm_tag_mode`、`vlm_configured`（响应）
- 新增模型：`LlmTestRequest`、`LlmTestResult`、`VisualAnalyzeBatchRequest`、`VisualAnalyzeBatchStatus`

---

## 4. 关键交互与边界条件

1. **公开画廊脱敏**：`GET /public/posts` 与 `GET /public/posts/{id}` 剥离 `visual_caption` 与 `vlm_analyzed_at`，`tweet.txt` 导出也不含 `visual_caption`，但公开搜索 `q` 正常命中。
2. **下载零阻塞**：自动视觉分析在 `jobs.py` 推文 `ready` 后提交至独立单线程 `vlm_worker`，失败仅记日志不影响下载任务状态；`vlm_only_sparse_text=true` 仅对去 URL/@mention 后 `< 30` 字符的帖子自动触发。
3. **标签优先级保护**：`manual > vlm > auto`；写入 `source='vlm'` 时不覆盖 `source='manual'`，重跑规则归类 `retag` 只替换 `source='auto'` 不影响 `vlm` 与 `manual`。
4. **设置页防呆**：VLM 配置有未保存改动时，「测试连接」使用草稿实时探测，但「开始批量分析」禁用并提示先保存设置。
5. **敏感信息保护**：所有错误日志、SSE 与 HTTP 响应均剥离或绝不回显 `llm_api_key`。

---

## 5. BDD 验收场景（Given / When / Then）

### 场景 1：Schema v4 迁移、FTS5 视觉检索与公开接口脱敏
- **Given** v3 旧库中存在一条无正文（`text=""`）的图片推文 Post A
- **When** 执行 `db.init_db()` 升级到 v4，写入 `visual_caption="深色玻璃态仪表盘 UI\ndark glassmorphism dashboard\nOCR: Revenue 99K"`，随后请求 `GET /public/posts?q=仪表盘`、`GET /public/posts?q=glassmorphism`、`GET /public/posts?q=Revenue`、`GET /public/posts?q=玻璃`、`GET /public/posts/post_a`、`GET /api/posts/post_a` 及下载 ZIP 检查 `tweet.txt`
- **Then**
  - `PRAGMA user_version == 4`，中文、英文、OCR 及 2 字短词均命中 Post A；
  - `/public/posts` 与 `/public/posts/post_a` 响应**不包含** `visual_caption` 与 `vlm_analyzed_at`；
  - `/api/posts/post_a` 正常返回 `visual_caption` 与 `vlm_analyzed_at`；
  - 下载 ZIP 中的 `tweet.txt` 不含 `visual_caption`。

### 场景 2：`upsert_post` 保护已有视觉分析字段
- **Given** Post A 已有非空 `visual_caption` 与 `vlm_analyzed_at`
- **When** 调用 `db.upsert_post({"id": "post_a", "url": ..., "text": "updated", "status": "ready"})`（不传视觉字段）
- **Then** Post A 的 `visual_caption` 与 `vlm_analyzed_at` 保持原值不被清空。

### 场景 3：单图与多图 2×2 拼图预处理
- **Given** 1 张 `2400×1600` 大图与一组 5 张图片
- **When** 分别调用 `build_vlm_image_jpeg`
- **Then** 单图输出合法 JPEG 且长边 `<= 768px`；5 张图合成为单张 `768×768` JPEG。

### 场景 4：URL 智能拼接、本地 Ollama 免 Key 与非 JSON 响应降级
- **Given** 四种 Base URL（`http://127.0.0.1:11434`、`https://api.openai.com/v1`、`https://generativelanguage.googleapis.com/v1beta/openai`、`https://example.com/v1/chat/completions`）及模拟非 JSON 纯文本响应
- **When** 调用 `resolve_chat_completions_url`、`is_vlm_configured` 与 `parse_vlm_response`
- **Then**
  - 四种 URL 均正确拼接目标 endpoint；
  - 无 API Key 仅对 `localhost/127.0.0.1/::1` 放行，公网地址无 Key 返回 `False`；
  - 非 JSON 纯文本降级保留为 `visual_caption` 且 `tags == []`，不丢弃结果。

### 场景 5：单条分析、标签防污染（`existing_only / allow_new / off`）与手动标签保护
- **Given** 已配置 VLM，Post B 已有手动标签 `收藏` 与本地图片，模拟 VLM 返回 `tags=["设计", "赛博朋克暗黑卡片", "拼图"]`
- **When**
  1. `vlm_tag_mode="existing_only"` 调用 `POST /api/posts/post_b/analyze-visual`
  2. `vlm_tag_mode="allow_new"` 调用 `POST /api/posts/post_b/analyze-visual`
  3. `vlm_tag_mode="off"` 调用 `POST /api/posts/post_b/analyze-visual`
- **Then**
  1. `existing_only` 仅写入已有分类 `设计` 并保留手动标签 `收藏`，不新建 `赛博朋克暗黑卡片` 或 `拼图`；
  2. `allow_new` 允许有效短新词且过滤通用噪音词 `拼图`，仍保留手动标签 `收藏`；
  3. `off` 清空 `source='vlm'` 标签且清理孤立 0 帖 VLM 标签，保留手动标签 `收藏` 与 `visual_caption`。

### 场景 6：未配置 / 纯文字 / 上游报错与多模态测试探针
- **Given** 未配置 VLM、纯文字帖 Post C、以及模拟上游拒绝图片或返回 500（响应含密钥原文）
- **When** 调用 `POST /api/posts/{id}/analyze-visual` 与 `POST /api/settings/test-llm`
- **Then**
  - 未配置与纯文字均返回 `400`；上游失败返回 `502` 且消息脱敏不含 API Key；
  - `POST /api/settings/test-llm` 发送带 `image_url` 的探针请求，成功返回 `{ ok: true, latency_ms, model, endpoint }`，纯文本模型拒图时返回 `{ ok: false }` 且不含 API Key。

### 场景 7：批量回填异步化、防重入、可中止与幂等跳过
- **Given** 库中有 4 条带图推文（1 条已分析、1 条图片损坏、2 条待分析）
- **When**
  1. 调用 `POST /api/posts/analyze-visual-batch`（`limit=10, force=false`）
  2. 在运行期间并发再调一次 `POST /api/posts/analyze-visual-batch`
  3. 查询 `GET /api/posts/analyze-visual-batch/status` 并测试 `POST /api/posts/analyze-visual-batch/stop`
- **Then**
  - 首次调用立即返回 `started: true`，运行中重入返回 `started: false`；
  - 完成后已分析项不重复消耗 Token，损坏项计入 `skipped/failed` 不中断其余条目，`remaining` 准确更新；
  - `/stop` 能优雅中止任务并保留已完成条目。

### 场景 8：设置脱敏保存与入库自动异步分析不阻塞下载
- **Given** 保存 `llm_api_key="sk-secret-123"`、`vlm_auto_analyze=true`、`vlm_only_sparse_text=true`
- **When** 调用 `GET /api/settings` 再回传 `"***"` 保存，并运行 `JobRunner._run` 下载一条短文案与一条长文案推文（模拟 VLM 抛异常）
- **Then**
  - 密钥保持原值不被 `"***"` 覆盖；
  - 下载任务立刻 `done`、`post.status == "ready"`，VLM 异常不影响下载；长文案推文因短文案开关被跳过。

### 场景 9：Web 设置页与灯箱 UI 及全套检查与真实服务验收
- **Given** Web 管理台已完成设置页 VLM 卡片与灯箱视觉摘要/单条分析接入
- **When** 运行 `gen_ts_types.py --check`、后端单测与 85% 覆盖率门禁、`web` lint/test/build（同步至 `static/`）、`mobile` typecheck/test，并重启本地服务端到端校验
- **Then** 全部零错误通过，本地服务接口与最新前端验证通过。
