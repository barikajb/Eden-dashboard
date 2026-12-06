"""Google Calendar: free/busy lookups and creating events with a Google Meet link.

Credentials come from .env, in this order:
  1. OAuth refresh token (GOOGLE_OAUTH_CLIENT_ID / _SECRET / _REFRESH_TOKEN) - works with personal Gmail.
  2. Service account (GOOGLE_SERVICE_ACCOUNT_JSON). Creating Meet links with a service account only
     works on Google Workspace with domain-wide delegation (set GOOGLE_SERVICE_ACCOUNT_SUBJECT).

The Google client library is synchronous, so callers run these functions in a worker thread.
"""

import json
import threading
import uuid
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from ..config import Settings

SCOPES = [
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.readonly",  # free/busy
]

_lock = threading.Lock()  # one Google call at a time (shared credentials refresh in place)
_credentials = None


class CalendarNotConfigured(RuntimeError):
    pass


class CalendarError(RuntimeError):
    pass


def _get_credentials(settings: Settings):
    global _credentials
    if _credentials is not None:
        return _credentials

    if settings.google_oauth_client_id and settings.google_oauth_client_secret and settings.google_oauth_refresh_token:
        from google.oauth2.credentials import Credentials

        _credentials = Credentials(
            token=None,
            refresh_token=settings.google_oauth_refresh_token,
            client_id=settings.google_oauth_client_id,
            client_secret=settings.google_oauth_client_secret,
            token_uri="https://oauth2.googleapis.com/token",
            scopes=SCOPES,
        )
    elif settings.google_service_account_json:
        from google.oauth2 import service_account

        raw = settings.google_service_account_json.strip()
        info = json.loads(raw if raw.startswith("{") else Path(raw).read_text(encoding="utf-8"))
        creds = service_account.Credentials.from_service_account_info(info, scopes=SCOPES)
        if settings.google_service_account_subject:
            creds = creds.with_subject(settings.google_service_account_subject)
        _credentials = creds
    else:
        raise CalendarNotConfigured("Google Calendar is not configured")
    return _credentials


def _service(settings: Settings):
    from googleapiclient.discovery import build

    return build("calendar", "v3", credentials=_get_credentials(settings), cache_discovery=False)


def _call(request):
    from googleapiclient.errors import HttpError

    try:
        return request.execute(num_retries=2)
    except HttpError as exc:
        reason = getattr(exc, "reason", "") or str(exc)
        raise CalendarError(f"Google Calendar error: {reason}") from exc


# ---------------------------------------------------------------------------
# slots
# ---------------------------------------------------------------------------
def tz(settings: Settings) -> ZoneInfo:
    return ZoneInfo(settings.booking_timezone)


def slot_label(dt: datetime) -> str:
    hour = dt.hour % 12 or 12
    return f"{hour}:{dt.minute:02d} {'AM' if dt.hour < 12 else 'PM'}"


def candidate_slots(day: date, settings: Settings, now: datetime) -> list[datetime]:
    """Every slot start in business hours on `day`, past the minimum notice."""
    zone = tz(settings)
    if day.weekday() not in settings.booking_weekday_set:
        return []
    start = datetime.combine(day, time(settings.booking_day_start_hour), zone)
    end = datetime.combine(day, time(settings.booking_day_end_hour), zone)
    step = timedelta(minutes=settings.booking_slot_minutes)
    earliest = now + timedelta(minutes=settings.booking_min_notice_minutes)

    slots, t = [], start
    while t + step <= end:
        if t >= earliest:
            slots.append(t)
        t += step
    return slots


def busy_intervals(settings: Settings, start: datetime, end: datetime) -> list[tuple[datetime, datetime]]:
    body = {
        "timeMin": start.isoformat(),
        "timeMax": end.isoformat(),
        "timeZone": settings.booking_timezone,
        "items": [{"id": settings.google_calendar_id}],
    }
    with _lock:
        result = _call(_service(settings).freebusy().query(body=body))
    cal = result.get("calendars", {}).get(settings.google_calendar_id, {})
    if cal.get("errors"):
        raise CalendarError(f"Google Calendar error: {cal['errors'][0].get('reason', 'unknown')}")
    return [
        (datetime.fromisoformat(b["start"].replace("Z", "+00:00")), datetime.fromisoformat(b["end"].replace("Z", "+00:00")))
        for b in cal.get("busy", [])
    ]


def available_slots(settings: Settings, day: date, now: datetime) -> list[datetime]:
    slots = candidate_slots(day, settings, now)
    if not slots:
        return []
    step = timedelta(minutes=settings.booking_slot_minutes)
    busy = busy_intervals(settings, slots[0], slots[-1] + step)
    return [s for s in slots if not any(b_start < s + step and s < b_end for b_start, b_end in busy)]


# ---------------------------------------------------------------------------
# booking
# ---------------------------------------------------------------------------
def create_meeting(
    settings: Settings,
    *,
    start: datetime,
    business_name: str,
    contact_name: str,
    contact_email: str,
    notes: str | None,
) -> dict:
    end = start + timedelta(minutes=settings.booking_slot_minutes)
    description = "\n".join(
        line
        for line in (
            "Booked from the Eden.xi booking page.",
            "",
            f"Business: {business_name}",
            f"Contact: {contact_name} <{contact_email}>",
            f"Notes: {notes}" if notes else "",
        )
        if line is not None
    ).strip()
    event = {
        "summary": f"Eden.xi walkthrough: {business_name}",
        "description": description,
        "start": {"dateTime": start.isoformat(), "timeZone": settings.booking_timezone},
        "end": {"dateTime": end.isoformat(), "timeZone": settings.booking_timezone},
        "attendees": [{"email": contact_email, "displayName": contact_name}],
        "conferenceData": {
            "createRequest": {
                "requestId": uuid.uuid4().hex,
                "conferenceSolutionKey": {"type": "hangoutsMeet"},
            }
        },
        "reminders": {"useDefault": True},
    }
    with _lock:
        created = _call(
            _service(settings)
            .events()
            .insert(
                calendarId=settings.google_calendar_id,
                body=event,
                conferenceDataVersion=1,
                sendUpdates="all",  # emails the invite (with the Meet link) to the prospect
            )
        )

    meet_link = created.get("hangoutLink")
    if not meet_link:
        for ep in created.get("conferenceData", {}).get("entryPoints", []):
            if ep.get("entryPointType") == "video":
                meet_link = ep.get("uri")
                break
    return {"event_id": created.get("id"), "meet_link": meet_link, "start": start, "end": end}
