"""Google Business quick lookup + import, and the AI website analyzer."""

import asyncio
import logging
from uuid import UUID

import asyncpg
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status

from ..auth import CurrentUser, get_current_user
from ..config import get_settings
from ..db import get_pool
from ..models import PlaceImport, QuickSearch
from ..services import analyzer
from ..services.auditor import SITE_TIMEOUT_SECONDS, _audit_page, find_contact_email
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
        None,  # Google primaryType: not looked up; a hand-picked business is kept even if it's a chain
    )
    request.app.state.auditor.wake()
    row = await pool.fetchrow(f"SELECT {COLUMNS} FROM businesses b WHERE b.place_id = $1", body.place_id)
    return dict(row)


async def analyze_one(app, business_id: str) -> dict:
    """Scrape one business's site, ask the AI what to pitch, save it. Shared by single and bulk analysis.

    Raises LookupError (no such business) or analyzer.AnalyzerError (AI unavailable / unusable reply).
    """
    pool = get_pool()
    biz = await pool.fetchrow(f"SELECT {COLUMNS} FROM businesses b WHERE b.place_id = $1", business_id)
    if biz is None:
        raise LookupError(business_id)
    business = dict(biz)
    settings = get_settings()
    client = app.state.http
    email = None

    url = business.get("website_url")
    if not url:
        signals = analyzer.no_website_signals()
    else:
        try:
            result, html, final_url = await asyncio.wait_for(
                _audit_page(url, client, app.state.auditor.browser, settings.audit_http_timeout_seconds, settings.deep_audit),
                timeout=SITE_TIMEOUT_SECONDS,
            )
            signals = await asyncio.to_thread(  # CPU-heavy parsing off the event loop
                analyzer.extract_signals, html, final_url, ssl_ok=result.has_ssl, mobile=result.is_mobile_friendly
            )
            try:  # same pass picks up a contact email for outreach
                email = await find_contact_email(html, final_url, client, settings.audit_http_timeout_seconds)
            except Exception as exc:  # noqa: BLE001
                log.info("Email scan failed for %s: %s", url, exc)
        except Exception as exc:  # noqa: BLE001 - an unreachable site is itself a finding
            log.info("Analyzer could not load %s: %s", url, exc)
            signals = analyzer.site_error_signals(url, str(exc) or exc.__class__.__name__)

    audit = await analyzer.recommend(client, business, signals)
    row = await pool.fetchrow(
        f"""
        UPDATE businesses b SET industry_category = $2, ai_audit_summary = $3,
                                recommended_solutions = $4::jsonb, audit_updated_at = now(),
                                contact_email = COALESCE(b.contact_email, $5),
                                email_scanned_at = CASE WHEN $6 THEN now() ELSE b.email_scanned_at END,
                                -- the AI saw the site and named a different industry: redo the checks for it
                                audit_checks = CASE WHEN b.audit_industry IS DISTINCT FROM $2::varchar
                                                    THEN NULL ELSE b.audit_checks END
        WHERE b.place_id = $1
        RETURNING {COLUMNS}
        """,
        business_id,
        audit["industry_category"],
        audit["ai_audit_summary"],
        audit["recommended_solutions"],
        email,
        bool(url),
    )
    return dict(row)


@router.post("/api/businesses/{business_id}/analyze")
async def analyze_business(business_id: str, request: Request, _: CurrentUser = Depends(get_current_user)):
    """Scrape the business's site for signals, ask the AI what to pitch, save and return the audit."""
    try:
        return await analyze_one(request.app, business_id)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Business not found") from exc
    except analyzer.AnalyzerError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc


# ---------------------------------------------------------------------------
# bulk analysis for a saved batch
# ---------------------------------------------------------------------------
BULK_CONCURRENCY = 2  # sites fetched at once, across ALL bulk jobs (keeps the 512 MB server safe)
_bulk_slots = asyncio.Semaphore(BULK_CONCURRENCY)

JOB_COLUMNS = "id AS job_id, batch_id, status, total_count, completed_count, failed_count, force, last_error, created_at, finished_at"


def _job_dict(row) -> dict:
    d = dict(row)
    d["batch_id"] = str(d["batch_id"])
    return d


async def _unaudited_count(batch_id: UUID) -> int:
    return await get_pool().fetchval(
        """
        SELECT count(*) FROM batch_businesses bb JOIN businesses b ON b.place_id = bb.place_id
        WHERE bb.batch_id = $1 AND b.ai_audit_summary IS NULL AND b.is_large_business IS NOT TRUE
        """,
        batch_id,
    )


