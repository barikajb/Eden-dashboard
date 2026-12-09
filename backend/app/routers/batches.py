import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request

from ..auth import require_admin
from ..config import get_settings
from ..db import get_pool
from ..models import PullRequest
from ..services.cache import find_recent_batch
from ..services.chains import domain_counts, large_business_reason
from ..services.places import PlacesError, extract_zip, search_operational_places

router = APIRouter(prefix="/api/batches", tags=["batches"])

UPSERT_BUSINESS_SQL = """
INSERT INTO businesses (
    place_id, name, business_status, address, zip_code, industry,
    phone_number, website_url, rating, review_count,
    audit_status, has_ai_chatbot, has_online_ordering, has_ssl, is_mobile_friendly, google_type,
    google_primary_type, is_large_business
)
VALUES (
    $1, $2, 'OPERATIONAL', $3, $4, $5, $6, $7::text, $8::float8, $9::int,
    CASE WHEN $7::text IS NULL THEN 'skipped_no_site' ELSE 'pending' END,
    CASE WHEN $7::text IS NULL THEN false END,
    CASE WHEN $7::text IS NULL THEN false END,
    CASE WHEN $7::text IS NULL THEN false END,
    CASE WHEN $7::text IS NULL THEN false END,
    $11::text, $12::text, false
)
ON CONFLICT (place_id) DO UPDATE SET
    google_type  = COALESCE(EXCLUDED.google_type, businesses.google_type),
    google_primary_type = COALESCE(EXCLUDED.google_primary_type, businesses.google_primary_type),
    is_large_business = false,
    large_business_reason = NULL,
    name         = EXCLUDED.name,
    address      = EXCLUDED.address,
    zip_code     = COALESCE(EXCLUDED.zip_code, businesses.zip_code),
    industry     = COALESCE(businesses.industry, EXCLUDED.industry),
    phone_number = EXCLUDED.phone_number,
    website_url  = EXCLUDED.website_url,
    rating       = EXCLUDED.rating,
    review_count = EXCLUDED.review_count,
    audit_status = CASE
        WHEN EXCLUDED.website_url IS NULL THEN 'skipped_no_site'
        WHEN businesses.website_url IS DISTINCT FROM EXCLUDED.website_url
          OR businesses.audit_status IN ('skipped_no_site', 'failed')
          OR businesses.last_audited_at IS NULL
          OR businesses.last_audited_at < now() - make_interval(days => $10)
        THEN 'pending'
        ELSE businesses.audit_status
    END,
    has_ai_chatbot      = CASE WHEN EXCLUDED.website_url IS NULL THEN false ELSE businesses.has_ai_chatbot END,
    has_online_ordering = CASE WHEN EXCLUDED.website_url IS NULL THEN false ELSE businesses.has_online_ordering END,
    has_ssl             = CASE WHEN EXCLUDED.website_url IS NULL THEN false ELSE businesses.has_ssl END,
    is_mobile_friendly  = CASE WHEN EXCLUDED.website_url IS NULL THEN false ELSE businesses.is_mobile_friendly END,
    chatbot_vendor      = CASE WHEN EXCLUDED.website_url IS NULL THEN NULL ELSE businesses.chatbot_vendor END,
    ordering_provider   = CASE WHEN EXCLUDED.website_url IS NULL THEN NULL ELSE businesses.ordering_provider END
"""

_ZIP_ONLY = re.compile(r"^\d{5}(?:-\d{4})?$")


def _batch_zip(location: str) -> str | None:
    if _ZIP_ONLY.match(location):
        return location[:5]
    return extract_zip(location)


def _batch_dict(row) -> dict:
    return {
        "id": str(row["id"]),
        "location_query": row["location_query"],
        "industry": row["industry"],
        "zip_code": row["zip_code"],
        "total_operational_found": row["total_operational_found"],
        "created_at": row["created_at"].isoformat(),
    }


