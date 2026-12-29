"""Post domain services: serialization, querying, deletion and ZIP export."""
from __future__ import annotations

import shutil
import tempfile
import threading
import zipfile
from pathlib import Path
from typing import Callable
from urllib.parse import quote

from fastapi import HTTPException
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from core import config as core_config, db, events, palette, storage, tagger


def media_url(path: str | None) -> str | None:
    return storage.url(path)


def post_payload(row, media_rows=None, tags=None) -> dict:
    post = dict(row)
    media_rows = media_rows if media_rows is not None else db.get_media(post["id"])
    tags = tags if tags is not None else db.post_tag_names(post["id"])
    items = []
    for m in media_rows:
        m = dict(m)
        m["url"] = media_url(m["path"])
        m["swatches"] = palette.parse_swatches(m.get("swatches"))
        items.append(m)
    videos = [m for m in items if m["kind"] == "video"]
    images = [m for m in items if m["kind"] == "image"]
    size_bytes = sum(m.get("filesize") or 0 for m in items)
    return {
        **post,
        "author_avatar": storage.url(post.get("author_avatar")),
        "poster_url": media_url(post.get("poster_path")),
        "tags": tags,
        "media": items,
        "videos": videos,
        "images": images,
        "has_video": bool(videos),
        "total_size": post.get("total_size") if post.get("total_size") is not None else size_bytes,
        "size_bytes": size_bytes,
    }


def query_posts(
    tag: str | None = None,
    q: str | None = None,
    kind: str | None = None,
    author: str | None = None,
    sort: str = "new",
    limit: int = 60,
    offset: int = 0,
    only_ready: bool = False,
    color: str | None = None,
    color_threshold: float = palette.DEFAULT_COLOR_THRESHOLD,
) -> dict:
    norm_color = palette.normalize_hex_color(color)
    total, rows, tag_map, media_map = db.query_posts_rows(
        tag=tag,
        q=q,
        kind=kind,
        author=author,
        color=norm_color,
        color_threshold=color_threshold,
        sort=sort,
        limit=limit,
        offset=offset,
        only_ready=only_ready,
    )
    items = []
    for r in rows:
        payload = post_payload(r, media_map[r["id"]], tag_map[r["id"]])
        if only_ready:
            payload.pop("note", None)
        items.append(payload)
    result: dict = {"items": items, "total": total, "limit": limit, "offset": offset}
    if norm_color is not None:
        result["color_applied"] = norm_color
    return result


def list_tags_with_rules() -> list[dict]:
    rows = db.tag_counts()
    by_name = {r["name"]: r for r in rows}
    rules = tagger.load_rules().get("categories", {})
    for name, spec in rules.items():
        if name in by_name:
            by_name[name]["color"] = spec.get("color") or by_name[name]["color"]
        else:
            rows.append({
                "id": None,
                "name": name,
                "color": spec.get("color"),
                "kind": "auto",
                "count": 0,
            })
    return rows


def delete_post(
    post_id: str,
    delete_files: bool = True,
    *,
    media_dir: Path | None = None,
    rmtree_fn: Callable[..., None] = shutil.rmtree,
    on_change: Callable[[], None] | None = None,
) -> dict:
    row = db.get_post(post_id)
    if not row:
        raise HTTPException(404, "推文不存在")
    if delete_files:
        refs = {m["path"] for m in db.get_media(post_id)}
        refs.update((row["poster_path"], row["author_avatar"]))
        for ref in filter(storage.is_r2, refs):
            # Avatars are shared. Never delete an object referenced by another post.
            used = db.query_one(
                "SELECT 1 FROM posts WHERE id<>? AND (poster_path=? OR author_avatar=?) "
                "UNION ALL SELECT 1 FROM media WHERE post_id<>? AND path=? LIMIT 1",
                (post_id, ref, ref, post_id, ref),
            )
            if not used:
                try:
                    storage.delete(ref)
                except Exception:
                    raise HTTPException(503, "R2 文件删除失败，请稍后重试")

    db.delete_post_records(post_id)
    if delete_files:
        base_dir = media_dir if media_dir is not None else core_config.MEDIA_DIR
        rmtree_fn(base_dir / post_id, ignore_errors=True)
    if on_change:
        on_change()
    events.bus.publish("post", {"action": "deleted", "post_id": post_id})
    return {"deleted": post_id}


def download_post(
    post_id: str,
    require_ready: bool = False,
    *,
    media_dir: Path | None = None,
) -> FileResponse:
    temp_dir = Path(tempfile.mkdtemp(prefix="keptra-export-"))
    try:
        return _download_post_bundle(
            post_id,
            require_ready,
            temp_dir,
            media_dir=media_dir if media_dir is not None else core_config.MEDIA_DIR,
        )
    except Exception:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise


