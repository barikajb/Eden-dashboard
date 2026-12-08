"""Personalized demo site + walkthrough video jobs.

The API only queues jobs and hands them out: the heavy work (Chromium recording, TTS, FFmpeg) runs in
GitHub Actions (.github/workflows/demo-video.yml -> app/demo_worker.py), because the free Render
instance has 512 MB. The workflow's concurrency group runs one video at a time; each run drains the queue.

  POST /api/demos/generate          queue a job for a business, start the workflow
  GET  /api/demos/{job_id}/status   poll a job
  GET  /api/demos?business_id=...   latest job for a business (the drawer)
  POST /api/demo-worker/claim       worker: take the oldest queued job      (X-Worker-Secret)
  POST /api/demo-worker/jobs/{id}   worker: report progress / result        (X-Worker-Secret)
  GET  /api/demos/{id}/content      editable content + rendered page
  POST /api/demos/{id}/preview      render a draft (no save)
  PUT  /api/demos/{id}/content      save + publish the page to R2 right away
  POST /api/demos/{id}/ai-edit      Claude applies a plain-English change -> draft
  POST /api/demos/{id}/rerecord     new video of the edited demo, same links
"""

import hmac
import json
import logging
import re
import secrets
import time
import unicodedata
from typing import Literal
from urllib.parse import urlencode
from uuid import UUID

import asyncpg
import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from ..auth import CurrentUser, get_current_user
from ..config import get_settings
from ..db import get_pool
from ..services import demo_editor, r2
from ..services.demo_video_agent import Lead, render_site, validate_content
from .emails import city_from_address

log = logging.getLogger("demos")
router = APIRouter(tags=["demos"])

HIGHLIGHTS = ("chatbot", "booking", "ordering")
ACTIVE = ("queued", "generating_site", "recording", "rendering")
STUCK_RUNNING_MINUTES = 20  # no progress report for this long -> failed
REDISPATCH_AFTER_MINUTES = 10  # queued this long with no worker activity -> start the workflow again
_last_dispatch = 0.0

JOB_COLUMNS = """
    j.id AS job_id, j.business_id, j.slug, j.highlights, j.status, j.error,
    j.demo_url, j.video_url, j.watch_url, j.poster_url, j.created_at, j.started_at, j.updated_at, j.finished_at,
    j.kind, j.edited_at, (j.content IS NOT NULL) AS editable
"""


class DemoRequest(BaseModel):
    business_id: str = Field(min_length=1, max_length=300)
    highlights: list[Literal["chatbot", "booking", "ordering"]] = Field(default_factory=list, max_length=3)


class WorkerReport(BaseModel):
    status: Literal["generating_site", "recording", "rendering", "completed", "failed"]
    error: str | None = Field(default=None, max_length=1000)
    demo_url: str | None = Field(default=None, max_length=500)
    video_url: str | None = Field(default=None, max_length=500)
    watch_url: str | None = Field(default=None, max_length=500)
    poster_url: str | None = Field(default=None, max_length=500)
    content: dict | None = None  # the demo's content, saved so reps can edit it


def _job(row) -> dict:
    d = dict(row)
    d["job_id"] = str(d["job_id"])
    return d


def is_configured() -> bool:
    s = get_settings()
    return bool(s.github_token and s.github_repo and s.demo_worker_secret)


def slugify(name: str) -> str:
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    base = re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")[:40].strip("-") or "demo"
    return f"{base}-{secrets.token_hex(3)}"  # unguessable enough that demos can't be enumerated


