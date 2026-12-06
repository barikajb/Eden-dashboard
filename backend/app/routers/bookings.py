"""Cal.com webhook -> CRM, plus the booking list shown in the lead drawer.

Cal.com (Settings -> Developer -> Webhooks) POSTs BOOKING_CREATED / BOOKING_RESCHEDULED /
BOOKING_CANCELLED to /api/webhooks/cal, signed with HMAC-SHA256 of the raw body using
CAL_WEBHOOK_SECRET (header X-Cal-Signature-256). Each booking:
  * is matched to a business (same email as an earlier booking -> phone -> exact name),
    or added as a new "Inbound booking (Cal.com)" lead,
  * moves that business's open deal forward to "Meeting Booked", or creates one (unassigned),
  * is stored in `bookings` and noted in the call history.
Repeated deliveries of the same booking are ignored.
"""

import hashlib
import hmac
import json
import logging
import re
import uuid
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status

from ..auth import CurrentUser, get_current_user
from ..config import get_settings
from ..db import get_pool

router = APIRouter(tags=["bookings"])
log = logging.getLogger("bookings")

ET = ZoneInfo("America/New_York")
INBOUND_INDUSTRY = "inbound booking (cal.com)"  # lowercase like Places industries; UI capitalizes
OPEN_STAGES = ("Cold", "Demo Sent", "Meeting Booked")
STAGE_ORDER = {"Cold": 0, "Demo Sent": 1, "Meeting Booked": 2}

# Cal.com booking-question identifiers we look for (add a "Business name" question in Cal.com)
BUSINESS_KEYS = ("business_name", "business", "businessName", "company", "company_name")
PHONE_KEYS = ("attendeePhoneNumber", "phone", "phone_number", "phoneNumber")
NOTES_KEYS = ("notes", "additional_notes", "message")


# ---------------------------------------------------------------------------
# payload helpers (defensive: Cal.com's payload varies a little between versions)
# ---------------------------------------------------------------------------
def _response(p: dict, keys) -> str | None:
    responses = p.get("responses") or {}
    for k in keys:
        v = responses.get(k)
        if isinstance(v, dict):
            v = v.get("value")
        if isinstance(v, str) and v.strip():
            return v.strip()
    return None


def _parse_time(value) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def _digits10(phone: str | None) -> str | None:
    d = re.sub(r"\D", "", phone or "")
    return d[-10:] if len(d) >= 10 else None


