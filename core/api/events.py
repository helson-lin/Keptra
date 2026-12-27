"""Real-time Server-Sent Events (SSE) stream for admin dashboard updates."""
from __future__ import annotations

import asyncio

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from core import events

router = APIRouter(tags=["events"])

HEARTBEAT_SECONDS = 25.0


@router.get("/api/events")
async def stream_events(request: Request):
    """Push job progress, post completion and tag mutations over SSE."""

    async def event_generator():
        async with events.bus.subscribe() as queue:
            yield "event: connected\ndata: {\"ok\": true}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    frame = await asyncio.wait_for(queue.get(), timeout=HEARTBEAT_SECONDS)
                    yield frame
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