async def run_bulk_audit(app, job_id: int, place_ids: list[str]) -> None:
    """Background worker: analyze each business, two at a time, counting progress on the job row."""
    pool = get_pool()

    async def one(place_id: str) -> None:
        async with _bulk_slots:
            error = None
            try:
                await analyze_one(app, place_id)
            except LookupError:
                error = f"{place_id}: deleted"
            except analyzer.AnalyzerError as exc:
                error = f"{place_id}: {exc}"
            except Exception as exc:  # noqa: BLE001 - one bad site must not stop the job
                log.exception("Bulk audit failed for %s", place_id)
                error = f"{place_id}: {exc.__class__.__name__}"
            if error:
                await pool.execute(
                    "UPDATE batch_audit_jobs SET failed_count = failed_count + 1, last_error = $2 WHERE id = $1",
                    job_id,
                    error[:500],
                )
            else:
                await pool.execute("UPDATE batch_audit_jobs SET completed_count = completed_count + 1 WHERE id = $1", job_id)

    try:
        await asyncio.gather(*(one(pid) for pid in place_ids))
        await pool.execute(
            "UPDATE batch_audit_jobs SET status = 'completed', finished_at = now() WHERE id = $1 AND status = 'running'", job_id
        )
        log.info("Bulk audit job %s finished", job_id)
    except Exception as exc:  # noqa: BLE001
        log.exception("Bulk audit job %s crashed", job_id)
        await pool.execute(
            "UPDATE batch_audit_jobs SET status = 'failed', finished_at = now(), last_error = $2 WHERE id = $1",
            job_id,
            str(exc)[:500],
        )


async def fail_interrupted_jobs() -> None:
    """On startup: jobs still 'running' died with the previous server process (deploy/restart)."""
    n = await get_pool().execute(
        """
        UPDATE batch_audit_jobs SET status = 'failed', finished_at = now(),
               last_error = COALESCE(last_error, 'Interrupted by a server restart; start it again to finish the rest')
        WHERE status = 'running'
        """
    )
    if n != "UPDATE 0":
        log.info("Marked interrupted bulk audit jobs as failed (%s)", n)


@router.post("/api/batches/{batch_id}/analyze-bulk")
async def analyze_bulk(
    batch_id: UUID,
    request: Request,
    background: BackgroundTasks,
    force: bool = False,
    user: CurrentUser = Depends(get_current_user),
):
    pool = get_pool()
    if not await pool.fetchval("SELECT 1 FROM search_batches WHERE id = $1", batch_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found")
    running = await pool.fetchrow(f"SELECT {JOB_COLUMNS} FROM batch_audit_jobs WHERE batch_id = $1 AND status = 'running'", batch_id)
    if running:
        return {"job_id": running["job_id"], "total_count": running["total_count"], "already_running": True}

    rows = await pool.fetch(
        """
        SELECT b.place_id FROM batch_businesses bb JOIN businesses b ON b.place_id = bb.place_id
        WHERE bb.batch_id = $1 AND ($2 OR b.ai_audit_summary IS NULL) AND b.is_large_business IS NOT TRUE
        ORDER BY b.review_count DESC, b.name
        """,
        batch_id,
        force,
    )
    if not rows:
        return {"message": "All businesses in this batch are already audited", "total_count": 0}
    place_ids = [r["place_id"] for r in rows]
    try:
        job_id = await pool.fetchval(
            "INSERT INTO batch_audit_jobs (batch_id, total_count, force, started_by) VALUES ($1, $2, $3, $4) RETURNING id",
            batch_id,
            len(place_ids),
            force,
            user.id,
        )
    except asyncpg.UniqueViolationError:  # someone else started one a moment ago
        running = await pool.fetchrow(f"SELECT {JOB_COLUMNS} FROM batch_audit_jobs WHERE batch_id = $1 AND status = 'running'", batch_id)
        return {"job_id": running["job_id"], "total_count": running["total_count"], "already_running": True}

    background.add_task(run_bulk_audit, request.app, job_id, place_ids)
    return {"job_id": job_id, "total_count": len(place_ids)}


@router.get("/api/batches/{batch_id}/audit-status")
async def audit_status(batch_id: UUID, _: CurrentUser = Depends(get_current_user)):
    """Latest bulk audit job for the batch (job_id is null if none ran yet), plus how many leads still lack an audit."""
    row = await get_pool().fetchrow(
        f"SELECT {JOB_COLUMNS} FROM batch_audit_jobs WHERE batch_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1", batch_id
    )
    job = _job_dict(row) if row else {"job_id": None, "status": None, "total_count": 0, "completed_count": 0, "failed_count": 0}
    return {**job, "unaudited_count": await _unaudited_count(batch_id)}