async def dispatch_workflow(http: httpx.AsyncClient) -> None:
    """Start the GitHub Actions video worker (workflow_dispatch)."""
    global _last_dispatch
    s = get_settings()
    resp = await http.post(
        f"https://api.github.com/repos/{s.github_repo}/actions/workflows/{s.demo_workflow}/dispatches",
        headers={
            "Authorization": f"Bearer {s.github_token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
        json={"ref": s.demo_workflow_ref},
        timeout=20,
    )
    if resp.status_code != 204:
        log.warning("workflow dispatch failed: %s %s", resp.status_code, resp.text[:200])
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Couldn't start the video worker on GitHub ({resp.status_code}).")
    _last_dispatch = time.monotonic()


async def _heal(request: Request, job: dict) -> dict:
    """Fail jobs whose worker died; restart the worker if queued jobs sit untouched."""
    pool = get_pool()
    if job["status"] in ("generating_site", "recording", "rendering"):
        row = await pool.fetchrow(
            f"""
            UPDATE demo_jobs j SET status = 'failed', finished_at = now(), updated_at = now(),
                   error = 'The video worker stopped before finishing. Try again.'
            WHERE id = $1 AND status = ANY($2::text[]) AND updated_at < now() - make_interval(mins => $3)
            RETURNING {JOB_COLUMNS}
            """,
            UUID(job["job_id"]), list(ACTIVE[1:]), STUCK_RUNNING_MINUTES,
        )
        return _job(row) if row else job
    if job["status"] == "queued":
        idle = await pool.fetchval(
            """
            SELECT NOT EXISTS (SELECT 1 FROM demo_jobs WHERE status <> 'queued' AND updated_at > now() - make_interval(mins => $1))
               AND $2::timestamptz < now() - make_interval(mins => $1)
            """,
            REDISPATCH_AFTER_MINUTES, job["created_at"],
        )
        if idle and is_configured() and time.monotonic() - _last_dispatch > REDISPATCH_AFTER_MINUTES * 60:
            try:
                await dispatch_workflow(request.app.state.http)
                log.info("re-dispatched the video worker for idle queue")
            except HTTPException:
                pass
    return job


# ---------------------------------------------------------------------------
# dashboard
# ---------------------------------------------------------------------------
@router.post("/api/demos/generate")
async def generate(body: DemoRequest, request: Request, user: CurrentUser = Depends(get_current_user)):
    if not is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Demo videos aren't set up on the server yet: GITHUB_TOKEN, GITHUB_REPO and DEMO_WORKER_SECRET are needed.",
        )
    pool = get_pool()
    biz = await pool.fetchrow("SELECT place_id, name FROM businesses WHERE place_id = $1", body.business_id)
    if biz is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Business not found")

    active = await pool.fetchrow(
        f"SELECT {JOB_COLUMNS} FROM demo_jobs j WHERE business_id = $1 AND status = ANY($2::text[])", biz["place_id"], list(ACTIVE)
    )
    if active:
        return {**_job(active), "already_running": True}
    try:
        row = await pool.fetchrow(
            f"""
            INSERT INTO demo_jobs AS j (business_id, slug, highlights, requested_by) VALUES ($1, $2, $3, $4)
            RETURNING {JOB_COLUMNS}
            """,
            biz["place_id"], slugify(biz["name"]), list(dict.fromkeys(body.highlights)), user.id,
        )
    except asyncpg.UniqueViolationError:  # a second click raced the first
        row = await pool.fetchrow(
            f"SELECT {JOB_COLUMNS} FROM demo_jobs j WHERE business_id = $1 AND status = ANY($2::text[])", biz["place_id"], list(ACTIVE)
        )
        return {**_job(row), "already_running": True}

    try:
        await dispatch_workflow(request.app.state.http)
    except (HTTPException, httpx.HTTPError) as exc:
        detail = exc.detail if isinstance(exc, HTTPException) else "Couldn't reach GitHub to start the video worker."
        await pool.execute(
            "UPDATE demo_jobs SET status = 'failed', error = $2, finished_at = now(), updated_at = now() WHERE id = $1",
            row["job_id"], detail,
        )
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail) from exc
    return _job(row)


