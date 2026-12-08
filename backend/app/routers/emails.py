"""Email outreach: connect the Eden Gmail account, templates, send, reply sync, history, unsubscribe."""

import asyncio
import logging
from datetime import datetime, timezone
from html import escape

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse

from ..auth import CurrentUser, get_current_user, require_admin
from ..config import get_settings
from ..db import get_pool
from ..models import EmailSend
from ..services import gmail

log = logging.getLogger("emails")
router = APIRouter(tags=["emails"])

LOG_SELECT = """
SELECT e.id, e.business_id, e.sent_by, u.name AS sent_by_name, e.rep_email, e.template_id,
       e.recipient_email, e.subject, e.status, e.sent_at, e.replied_at
FROM email_logs e
LEFT JOIN users u ON u.id = e.sent_by
"""


def _log_dict(row) -> dict:
    d = dict(row)
    d["sent_by"] = str(d["sent_by"]) if d["sent_by"] else None
    return d


def city_from_address(address: str | None) -> str:
    """'123 Main St, Tampa, FL 33607, USA' -> 'Tampa'."""
    parts = [p.strip() for p in (address or "").split(",") if p.strip()]
    if parts and parts[-1].upper() in ("USA", "US", "UNITED STATES"):
        parts = parts[:-1]
    return parts[-2] if len(parts) >= 2 else "your area"


def demo_link(business_name: str, custom_url: str | None = None) -> str:
    """The lead's own generated demo site if one was made, else the generic eden-xi.com demo page."""
    from urllib.parse import urlencode

    if custom_url:
        return custom_url
    return f"{get_settings().demo_base_url}?{urlencode({'biz': business_name})}"


# Used when a lead hasn't had an AI audit yet (kept in step with frontend/src/lib/email.js).
FALLBACK_SUMMARY = "We noticed a few opportunities to capture more local leads online."
FALLBACK_SOLUTIONS = [
    {"solution": "A fast, mobile-friendly website", "reason": "so customers can find you, see your services and call in one tap"},
    {"solution": "An AI assistant on your site", "reason": "answers questions and captures leads around the clock"},
    {"solution": "Online booking or ordering", "reason": "commission-free, right on your own website"},
]


def solutions_html(solutions: list | None) -> str:
    items = [s for s in (solutions or []) if isinstance(s, dict) and s.get("solution")] or FALLBACK_SOLUTIONS
    lis = "".join(
        f"<li><strong>{escape(str(s['solution']))}</strong> — {escape(str(s.get('reason') or ''))}</li>" for s in items
    )
    return f"<ul>{lis}</ul>"


def solutions_text(solutions: list | None) -> str:
    items = [s for s in (solutions or []) if isinstance(s, dict) and s.get("solution")] or FALLBACK_SOLUTIONS
    return ", ".join(str(s["solution"]) for s in items)


def fill_placeholders(
    text: str, *, name: str, address: str | None, html: bool,
    summary: str | None = None, solutions: list | None = None,
    demo_site_url: str | None = None, demo_video_url: str | None = None,
) -> str:
    """Fill any {{...}} the rep left in (the dashboard normally fills them before sending)."""
    site = demo_link(name, demo_site_url)
    values = {
        "business_name": name,
        "city": city_from_address(address),
        "demo_link": site,
        "demo_video_link": demo_video_url or site,  # no video yet: the demo page is the next best thing
        "ai_audit_summary": summary or FALLBACK_SUMMARY,
    }
    for key, value in values.items():
        text = text.replace("{{" + key + "}}", escape(value) if html else value)
    return text.replace("{{recommended_solutions}}", solutions_html(solutions) if html else solutions_text(solutions))


def _gmail_http(request: Request):
    return request.app.state.http


# ---------------------------------------------------------------------------
# connect the Eden Gmail account
# ---------------------------------------------------------------------------
@router.get("/api/auth/gmail/login")
async def gmail_login(user: CurrentUser = Depends(require_admin)):
    """Returns the Google consent URL; the dashboard sends the browser there."""
    if not gmail.is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Gmail isn't set up on the server yet: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GMAIL_REDIRECT_URI are needed.",
        )
    return {"url": gmail.consent_url(gmail.make_state(user.id))}


@router.get("/api/auth/gmail/callback")
async def gmail_callback(
    request: Request, code: str | None = None, state: str | None = None, error: str | None = None
):
    """Google redirects here after the consent screen; we store the tokens and send the browser back."""
    back = get_settings().frontend_base + "/"

    def done(result: str, message: str = "") -> RedirectResponse:
        params = {"gmail": result, **({"message": message} if message else {})}
        from urllib.parse import urlencode

        return RedirectResponse(f"{back}?{urlencode(params)}", status_code=status.HTTP_303_SEE_OTHER)

    if error:
        return done("error", "Google sign-in was cancelled." if error == "access_denied" else f"Google said: {error}")
    if not code or not state:
        return done("error", "Missing sign-in details from Google.")
    try:
        user_id = gmail.read_state(state)
        client = _gmail_http(request)
        tokens = await gmail.exchange_code(client, code)
        email = await gmail.profile_email(client, tokens["access_token"])
        await gmail.save_tokens(email, tokens, user_id)
    except gmail.GmailError as exc:
        return done("error", str(exc))
    log.info("Gmail connected: %s", email)
    return done("connected")


