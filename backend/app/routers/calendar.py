"""Public booking: open 15-minute slots and booking a Google Meet walkthrough.

/availability and /book are public (no login) so prospects can use the /book page;
they are rate limited per IP and every booking is re-checked against Google free/busy.
"""

import asyncio
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status

from ..auth import CurrentUser, get_current_user
from ..config import get_settings
from ..models import BookingRequest
from ..ratelimit import RateLimit
from ..services import calendar as gcal

router = APIRouter(prefix="/api/calendar", tags=["calendar"])

_availability_limit = RateLimit(60, 60)
_book_limit = RateLimit(10, 3600, "Too many bookings from this connection. Please email us instead.")
_booking_lock = asyncio.Lock()  # no two bookings check-and-create at the same time


def _require_configured():
    settings = get_settings()
    if not settings.calendar_configured:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Online booking isn't set up yet.")
    return settings


def _check_day(settings, day: date, now: datetime) -> None:
    today = now.astimezone(gcal.tz(settings)).date()
    if day < today:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That date is in the past.")
    if day > today + timedelta(days=settings.booking_max_days_ahead):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, f"You can book up to {settings.booking_max_days_ahead} days ahead."
        )


async def _slots(settings, day: date, now: datetime) -> list[datetime]:
    try:
        return await asyncio.to_thread(gcal.available_slots, settings, day, now)
    except gcal.CalendarError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc


@router.get("/availability", dependencies=[Depends(_availability_limit)])
async def availability(day: date = Query(alias="date")):
    settings = _require_configured()
    now = datetime.now(timezone.utc)
    _check_day(settings, day, now)
    slots = await _slots(settings, day, now)
    return {
        "date": day.isoformat(),
        "timezone": settings.booking_timezone,
        "slot_minutes": settings.booking_slot_minutes,
        "slots": [{"start": s.isoformat(), "label": gcal.slot_label(s)} for s in slots],
    }


@router.post("/book", dependencies=[Depends(_book_limit)])
async def book(body: BookingRequest):
    settings = _require_configured()
    if body.website:  # honeypot filled in: a bot
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Booking failed.")

    zone = gcal.tz(settings)
    start = body.start_time if body.start_time.tzinfo else body.start_time.replace(tzinfo=zone)
    start = start.astimezone(zone)
    now = datetime.now(timezone.utc)
    _check_day(settings, start.date(), now)

    async with _booking_lock:
        open_slots = await _slots(settings, start.date(), now)
        if start not in open_slots:
            raise HTTPException(status.HTTP_409_CONFLICT, "That time was just taken. Please pick another slot.")
        try:
            result = await asyncio.to_thread(
                gcal.create_meeting,
                settings,
                start=start,
                business_name=body.business_name,
                contact_name=body.contact_name,
                contact_email=body.contact_email,
                notes=(body.notes or "").strip() or None,
            )
        except gcal.CalendarError as exc:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc

    return {
        "meet_link": result["meet_link"],
        "start": result["start"].isoformat(),
        "end": result["end"].isoformat(),
        "timezone": settings.booking_timezone,
    }


@router.get("/status")
async def calendar_status(_: CurrentUser = Depends(get_current_user)):
    """For the dashboard's Booking Link page: is booking configured, and with which hours."""
    s = get_settings()
    return {
        "configured": s.calendar_configured,
        "timezone": s.booking_timezone,
        "day_start_hour": s.booking_day_start_hour,
        "day_end_hour": s.booking_day_end_hour,
        "slot_minutes": s.booking_slot_minutes,
        "weekdays": sorted(s.booking_weekday_set),
    }
