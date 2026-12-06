"""Tiny in-memory sliding-window rate limiter for the public (unauthenticated) routes."""

import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status

from .auth import client_ip


class RateLimit:
    def __init__(self, limit: int, window_seconds: int, message: str = "Too many requests. Try again later."):
        self.limit = limit
        self.window = window_seconds
        self.message = message
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def __call__(self, request: Request) -> None:
        now = time.monotonic()
        q = self._hits[client_ip(request)]
        while q and now - q[0] > self.window:
            q.popleft()
        if len(q) >= self.limit:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, self.message)
        q.append(now)
        if len(self._hits) > 10_000:  # keep memory bounded
            for key in [k for k, v in self._hits.items() if not v or now - v[-1] > self.window]:
                self._hits.pop(key, None)
