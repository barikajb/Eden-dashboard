from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from ..auth import CurrentUser, get_current_user
from ..db import get_pool
from ..models import DealCreate, DealPatch, Stage

router = APIRouter(prefix="/api/deals", tags=["deals"])

DEAL_SELECT = """
SELECT d.id, d.business_id, d.assigned_rep_id, u.name AS assigned_rep_name,
       d.stage, d.package_name,
       d.deal_value::float8 AS deal_value,
       d.amount_collected::float8 AS amount_collected,
       d.rep_commission::float8 AS rep_commission,
       d.engineering_split::float8 AS engineering_split,
       d.business_split::float8 AS business_split,
       d.created_at, d.updated_at,
       b.name AS business_name, b.phone_number, b.address, b.zip_code, b.industry, b.website_url,
       last_call.created_at AS last_call_at,
       last_call.outcome AS last_call_outcome,
       last_call.next_follow_up,
       meeting.start_time AS next_meeting_at,
       meeting.meet_url AS next_meeting_url
FROM deals d
JOIN businesses b ON b.place_id = d.business_id
LEFT JOIN users u ON u.id = d.assigned_rep_id
LEFT JOIN LATERAL (
    SELECT c.created_at, c.outcome, c.next_follow_up
    FROM call_logs c
    WHERE c.business_id = d.business_id AND c.source = 'manual'
    ORDER BY c.created_at DESC
    LIMIT 1
) last_call ON true
LEFT JOIN LATERAL (
    SELECT bk.start_time, bk.meet_url
    FROM bookings bk
    WHERE bk.deal_id = d.id AND bk.status = 'booked' AND bk.start_time > now() - interval '1 hour'
    ORDER BY bk.start_time
    LIMIT 1
) meeting ON true
"""


def deal_dict(row) -> dict:
    d = dict(row)
    d["id"] = str(d["id"])
    if d["assigned_rep_id"] is not None:
        d["assigned_rep_id"] = str(d["assigned_rep_id"])
    return d


async def fetch_deal(conn, deal_id: UUID) -> dict | None:
    row = await conn.fetchrow(f"{DEAL_SELECT} WHERE d.id = $1", deal_id)
    return deal_dict(row) if row else None


async def _check_assignable(conn, rep_id: UUID) -> None:
    ok = await conn.fetchval("SELECT is_active FROM users WHERE id = $1", rep_id)
    if not ok:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That rep doesn't exist or is inactive.")


@router.get("")
async def list_deals(
    stage: Stage | None = None,
    assigned_rep_id: UUID | None = None,
    business_id: str | None = None,
    user: CurrentUser = Depends(get_current_user),
):
    where, params = [], []

    def add(clause: str, value) -> None:
        params.append(value)
        where.append(clause.format(f"${len(params)}"))

    if not user.is_admin:
        add("d.assigned_rep_id = {}", user.id)  # reps only ever see their own deals
    elif assigned_rep_id is not None:
        add("d.assigned_rep_id = {}", assigned_rep_id)
    if stage:
        add("d.stage = {}", stage)
    if business_id:
        add("d.business_id = {}", business_id)

    sql = f"{DEAL_SELECT} {'WHERE ' + ' AND '.join(where) if where else ''} ORDER BY d.updated_at DESC LIMIT 2000"
    rows = await get_pool().fetch(sql, *params)
    return [deal_dict(r) for r in rows]


@router.post("", status_code=201)
async def create_deal(body: DealCreate, user: CurrentUser = Depends(get_current_user)):
    rep_id = body.assigned_rep_id if (user.is_admin and body.assigned_rep_id) else user.id
    async with get_pool().acquire() as conn:
        if not await conn.fetchval("SELECT 1 FROM businesses WHERE place_id = $1", body.business_id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Business not found")
        if rep_id != user.id:
            await _check_assignable(conn, rep_id)
        try:
            deal_id = await conn.fetchval(
                """
                INSERT INTO deals (business_id, assigned_rep_id, stage, package_name, deal_value)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING id
                """,
                body.business_id,
                rep_id,
                body.stage,
                body.package_name,
                body.deal_value,
            )
        except asyncpg.UniqueViolationError:
            existing = await conn.fetchrow(
                "SELECT d.stage, u.name FROM deals d LEFT JOIN users u ON u.id = d.assigned_rep_id "
                "WHERE d.business_id = $1 AND d.stage IN ('Cold', 'Demo Sent', 'Meeting Booked')",
                body.business_id,
            )
            who = f" ({existing['name']})" if existing and existing["name"] else ""
            stage = existing["stage"] if existing else "the pipeline"
            raise HTTPException(status.HTTP_409_CONFLICT, f"Already in the pipeline: {stage}{who}.")
        return await fetch_deal(conn, deal_id)


@router.patch("/{deal_id}")
async def update_deal(deal_id: UUID, body: DealPatch, user: CurrentUser = Depends(get_current_user)):
    changes = body.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Nothing to update")
    for col in ("stage", "deal_value", "amount_collected"):
        if col in changes and changes[col] is None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f"{col} cannot be empty")

    async with get_pool().acquire() as conn:
        owner = await conn.fetchrow("SELECT assigned_rep_id FROM deals WHERE id = $1", deal_id)
        if owner is None or (not user.is_admin and owner["assigned_rep_id"] != user.id):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Deal not found")
        if "assigned_rep_id" in changes:
            if not user.is_admin:
                raise HTTPException(status.HTTP_403_FORBIDDEN, "Only admins can reassign deals.")
            if changes["assigned_rep_id"] is not None:
                await _check_assignable(conn, changes["assigned_rep_id"])

        # rep_commission / engineering_split / business_split are generated columns:
        # Postgres recalculates them (25% / 45% / 30%) whenever amount_collected changes.
        sets, params = [], [deal_id]
        for col in ("stage", "package_name", "deal_value", "amount_collected", "assigned_rep_id"):
            if col in changes:
                params.append(changes[col])
                sets.append(f"{col} = ${len(params)}")
        try:
            await conn.execute(f"UPDATE deals SET {', '.join(sets)} WHERE id = $1", *params)
        except asyncpg.UniqueViolationError:
            raise HTTPException(
                status.HTTP_409_CONFLICT, "This business already has another open deal in the pipeline."
            )
        return await fetch_deal(conn, deal_id)
