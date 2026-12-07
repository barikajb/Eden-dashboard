from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request, status

from ..auth import (
    OWNER_EMAIL,
    CurrentUser,
    access_key_matches,
    authenticate_password,
    check_lockout,
    clear_failures,
    create_token,
    ensure_owner_user,
    forget_user,
    get_current_user,
    hash_password,
    record_failure,
    require_admin,
)
from ..db import get_pool
from ..models import LoginRequest, UserCreate, UserPatch

router = APIRouter(tags=["auth"])


@router.post("/api/auth/login")
async def login(body: LoginRequest, request: Request):
    check_lockout(request)
    if body.access_key:
        if not access_key_matches(body.access_key):
            record_failure(request)
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "That access key is not correct.")
        user = await ensure_owner_user()
    else:
        user = await authenticate_password(body.email or "", body.password or "")
        if user is None:
            record_failure(request)
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password.")
    clear_failures(request)
    return {"token": create_token(user), "user": user.public()}


@router.get("/api/auth/me")
async def me(user: CurrentUser = Depends(get_current_user)):
    return user.public()


@router.get("/api/auth/check")
async def auth_check(_: CurrentUser = Depends(get_current_user)):
    """Kept for older dashboard builds."""
    return {"ok": True}


# ---------------------------------------------------------------------------
# team management
# ---------------------------------------------------------------------------
def _user_dict(row, *, with_email: bool) -> dict:
    d = {
        "id": str(row["id"]),
        "name": row["name"],
        "role": row["role"],
        "is_active": row["is_active"],
    }
    if with_email:
        d["email"] = "" if row["email"] == OWNER_EMAIL else row["email"]
        d["google_calendar_id"] = row["google_calendar_id"]
        d["is_owner"] = row["email"] == OWNER_EMAIL
        d["created_at"] = row["created_at"].isoformat()
    return d


USER_SELECT = "SELECT id, name, email, role, is_active, google_calendar_id, created_at FROM users"


@router.get("/api/users")
async def list_users(user: CurrentUser = Depends(get_current_user)):
    """Everyone sees names/roles (for the rep picker); only admins see emails and inactive users."""
    where = "" if user.is_admin else " WHERE is_active"
    rows = await get_pool().fetch(f"{USER_SELECT}{where} ORDER BY role, name")
    return [_user_dict(r, with_email=user.is_admin) for r in rows]


@router.post("/api/users", status_code=201)
async def create_user(body: UserCreate, _: CurrentUser = Depends(require_admin)):
    try:
        row = await get_pool().fetchrow(
            """
            INSERT INTO users (name, email, password_hash, role, google_calendar_id)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING id, name, email, role, is_active, google_calendar_id, created_at
            """,
            body.name.strip(),
            body.email.strip().lower(),
            hash_password(body.password),
            body.role,
            body.google_calendar_id,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(status.HTTP_409_CONFLICT, "A user with that email already exists.")
    return _user_dict(row, with_email=True)


@router.patch("/api/users/{user_id}")
async def update_user(user_id: UUID, body: UserPatch, admin: CurrentUser = Depends(require_admin)):
    changes = body.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Nothing to update")
    if user_id == admin.id and (changes.get("role") == "rep" or changes.get("is_active") is False):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can't demote or deactivate yourself.")

    pool = get_pool()
    target = await pool.fetchrow("SELECT email FROM users WHERE id = $1", user_id)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    if target["email"] == OWNER_EMAIL and ({"role", "is_active", "password"} & changes.keys()):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The access-key owner can only be renamed.")

    if "password" in changes:
        changes["password_hash"] = hash_password(changes.pop("password"))
    sets, params = [], [user_id]
    for col, value in changes.items():
        if value is None and col != "google_calendar_id":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{col} cannot be empty")
        params.append(value)
        sets.append(f"{col} = ${len(params)}")
    row = await pool.fetchrow(
        f"UPDATE users SET {', '.join(sets)} WHERE id = $1 "
        "RETURNING id, name, email, role, is_active, google_calendar_id, created_at",
        *params,
    )
    forget_user(user_id)
    return _user_dict(row, with_email=True)
