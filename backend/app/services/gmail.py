"""Gmail API over plain HTTPS: OAuth2 consent, encrypted token storage, sending, and thread reads.

One Gmail account is "connected" at a time (the most recently connected row in gmail_tokens);
every outreach email goes out from it.
"""

import base64
import hashlib
import hmac
import logging
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr, formatdate
from uuid import UUID

import httpx
import jwt
from cryptography.fernet import Fernet, InvalidToken
from selectolax.parser import HTMLParser

from ..config import get_settings
from ..db import get_pool

log = logging.getLogger("gmail")

SCOPES = (
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.readonly",
)
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
API = "https://gmail.googleapis.com/gmail/v1/users/me"
SENDER_NAME = "Eden.xi"
STATE_PURPOSE = "gmail-oauth"


class GmailError(Exception):
    """A Gmail problem worth showing to the user as-is."""


class GmailNotConnected(GmailError):
    pass


# ---------------------------------------------------------------------------
# config, state and token encryption
# ---------------------------------------------------------------------------
def is_configured() -> bool:
    s = get_settings()
    return bool(s.google_client_id and s.google_client_secret and s.gmail_redirect_uri)


def _fernet() -> Fernet:
    digest = hashlib.sha256((get_settings().jwt_signing_key + ":gmail-tokens").encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _encrypt(value: str | None) -> str | None:
    return _fernet().encrypt(value.encode()).decode() if value else None


def _decrypt(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return _fernet().decrypt(value.encode()).decode()
    except InvalidToken:  # JWT_SECRET changed since the account was connected
        return None


def make_state(user_id: UUID) -> str:
    """Signed, short-lived OAuth `state` so the callback only accepts flows our admins started."""
    now = datetime.now(timezone.utc)
    payload = {"sub": str(user_id), "purpose": STATE_PURPOSE, "iat": now, "exp": now + timedelta(minutes=10)}
    return jwt.encode(payload, get_settings().jwt_signing_key, algorithm="HS256")


def read_state(state: str) -> UUID:
    try:
        payload = jwt.decode(state, get_settings().jwt_signing_key, algorithms=["HS256"])
        if payload.get("purpose") != STATE_PURPOSE:
            raise ValueError("wrong purpose")
        return UUID(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise GmailError("The Gmail sign-in link expired. Please try connecting again.") from exc


def consent_url(state: str) -> str:
    s = get_settings()
    params = {
        "client_id": s.google_client_id,
        "redirect_uri": s.gmail_redirect_uri,
        "response_type": "code",
        "scope": " ".join(SCOPES),
        "access_type": "offline",  # we need a refresh token
        "prompt": "consent",  # ...and Google only returns one on the consent screen
        "include_granted_scopes": "true",
        "state": state,
    }
    return f"{AUTH_URL}?{httpx.QueryParams(params)}"


# ---------------------------------------------------------------------------
# tokens
# ---------------------------------------------------------------------------
async def exchange_code(client: httpx.AsyncClient, code: str) -> dict:
    s = get_settings()
    resp = await client.post(
        TOKEN_URL,
        data={
            "code": code,
            "client_id": s.google_client_id,
            "client_secret": s.google_client_secret,
            "redirect_uri": s.gmail_redirect_uri,
            "grant_type": "authorization_code",
        },
        timeout=20,
    )
    if resp.status_code != 200:
        log.warning("Gmail code exchange failed: %s %s", resp.status_code, resp.text[:300])
        raise GmailError("Google did not accept the sign-in. Please try connecting again.")
    tokens = resp.json()
    granted = set(tokens.get("scope", "").split())
    if not set(SCOPES) <= granted:
        raise GmailError("Please tick both Gmail permissions (send and read) on the Google screen.")
    return tokens


async def profile_email(client: httpx.AsyncClient, access_token: str) -> str:
    resp = await client.get(f"{API}/profile", headers={"Authorization": f"Bearer {access_token}"}, timeout=20)
    if resp.status_code != 200:
        raise GmailError("Connected to Google, but could not read the Gmail address.")
    return resp.json()["emailAddress"].lower()


async def save_tokens(email: str, tokens: dict, user_id: UUID) -> None:
    expiry = datetime.now(timezone.utc) + timedelta(seconds=int(tokens.get("expires_in", 3600)))
    refresh = tokens.get("refresh_token")
    pool = get_pool()
    if not refresh:
        # Google can omit it on a re-consent; keep the one we already have for this mailbox
        row = await pool.fetchrow("SELECT refresh_token FROM gmail_tokens WHERE email = $1", email)
        refresh = _decrypt(row["refresh_token"]) if row else None
        if not refresh:
            raise GmailError("Google did not grant offline access. Remove Eden's access in your Google account and connect again.")
    await pool.execute(
        """
        INSERT INTO gmail_tokens (email, access_token, refresh_token, token_expiry, connected_by, updated_at)
        VALUES ($1, $2, $3, $4, $5, now())
        ON CONFLICT (email) DO UPDATE SET
            access_token = EXCLUDED.access_token, refresh_token = EXCLUDED.refresh_token,
            token_expiry = EXCLUDED.token_expiry, connected_by = EXCLUDED.connected_by, updated_at = now()
        """,
        email,
        _encrypt(tokens["access_token"]),
        _encrypt(refresh),
        expiry,
        user_id,
    )


async def connected_email() -> str | None:
    row = await get_pool().fetchrow("SELECT email, refresh_token FROM gmail_tokens ORDER BY updated_at DESC LIMIT 1")
    return row["email"] if row and _decrypt(row["refresh_token"]) else None


class Account:
    """The connected mailbox, with an access token refreshed on demand."""

    def __init__(self, email: str, access_token: str | None, refresh_token: str, expiry: datetime | None):
        self.email = email
        self._access = access_token
        self._refresh = refresh_token
        self._expiry = expiry

    @classmethod
    async def load(cls) -> "Account":
        if not is_configured():
            raise GmailNotConnected("Gmail isn't set up on the server yet (missing Google OAuth settings).")
        row = await get_pool().fetchrow("SELECT * FROM gmail_tokens ORDER BY updated_at DESC LIMIT 1")
        refresh = _decrypt(row["refresh_token"]) if row else None
        if not row or not refresh:
            raise GmailNotConnected("No Eden email is connected. Ask an admin to click “Connect Eden Email”.")
        return cls(row["email"], _decrypt(row["access_token"]), refresh, row["token_expiry"])

    async def token(self, client: httpx.AsyncClient) -> str:
        if self._access and self._expiry and self._expiry > datetime.now(timezone.utc) + timedelta(seconds=60):
            return self._access
        s = get_settings()
        resp = await client.post(
            TOKEN_URL,
            data={
                "client_id": s.google_client_id,
                "client_secret": s.google_client_secret,
                "refresh_token": self._refresh,
                "grant_type": "refresh_token",
            },
            timeout=20,
        )
        if resp.status_code != 200:
            log.warning("Gmail token refresh failed for %s: %s %s", self.email, resp.status_code, resp.text[:300])
            if resp.status_code in (400, 401) and "invalid_grant" in resp.text:
                # revoked, password changed, or a Testing-mode app's 7-day limit: make them reconnect
                await get_pool().execute("DELETE FROM gmail_tokens WHERE email = $1", self.email)
                raise GmailNotConnected("The Eden email connection expired. Click “Connect Eden Email” to reconnect.")
            raise GmailError("Google is not responding right now. Try again in a minute.")
        data = resp.json()
        self._access = data["access_token"]
        self._expiry = datetime.now(timezone.utc) + timedelta(seconds=int(data.get("expires_in", 3600)))
        await get_pool().execute(
            "UPDATE gmail_tokens SET access_token = $2, token_expiry = $3 WHERE email = $1",
            self.email,
            _encrypt(self._access),
            self._expiry,
        )
        return self._access

    async def send(self, client: httpx.AsyncClient, raw: bytes) -> tuple[str, str]:
        token = await self.token(client)
        resp = await client.post(
            f"{API}/messages/send",
            headers={"Authorization": f"Bearer {token}"},
            json={"raw": base64.urlsafe_b64encode(raw).decode()},
            timeout=30,
        )
        if resp.status_code != 200:
            log.warning("Gmail send failed: %s %s", resp.status_code, resp.text[:500])
            if resp.status_code == 429 or "dailyLimitExceeded" in resp.text or "rateLimitExceeded" in resp.text:
                raise GmailError("Gmail's sending limit was reached. Try again later.")
            raise GmailError(f"Gmail refused the email ({resp.status_code}).")
        data = resp.json()
        return data["id"], data["threadId"]

    async def thread(self, client: httpx.AsyncClient, thread_id: str) -> dict | None:
        token = await self.token(client)
        resp = await client.get(
            f"{API}/threads/{thread_id}",
            headers={"Authorization": f"Bearer {token}"},
            params=[("format", "metadata"), ("metadataHeaders", "From")],
            timeout=20,
        )
        if resp.status_code == 404:
            return None  # thread deleted from the mailbox
        if resp.status_code != 200:
            raise GmailError(f"Could not read Gmail thread ({resp.status_code}).")
        return resp.json()


# ---------------------------------------------------------------------------
# message building, unsubscribe links
# ---------------------------------------------------------------------------
def unsubscribe_token(place_id: str) -> str:
    key = get_settings().jwt_signing_key.encode()
    return hmac.new(key, f"unsubscribe:{place_id}".encode(), hashlib.sha256).hexdigest()[:32]


def unsubscribe_url(place_id: str) -> str:
    base = get_settings().api_base
    if not base:
        raise GmailError("Set PUBLIC_API_URL (or GMAIL_REDIRECT_URI) on the server so emails can include an unsubscribe link.")
    query = httpx.QueryParams({"b": place_id, "t": unsubscribe_token(place_id)})
    return f"{base}/api/unsubscribe?{query}"


def _html_to_text(body_html: str) -> str:
    tree = HTMLParser(body_html.replace("<br>", "\n").replace("<br/>", "\n").replace("<br />", "\n"))
    for a in tree.css("a[href]"):
        href = a.attributes.get("href") or ""
        text = a.text(strip=True)
        if href and href != text:
            a.replace_with(f"{text} ({href})")
    # paragraphs and list items, in document order; list items become "- " bullets
    blocks: list[str] = []
    for node in tree.root.traverse():  # document order (css("p, li") would group by selector)
        if node.tag not in ("p", "li"):
            continue
        if node.tag == "li":
            text = " ".join(node.text(strip=False).split())
            if not text:
                continue
            if blocks and blocks[-1].startswith("- "):
                blocks[-1] += "\n- " + text  # keep one list together
            else:
                blocks.append("- " + text)
        else:
            text = node.text(strip=False).strip()
            if text:
                blocks.append(text)
    if not blocks:
        blocks = [tree.text(separator="\n")]
    return "\n\n".join(blocks)


def build_message(*, sender: str, to: str, subject: str, body_html: str, unsubscribe: str, mailing_address: str) -> bytes:
    from html import escape

    footer_html = (
        '<hr style="border:none;border-top:1px solid #ddd;margin:24px 0 12px">'
        f'<p style="font-size:12px;color:#888;line-height:1.5">Eden.xi · {escape(mailing_address)}<br>'
        f'Not interested? <a href="{escape(unsubscribe)}" style="color:#888">Unsubscribe</a> and we won\'t email you again.</p>'
    )
    html_doc = f'<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#222">{body_html}{footer_html}</div>'
    text = (
        f"{_html_to_text(body_html)}\n\n--\nEden.xi · {mailing_address}\n"
        f"Not interested? Unsubscribe: {unsubscribe}\n"
    )

    msg = EmailMessage()
    msg["From"] = formataddr((SENDER_NAME, sender))
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=False)
    # lets Gmail/Outlook show their own one-click "Unsubscribe" button (RFC 8058)
    msg["List-Unsubscribe"] = f"<{unsubscribe}>"
    msg["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click"
    msg.set_content(text)
    msg.add_alternative(html_doc, subtype="html")
    return msg.as_bytes()
