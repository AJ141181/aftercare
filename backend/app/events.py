"""In-process pub/sub so the background worker (running in a thread) can push
progress events to SSE subscribers living on the asyncio event loop."""
from __future__ import annotations

import asyncio
from typing import Any


class EventBroker:
    def __init__(self) -> None:
        self._loop: asyncio.AbstractEventLoop | None = None
        self._subs: dict[str, set[asyncio.Queue[dict[str, Any]]]] = {}

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def subscribe(self, packet_id: str) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        self._subs.setdefault(packet_id, set()).add(q)
        return q

    def unsubscribe(self, packet_id: str, q: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subs.get(packet_id)
        if subs:
            subs.discard(q)
            if not subs:
                self._subs.pop(packet_id, None)

    def publish(self, packet_id: str, event: dict[str, Any]) -> None:
        """Safe to call from any thread."""
        subs = self._subs.get(packet_id)
        if not subs or self._loop is None:
            return
        for q in list(subs):
            self._loop.call_soon_threadsafe(q.put_nowait, event)


broker = EventBroker()