def _download_post_bundle(
    post_id: str,
    require_ready: bool,
    temp_dir: Path,
    *,
    media_dir: Path,
) -> FileResponse:
    """Download all media files (images/video/audio) for a post as a zip archive."""
    row = db.get_post(post_id)
    if not row:
        raise HTTPException(404, "推文不存在")
    if require_ready and row["status"] != "ready":
        raise HTTPException(404, "推文不存在")

    media_rows = db.get_media(post_id)
    files: list[Path] = []
    seen: set[str] = set()
    media_root = media_dir.resolve()
    for m in media_rows:
        rel = (m["path"] or "").strip()
        if not rel:
            continue
        if storage.is_r2(rel):
            name = Path(storage.object_key(rel)).name
            if name in seen:
                continue
            full = temp_dir / name
            try:
                storage.download(rel, full)
            except Exception:
                raise HTTPException(503, "R2 素材读取失败，请稍后重试")
            seen.add(name)
            files.append(full)
            continue
        full = (media_dir / rel).resolve()
        # Path traversal guard: only serve files that stay inside MEDIA_DIR.
        try:
            full.relative_to(media_root)
        except ValueError:
            continue
        if not full.is_file():
            continue
        if full.name not in seen:
            seen.add(full.name)
            files.append(full)

    if not files:
        raise HTTPException(404, "该推文没有可下载的素材")

    handle = (row["author_handle"] or "").strip().lstrip("@")
    safe_base = "".join(c for c in handle if c.isalnum() or c in "-_") or post_id

    # Build a plain-text info file carrying the full tweet text + metadata,
    # so a downloaded bundle is self-contained (media + tweet content).
    tags = db.post_tag_names(post_id)
    lines: list[str] = []
    author = (row["author_name"] or "").strip()
    if author:
        lines.append(f"作者: {author}")
    if handle:
        lines.append(f"用户名: @{handle}")
    lines.append(f"推文ID: {post_id}")
    if row["url"]:
        lines.append(f"链接: {row['url']}")
    if row["created_at"]:
        lines.append(f"发布时间: {row['created_at']}")
    if row["lang"]:
        lines.append(f"语言: {row['lang']}")
    if tags:
        lines.append(f"标签: {', '.join(tags)}")
    if row["favorite_count"] is not None:
        lines.append(f"点赞: {row['favorite_count']}")
    if row["reply_count"] is not None:
        lines.append(f"回复: {row['reply_count']}")
    text = (row["text"] or "").strip()
    lines.append("")
    lines.append("—— 推文正文 ——")
    lines.append(text if text else "(无正文)")
    info_text = "\n".join(lines) + "\n"

    # Always package into a zip on disk so large videos stream without OOM,
    # and store pre-compressed media with ZIP_STORED to avoid wasted CPU.
    zipname = f"{safe_base}.zip"
    zip_path = temp_dir / zipname
    with zipfile.ZipFile(zip_path, "w") as zf:
        zf.writestr("tweet.txt", info_text, compress_type=zipfile.ZIP_DEFLATED)
        for f in files:
            zf.write(f, arcname=f.name, compress_type=zipfile.ZIP_STORED)

    disposition = f"attachment; filename*=UTF-8''{quote(zipname)}"
    return FileResponse(
        path=str(zip_path),
        media_type="application/zip",
        headers={"Content-Disposition": disposition},
        background=BackgroundTask(shutil.rmtree, temp_dir, ignore_errors=True),
    )


def ensure_media_swatches(
    media_id: int,
    *,
    require_ready: bool = False,
    media_dir: Path | None = None,
    on_change: Callable[[], None] | None = None,
) -> list[str]:
    """Return cached swatches for a media row, extracting & persisting on demand."""
    row = db.get_media_by_id(media_id)
    if not row:
        raise HTTPException(404, "媒体不存在")
    if require_ready and row["post_status"] != "ready":
        raise HTTPException(404, "媒体不存在")

    existing = palette.parse_swatches(row["swatches"])
    if existing is not None:
        return existing

    extracted = palette.extract_swatches_for_ref(
        row["path"],
        row["kind"] or "image",
        poster_ref=row["poster_path"],
        media_dir=media_dir if media_dir is not None else core_config.MEDIA_DIR,
    )
    if extracted is None:
        return []
    db.update_media_swatches(media_id, extracted)
    if on_change:
        on_change()
    return extracted


def backfill_swatches(
    *,
    batch_size: int = 100,
    max_items: int | None = None,
    force: bool = False,
    stop_event: threading.Event | None = None,
    media_dir: Path | None = None,
    on_change: Callable[[], None] | None = None,
) -> dict[str, int]:
    """Extract & persist swatches for archived media rows missing them."""
    processed = 0
    updated = 0
    failed = 0
    base_dir = media_dir if media_dir is not None else core_config.MEDIA_DIR
    before_id: int | None = None

    while True:
        if stop_event is not None and stop_event.is_set():
            break
        remaining = batch_size if max_items is None else min(batch_size, max_items - processed)
        if remaining <= 0:
            break
        rows = db.list_media_for_palette_backfill(
            limit=remaining, force=force, before_id=before_id
        )
        if not rows:
            break
        for row in rows:
            if stop_event is not None and stop_event.is_set():
                break
            mid = int(row["id"])
            before_id = mid
            processed += 1
            extracted = palette.extract_swatches_for_ref(
                row["path"],
                row["kind"] or "image",
                poster_ref=row["poster_path"],
                media_dir=base_dir,
            )
            if extracted is None:
                failed += 1
                continue
            db.update_media_swatches(mid, extracted)
            updated += 1

    if updated and on_change:
        on_change()
    return {"processed": processed, "updated": updated, "failed": failed}
