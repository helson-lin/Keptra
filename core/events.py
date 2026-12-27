"""Lightweight in-process pub/sub bus for real-time Server-Sent Events (SSE).

Keptra runs as a single API worker (SQLite + in-process job runner), so an
in-memory fan-out bus bridges worker threads (``JobRunner``) and async FastAPI
SSE streams with zero external broker overhead.
"""
from __future__ import annotations

import asyncio
import json
import threading
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator


def _enqueue_drop_oldest(queue: asyncio.Queue[str], payload: str) -> None:
    if queue.full():
        try:
            queue.get_nowait()
        except asyncio.QueueEmpty:
            pass
    try:
        queue.put_nowait(payload)
    except asyncio.QueueFull:
        pass


class EventBus:
    """Thread-safe pub/sub event bus delivering SSE-formatted frames."""

    def __init__(self, max_queue_size: int = 128) -> None:
        self._lock = threading.Lock()
        self._subscribers: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[str]]] = set()
        self._max_queue_size = max(16, max_queue_size)

    def subscriber_count(self) -> int:
        with self._lock:
            return len(self._subscribers)

    @asynccontextmanager
    async def subscribe(self) -> AsyncIterator[asyncio.Queue[str]]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=self._max_queue_size)
        entry = (loop, queue)
        with self._lock:
            self._subscribers.add(entry)
        try:
            yield queue
        finally:
            with self._lock:
                self._subscribers.discard(entry)

    def publish(self, event: str, data: dict[str, Any]) -> None:
        """Broadcast an event from any thread (sync worker or async route)."""
        with self._lock:
            if not self._subscribers:
                return
            targets = list(self._subscribers)

        frame = f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"
        stale: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[str]]] = []
        for entry in targets:
            loop, queue = entry
            if loop.is_closed():
                stale.append(entry)
                continue
            try:
                loop.call_soon_threadsafe(_enqueue_drop_oldest, queue, frame)
            except RuntimeError:
                stale.append(entry)

        if stale:
            with self._lock:
                for entry in stale:
                    self._subscribers.discard(entry)


bus = EventBus()
