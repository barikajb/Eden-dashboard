"""Google Places API (New) Text Search client."""

import re
from dataclasses import dataclass

import httpx

SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"
FIELD_MASK = (
    "places.id,places.displayName,places.formattedAddress,places.businessStatus,"
    "places.nationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,"
    "places.primaryTypeDisplayName,places.primaryType,nextPageToken"
)

_ZIP_AFTER_STATE = re.compile(r"\b[A-Z]{2}\s+(\d{5})(?:-\d{4})?\b")
_ANY_ZIP = re.compile(r"\b(\d{5})(?:-\d{4})?\b")


class PlacesError(Exception):
    pass


@dataclass
class Place:
    place_id: str
    name: str
    address: str | None
    zip_code: str | None
    phone_number: str | None
    website_url: str | None
    rating: float | None
    review_count: int
    google_type: str | None = None  # primaryTypeDisplayName, e.g. "Dentist"
    primary_type: str | None = None  # primaryType, e.g. "dentist", "department_store"


def extract_zip(text: str | None) -> str | None:
    if not text:
        return None
    m = _ZIP_AFTER_STATE.search(text)
    if m:
        return m.group(1)
    matches = _ANY_ZIP.findall(text)
    return matches[-1] if matches else None


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


async def search_operational_places(
    client: httpx.AsyncClient, api_key: str, text_query: str, max_pages: int, page_size: int = 20
) -> tuple[list[Place], int]:
    """Return (operational places, number of API pages fetched)."""
    if not api_key:
        raise PlacesError("GOOGLE_PLACES_API_KEY is not configured on the server")

    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": FIELD_MASK,
    }
    places: dict[str, Place] = {}
    page_token: str | None = None
    pages = 0

    while pages < max_pages:
        body: dict = {"textQuery": text_query, "pageSize": page_size}
        if page_token:
            body["pageToken"] = page_token
        resp = await client.post(SEARCH_URL, json=body, headers=headers, timeout=20)
        pages += 1
        if resp.status_code != 200:
            try:
                message = resp.json().get("error", {}).get("message", resp.text)
            except ValueError:
                message = resp.text
            raise PlacesError(f"Google Places error ({resp.status_code}): {message[:300]}")

        data = resp.json()
        for raw in data.get("places", []):
            # Strict operational filter: drop anything not OPERATIONAL before it touches the DB.
            if raw.get("businessStatus") != "OPERATIONAL":
                continue
            pid = raw.get("id")
            if not pid:
                continue
            address = _clean(raw.get("formattedAddress"))
            places[pid] = Place(
                place_id=pid,
                name=(raw.get("displayName") or {}).get("text") or "(unnamed)",
                address=address,
                zip_code=extract_zip(address),
                phone_number=_clean(raw.get("nationalPhoneNumber")),
                website_url=_clean(raw.get("websiteUri")),
                rating=raw.get("rating"),
                review_count=int(raw.get("userRatingCount") or 0),
                google_type=_clean((raw.get("primaryTypeDisplayName") or {}).get("text")),
                primary_type=_clean(raw.get("primaryType")),
            )

        page_token = data.get("nextPageToken")
        if not page_token:
            break

    return list(places.values()), pages
