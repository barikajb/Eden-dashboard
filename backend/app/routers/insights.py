"""Google Business quick lookup + import, and the AI website analyzer."""

import asyncio
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status

from ..auth import CurrentUser, get_current_user
from ..config import get_settings
from ..db import get_pool
from ..models import PlaceImport, QuickSearch
from ..services import analyzer
from ..services.auditor import SITE_TIMEOUT_SECONDS, _audit_page
from ..services.places import PlacesError, extract_zip, search_operational_places
from .batches import UPSERT_BUSINESS_SQL
from .businesses import COLUMNS

log = logging.getLogger("insights")
router = APIRouter(tags=["insights"])

QUICK_RESULTS = 10


@router.post("/api/places/quick-search")
async def quick_search(body: QuickSearch, request: Request, _: CurrentUser = Depends(get_current_user)):
    """One Google Places text search (one paid request), flagged with whether each result is already saved."""
    settings = get_settings()
    try:
        places, _pages = await search_operational_places(
            request.app.state.http, settings.google_places_api_key, body.query, max_pages=1, page_size=QUICK_RESULTS
        )
    except PlacesError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    ids = [p.place_id for p in places]
    saved = {r["place_id"] for r in await get_pool().fetch("SELECT place_id FROM businesses WHERE place_id = ANY($1::text[])", ids)}
    return [
        {
            "place_id": p.place_id,
            "name": p.name,
            "address": p.address,
            "website_url": p.website_url,
            "phone_number": p.phone_number,
            "google_type": p.google_type,
            "rating": p.rating,
            "review_count": p.review_count,
            "in_crm": p.place_id in saved,
        }
        for p in places
    ]


@router.post("/api/places/import")
async def import_place(body: PlaceImport, request: Request, _: CurrentUser = Depends(get_current_user)):
    """Save one looked-up business (or refresh it if it's already saved); its website check starts right away."""
    settings = get_settings()
    pool = get_pool()
    await pool.execute(
        UPSERT_BUSINESS_SQL,
        body.place_id,
        body.name,
        body.address,
        extract_zip(body.address),
        body.google_type,  # becomes the lead's industry when it doesn't have one yet
        body.phone_number,
        body.website_url,
        body.rating,
        body.review_count,
        settings.cache_ttl_days,
        body.google_type,
    )
    request.app.state.auditor.wake()
    row = await pool.fetchrow(f"SELECT {COLUMNS} FROM businesses b WHERE b.place_id = $1", body.place_id)
    return dict(row)


@router.post("/api/businesses/{business_id}/analyze")
async def analyze_business(business_id: str, request: Request, _: CurrentUser = Depends(get_current_user)):
    """Scrape the business's site for signals, ask the AI what to pitch, save and return the audit."""
    pool = get_pool()
    biz = await pool.fetchrow(f"SELECT {COLUMNS} FROM businesses b WHERE b.place_id = $1", business_id)
    if biz is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Business not found")
    business = dict(biz)
    settings = get_settings()
    client = request.app.state.http

    url = business.get("website_url")
    if not url:
        signals = analyzer.no_website_signals()
    else:
        try:
            result, html, final_url = await asyncio.wait_for(
                _audit_page(url, client, request.app.state.auditor.browser, settings.audit_http_timeout_seconds, settings.deep_audit),
                timeout=SITE_TIMEOUT_SECONDS,
            )
            signals = analyzer.extract_signals(html, final_url, ssl_ok=result.has_ssl, mobile=result.is_mobile_friendly)
        except Exception as exc:  # noqa: BLE001 - an unreachable site is itself a finding
            log.info("Analyzer could not load %s: %s", url, exc)
            signals = analyzer.site_error_signals(url, str(exc) or exc.__class__.__name__)

    try:
        audit = await analyzer.recommend(client, business, signals)
    except analyzer.AnalyzerError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc

    row = await pool.fetchrow(
        f"""
        UPDATE businesses b SET industry_category = $2, ai_audit_summary = $3,
                                recommended_solutions = $4::jsonb, audit_updated_at = now()
        WHERE b.place_id = $1
        RETURNING {COLUMNS}
        """,
        business_id,
        audit["industry_category"],
        audit["ai_audit_summary"],
        audit["recommended_solutions"],
    )
    return dict(row)