@router.post("/pull", dependencies=[Depends(require_admin)])  # uses paid Places API credits
async def pull_businesses(body: PullRequest, request: Request):
    settings = get_settings()
    pool = get_pool()

    if not body.force_refresh:
        async with pool.acquire() as conn:
            cached = await find_recent_batch(conn, body.location, body.industry, settings.cache_ttl_days)
        if cached:
            return {"cached": True, "batch_id": str(cached["id"]), "batch": _batch_dict(cached), "api_calls": 0}

    try:
        places, pages = await search_operational_places(
            request.app.state.http,
            settings.google_places_api_key,
            f"{body.industry} in {body.location}",
            settings.places_max_pages,
        )
    except PlacesError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    # Small businesses only: drop chains, franchises and big organizations before they're saved.
    # A chain shows up as one website shared by many places, here or in leads saved earlier.
    pulled_ids = {p.place_id for p in places}
    saved_urls = await pool.fetch("SELECT place_id, website_url FROM businesses WHERE website_url IS NOT NULL")
    counts = domain_counts(
        [p.website_url for p in places] + [r["website_url"] for r in saved_urls if r["place_id"] not in pulled_ids]
    )
    small = [
        p for p in places
        if large_business_reason(
            website_url=p.website_url, primary_type=p.primary_type, review_count=p.review_count, counts=counts
        ) is None
    ]
    skipped_large = len(places) - len(small)
    places = small

    async with pool.acquire() as conn:
        async with conn.transaction():
            batch = await conn.fetchrow(
                """
                INSERT INTO search_batches (zip_code, location_query, industry, total_operational_found)
                VALUES ($1, $2, $3, $4)
                RETURNING id, location_query, industry, zip_code, total_operational_found, created_at
                """,
                _batch_zip(body.location),
                body.location,
                body.industry,
                len(places),
            )
            if places:
                await conn.executemany(
                    UPSERT_BUSINESS_SQL,
                    [
                        (p.place_id, p.name, p.address, p.zip_code, body.industry, p.phone_number,
                         p.website_url, p.rating, p.review_count, settings.cache_ttl_days, p.google_type, p.primary_type)
                        for p in places
                    ],
                )
                await conn.executemany(
                    "INSERT INTO batch_businesses (batch_id, place_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
                    [(batch["id"], p.place_id) for p in places],
                )

    request.app.state.auditor.wake()
    return {
        "cached": False,
        "batch_id": str(batch["id"]),
        "batch": _batch_dict(batch),
        "api_calls": pages,
        "skipped_large": skipped_large,
    }


@router.get("")
async def list_batches():
    rows = await get_pool().fetch(
        """
        SELECT b.id, b.location_query, b.industry, b.zip_code, b.total_operational_found, b.created_at,
               count(bb.place_id) AS business_count
        FROM search_batches b
        LEFT JOIN batch_businesses bb ON bb.batch_id = b.id
            AND EXISTS (SELECT 1 FROM businesses x WHERE x.place_id = bb.place_id AND x.is_large_business IS NOT TRUE)
        GROUP BY b.id
        ORDER BY b.created_at DESC
        """
    )
    return [{**_batch_dict(r), "business_count": r["business_count"]} for r in rows]


@router.get("/{batch_id}/progress")
async def batch_progress(batch_id: UUID):
    pool = get_pool()
    exists = await pool.fetchval("SELECT 1 FROM search_batches WHERE id = $1", batch_id)
    if not exists:
        raise HTTPException(status_code=404, detail="Batch not found")
    rows = await pool.fetch(
        """
        SELECT b.audit_status, count(*) AS n
        FROM batch_businesses bb
        JOIN businesses b ON b.place_id = bb.place_id
        WHERE bb.batch_id = $1 AND b.is_large_business IS NOT TRUE
        GROUP BY b.audit_status
        """,
        batch_id,
    )
    counts = {"pending": 0, "completed": 0, "failed": 0, "skipped_no_site": 0}
    for r in rows:
        counts[r["audit_status"]] = r["n"]
    total = sum(counts.values())
    return {"batch_id": str(batch_id), "total": total, **counts, "done": counts["pending"] == 0}
