"""Shared access-key check with brute-force lockout.

Every /api route requires the header  X-API-Key: <APP_API_KEY>.
Wrong keys are counted per client IP and globally; past the limits the
caller gets 429 until the lockout window passes.
"""

import secrets
import time
from collections import defaultdict, deque

from fastapi import Header, HTTPException, Request, status

from .config import get_settings

_failures_by_ip: dict[str, deque[float]] = defaultdict(deque)
_failures_global: deque[float] = deque()
_locked_until_by_ip: dict[str, float] = {}
_global_locked_until: float = 0.0


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _prune(q: deque[float], now: float, window: float) -> None:
    while q and now - q[0] > window:
        q.popleft()


def require_api_key(request: Request, x_api_key: str | None = Header(default=None)) -> None:
    global _global_locked_until
    settings = get_settings()
    now = time.monotonic()
    ip = _client_ip(request)
    window = settings.auth_lockout_seconds

    if _global_locked_until > now or _locked_until_by_ip.get(ip, 0) > now:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed attempts. Try again later.")

    if x_api_key is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing access key")

    if secrets.compare_digest(x_api_key.encode(), settings.app_api_key.encode()):
        _failures_by_ip.pop(ip, None)
        return

    ip_q = _failures_by_ip[ip]
    ip_q.append(now)
    _failures_global.append(now)
    _prune(ip_q, now, window)
    _prune(_failures_global, now, window)

    if len(ip_q) >= settings.auth_max_failures_per_ip:
        _locked_until_by_ip[ip] = now + window
        ip_q.clear()
    if len(_failures_global) >= settings.auth_max_failures_global:
        _global_locked_until = now + window
        _failures_global.clear()

    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid access key")
