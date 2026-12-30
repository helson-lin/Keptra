"""Optional OpenAI-compatible Vision Language Model (VLM) analysis for semantic search."""
from __future__ import annotations

import base64
import io
import json
import logging
import queue
import re
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

from . import config as core_config, db, events, storage, tagger

logger = logging.getLogger("keptra.vlm")

VLM_MAX_SIDE = 768
VLM_JPEG_QUALITY = 80
VLM_MAX_CAPTION_LEN = 1500
VLM_SPARSE_TEXT_LIMIT = 30
VLM_REQUEST_TIMEOUT = 45
VLM_TEST_TIMEOUT = 15
VLM_USER_AGENT = "Keptra/1.0"

_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
_CODE_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)\s*```", re.DOTALL | re.IGNORECASE)

_SYSTEM_TAG_BLACKLIST = {
    "视频", "长视频", "短视频", "图片", "纯文字", "多图", "gif",
    "中文", "英文", "日文", "韩文", "竖屏", "横屏", "未归类",
    "1080p", "4k", "2k", "720p",
    "拼图", "四宫格", "九宫格", "截图", "照片", "图像", "画面",
    "image", "photo", "picture", "screenshot", "collage", "grid", "video",
}


class VlmError(RuntimeError):
    """Raised when an upstream VLM call fails or returns unusable output."""


class VlmConfigError(ValueError):
    """Raised when VLM configuration is incomplete or invalid."""


def sanitize_error_message(message: str, api_key: str | None = None) -> str:
    """Strip any accidental API key echo from upstream error messages."""
    text = (message or "").strip()
    key = (api_key or "").strip()
    if key and len(key) >= 4 and key in text:
        text = text.replace(key, "***")
    if len(text) > 300:
        text = text[:297] + "..."
    return text


def resolve_chat_completions_url(base_url: str) -> str:
    """Normalize an OpenAI-compatible base URL into its /chat/completions endpoint."""
    raw = (base_url or "").strip().rstrip("/")
    if not raw:
        raise VlmConfigError("请先配置 VLM Base URL")
    parsed = urllib.parse.urlsplit(raw)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise VlmConfigError("VLM Base URL 必须是有效的 http:// 或 https:// 地址")
    path = parsed.path.rstrip("/")
    if path.endswith("/chat/completions"):
        return raw
    if not path:
        return f"{raw}/v1/chat/completions"
    return f"{raw}/chat/completions"


def is_local_endpoint(base_url: str) -> bool:
    try:
        host = (urllib.parse.urlsplit((base_url or "").strip()).hostname or "").lower()
    except Exception:
        return False
    return host in _LOCAL_HOSTS


def is_vlm_configured(settings: dict[str, Any] | None = None) -> bool:
    cfg = settings if settings is not None else core_config.load_settings()
    base_url = str(cfg.get("llm_base_url") or "").strip()
    model = str(cfg.get("llm_model") or "").strip()
    api_key = str(cfg.get("llm_api_key") or "").strip()
    if not base_url or not model:
        return False
    try:
        resolve_chat_completions_url(base_url)
    except VlmConfigError:
        return False
    if not is_local_endpoint(base_url) and not api_key:
        return False
    return True


def is_sparse_text(text: str | None) -> bool:
    cleaned = tagger.clean_text(text or "")
    compact = re.sub(r"\s+", " ", cleaned).strip()
    return len(compact) < VLM_SPARSE_TEXT_LIMIT


def build_vlm_image_jpeg(
    image_paths: list[Path],
    *,
    max_side: int = VLM_MAX_SIDE,
    quality: int = VLM_JPEG_QUALITY,
) -> bytes | None:
    """Downscale a single image or compose up to 4 images into one 2x2 JPEG."""
    from PIL import Image

    loaded: list[Image.Image] = []
    for path in image_paths[:4]:
        if not path.is_file():
            continue
        try:
            with Image.open(path) as img:
                try:
                    img.seek(0)
                except EOFError:
                    pass
                loaded.append(img.convert("RGB"))
        except Exception as exc:  # noqa: BLE001
            logger.debug("Skipping unreadable image %s for VLM: %s", path, exc)

    if not loaded:
        return None

    if len(loaded) == 1:
        canvas = loaded[0]
        w, h = canvas.size
        if max(w, h) > max_side:
            scale = max_side / float(max(w, h))
            canvas = canvas.resize(
                (max(1, round(w * scale)), max(1, round(h * scale))),
                Image.Resampling.LANCZOS,
            )
    else:
        cell = max_side // 2
        canvas = Image.new("RGB", (cell * 2, cell * 2), (18, 18, 20))
        positions = ((0, 0), (cell, 0), (0, cell), (cell, cell))
        for img, (ox, oy) in zip(loaded, positions):
            w, h = img.size
            scale = min(cell / float(max(1, w)), cell / float(max(1, h)))
            tw = max(1, round(w * scale))
            th = max(1, round(h * scale))
            resized = img.resize((tw, th), Image.Resampling.LANCZOS)
            canvas.paste(resized, (ox + (cell - tw) // 2, oy + (cell - th) // 2))

    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def _extract_video_frame(video_path: Path, out_jpg: Path) -> bool:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg or not video_path.is_file():
        return False
    for seek in ("0.50", None):
        cmd = [ffmpeg, "-v", "error"]
        if seek is not None:
            cmd += ["-ss", seek]
        cmd += ["-i", str(video_path), "-frames:v", "1", "-q:v", "4", "-y", str(out_jpg)]
        try:
            proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15, check=False)
            if proc.returncode == 0 and out_jpg.is_file() and out_jpg.stat().st_size > 0:
                return True
        except Exception:  # noqa: BLE001
            continue
    return False


def _resolve_local_ref(ref: str | None, media_dir: Path) -> Path | None:
    if not ref or storage.is_r2(ref) or ref.startswith(("http://", "https://")):
        return None
    rel = ref[len("/media/"):] if ref.startswith("/media/") else ref
    base = media_dir.resolve()
    try:
        candidate = (base / rel).resolve()
        candidate.relative_to(base)
    except ValueError:
        return None
    return candidate if candidate.is_file() else None


def collect_post_visual_jpeg(
    post_row: dict[str, Any],
    media_rows: list[dict[str, Any]],
    *,
    media_dir: Path | None = None,
) -> tuple[bytes | None, int]:
    """Gather up to 4 representative images (or video poster/frame) for a post as JPEG bytes."""
    base_dir = media_dir if media_dir is not None else core_config.MEDIA_DIR
    image_refs = [m["path"] for m in media_rows if m.get("kind") == "image" and m.get("path")][:4]
    video_refs = [m["path"] for m in media_rows if m.get("kind") == "video" and m.get("path")]
    poster_ref = post_row.get("poster_path")

    with tempfile.TemporaryDirectory(prefix="keptra-vlm-") as tmp:
        tmp_dir = Path(tmp)
        local_images: list[Path] = []

        def materialize(ref: str, name: str) -> Path | None:
            if storage.is_r2(ref):
                suffix = Path(storage.object_key(ref)).suffix or ".jpg"
                dest = tmp_dir / f"{name}{suffix}"
                try:
                    storage.download(ref, dest)
                    return dest if dest.is_file() else None
                except Exception as exc:  # noqa: BLE001
                    logger.warning("R2 download failed for VLM (%s): %s", ref, exc)
                    return None
            return _resolve_local_ref(ref, base_dir)

        for idx, ref in enumerate(image_refs):
            p = materialize(ref, f"img_{idx}")
            if p is not None:
                local_images.append(p)

        if not local_images and poster_ref:
            p = materialize(poster_ref, "poster")
            if p is not None:
                local_images.append(p)

        if not local_images and video_refs and not storage.is_r2(video_refs[0]):
            vid_local = _resolve_local_ref(video_refs[0], base_dir)
            if vid_local is not None:
                frame_out = tmp_dir / "frame.jpg"
                if _extract_video_frame(vid_local, frame_out):
                    local_images.append(frame_out)

        if not local_images:
            return None, 0
        jpeg = build_vlm_image_jpeg(local_images)
        return jpeg, len(local_images)


def _known_tag_vocabulary() -> list[str]:
    rules = tagger.load_rules()
    vocab: list[str] = []
    seen: set[str] = set()
    for name in (rules.get("categories") or {}).keys():
        clean = str(name).strip()
        if clean and clean.lower() not in _SYSTEM_TAG_BLACKLIST and clean not in seen:
            seen.add(clean)
            vocab.append(clean)
    for row in db.tag_counts():
        clean = str(row.get("name") or "").strip()
        if clean and clean.lower() not in _SYSTEM_TAG_BLACKLIST and clean not in seen:
            seen.add(clean)
            vocab.append(clean)
    return vocab


def filter_vlm_tags(
    raw_tags: list[str],
    *,
    tag_mode: str = "existing_only",
    vocabulary: list[str] | None = None,
) -> list[str]:
    """Apply taxonomy-first guardrails so VLM output cannot pollute the tag rail."""
    if tag_mode == "off" or not raw_tags:
        return []

    vocab = vocabulary if vocabulary is not None else _known_tag_vocabulary()
    vocab_lookup = {name.lower(): name for name in vocab}

    selected_existing: list[str] = []
    selected_new: list[str] = []
    seen_lower: set[str] = set()

    for raw in raw_tags:
        if not isinstance(raw, str):
            continue
        cleaned = raw.strip().lstrip("#＃").strip()
        if not cleaned or len(cleaned) > 24:
            continue
        low = cleaned.lower()
        if low in _SYSTEM_TAG_BLACKLIST or low in seen_lower:
            continue
        if low in vocab_lookup:
            seen_lower.add(low)
            selected_existing.append(vocab_lookup[low])
        elif tag_mode == "allow_new" and 2 <= len(cleaned) <= 10 and len(selected_new) < 2:
            seen_lower.add(low)
            selected_new.append(cleaned)

    return (selected_existing + selected_new)[:3]


def parse_vlm_response(raw_text: str) -> dict[str, Any]:
    """Parse structured JSON VLM output, gracefully degrading to plain text if non-JSON."""
    text = (raw_text or "").strip()
    if not text:
        return {"caption_zh": "", "caption_en": "", "ocr": "", "tags": [], "visual_caption": ""}

    candidate = text
    fence = _CODE_FENCE_RE.search(text)
    if fence:
        candidate = fence.group(1).strip()

    parsed: dict[str, Any] | None = None
    for attempt in (candidate, _extract_braced_json(candidate)):
        if not attempt:
            continue
        try:
            obj = json.loads(attempt)
            if isinstance(obj, dict):
                parsed = obj
                break
        except json.JSONDecodeError:
            continue

    if parsed is None:
        fallback = re.sub(r"\s+", " ", text).strip()[:VLM_MAX_CAPTION_LEN]
        return {
            "caption_zh": fallback,
            "caption_en": "",
            "ocr": "",
            "tags": [],
            "visual_caption": fallback,
        }

    caption_zh = str(parsed.get("caption_zh") or "").strip()
    caption_en = str(parsed.get("caption_en") or "").strip()
    ocr = str(parsed.get("ocr") or "").strip()
    raw_tags = parsed.get("tags")
    tags = [str(t).strip() for t in raw_tags if isinstance(t, str) and str(t).strip()] if isinstance(raw_tags, list) else []

    parts = [p for p in (caption_zh, caption_en) if p]
    if ocr:
        parts.append(f"OCR: {ocr}")
    visual_caption = "\n".join(parts)[:VLM_MAX_CAPTION_LEN]
    return {
        "caption_zh": caption_zh,
        "caption_en": caption_en,
        "ocr": ocr,
        "tags": tags,
        "visual_caption": visual_caption,
    }


def _extract_braced_json(text: str) -> str | None:
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        return text[start : end + 1]
    return None


def _build_prompt(
    *,
    tag_mode: str,
    vocabulary: list[str],
    image_count: int,
    post_text: str,
) -> str:
    collage_note = (
        "注意：输入图是由多张图片拼成的 2x2 拼图，请综合描述画面主体与全部可读文字，绝对不要把「拼图」「四宫格」当作主题或标签。\n"
        if image_count > 1
        else ""
    )
    if tag_mode == "existing_only" and vocabulary:
        tag_instruction = (
            f"tags 必须且只能从以下候选词表中挑选 0 到 3 个最贴合的分类（不要自造新词）：{', '.join(vocabulary[:60])}。"
        )
    elif tag_mode == "allow_new":
        tag_instruction = (
            f"tags 优先从候选词表挑选，也可补充最多 2 个 2-8 字精准设计/主题词，总数 0 到 3 个。候选词表：{', '.join(vocabulary[:60])}。"
        )
    else:
        tag_instruction = "tags 返回空数组 []。"

    context_line = f"原帖参考文案：{post_text[:200]}\n" if post_text.strip() else ""
    return (
        "你是视觉灵感库图片索引助手。请分析图片并严格返回 JSON 对象（不要包含多余解释）：\n"
        '{"caption_zh":"中文视觉描述（主体、风格、构图、配色氛围、材质/场景，40-100字）",'
        '"caption_en":"concise English visual description with searchable design/style keywords (20-50 words)",'
        '"ocr":"图中清晰可读的关键文字，无文字则为空字符串",'
        '"tags":["标签1"]}\n'
        f"{collage_note}{context_line}{tag_instruction}"
    )


def _post_chat_completions(
    endpoint: str,
    *,
    api_key: str,
    payload: dict[str, Any],
    timeout: int,
) -> dict[str, Any]:
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": VLM_USER_AGENT,
    }
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(endpoint, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw)
    except urllib.error.HTTPError as exc:
        detail = ""
        try:
            detail = exc.read().decode("utf-8", errors="replace")
        except Exception:
            pass
        msg = sanitize_error_message(f"HTTP {exc.code}: {detail or exc.reason}", api_key)
        raise VlmError(msg) from exc
    except Exception as exc:  # noqa: BLE001
        raise VlmError(sanitize_error_message(str(exc), api_key)) from exc


def _extract_choice_text(response: dict[str, Any]) -> str:
    choices = response.get("choices")
    if not isinstance(choices, list) or not choices:
        raise VlmError("上游 VLM 返回缺少 choices 字段")
    msg = (choices[0] or {}).get("message") or {}
    content = msg.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts = [
            str(part.get("text") or "")
            for part in content
            if isinstance(part, dict) and part.get("text")
        ]
        return "\n".join(parts)
    return ""


def call_vlm_vision(
    jpeg_bytes: bytes,
    *,
    settings: dict[str, Any],
    image_count: int = 1,
    post_text: str = "",
    vocabulary: list[str] | None = None,
) -> dict[str, Any]:
    """Send a single JPEG to the configured OpenAI-compatible VLM and return parsed result."""
    if not is_vlm_configured(settings):
        raise VlmConfigError("请先在设置页配置 VLM Base URL、Model 与 API Key")

    endpoint = resolve_chat_completions_url(str(settings.get("llm_base_url") or ""))
    api_key = str(settings.get("llm_api_key") or "").strip()
    model = str(settings.get("llm_model") or "").strip()
    tag_mode = str(settings.get("vlm_tag_mode") or "existing_only").strip()
    vocab = vocabulary if vocabulary is not None else _known_tag_vocabulary()

    b64 = base64.b64encode(jpeg_bytes).decode("ascii")
    prompt = _build_prompt(
        tag_mode=tag_mode,
        vocabulary=vocab,
        image_count=image_count,
        post_text=post_text,
    )
    payload = {
        "model": model,
        "max_tokens": 800,
        "temperature": 0.2,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{b64}"}},
                ],
            }
        ],
    }

    resp = _post_chat_completions(
        endpoint,
        api_key=api_key,
        payload=payload,
        timeout=VLM_REQUEST_TIMEOUT,
    )
    raw_content = _extract_choice_text(resp)
    parsed = parse_vlm_response(raw_content)
    parsed["tags"] = filter_vlm_tags(
        parsed.get("tags") or [],
        tag_mode=tag_mode,
        vocabulary=vocab,
    )
    return parsed


def _probe_jpeg_base64() -> str:
    from PIL import Image

    img = Image.new("RGB", (16, 16), (37, 99, 235))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=80)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_vlm_connection(settings: dict[str, Any]) -> dict[str, Any]:
    """Send a tiny 16x16 JPEG multimodal probe to verify endpoint, key, and vision support."""
    base_url = str(settings.get("llm_base_url") or "").strip()
    api_key = str(settings.get("llm_api_key") or "").strip()
    model = str(settings.get("llm_model") or "").strip()

    try:
        endpoint = resolve_chat_completions_url(base_url)
    except VlmConfigError as exc:
        return {"ok": False, "latency_ms": 0, "model": model, "endpoint": "", "message": str(exc)}

    if not model:
        return {"ok": False, "latency_ms": 0, "model": "", "endpoint": endpoint, "message": "请填写模型名称"}
    if not is_local_endpoint(base_url) and not api_key:
        return {"ok": False, "latency_ms": 0, "model": model, "endpoint": endpoint, "message": "请填写 API Key"}

    started = time.monotonic()
    payload = {
        "model": model,
        "max_tokens": 64,
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Reply with one word: the color of this image."},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{_probe_jpeg_base64()}"}},
                ],
            }
        ],
    }
    try:
        resp = _post_chat_completions(
            endpoint,
            api_key=api_key,
            payload=payload,
            timeout=VLM_TEST_TIMEOUT,
        )
        _extract_choice_text(resp)
        elapsed = int((time.monotonic() - started) * 1000)
        return {
            "ok": True,
            "latency_ms": elapsed,
            "model": model,
            "endpoint": endpoint,
            "message": f"多模态连通正常（{elapsed} ms）",
        }
    except VlmError as exc:
        elapsed = int((time.monotonic() - started) * 1000)
        return {
            "ok": False,
            "latency_ms": elapsed,
            "model": model,
            "endpoint": endpoint,
            "message": sanitize_error_message(str(exc), api_key),
        }


def analyze_post_visual(
    post_id: str,
    *,
    settings: dict[str, Any] | None = None,
    media_dir: Path | None = None,
    on_change: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """Run VLM visual analysis on one post, persist caption/tags, and return result summary."""
    cfg = settings if settings is not None else core_config.load_settings()
    if not is_vlm_configured(cfg):
        raise VlmConfigError("请先在设置页配置 VLM Base URL、Model 与 API Key")

    row = db.get_post(post_id)
    if not row:
        raise LookupError("推文不存在")
    post_dict = dict(row)
    media_rows = [dict(m) for m in db.get_media(post_id)]
    jpeg_bytes, img_count = collect_post_visual_jpeg(
        post_dict,
        media_rows,
        media_dir=media_dir,
    )
    if not jpeg_bytes:
        raise VlmConfigError("该推文没有可供视觉分析的图片或封面")

    result = call_vlm_vision(
        jpeg_bytes,
        settings=cfg,
        image_count=img_count,
        post_text=post_dict.get("text") or "",
    )
    visual_caption = result.get("visual_caption") or ""
    analyzed_at = db.now()
    db.update_post_visual_analysis(post_id, visual_caption, analyzed_at)

    tag_mode = str(cfg.get("vlm_tag_mode") or "existing_only")
    vlm_tags = result.get("tags") or []
    if tag_mode == "off":
        db.set_post_tags(post_id, [], source="vlm", replace_source=True)
    else:
        db.set_post_tags(
            post_id,
            [(name, 8.0) for name in vlm_tags],
            source="vlm",
            replace_source=True,
        )

    if on_change:
        on_change()
    events.bus.publish("post", {"action": "updated", "post_id": post_id})
    return {
        "post_id": post_id,
        "visual_caption": visual_caption,
        "vlm_analyzed_at": analyzed_at,
        "tags": vlm_tags,
    }


class VlmManager:
    """Single-worker background runner for auto-analysis and non-blocking batch backfills."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._batch_thread: threading.Thread | None = None
        self._stop_event = threading.Event()
        self._state: dict[str, Any] = {
            "running": False,
            "total": 0,
            "processed": 0,
            "updated": 0,
            "skipped": 0,
            "failed": 0,
            "error": None,
        }
        self._auto_queue: queue.Queue[str] = queue.Queue(maxsize=256)
        self._auto_thread: threading.Thread | None = None
        self.on_change: Callable[[], None] | None = None

    def status(self, *, started: bool | None = None) -> dict[str, Any]:
        with self._lock:
            snap = dict(self._state)
        snap["remaining"] = db.count_posts_missing_visual()
        if started is not None:
            snap["started"] = started
        return snap

    def start_batch(
        self,
        *,
        limit: int = 20,
        force: bool = False,
        only_sparse_text: bool | None = None,
        media_dir: Path | None = None,
        on_change: Callable[[], None] | None = None,
    ) -> dict[str, Any]:
        cfg = core_config.load_settings()
        if not is_vlm_configured(cfg):
            raise VlmConfigError("请先在设置页配置 VLM Base URL、Model 与 API Key")

        with self._lock:
            if self._state["running"]:
                snap = dict(self._state)
                snap["remaining"] = db.count_posts_missing_visual()
                snap["started"] = False
                return snap

            rows = db.list_posts_for_visual_analysis(limit=limit, force=force)
            sparse_flag = (
                bool(cfg.get("vlm_only_sparse_text"))
                if only_sparse_text is None
                else bool(only_sparse_text)
            )
            post_ids = [str(r["id"]) for r in rows]
            self._stop_event.clear()
            self._state = {
                "running": bool(post_ids),
                "total": len(post_ids),
                "processed": 0,
                "updated": 0,
                "skipped": 0,
                "failed": 0,
                "error": None,
            }

            if not post_ids:
                snap = dict(self._state)
                snap["remaining"] = db.count_posts_missing_visual()
                snap["started"] = False
                return snap

            change_cb = on_change or self.on_change
            worker = threading.Thread(
                target=self._run_batch,
                args=(post_ids, cfg, sparse_flag, media_dir, change_cb),
                name="keptra-vlm-batch",
                daemon=True,
            )
            self._batch_thread = worker
            worker.start()

            snap = dict(self._state)
            snap["remaining"] = db.count_posts_missing_visual()
            snap["started"] = True
            return snap

    def _run_batch(
        self,
        post_ids: list[str],
        cfg: dict[str, Any],
        only_sparse: bool,
        media_dir: Path | None,
        on_change: Callable[[], None] | None,
    ) -> None:
        any_updated = False
        try:
            for pid in post_ids:
                if self._stop_event.is_set():
                    break
                row = db.get_post(pid)
                if not row:
                    with self._lock:
                        self._state["processed"] += 1
                        self._state["skipped"] += 1
                    self._emit_batch_status()
                    continue
                if only_sparse and not is_sparse_text(row["text"]):
                    with self._lock:
                        self._state["processed"] += 1
                        self._state["skipped"] += 1
                    self._emit_batch_status()
                    continue
                try:
                    analyze_post_visual(
                        pid,
                        settings=cfg,
                        media_dir=media_dir,
                        on_change=None,
                    )
                    any_updated = True
                    with self._lock:
                        self._state["processed"] += 1
                        self._state["updated"] += 1
                except VlmConfigError:
                    with self._lock:
                        self._state["processed"] += 1
                        self._state["skipped"] += 1
                except Exception as exc:  # noqa: BLE001
                    logger.warning("VLM batch item %s failed: %s", pid, exc)
                    with self._lock:
                        self._state["processed"] += 1
                        self._state["failed"] += 1
                        self._state["error"] = sanitize_error_message(
                            str(exc), str(cfg.get("llm_api_key") or "")
                        )
                self._emit_batch_status()
        finally:
            if any_updated and on_change:
                on_change()
            with self._lock:
                self._state["running"] = False
            self._emit_batch_status()

    def _emit_batch_status(self) -> None:
        events.bus.publish("vlm_batch", self.status())

    def stop_batch(self) -> dict[str, Any]:
        self._stop_event.set()
        return self.status()

    def enqueue_auto(self, post_id: str, settings: dict[str, Any] | None = None) -> bool:
        """Schedule non-blocking auto visual analysis for a newly archived post."""
        cfg = settings if settings is not None else core_config.load_settings()
        if not cfg.get("vlm_auto_analyze") or not is_vlm_configured(cfg):
            return False
        row = db.get_post(post_id)
        if not row:
            return False
        if cfg.get("vlm_only_sparse_text") and not is_sparse_text(row["text"]):
            return False
        with self._lock:
            if self._auto_thread is None or not self._auto_thread.is_alive():
                self._auto_thread = threading.Thread(
                    target=self._run_auto_loop,
                    name="keptra-vlm-auto",
                    daemon=True,
                )
                self._auto_thread.start()
        try:
            self._auto_queue.put_nowait(post_id)
            return True
        except queue.Full:
            return False

    def _run_auto_loop(self) -> None:
        while True:
            try:
                pid = self._auto_queue.get(timeout=5.0)
            except queue.Empty:
                return
            try:
                analyze_post_visual(pid, on_change=self.on_change)
            except Exception as exc:  # noqa: BLE001 - non-fatal background analysis
                logger.warning("Auto VLM analysis skipped/failed for %s: %s", pid, exc)
            finally:
                self._auto_queue.task_done()


manager = VlmManager()