@router.get("/api/demos/{job_id}/status")
async def job_status(job_id: UUID, request: Request, _: CurrentUser = Depends(get_current_user)):
    row = await get_pool().fetchrow(f"SELECT {JOB_COLUMNS} FROM demo_jobs j WHERE id = $1", job_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Job not found")
    return await _heal(request, _job(row))


@router.get("/api/demos")
async def latest_for_business(business_id: str, request: Request, _: CurrentUser = Depends(get_current_user)):
    """The newest job for a business (null if none), so the drawer can show progress or the finished video."""
    row = await get_pool().fetchrow(
        f"SELECT {JOB_COLUMNS} FROM demo_jobs j WHERE business_id = $1 ORDER BY created_at DESC LIMIT 1", business_id
    )
    return await _heal(request, _job(row)) if row else None


# ---------------------------------------------------------------------------
# GitHub Actions worker
# ---------------------------------------------------------------------------
def require_worker(x_worker_secret: str = Header(default="")) -> None:
    expected = get_settings().demo_worker_secret
    if not expected or not hmac.compare_digest(x_worker_secret.encode(), expected.encode()):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Bad worker secret")


async def lead_for(conn, business_id: str, highlights: list[str]) -> dict:
    """What the demo template knows about the business (sent to the worker, used to render edits)."""
    biz = await conn.fetchrow(
        """
        SELECT name, address, phone_number, industry, google_type, industry_category,
               rating::float8 AS rating, review_count
        FROM businesses WHERE place_id = $1
        """,
        business_id,
    )
    booking_url = f"{get_settings().frontend_base}/book?{urlencode({'biz': biz['name']})}"
    return {
        "business_name": biz["name"],
        "city": city_from_address(biz["address"]).replace("your area", ""),
        "address": biz["address"] or "",
        "phone": biz["phone_number"] or "",
        "industry": biz["google_type"] or biz["industry"] or "",
        "category": biz["industry_category"] or "",
        "rating": biz["rating"],
        "review_count": biz["review_count"],
        "highlights": list(highlights or []),
        "booking_url": booking_url if booking_url.startswith("https://") else "",
    }


@router.post("/api/demo-worker/claim", dependencies=[Depends(require_worker)])
async def claim():
    pool = get_pool()
    row = await pool.fetchrow(
        """
        UPDATE demo_jobs SET status = 'generating_site', started_at = now(), updated_at = now()
        WHERE id = (
            SELECT id FROM demo_jobs WHERE status = 'queued' ORDER BY created_at
            FOR UPDATE SKIP LOCKED LIMIT 1
        )
        RETURNING id, slug, highlights, business_id, kind, content
        """
    )
    if row is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return {
        "job_id": str(row["id"]),
        "slug": row["slug"],
        "kind": row["kind"],
        "content": row["content"] if row["kind"] == "rerecord" else None,
        "lead": await lead_for(pool, row["business_id"], row["highlights"]),
    }


@router.post("/api/demo-worker/jobs/{job_id}", dependencies=[Depends(require_worker)])
async def report(job_id: UUID, body: WorkerReport):
    pool = get_pool()
    if body.status == "completed":
        urls = [body.demo_url, body.video_url, body.watch_url, body.poster_url]
        if not all(u and u.startswith("https://") for u in urls):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A completed job needs four https URLs")
        if body.content is not None and len(json.dumps(body.content)) > MAX_CONTENT_BYTES:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Content too large")
        async with pool.acquire() as conn, conn.transaction():
            business_id = await conn.fetchval(
                """
                UPDATE demo_jobs SET status = 'completed', error = NULL, demo_url = $2, video_url = $3, watch_url = $4,
                       poster_url = $5, content = COALESCE($7::jsonb, content), finished_at = now(), updated_at = now()
                WHERE id = $1 AND status = ANY($6::text[]) RETURNING business_id
                """,
                job_id, *urls, list(ACTIVE), body.content,
            )
            if business_id is None:
                raise HTTPException(status.HTTP_409_CONFLICT, "Job isn't running")
            await conn.execute(
                "UPDATE businesses SET demo_site_url = $2, demo_video_url = $3 WHERE place_id = $1",
                business_id, body.demo_url, body.watch_url,
            )
        return {"ok": True}

    done = body.status == "failed"
    updated = await pool.fetchval(
        """
        UPDATE demo_jobs SET status = $2, error = $3, updated_at = now(),
               finished_at = CASE WHEN $4 THEN now() ELSE finished_at END
        WHERE id = $1 AND status = ANY($5::text[]) RETURNING id
        """,
        job_id, body.status, (body.error or "Something went wrong") if done else None, done, list(ACTIVE),
    )
    if updated is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Job isn't running")
    return {"ok": True}


# ---------------------------------------------------------------------------
# editing: form + Claude, publish, re-record
# ---------------------------------------------------------------------------
MAX_CONTENT_BYTES = 60_000


class ContentBody(BaseModel):
    content: dict


class AiEditBody(BaseModel):
    instruction: str = Field(min_length=3, max_length=2000)
    content: dict | None = None  # the unsaved draft on screen; defaults to the published content


async def _editable(job_id: UUID) -> dict:
    """The job must be the business's latest finished demo, with saved content, and no video in progress."""
    pool = get_pool()
    job = await pool.fetchrow(
        "SELECT id, business_id, slug, status, content, highlights, edited_at, demo_url FROM demo_jobs WHERE id = $1", job_id
    )
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Demo not found")
    if job["status"] != "completed" or job["content"] is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This demo can't be edited (it was made before editing existed, or it didn't finish). Make a new version.")
    newer = await pool.fetchval(
        """
        SELECT 1 FROM demo_jobs WHERE business_id = $1 AND id <> $2
          AND (status = ANY($3::text[]) OR (status = 'completed' AND finished_at > (SELECT finished_at FROM demo_jobs WHERE id = $2)))
        """,
        job["business_id"], job_id, list(ACTIVE),
    )
    if newer:
        raise HTTPException(status.HTTP_409_CONFLICT, "A newer version of this demo exists or is being made. Reopen the drawer to edit the latest one.")
    return dict(job)