@router.get("/api/auth/gmail/status")
async def gmail_status(_: CurrentUser = Depends(get_current_user)):
    email = await gmail.connected_email() if gmail.is_configured() else None
    return {"configured": gmail.is_configured(), "connected": email is not None, "email": email}


# ---------------------------------------------------------------------------
# templates, send, history
# ---------------------------------------------------------------------------
@router.get("/api/email-templates")
async def list_templates(_: CurrentUser = Depends(get_current_user)):
    rows = await get_pool().fetch("SELECT id, name, subject, body_html, created_at FROM email_templates ORDER BY id")
    return [dict(r) for r in rows]


@router.post("/api/emails/send", status_code=201)
async def send_email(body: EmailSend, request: Request, user: CurrentUser = Depends(get_current_user)):
    settings = get_settings()
    pool = get_pool()
    biz = await pool.fetchrow(
        """
        SELECT place_id, name, address, unsubscribed_at, ai_audit_summary, recommended_solutions,
               demo_site_url, demo_video_url
        FROM businesses WHERE place_id = $1
        """,
        body.business_id,
    )
    if biz is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Business not found")
    if biz["unsubscribed_at"] is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{biz['name']} unsubscribed from our emails. Don't email them again.")
    if not settings.mailing_address.strip():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Emails need a mailing address in the footer (anti-spam law). An admin must set MAILING_ADDRESS on the server.",
        )
    if body.template_id is not None and not await pool.fetchval("SELECT 1 FROM email_templates WHERE id = $1", body.template_id):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That template no longer exists.")

    audit = {
        "summary": biz["ai_audit_summary"],
        "solutions": biz["recommended_solutions"],
        "demo_site_url": biz["demo_site_url"],
        "demo_video_url": biz["demo_video_url"],
    }
    subject = fill_placeholders(body.subject, name=biz["name"], address=biz["address"], html=False, **audit)
    body_html = fill_placeholders(body.body_html, name=biz["name"], address=biz["address"], html=True, **audit)
    client = _gmail_http(request)
    try:
        account = await gmail.Account.load()
        raw = gmail.build_message(
            sender=account.email,
            to=body.recipient_email,
            subject=subject,
            body_html=body_html,
            unsubscribe=gmail.unsubscribe_url(biz["place_id"]),
            mailing_address=settings.mailing_address.strip(),
        )
        message_id, thread_id = await account.send(client, raw)
    except gmail.GmailNotConnected as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    except gmail.GmailError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc

    async with pool.acquire() as conn:
        async with conn.transaction():
            log_id = await conn.fetchval(
                """
                INSERT INTO email_logs (business_id, sent_by, rep_email, template_id, recipient_email, subject,
                                        status, gmail_message_id, gmail_thread_id)
                VALUES ($1, $2, $3, $4, $5, $6, 'sent', $7, $8)
                RETURNING id
                """,
                biz["place_id"],
                user.id,
                account.email,
                body.template_id,
                body.recipient_email,
                subject,
                message_id,
                thread_id,
            )
            # the address that was actually used becomes the business's contact email
            await conn.execute(
                "UPDATE businesses SET contact_email = $2 WHERE place_id = $1 AND contact_email IS DISTINCT FROM $2",
                biz["place_id"],
                body.recipient_email,
            )
            row = await conn.fetchrow(f"{LOG_SELECT} WHERE e.id = $1", log_id)
    return _log_dict(row)


@router.get("/api/businesses/{business_id}/emails")
async def business_emails(business_id: str, _: CurrentUser = Depends(get_current_user)):
    pool = get_pool()
    biz = await pool.fetchrow(
        "SELECT place_id, name, address, contact_email, unsubscribed_at, demo_site_url, demo_video_url FROM businesses WHERE place_id = $1",
        business_id,
    )
    if biz is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Business not found")
    rows = await pool.fetch(f"{LOG_SELECT} WHERE e.business_id = $1 ORDER BY e.sent_at DESC", business_id)
    return {
        "contact_email": biz["contact_email"],
        "unsubscribed_at": biz["unsubscribed_at"],
        "city": city_from_address(biz["address"]),
        "demo_link": demo_link(biz["name"], biz["demo_site_url"]),
        "demo_video_link": biz["demo_video_url"] or demo_link(biz["name"], biz["demo_site_url"]),
        "emails": [_log_dict(r) for r in rows],
    }


# ---------------------------------------------------------------------------
# reply sync
# ---------------------------------------------------------------------------
BOUNCE_SENDERS = ("mailer-daemon@", "postmaster@")


