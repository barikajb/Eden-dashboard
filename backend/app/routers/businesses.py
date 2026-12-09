from uuid import UUID

from fastapi import APIRouter, HTTPException, Query

from ..db import get_pool
from ..models import BusinessPatch, CallStatus, EmailStatus

router = APIRouter(prefix="/api/businesses", tags=["businesses"])

COLUMNS = """
    b.place_id, b.name, b.address, b.zip_code, b.industry, b.phone_number, b.website_url,
    b.rating::float8 AS rating, b.review_count, b.has_phone, b.has_website,
    b.has_ai_chatbot, b.has_online_ordering, b.has_ssl, b.is_mobile_friendly,
    b.chatbot_vendor, b.ordering_provider, b.audit_status, b.audit_error, b.last_audited_at,
    b.call_status, b.caller_notes, b.contact_email, b.unsubscribed_at, b.created_at, b.updated_at,
    b.google_type, b.industry_category, b.ai_audit_summary, b.recommended_solutions, b.audit_updated_at,
    b.demo_site_url, b.demo_video_url, b.audit_industry, b.audit_checks, b.large_business_reason
"""

# 'replied' if any outreach email got a reply, 'emailed' if any was sent, else 'not_emailed'
EMAIL_STATUS_SQL = """(
    SELECT CASE WHEN bool_or(e.status = 'replied') THEN 'replied'
                WHEN count(*) > 0 THEN 'emailed'
                ELSE 'not_emailed' END
    FROM email_logs e WHERE e.business_id = b.place_id
)"""

BOOL_FILTERS = (
    "has_phone",
    "has_website",
    "has_ai_chatbot",
    "has_online_ordering",
    "has_ssl",
    "is_mobile_friendly",
)


@router.get("")
async def list_businesses(
    batch_id: UUID | None = None,
    zip_code: str | None = None,
    industry: str | None = None,
    has_phone: bool | None = None,
    has_website: bool | None = None,
    has_ai_chatbot: bool | None = None,
    has_online_ordering: bool | None = None,
    has_ssl: bool | None = None,
    is_mobile_friendly: bool | None = None,
    min_reviews: int | None = Query(default=None, ge=0),
    max_reviews: int | None = Query(default=None, ge=0),
    call_status: CallStatus | None = None,
    email_status: EmailStatus | None = None,
    missing: str | None = Query(default=None, pattern=r"^[a-z_]{1,40}$"),  # an audit check key, e.g. 'booking'
    limit: int = Query(default=2000, ge=1, le=5000),
):
    where: list[str] = ["b.is_large_business IS NOT TRUE"]  # chains and big businesses are never leads
    params: list = []

    def add(clause: str, value) -> None:
        params.append(value)
        where.append(clause.format(f"${len(params)}"))

    if batch_id is not None:
        add("EXISTS (SELECT 1 FROM batch_businesses bb WHERE bb.place_id = b.place_id AND bb.batch_id = {})", batch_id)
    if zip_code:
        add("b.zip_code = {}", zip_code.strip())
    if industry:
        add("lower(b.industry) = lower(btrim({}))", industry)

    flags = {
        "has_phone": has_phone,
        "has_website": has_website,
        "has_ai_chatbot": has_ai_chatbot,
        "has_online_ordering": has_online_ordering,
        "has_ssl": has_ssl,
        "is_mobile_friendly": is_mobile_friendly,
    }
    for col in BOOL_FILTERS:
        if flags[col] is not None:
            add(f"b.{col} = {{}}", flags[col])

    if min_reviews is not None:
        add("b.review_count >= {}", min_reviews)
    if max_reviews is not None:
        add("b.review_count <= {}", max_reviews)
    if call_status:
        add("b.call_status = {}", call_status)
    if missing:
        # industry-specific audit: the site lacks this feature (e.g. booking for a dentist)
        add("b.audit_checks @> {}::jsonb", [{"key": missing, "present": False}])
    if email_status:
        where.append(EMAIL_STATUS_SQL + " = '" + email_status + "'")  # Literal-validated, safe to inline

    params.append(limit)
    sql = f"""
        SELECT {COLUMNS}, od.id AS open_deal_id, od.stage AS open_deal_stage,
               {EMAIL_STATUS_SQL} AS email_status
        FROM businesses b
        LEFT JOIN deals od
               ON od.business_id = b.place_id AND od.stage IN ('Cold', 'Demo Sent', 'Meeting Booked')
        WHERE {" AND ".join(where)}
        ORDER BY b.review_count DESC, b.name
        LIMIT ${len(params)}
    """
    rows = await get_pool().fetch(sql, *params)
    return [dict(r) for r in rows]


@router.get("/facets")
async def facets():
    """Distinct zip codes and industries, for the filter dropdowns."""
    pool = get_pool()
    zips = await pool.fetch("SELECT DISTINCT zip_code FROM businesses WHERE zip_code IS NOT NULL AND is_large_business IS NOT TRUE ORDER BY 1")
    industries = await pool.fetch("SELECT DISTINCT industry FROM businesses WHERE industry IS NOT NULL AND is_large_business IS NOT TRUE ORDER BY 1")
    return {"zip_codes": [r[0] for r in zips], "industries": [r[0] for r in industries]}


@router.get("/{place_id}")
async def get_business(place_id: str):
    row = await get_pool().fetchrow(f"SELECT {COLUMNS} FROM businesses b WHERE b.place_id = $1", place_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Business not found")
    return dict(row)


@router.patch("/{place_id}")
async def update_business(place_id: str, body: BusinessPatch):
    changes = body.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(status_code=400, detail="Nothing to update")
    if "call_status" in changes and changes["call_status"] is None:
        raise HTTPException(status_code=400, detail="call_status cannot be null")

    sets = []
    params: list = [place_id]
    for col in ("call_status", "caller_notes", "contact_email"):
        if col in changes:
            params.append(changes[col])
            sets.append(f"{col} = ${len(params)}")

    row = await get_pool().fetchrow(
        f"UPDATE businesses b SET {', '.join(sets)} WHERE b.place_id = $1 RETURNING {COLUMNS}",
        *params,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="Business not found")
    return dict(row)
