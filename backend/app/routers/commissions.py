from fastapi import APIRouter, Depends

from ..auth import CurrentUser, get_current_user
from ..db import get_pool

router = APIRouter(prefix="/api/commissions", tags=["commissions"])

SUMMARY_SQL = """
SELECT d.assigned_rep_id AS rep_id,
       coalesce(u.name, 'Unassigned') AS rep_name,
       count(*) FILTER (WHERE d.stage = 'Closed Won')                         AS closed_deals,
       coalesce(sum(d.deal_value) FILTER (WHERE d.stage = 'Closed Won'), 0)::float8 AS total_closed_value,
       coalesce(sum(d.amount_collected), 0)::float8   AS total_collected,
       coalesce(sum(d.rep_commission), 0)::float8     AS commission_earned,
       coalesce(sum(d.engineering_split), 0)::float8  AS engineering_split,
       coalesce(sum(d.business_split), 0)::float8     AS business_split
FROM deals d
LEFT JOIN users u ON u.id = d.assigned_rep_id
{where}
GROUP BY d.assigned_rep_id, u.name
ORDER BY commission_earned DESC, rep_name
"""

TOTAL_KEYS = (
    "closed_deals",
    "total_closed_value",
    "total_collected",
    "commission_earned",
    "engineering_split",
    "business_split",
)


@router.get("/summary")
async def commissions_summary(user: CurrentUser = Depends(get_current_user)):
    """Closed value, collected money and the 25/45/30 split, per rep (reps see only themselves)."""
    if user.is_admin:
        rows = await get_pool().fetch(SUMMARY_SQL.format(where=""))
    else:
        rows = await get_pool().fetch(SUMMARY_SQL.format(where="WHERE d.assigned_rep_id = $1"), user.id)

    reps = []
    for r in rows:
        d = dict(r)
        d["rep_id"] = str(d["rep_id"]) if d["rep_id"] else None
        reps.append(d)
    totals = {k: round(sum(r[k] for r in reps), 2) for k in TOTAL_KEYS}
    return {"totals": totals, "reps": reps, "split": {"rep": 0.25, "engineering": 0.45, "business": 0.30}}