def _validated(content: dict, lead: Lead) -> dict:
    if len(json.dumps(content)) > MAX_CONTENT_BYTES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That demo is too large")
    try:
        return validate_content(content, lead)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc


async def _lead(job: dict) -> Lead:
    return Lead.from_dict(await lead_for(get_pool(), job["business_id"], job["highlights"]))


@router.get("/api/demos/{job_id}/content")
async def get_content(job_id: UUID, _: CurrentUser = Depends(get_current_user)):
    job = await _editable(job_id)
    lead = await _lead(job)
    content = _validated(job["content"], lead)
    return {"content": content, "html": render_site(lead, content), "demo_url": job["demo_url"], "edited_at": job["edited_at"]}


@router.post("/api/demos/{job_id}/preview")
async def preview(job_id: UUID, body: ContentBody, _: CurrentUser = Depends(get_current_user)):
    """Render a draft without saving it (live preview while editing the form)."""
    job = await _editable(job_id)
    lead = await _lead(job)
    content = _validated(body.content, lead)
    return {"content": content, "html": render_site(lead, content)}


@router.put("/api/demos/{job_id}/content")
async def publish_content(job_id: UUID, body: ContentBody, request: Request, _: CurrentUser = Depends(get_current_user)):
    """Save the edited content and publish the page to the demo's public URL right away."""
    job = await _editable(job_id)
    lead = await _lead(job)
    content = _validated(body.content, lead)
    page = render_site(lead, content)
    try:
        await r2.put_object(request.app.state.http, f"d/{job['slug']}", page.encode(), content_type="text/html; charset=utf-8")
    except r2.R2NotConfigured as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Can't publish edits: {exc}.") from exc
    except (RuntimeError, httpx.HTTPError) as exc:
        log.warning("publishing demo %s failed: %s", job_id, exc)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Couldn't upload the edited page. Try again.") from exc
    edited_at = await get_pool().fetchval(
        "UPDATE demo_jobs SET content = $2, highlights = $3, edited_at = now(), updated_at = now() WHERE id = $1 RETURNING edited_at",
        job_id, content, content["features"],
    )
    return {"content": content, "html": page, "edited_at": edited_at}


@router.post("/api/demos/{job_id}/ai-edit")
async def ai_edit(job_id: UUID, body: AiEditBody, _: CurrentUser = Depends(get_current_user)):
    """Claude applies a plain-English change. Returns a draft: nothing is saved until the rep publishes it."""
    job = await _editable(job_id)
    lead = await _lead(job)
    current = _validated(body.content if body.content is not None else job["content"], lead)
    try:
        raw, summary = await demo_editor.edit_with_claude(lead, current, body.instruction.strip())
    except demo_editor.EditorError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    try:
        content = validate_content(raw, lead)
    except ValueError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Claude's edit wasn't usable ({exc}). Try rewording it.") from exc
    return {"content": content, "html": render_site(lead, content), "summary": summary}


@router.post("/api/demos/{job_id}/rerecord")
async def rerecord(job_id: UUID, request: Request, user: CurrentUser = Depends(get_current_user)):
    """Record a new walkthrough of the edited demo, under the same links."""
    if not is_configured():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Demo videos aren't set up on the server yet.")
    job = await _editable(job_id)
    pool = get_pool()
    try:
        row = await pool.fetchrow(
            f"""
            INSERT INTO demo_jobs AS j (business_id, slug, highlights, requested_by, kind, content)
            VALUES ($1, $2, $3, $4, 'rerecord', $5)
            RETURNING {JOB_COLUMNS}
            """,
            job["business_id"], job["slug"], job["content"].get("features") or job["highlights"], user.id, job["content"],
        )
    except asyncpg.UniqueViolationError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, "A video is already being made for this business.") from exc
    try:
        await dispatch_workflow(request.app.state.http)
    except (HTTPException, httpx.HTTPError) as exc:
        detail = exc.detail if isinstance(exc, HTTPException) else "Couldn't reach GitHub to start the video worker."
        await pool.execute(
            "UPDATE demo_jobs SET status = 'failed', error = $2, finished_at = now(), updated_at = now() WHERE id = $1",
            row["job_id"], detail,
        )
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail) from exc
    return _job(row)
