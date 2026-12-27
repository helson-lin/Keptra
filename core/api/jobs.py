"""Download submission and background job management endpoints."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from core import db, downloader, jobs
from core.schemas import DownloadRequest

router = APIRouter(tags=["jobs"])


@router.post("/api/download")
def create_download(payload: DownloadRequest):
    raw = payload.urls if payload.urls is not None else (payload.url or "")
    if isinstance(raw, list):
        urls = raw
    else:
        urls = [line for line in str(raw).replace(",", "\n").splitlines()]
    urls = [str(u).strip() for u in urls if u and str(u).strip()]
    if not urls:
        raise HTTPException(400, "请提供至少一个推文链接")

    auto_tag_override = payload.auto_tag
    accepted, rejected = [], []
    for url in urls:
        if downloader.parse_tweet_id(url):
            accepted.append(jobs.runner.submit(url, auto_tag=auto_tag_override))
        else:
            rejected.append(url)
    return {"queued": len(accepted), "job_ids": accepted, "rejected": rejected}


@router.get("/api/jobs")
def list_jobs(limit: int = Query(30, ge=1, le=200)):
    return {"items": db.list_jobs(limit)}


@router.post("/api/jobs/{job_id}/retry")
def retry_job(job_id: str):
    row = db.get_job(job_id)
    if not row:
        raise HTTPException(404, "任务不存在")
    raw_auto_tag = row["auto_tag"] if "auto_tag" in row.keys() else None
    auto_tag_override = None if raw_auto_tag is None else bool(raw_auto_tag)
    new_id = jobs.runner.submit(row["url"], auto_tag=auto_tag_override)
    return {"job_id": new_id}
