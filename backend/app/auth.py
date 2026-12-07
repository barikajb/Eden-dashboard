"""Authentication: per-user JWT logins, plus the original shared access key.

Two ways in:
  * POST /api/auth/login with {email, password}  -> JWT for that user (admin or rep)
  * POST /api/auth/login with {access_key}        -> JWT for the built-in Owner admin
Every protected route accepts  Authorization: Bearer <jwt>.  The old
X-API-Key header still works too and acts as the Owner admin.

Wrong passwords / keys are counted per client IP and globally; past the limits
the caller gets 429 until the lockout window passes.
"""

import secrets
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import UUID

import bcrypt
import jwt
from fastapi import Depends, Header, HTTPException, Request, status

from .config import get_settings
from .db import get_pool

OWNER_EMAIL = "owner@access-key"  # reserved: the user you become with APP_API_KEY

# ---------------------------------------------------------------------------
# brute-force lockout
# ---------------------------------------------------------------------------
_failures_by_ip: dict[str, deque[float]] = defaultdict(deque)
_failures_global: deque[float] = deque()
_locked_until_by_ip: dict[str, float] = {}
_global_locked_until: float = 0.0


def client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _prune(q: deque[float], now: float, window: float) -> None:
    while q and now - q[0] > window:
        q.popleft()


def check_lockout(request: Request) -> None:
    now = time.monotonic()
    if _global_locked_until > now or _locked_until_by_ip.get(client_ip(request), 0) > now:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed attempts. Try again later.")


def record_failure(request: Request) -> None:
    global _global_locked_until
    settings = get_settings()
    now = time.monotonic()
    ip = client_ip(request)
    window = settings.auth_lockout_seconds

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


def clear_failures(request: Request) -> None:
    _failures_by_ip.pop(client_ip(request), None)


def access_key_matches(key: str) -> bool:
    return secrets.compare_digest(key.encode(), get_settings().app_api_key.encode())


# ---------------------------------------------------------------------------
# passwords
# ---------------------------------------------------------------------------
# Used when the email is unknown, so a miss costs the same time as a wrong password.
_DUMMY_HASH = bcrypt.hashpw(b"not-a-real-password", bcrypt.gensalt()).decode()


def hash_password(password: str) -> str:
    if len(password.encode()) > 72:
        raise ValueError("Password must be at most 72 bytes")
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, password_hash: str | None) -> bool:
    candidate = password.encode()[:72]
    try:
        ok = bcrypt.checkpw(candidate, (password_hash or _DUMMY_HASH).encode())
    except ValueError:
        return False
    return ok and password_hash is not None


# ---------------------------------------------------------------------------
# users and tokens
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    name: str
    email: str
    role: str

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    def public(self) -> dict:
        email = "" if self.email == OWNER_EMAIL else self.email
        return {"id": str(self.id), "name": self.name, "email": email, "role": self.role}


USER_COLUMNS = "id, name, email, role, is_active, password_hash"


def _user_from_row(row) -> CurrentUser:
    return CurrentUser(id=row["id"], name=row["name"], email=row["email"], role=row["role"])


# Signed-in user lookups are cached briefly so each click skips one database round trip.
# The API runs as a single process, so forget_user() (called whenever a user is edited)
# still makes demotions and deactivations take effect immediately.
_USER_TTL = 60.0
_user_cache: dict[UUID, tuple[float, CurrentUser | None]] = {}


def forget_user(user_id: UUID) -> None:
    _user_cache.pop(user_id, None)


async def _active_user(user_id: UUID) -> CurrentUser | None:
    now = time.monotonic()
    hit = _user_cache.get(user_id)
    if hit and hit[0] > now:
        return hit[1]
    row = await get_pool().fetchrow(f"SELECT {USER_COLUMNS} FROM users WHERE id = $1", user_id)
    user = _user_from_row(row) if row is not None and row["is_active"] else None
    _user_cache[user_id] = (now + _USER_TTL, user)
    return user


async def ensure_owner_user() -> CurrentUser:
    """The built-in admin that the shared access key signs in as (created on first use).

    Looked up every time (not cached) so it stays correct if the row is ever recreated.
    """
    pool = get_pool()
    row = await pool.fetchrow(f"SELECT {USER_COLUMNS} FROM users WHERE lower(email) = $1", OWNER_EMAIL)
    if row is None or row["role"] != "admin" or not row["is_active"]:
        row = await pool.fetchrow(
            f"""
            INSERT INTO users (name, email, password_hash, role)
            VALUES ($1, $2, NULL, 'admin')
            ON CONFLICT ((lower(email))) DO UPDATE SET role = 'admin', is_active = true
            RETURNING {USER_COLUMNS}
            """,
            get_settings().owner_name,
            OWNER_EMAIL,
        )
    return _user_from_row(row)


def create_token(user: CurrentUser) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user.id),
        "role": user.role,
        "iat": now,
        "exp": now + timedelta(hours=settings.jwt_ttl_hours),
    }
    return jwt.encode(payload, settings.jwt_signing_key, algorithm="HS256")


async def authenticate_password(email: str, password: str) -> CurrentUser | None:
    row = await get_pool().fetchrow(
        f"SELECT {USER_COLUMNS} FROM users WHERE lower(email) = lower($1)", email.strip()
    )
    ok = verify_password(password, row["password_hash"] if row else None)
    if not ok or row is None or not row["is_active"]:
        return None
    return _user_from_row(row)


async def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
    x_api_key: str | None = Header(default=None),
) -> CurrentUser:
    # Valid sessions are never locked out: the lockout only guards guessing (passwords / the access key),
    # so one person's typos on a shared office IP don't sign everyone else out.
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
        try:
            payload = jwt.decode(token, get_settings().jwt_signing_key, algorithms=["HS256"])
            user_id = UUID(payload["sub"])
        except (jwt.PyJWTError, KeyError, ValueError):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Your session has expired. Please sign in again.")
        user = await _active_user(user_id)
        if user is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "This account is no longer active.")
        return user

    if x_api_key is not None:
        check_lockout(request)
        if access_key_matches(x_api_key):
            clear_failures(request)
            return await ensure_owner_user()
        record_failure(request)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid access key")

    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in")


async def require_admin(user: CurrentUser = Depends(get_current_user)) -> CurrentUser:
    if not user.is_admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admins only")
    return user