def _header(message: dict, name: str) -> str:
    for h in message.get("payload", {}).get("headers", []):
        if h.get("name", "").lower() == name.lower():
            return h.get("value", "")
    return ""


@router.post("/api/emails/sync-replies")
async def sync_replies(request: Request, _: CurrentUser = Depends(get_current_user)):
    """Check Gmail threads of sent emails for a reply (or a bounce) and update their status."""
    try:
        account = await gmail.Account.load()
    except gmail.GmailNotConnected as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    pool = get_pool()
    rows = await pool.fetch(
        """
        SELECT id, rep_email, gmail_thread_id, sent_at FROM email_logs
        WHERE status = 'sent' AND gmail_thread_id IS NOT NULL AND rep_email = $1
          AND sent_at > now() - interval '90 days'
        ORDER BY sent_at DESC
        LIMIT 300
        """,
        account.email,
    )
    client = _gmail_http(request)
    sem = asyncio.Semaphore(5)
    counts = {"checked": len(rows), "replied": 0, "bounced": 0}

    async def check(row) -> None:
        async with sem:
            try:
                thread = await account.thread(client, row["gmail_thread_id"])
            except gmail.GmailNotConnected:
                raise
            except gmail.GmailError as exc:
                log.info("Reply sync skipped thread %s: %s", row["gmail_thread_id"], exc)
                return
        if not thread:
            return
        sent_ms = row["sent_at"].timestamp() * 1000
        rep = row["rep_email"].lower()
        for message in sorted(thread.get("messages", []), key=lambda m: int(m.get("internalDate", 0))):
            when_ms = int(message.get("internalDate", 0))
            sender = _header(message, "From").lower()
            if when_ms <= sent_ms - 1000 or not sender or rep in sender:
                continue
            new_status = "bounced" if any(b in sender for b in BOUNCE_SENDERS) else "replied"
            when = datetime.fromtimestamp(when_ms / 1000, tz=timezone.utc)
            await pool.execute(
                """
                UPDATE email_logs SET status = $2::text, replied_at = CASE WHEN $2::text = 'replied' THEN $3::timestamptz ELSE NULL END
                WHERE id = $1 AND status = 'sent'
                """,
                row["id"],
                new_status,
                when,
            )
            counts[new_status] += 1
            return

    try:
        await asyncio.gather(*(check(r) for r in rows))
    except gmail.GmailNotConnected as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    return counts


# ---------------------------------------------------------------------------
# unsubscribe (public: linked from every email footer)
# ---------------------------------------------------------------------------
def _page(title: str, message: str, form: str = "") -> HTMLResponse:
    return HTMLResponse(
        f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>{escape(title)}</title>
<style>body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#050814;color:#f8fafc;
font-family:system-ui,-apple-system,"Segoe UI",sans-serif}}main{{max-width:420px;padding:32px;text-align:center}}
h1{{font-size:1.4rem;margin:0 0 .5rem}}p{{color:#94a3b8;line-height:1.6}}button{{margin-top:1rem;background:#007bff;
color:#fff;border:0;border-radius:10px;padding:.7rem 1.4rem;font-size:1rem;cursor:pointer}}</style></head>
<body><main><h1>{escape(title)}</h1><p>{escape(message)}</p>{form}</main></body></html>""",
        headers={"Cache-Control": "no-store"},
    )


async def _valid_business(b: str, t: str) -> str | None:
    import hmac

    if not b or not t or not hmac.compare_digest(t, gmail.unsubscribe_token(b)):
        return None
    return await get_pool().fetchval("SELECT name FROM businesses WHERE place_id = $1", b)


@router.get("/api/unsubscribe", include_in_schema=False)
async def unsubscribe_page(b: str = Query(""), t: str = Query("")):
    # A confirm button (not an instant GET) so link scanners in mail filters can't unsubscribe people.
    name = await _valid_business(b, t)
    if name is None:
        return _page("Link not valid", "This unsubscribe link is incomplete. Reply to our email with “unsubscribe” and we'll remove you.")
    form = (
        f'<form method="post" action="/api/unsubscribe?b={escape(b, quote=True)}&amp;t={escape(t, quote=True)}">'
        '<button type="submit">Unsubscribe</button></form>'
    )
    return _page("Unsubscribe from Eden.xi emails?", f"We'll stop emailing {name}.", form)


@router.post("/api/unsubscribe", include_in_schema=False)
async def unsubscribe(b: str = Query(""), t: str = Query("")):
    # also the RFC 8058 one-click target that Gmail/Outlook POST to
    name = await _valid_business(b, t)
    if name is None:
        return _page("Link not valid", "This unsubscribe link is incomplete. Reply to our email with “unsubscribe” and we'll remove you.")
    await get_pool().execute(
        "UPDATE businesses SET unsubscribed_at = COALESCE(unsubscribed_at, now()) WHERE place_id = $1", b
    )
    log.info("Unsubscribed: %s", b)
    return _page("You're unsubscribed", f"We won't email {name} again. Sorry for the bother!")
