from fastapi import APIRouter, Depends, HTTPException, status

from ..auth import CurrentUser, get_current_user
from ..db import get_pool
from ..models import CallLogCreate
from .deals import fetch_deal

router = APIRouter(prefix="/api/call-logs", tags=["call-logs"])

# Keep the Lead Finder's "Call Status" column in step with the latest call.
OUTCOME_TO_CALL_STATUS = {
    "No Answer": "no_answer",
    "Meeting Booked": "booked_demo",
    "Not Interested": "not_interested",
}

# A logged outcome moves the open deal forward (never backward).
OUTCOME_TO_STAGE = {"Demo Sent": "Demo Sent", "Meeting Booked": "Meeting Booked"}
STAGE_ORDER = {"Cold": 0, "Demo Sent": 1, "Meeting Booked": 2}

LOG_SELECT = """
SELECT c.id, c.business_id, c.rep_id, u.name AS rep_name, c.source, c.outcome, c.notes, c.next_follow_up, c.created_at
FROM call_logs c
LEFT JOIN users u ON u.id = c.rep_id
"""


def _log_dict(row) -> dict:
    d = dict(row)
    d["id"] = str(d["id"])
    d["rep_id"] = str(d["rep_id"]) if d["rep_id"] else None
    return d


@router.post("", status_code=201)
async def create_call_log(body: CallLogCreate, user: CurrentUser = Depends(get_current_user)):
    pool = get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            if not await conn.fetchval("SELECT 1 FROM businesses WHERE place_id = $1", body.business_id):
                raise HTTPException(status.HTTP_404_NOT_FOUND, "Business not found")

            log_id = await conn.fetchval(
                """
                INSERT INTO call_logs (business_id, rep_id, outcome, notes, next_follow_up)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING id
                """,
                body.business_id,
                user.id,
                body.outcome,
                (body.notes or "").strip() or None,
                body.next_follow_up,
            )

            if body.outcome in OUTCOME_TO_CALL_STATUS:
                await conn.execute(
                    "UPDATE businesses SET call_status = $2 WHERE place_id = $1",
                    body.business_id,
                    OUTCOME_TO_CALL_STATUS[body.outcome],
                )

            deal = None
            target = OUTCOME_TO_STAGE.get(body.outcome)
            if target:
                open_deal = await conn.fetchrow(
                    """
                    SELECT id, stage, assigned_rep_id FROM deals
                    WHERE business_id = $1 AND stage IN ('Cold', 'Demo Sent', 'Meeting Booked')
                    """,
                    body.business_id,
                )
                mine = open_deal and (user.is_admin or open_deal["assigned_rep_id"] == user.id)
                if mine and STAGE_ORDER[open_deal["stage"]] < STAGE_ORDER[target]:
                    await conn.execute("UPDATE deals SET stage = $2 WHERE id = $1", open_deal["id"], target)
                    deal = await fetch_deal(conn, open_deal["id"])

            log = await conn.fetchrow(f"{LOG_SELECT} WHERE c.id = $1", log_id)
    return {"log": _log_dict(log), "deal": deal}


@router.get("/{business_id}")
async def list_call_logs(business_id: str, user: CurrentUser = Depends(get_current_user)):
    if user.is_admin:
        rows = await get_pool().fetch(
            f"{LOG_SELECT} WHERE c.business_id = $1 ORDER BY c.created_at DESC", business_id
        )
    else:
        # reps see their own calls, plus the full history of businesses whose deal is assigned to them
        rows = await get_pool().fetch(
            f"""
            {LOG_SELECT}
            WHERE c.business_id = $1
              AND (c.rep_id = $2 OR EXISTS (
                    SELECT 1 FROM deals d WHERE d.business_id = c.business_id AND d.assigned_rep_id = $2))
            ORDER BY c.created_at DESC
            """,
            business_id,
            user.id,
        )
    return [_log_dict(r) for r in rows]