def _norm_name(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _meet_url(p: dict) -> str | None:
    for candidate in (
        (p.get("metadata") or {}).get("videoCallUrl"),
        (p.get("videoCallData") or {}).get("url"),
        p.get("location"),
    ):
        if isinstance(candidate, str) and candidate.startswith("https://"):
            return candidate
    return None


def _extract(p: dict) -> dict:
    attendee = (p.get("attendees") or [{}])[0] or {}
    contact_name = _response(p, ("name",)) or attendee.get("name") or "Unknown"
    contact_email = _response(p, ("email",)) or attendee.get("email")
    return {
        "uid": p.get("uid"),
        "start": _parse_time(p.get("startTime")),
        "end": _parse_time(p.get("endTime")),
        "contact_name": contact_name,
        "contact_email": (contact_email or "").strip().lower() or None,
        "contact_phone": _response(p, PHONE_KEYS) or attendee.get("phoneNumber"),
        "business_name": _response(p, BUSINESS_KEYS),
        "notes": _response(p, NOTES_KEYS) or p.get("additionalNotes") or None,
        "meet_url": _meet_url(p),
        "previous_uid": p.get("rescheduleUid") or p.get("fromReschedule") or p.get("rescheduledFromUid")
        or (p.get("originalRescheduledBooking") or {}).get("uid"),
    }


def _when(dt: datetime) -> str:
    local = dt.astimezone(ET)
    hour = local.hour % 12 or 12
    return f"{local:%a %b} {local.day}, {hour}:{local.minute:02d} {'AM' if local.hour < 12 else 'PM'} ET"


# ---------------------------------------------------------------------------
# matching and pipeline updates
# ---------------------------------------------------------------------------
async def _find_or_create_business(conn, b: dict) -> tuple[str, bool]:
    if b["contact_email"]:
        found = await conn.fetchval(
            "SELECT business_id FROM bookings WHERE lower(contact_email) = $1 AND business_id IS NOT NULL "
            "ORDER BY created_at DESC LIMIT 1",
            b["contact_email"],
        )
        if found:
            return found, False

    phone = _digits10(b["contact_phone"])
    if phone:
        rows = await conn.fetch(
            "SELECT place_id FROM businesses "
            "WHERE right(regexp_replace(coalesce(phone_number, ''), '\\D', '', 'g'), 10) = $1 LIMIT 2",
            phone,
        )
        if len(rows) == 1:
            return rows[0]["place_id"], False

    if b["business_name"] and len(_norm_name(b["business_name"])) >= 3:
        rows = await conn.fetch(
            "SELECT place_id FROM businesses WHERE regexp_replace(lower(name), '[^a-z0-9]', '', 'g') = $1 LIMIT 2",
            _norm_name(b["business_name"]),
        )
        if len(rows) == 1:
            return rows[0]["place_id"], False

    place_id = f"cal:{uuid.uuid4().hex}"
    await conn.execute(
        """
        INSERT INTO businesses (place_id, name, business_status, industry, phone_number,
                                audit_status, has_ai_chatbot, has_online_ordering, has_ssl, is_mobile_friendly,
                                call_status, caller_notes)
        VALUES ($1, $2, 'OPERATIONAL', $3, $4, 'skipped_no_site', NULL, NULL, NULL, NULL, 'booked_demo', $5)
        """,
        place_id,
        b["business_name"] or b["contact_name"],
        INBOUND_INDUSTRY,
        b["contact_phone"],
        f"Contact: {b['contact_name']}" + (f" <{b['contact_email']}>" if b["contact_email"] else ""),
    )
    return place_id, True


async def _ensure_meeting_deal(conn, business_id: str) -> tuple[str, str]:
    """Move the open deal forward to Meeting Booked, or create one. Returns (deal_id, what_happened)."""
    deal = await conn.fetchrow(
        "SELECT id, stage FROM deals WHERE business_id = $1 AND stage = ANY($2::text[])",
        business_id,
        list(OPEN_STAGES),
    )
    if deal:
        if STAGE_ORDER[deal["stage"]] < STAGE_ORDER["Meeting Booked"]:
            await conn.execute("UPDATE deals SET stage = 'Meeting Booked' WHERE id = $1", deal["id"])
            return deal["id"], "advanced"
        return deal["id"], "unchanged"
    deal_id = await conn.fetchval(
        "INSERT INTO deals (business_id, stage) VALUES ($1, 'Meeting Booked') RETURNING id", business_id
    )
    return deal_id, "created"


async def _log(conn, business_id: str, note: str) -> None:
    await conn.execute(
        "INSERT INTO call_logs (business_id, rep_id, outcome, notes, source) VALUES ($1, NULL, 'Meeting Booked', $2, 'cal.com')",
        business_id,
        note,
    )


async def _handle_booked(conn, b: dict, rescheduled: bool) -> dict:
    existing = await conn.fetchrow("SELECT id, start_time, status FROM bookings WHERE cal_uid = $1", b["uid"])
    if existing and existing["start_time"] == b["start"] and existing["status"] == "booked":
        return {"duplicate": True}

    business_id = deal_id = None
    if rescheduled and b["previous_uid"]:
        prev = await conn.fetchrow(
            "UPDATE bookings SET status = 'rescheduled' WHERE cal_uid = $1 RETURNING business_id, deal_id",
            b["previous_uid"],
        )
        if prev:
            business_id, deal_id = prev["business_id"], prev["deal_id"]

    created_business = False
    if business_id is None:
        business_id, created_business = await _find_or_create_business(conn, b)
    deal_id_new, deal_action = await _ensure_meeting_deal(conn, business_id)
    deal_id = deal_id or deal_id_new

    await conn.execute(
        """
        INSERT INTO bookings (cal_uid, business_id, deal_id, status, start_time, end_time, business_name,
                              contact_name, contact_email, contact_phone, meet_url, notes)
        VALUES ($1, $2, $3, 'booked', $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (cal_uid) DO UPDATE SET
            status = 'booked', start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time,
            meet_url = COALESCE(EXCLUDED.meet_url, bookings.meet_url),
            business_id = EXCLUDED.business_id, deal_id = EXCLUDED.deal_id
        """,
        b["uid"], business_id, deal_id, b["start"], b["end"], b["business_name"],
        b["contact_name"], b["contact_email"], b["contact_phone"], b["meet_url"], b["notes"],
    )

    who = b["contact_name"] + (f" <{b['contact_email']}>" if b["contact_email"] else "")
    if b["contact_phone"]:
        who += f", {b['contact_phone']}"
    note = f"{'Rescheduled' if rescheduled else 'Booked'} via Cal.com for {_when(b['start'])}: {who}"
    if b["notes"]:
        note += f"\nNotes: {b['notes']}"
    await _log(conn, business_id, note)
    await conn.execute("UPDATE businesses SET call_status = 'booked_demo' WHERE place_id = $1", business_id)

    return {
        "business_id": business_id,
        "new_lead": created_business,
        "deal_id": str(deal_id),
        "deal": deal_action,
    }


# ---------------------------------------------------------------------------
# routes
# ---------------------------------------------------------------------------
@router.post("/api/webhooks/cal")
async def cal_webhook(request: Request, x_cal_signature_256: str | None = Header(default=None)):
    secret = get_settings().cal_webhook_secret
    if not secret:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Cal.com webhook is not configured")
    raw = await request.body()
    expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not x_cal_signature_256 or not hmac.compare_digest(expected, x_cal_signature_256.strip().lower()):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Bad signature")

    try:
        body = json.loads(raw)
    except ValueError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid JSON")
    trigger = body.get("triggerEvent")
    p = body.get("payload") or {}

    if trigger not in ("BOOKING_CREATED", "BOOKING_RESCHEDULED", "BOOKING_CANCELLED"):
        return {"ok": True, "ignored": trigger}  # e.g. PING from "Test webhook"

    b = _extract(p)
    if not b["uid"] or (trigger != "BOOKING_CANCELLED" and not b["start"]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Missing booking uid or start time")

    async with get_pool().acquire() as conn:
        async with conn.transaction():
            if trigger == "BOOKING_CANCELLED":
                row = await conn.fetchrow(
                    "UPDATE bookings SET status = 'cancelled' WHERE cal_uid = $1 AND status <> 'cancelled' "
                    "RETURNING business_id, start_time",
                    b["uid"],
                )
                if row and row["business_id"]:
                    await conn.execute(
                        "UPDATE businesses SET caller_notes = concat_ws(E'\\n', caller_notes, $2::text) WHERE place_id = $1",
                        row["business_id"],
                        f"Cal.com meeting for {_when(row['start_time'])} was cancelled.",
                    )
                result = {"cancelled": bool(row)}
            else:
                result = await _handle_booked(conn, b, rescheduled=trigger == "BOOKING_RESCHEDULED")

    log.info("Cal.com %s %s -> %s", trigger, b["uid"], result)
    return {"ok": True, **result}


@router.get("/api/bookings/{business_id}")
async def list_bookings(business_id: str, user: CurrentUser = Depends(get_current_user)):
    if not user.is_admin:
        allowed = await get_pool().fetchval(
            "SELECT 1 FROM deals WHERE business_id = $1 AND assigned_rep_id = $2", business_id, user.id
        )
        if not allowed:
            return []
    rows = await get_pool().fetch(
        """
        SELECT id, status, start_time, end_time, contact_name, contact_email, contact_phone, meet_url, notes, created_at
        FROM bookings WHERE business_id = $1 ORDER BY start_time DESC
        """,
        business_id,
    )
    return [{**dict(r), "id": str(r["id"])} for r in rows]
