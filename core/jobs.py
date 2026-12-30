"""Background download pipeline: metadata -> media -> storage -> auto tagging."""
from __future__ import annotations

import logging
import shutil
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from . import db, downloader, events, palette, tagger, storage, vlm
from .config import DATA_DIR, MEDIA_DIR, load_settings

logger = logging.getLogger("keptra.jobs")


class JobRunner:
    def __init__(self) -> None:
        self._executor: ThreadPoolExecutor | None = None
        self._lock = threading.Lock()
        self._submit_lock = threading.Lock()
        self._futures: dict[str, object] = {}
        self.on_post_ready: Callable[[], None] | None = None

    # ------------------------------------------------------------ lifecycle
    def executor(self) -> ThreadPoolExecutor:
        with self._lock:
            wanted = max(1, min(8, int(load_settings().get("concurrent_downloads") or 1)))
            if self._executor is None or self._executor._max_workers != wanted:  # type: ignore[attr-defined]
                if self._executor is not None:
                    self._executor.shutdown(wait=False)
                self._executor = ThreadPoolExecutor(
                    max_workers=wanted, thread_name_prefix="keptra-dl"
                )
            return self._executor

    def _emit_job(self, job_id: str, **fields) -> None:
        events.bus.publish("job", {"id": job_id, **fields})

    def submit(self, url: str, auto_tag: bool | None = None) -> str:
        with self._submit_lock:
            tweet_id = downloader.parse_tweet_id(url)
            if tweet_id:
                existing = db.find_active_job_by_post(tweet_id)
                if existing:
                    return str(existing["id"])
            job_id = uuid.uuid4().hex[:12]
            db.create_job(job_id, url, tweet_id, auto_tag=auto_tag)
            self._emit_job(
                job_id,
                url=url,
                post_id=tweet_id,
                status="queued",
                stage="排队中",
                progress=0.0,
            )
            return self.enqueue_existing(job_id, url, auto_tag=auto_tag)

    def enqueue_existing(
        self, job_id: str, url: str, auto_tag: bool | None = None
    ) -> str:
        """Schedule a job row that already exists in SQLite (e.g. startup recovery)."""
        future = self.executor().submit(self._run, job_id, url, auto_tag)
        self._futures[job_id] = future
        return job_id

    # ------------------------------------------------------------ pipeline
    def _run(
        self, job_id: str, url: str, auto_tag: bool | None = None
    ) -> None:
        settings = load_settings()
        staging_dir: Path | None = None
        last_progress_emit = 0.0

        def set_job(**fields) -> None:
            db.update_job(job_id, **fields)
            self._emit_job(job_id, **fields)

        set_job(status="running", stage="解析链接", progress=0.02, started_at=db.now())
        try:
            tweet_id = downloader.parse_tweet_id(url)
            if not tweet_id:
                raise downloader.DownloadError(
                    "无法识别的链接，请使用 X / Threads / 小红书 帖子链接"
                )
            is_threads = downloader.is_threads_post_id(tweet_id)
            is_xhs = downloader.is_xhs_post_id(tweet_id)
            is_direct_platform = is_threads or is_xhs
            set_job(post_id=tweet_id, stage="获取推文信息", progress=0.06)

            if is_threads:
                meta = downloader.fetch_threads_meta(tweet_id, url=url)
                if meta is None:
                    raise downloader.DownloadError(
                        "无法获取 Threads 帖子信息，帖子可能已被删除、设为私密或需要登录"
                    )
                if meta.get("id") and meta["id"] != tweet_id:
                    tweet_id = meta["id"]
                    set_job(post_id=tweet_id)
            elif is_xhs:
                meta = downloader.fetch_xhs_meta(tweet_id, url=url)
                if meta is None:
                    raise downloader.DownloadError(
                        "无法获取小红书笔记信息，链接可能缺少 xsec_token、笔记不可见或需配置 Cookie"
                    )
                if meta.get("id") and meta["id"] != tweet_id:
                    tweet_id = meta["id"]
                    set_job(post_id=tweet_id)
            else:
                meta = downloader.fetch_tweet_meta(tweet_id)

            canonical_url = downloader.canonical_post_url(tweet_id, url)
            source_name = (
                "threads"
                if is_threads
                else ("xiaohongshu" if is_xhs else ("syndication" if meta else "ytdlp"))
            )
            post = {
                "id": tweet_id,
                "url": canonical_url,
                "status": "downloading",
                "source": source_name,
                "author_name": None, "author_handle": None, "author_avatar": None,
                "author_verified": 0, "text": "", "lang": None, "created_at": None,
                "favorite_count": 0, "reply_count": 0, "media_kind": "text",
                "duration": None, "width": None, "height": None,
                "poster_path": None, "note": None, "error": None, "tagged_at": None,
            }
            if meta:
                post.update({
                    "url": meta["url"], "text": meta["text"], "lang": meta["lang"],
                    "created_at": meta["created_at"],
                    "favorite_count": meta["favorite_count"],
                    "reply_count": meta["reply_count"],
                    "author_name": meta["author_name"],
                    "author_handle": meta["author_handle"],
                    "author_avatar": meta["author_avatar"],
                    "author_verified": 1 if meta["author_verified"] else 0,
                    "duration": meta["duration"],
                })
            db.upsert_post(post)

            # Separate staging keeps retries from destroying archived local files.
            if storage.enabled():
                dest_dir = MEDIA_DIR / ".staging" / tweet_id / uuid.uuid4().hex
                staging_dir = dest_dir
            else:
                dest_dir = MEDIA_DIR / tweet_id
            if dest_dir.exists():
                shutil.rmtree(dest_dir, ignore_errors=True)
            dest_dir.mkdir(parents=True, exist_ok=True)

            media_items: list[dict] = []
            errors: list[str] = []

            has_video = bool(meta and downloader.best_video_url(meta)[0])
            has_photos = bool(meta and downloader.image_urls(meta))

            def on_progress(fraction: float, stage: str) -> None:
                nonlocal last_progress_emit
                prog = 0.1 + fraction * 0.7
                db.update_job(job_id, progress=prog, stage=stage)
                now_ts = time.monotonic()
                if fraction >= 1.0 or (now_ts - last_progress_emit) >= 0.25:
                    last_progress_emit = now_ts
                    self._emit_job(job_id, status="running", progress=prog, stage=stage)

            # 1) videos: Threads & Xiaohongshu download MP4s directly;
            #    X uses yt-dlp first with direct MP4 fallback.
            if is_direct_platform:
                if has_video and meta:
                    set_job(stage="下载视频", progress=0.1)
                    saved_videos, failed_videos = downloader.download_videos_direct(
                        meta, dest_dir, settings, on_progress
                    )
                    media_items.extend(saved_videos)
                    errors.extend(failed_videos)
            elif has_video or meta is None:
                set_job(stage="下载视频", progress=0.1)
                try:
                    media_items.append(
                        downloader.download_video(
                            meta or {"url": canonical_url},
                            dest_dir, settings, on_progress,
                        )
                    )
                except downloader.DownloadError as exc:
                    if has_video and meta:
                        try:
                            media_items.append(
                                downloader.download_video_direct(
                                    meta, dest_dir, settings, on_progress
                                )
                            )
                        except downloader.DownloadError as direct_exc:
                            errors.append(f"{exc}; {direct_exc}")
                    else:
                        errors.append(str(exc))

            # 2) photos (also the fallback when a post has no video)
            if has_photos and meta:
                set_job(stage="下载图片", progress=0.85)
                saved, failed = downloader.download_photos(meta, dest_dir)
                media_items.extend(saved)
                errors.extend(failed)

            if is_direct_platform and len(media_items) > 1:
                media_items.sort(key=lambda m: (m.get("position") is None, m.get("position", 0)))

            # 3) poster for the card thumbnail
            if meta:
                poster = downloader.download_poster(meta, dest_dir)
                if poster:
                    post["poster_path"] = poster

            # Meta / XHS CDN avatar URLs carry signed expiry timestamps; cache locally when not using R2.
            if (
                is_direct_platform
                and not storage.enabled()
                and isinstance(post.get("author_avatar"), str)
                and post["author_avatar"].startswith("https://")
            ):
                try:
                    cached_avatar = downloader.download_avatar(post["author_avatar"])
                    post["author_avatar"] = downloader._media_relative(cached_avatar)
                except Exception:  # noqa: BLE001 - non-fatal avatar caching
                    pass

            if not media_items and errors:
                raise downloader.DownloadError("; ".join(errors))
            if not media_items and not (meta and meta.get("text")):
                raise downloader.DownloadError("该推文没有可下载的媒体或文本")

            kind = "text"
            if any(m["kind"] == "video" for m in media_items):
                kind = "mixed" if any(
                    m["kind"] == "image" for m in media_items
                ) else "video"
            elif any(m["kind"] == "image" for m in media_items):
                kind = "image"
            post["media_kind"] = kind

            video = next((m for m in media_items if m["kind"] == "video"), None)
            if video:
                post["width"] = video.get("width")
                post["height"] = video.get("height")
                post["duration"] = video.get("duration") or post.get("duration")

            # Extract per-media color swatches while files are still local (before R2 upload).
            for item in media_items:
                if item.get("swatches") is not None:
                    continue
                try:
                    extracted = palette.extract_swatches_for_ref(
                        item.get("path"),
                        item.get("kind") or "image",
                        poster_ref=post.get("poster_path"),
                        media_dir=MEDIA_DIR,
                    )
                    if extracted is not None:
                        item["swatches"] = extracted
                except Exception:  # noqa: BLE001 - palette extraction is non-fatal
                    pass

            if storage.enabled():
                set_job(stage="上传媒体和头像到 R2", progress=0.90)
                storage.store_post_assets(post, media_items, dest_dir)
            db.replace_media(tweet_id, media_items)
            post["status"] = "ready"
            post["error"] = "; ".join(errors) if errors else None
            db.upsert_post(post)

            # 4) auto tagging
            should_auto_tag = (
                settings.get("auto_tag", True)
                if auto_tag is None
                else bool(auto_tag)
            )
            if should_auto_tag:
                set_job(stage="自动归类", progress=0.94)
                apply_auto_tags(tweet_id, settings)
                post["tagged_at"] = db.now()
                db.upsert_post(post)

            set_job(
                status="done",
                stage="完成",
                progress=1.0,
                post_id=tweet_id,
                message=f"{len(media_items)} 个媒体文件",
                finished_at=db.now(),
            )
            if self.on_post_ready:
                self.on_post_ready()
            events.bus.publish("post", {"action": "ready", "post_id": tweet_id})
            try:
                vlm.manager.enqueue_auto(tweet_id, settings)
            except Exception:  # noqa: BLE001 - auto VLM is strictly non-fatal
                pass
            if staging_dir is not None and settings.get("keep_ytdlp_json"):
                sidecars = list(staging_dir.glob("*.info.json"))
                if sidecars:
                    archive = DATA_DIR / "metadata" / tweet_id / job_id
                    archive.mkdir(parents=True, exist_ok=True)
                    for sidecar in sidecars:
                        shutil.copy2(sidecar, archive / sidecar.name)
        except Exception as exc:  # noqa: BLE001
            detail = f"{exc}"
            set_job(
                status="failed",
                stage="失败",
                error=detail,
                message=detail,
                finished_at=db.now(),
            )
            tweet_id = downloader.parse_tweet_id(url)
            if tweet_id:
                row = db.get_post(tweet_id)
                if row:
                    db.upsert_post({**dict(row), "status": "failed", "error": detail})
                else:
                    db.upsert_post({
                        "id": tweet_id, "url": url, "status": "failed", "error": detail,
                        "media_kind": "text", "added_at": db.now(),
                    })
                events.bus.publish("post", {"action": "failed", "post_id": tweet_id})
            logger.warning("Job %s failed for %s: %s", job_id, url, detail, exc_info=True)
        finally:
            if staging_dir is not None and staging_dir.exists():
                shutil.rmtree(staging_dir, ignore_errors=True)
            self._futures.pop(job_id, None)


def apply_auto_tags(post_id: str, settings: dict | None = None) -> list[str]:
    """(Re)compute rule based tags for a post and persist them."""
    settings = settings or load_settings()
    row = db.get_post(post_id)
    if not row:
        return []
    post = dict(row)
    media = db.get_media(post_id)
    for item in media:
        if item["kind"] == "video":
            post["duration"] = post.get("duration") or item["duration"]
            post["height"] = post.get("height") or item["height"]

    rules = tagger.load_rules()
    tags = tagger.auto_tag(post, rules, int(settings.get("max_auto_tags") or 6))
    db.set_post_tags(post_id, tags, source="auto", replace_source=True)
    for name, _score in tags:
        color = tagger.category_color(name, rules)
        if color:
            db.execute("UPDATE tags SET color=? WHERE name=? AND kind='auto'",
                       (color, name))
    db.execute("UPDATE posts SET tagged_at=? WHERE id=?", (db.now(), post_id))
    return [name for name, _ in tags]


runner = JobRunner()
