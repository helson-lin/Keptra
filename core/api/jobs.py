"""Download submission and background job management endpoints."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from core import db, downloader, jobs
from core.schemas import DownloadRequest

router = APIRouter(tags=["jobs"])


def _submit_or_extract(item: str, auto_tag_override: bool | None, accepted: list[str], rejected: list[str]) -> None:
    if downloader.parse_tweet_id(item):
        accepted.append(jobs.runner.submit(item, auto_tag=auto_tag_override))
        return
    extracted = downloader.extract_supported_urls(item)
    if extracted:
        for url in extracted:
            accepted.append(jobs.runner.submit(url, auto_tag=auto_tag_override))
    else:
        rejected.append(item)


@router.post("/api/download")
def create_download(payload: DownloadRequest):
    auto_tag_override = payload.auto_tag
    accepted: list[str] = []
    rejected: list[str] = []

    if payload.urls is not None:
        raw = payload.urls
        lines = raw if isinstance(raw, list) else str(raw).replace(",", "\n").splitlines()
        urls = [str(u).strip() for u in lines if u and str(u).strip()]
        if not urls:
            raise HTTPException(400, "请提供至少一个推文链接")
        for url in urls:
            _submit_or_extract(url, auto_tag_override, accepted, rejected)
    elif payload.url and payload.url.strip():
        lines = str(payload.url).replace(",", "\n").splitlines()
        urls = [str(u).strip() for u in lines if u and str(u).strip()]
        for url in urls:
            _submit_or_extract(url, auto_tag_override, accepted, rejected)
    elif payload.text and payload.text.strip():
        raw_text = payload.text.strip()
        extracted = downloader.extract_supported_urls(raw_text)
        if extracted:
            for url in extracted:
                accepted.append(jobs.runner.submit(url, auto_tag=auto_tag_override))
        else:
            rejected.append(raw_text)
    else:
        raise HTTPException(400, "请提供至少一个推文链接")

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
