"""Background website auditor.

The queue lives in Postgres (audit_status = 'pending'), so audits interrupted by a
Render spin-down are picked up again on the next startup.

Per site: fetch with httpx (fast path); fall back to headless Chromium only when the
response looks blocked or JS-rendered, or the fast fetch could not connect.
"""

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx

from ..config import Settings
from ..db import get_pool
from .detectors import AuditResult, analyze, contact_page_urls, extract_emails, needs_browser, pick_business_email
from .chains import domain_counts, large_business_reason
from .industry import SUBPAGE_HINTS, Page, chatbot_check, classify_industry, needs_for, run_checks

log = logging.getLogger("auditor")

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
BROWSER_HEADERS = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}
# Pages are downloaded only up to this size: what we look for (chat widgets, booking links, footers
# with emails) is near the top, and parsing more on Render's tiny CPU starved the web server.
MAX_HTML_BYTES = 1_000_000
MAX_HTML_CHARS = 1_000_000
# Extra same-site pages fetched when a feature this industry needs isn't on the homepage
MAX_SUBPAGES = 2
# Upper bound per site, including time spent waiting for the shared browser.
SITE_TIMEOUT_SECONDS = 180
# A site whose audit has started this many times without finishing is assumed to
# crash the server (e.g. Chromium exceeding the memory limit) and is marked failed.
MAX_AUDIT_ATTEMPTS = 2
# Keep Chromium within a 512 MB instance.
CHROMIUM_ARGS = [
    "--disable-dev-shm-usage",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "--renderer-process-limit=1",
    "--js-flags=--max-old-space-size=192",
]
BLOCKED_RESOURCE_TYPES = ("image", "media", "font", "stylesheet")


def normalize_url(url: str) -> str:
    url = url.strip()
    if not url.lower().startswith(("http://", "https://")):
        url = "http://" + url
    return url


class BrowserPool:
    """One lazily-started Chromium shared by all audits, gated by a semaphore."""

    def __init__(self, concurrency: int):
        self._sem = asyncio.Semaphore(max(1, concurrency))
        self._lock = asyncio.Lock()
        self._pw = None
        self._browser = None

    async def _get_browser(self):
        async with self._lock:
            if self._browser is not None and self._browser.is_connected():
                return self._browser
            from playwright.async_api import async_playwright

            if self._pw is None:
                self._pw = await async_playwright().start()
            self._browser = await self._pw.chromium.launch(headless=True, args=CHROMIUM_ARGS)
            return self._browser

    async def render(self, url: str, timeout_s: float, ignore_https_errors: bool) -> tuple[str, str, list[str]]:
        """Return (final_url, html, resource URLs requested by the page)."""
        from playwright.async_api import TimeoutError as PWTimeout

        async with self._sem:
            browser = await self._get_browser()
            context = await browser.new_context(
                user_agent=USER_AGENT,
                viewport={"width": 1366, "height": 900},
                ignore_https_errors=ignore_https_errors,
            )
            requested: list[str] = []
            try:
                page = await context.new_page()

                async def block_heavy(route):
                    if route.request.resource_type in BLOCKED_RESOURCE_TYPES:
                        await route.abort()
                    else:
                        await route.continue_()

                await page.route("**/*", block_heavy)
                page.on("request", lambda req: requested.append(req.url))

                await page.goto(url, wait_until="domcontentloaded", timeout=timeout_s * 1000)
                try:
                    await page.wait_for_load_state("networkidle", timeout=8000)
                except PWTimeout:
                    pass
                await page.wait_for_timeout(2500)  # give chat widgets time to inject
                html = await page.content()
                frame_urls = [f.url for f in page.frames]
                return page.url, html, requested + frame_urls
            finally:
                await context.close()

    async def close(self) -> None:
        try:
            if self._browser is not None:
                await self._browser.close()
            if self._pw is not None:
                await self._pw.stop()
        except Exception:  # noqa: BLE001
            log.exception("Error closing browser")
        self._browser = None
        self._pw = None


def _merge(fast: AuditResult, deep: AuditResult) -> AuditResult:
    """Combine the httpx result with the rendered-page result (a feature found by either counts)."""
    chatbot = fast.chatbot_vendor or deep.chatbot_vendor
    ordering = fast.ordering_provider or deep.ordering_provider
    return AuditResult(
        has_ssl=fast.has_ssl,  # httpx validated the certificate; keep its verdict
        is_mobile_friendly=fast.is_mobile_friendly or deep.is_mobile_friendly,
        has_ai_chatbot=chatbot is not None,
        chatbot_vendor=chatbot,
        has_online_ordering=ordering is not None,
        ordering_provider=ordering,
    )


async def fetch_html(client: httpx.AsyncClient, url: str, timeout_s: float) -> tuple[int, str, str]:
    """GET a page, keeping at most MAX_HTML_BYTES of it. Returns (status, final URL, text).

    Non-HTML responses (PDFs, images) come back with empty text. Raises httpx.HTTPError.
    """
    async with client.stream("GET", url, headers=BROWSER_HEADERS, timeout=timeout_s, follow_redirects=True) as resp:
        ctype = resp.headers.get("content-type", "").lower()
        chunks: list[bytes] = []
        if not ctype or "html" in ctype or "xml" in ctype or "text/plain" in ctype:
            size = 0
            async for chunk in resp.aiter_bytes():
                chunks.append(chunk)
                size += len(chunk)
                if size >= MAX_HTML_BYTES:
                    break
        raw = b"".join(chunks)[:MAX_HTML_BYTES]
        try:
            text = raw.decode(resp.charset_encoding or "utf-8", errors="replace")
        except LookupError:
            text = raw.decode("utf-8", errors="replace")
        return resp.status_code, str(resp.url), text


async def _fetch_any_cert(client: httpx.AsyncClient, url: str, timeout_s: float) -> tuple[int, str, str, bool]:
    """fetch_html, retrying without certificate checks (expired certificates are common on small-business
    sites). The last value is True when the certificate was invalid."""
    try:
        return (*await fetch_html(client, url, timeout_s), False)
    except httpx.ConnectError as exc:
        if "certificate" not in str(exc).lower() and "ssl" not in str(exc).lower():
            raise
    async with httpx.AsyncClient(verify=False) as insecure:
        return (*await fetch_html(insecure, url, timeout_s), True)


def _subpage_urls(page: Page, page_url: str, keys: list[str], limit: int) -> list[str]:
    """Same-site links that look like where the missing features would live, most important need first."""
    from urllib.parse import urljoin, urlparse

    host = urlparse(page_url).netloc.lower().removeprefix("www.")
    links: list[tuple[str, str]] = []
    for a in page.tree.css("a[href]"):
        href = (a.attributes.get("href") or "").strip()
        if not href or href.startswith(("mailto:", "tel:", "#", "javascript:", "sms:")):
            continue
        url = urljoin(page_url, href).split("#", 1)[0]
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or parsed.netloc.lower().removeprefix("www.") != host:
            continue
        if parsed.path.lower().endswith((".pdf", ".jpg", ".jpeg", ".png", ".gif", ".zip", ".doc", ".docx")):
            continue
        if url.rstrip("/") == page_url.rstrip("/"):
            continue
        links.append((url, (parsed.path + " " + a.text(strip=True)).lower()))

    urls: list[str] = []
    for key in keys:
        for url, text in links:
            if url not in urls and any(h in text for h in SUBPAGE_HINTS.get(key, ())):
                urls.append(url)
                break
        if len(urls) >= limit:
            break
    return urls


async def find_contact_email(html: str, page_url: str, client: httpx.AsyncClient, timeout_s: float,
                             extra_pages: list[tuple[str, str]] | None = None) -> str | None:
    """First business email on the homepage, else on pages already fetched, else on its linked contact page."""
    emails = await asyncio.to_thread(extract_emails, html) if html else []
    for _url, text in extra_pages or []:
        if emails:
            break
        emails = await asyncio.to_thread(extract_emails, text)
    if not emails:
        seen = {u for u, _ in extra_pages or []}
        urls = await asyncio.to_thread(contact_page_urls, html, page_url) if html else []
        for contact_url in urls:
            if contact_url in seen:
                continue
            try:
                status, _final, text = await fetch_html(client, contact_url, timeout_s)
            except httpx.HTTPError:
                continue
            if status < 400:
                emails = await asyncio.to_thread(extract_emails, text)
                if emails:
                    break
    return pick_business_email(emails, page_url)


async def audit_site(
    url: str, client: httpx.AsyncClient, browser: BrowserPool, timeout_s: float, deep: bool = False,
    needs: list[str] | None = None,
) -> AuditResult:
    """Check the site's features (generic + the ones this industry needs), then find a contact email."""
    result, html, final_url, resource_urls = await _audit_page_full(url, client, browser, timeout_s, deep)
    needs = needs or []

    pages = [await asyncio.to_thread(Page, html, resource_urls)]
    checks = await asyncio.to_thread(run_checks, needs, pages)
    missing = [c["key"] for c in checks if not c["present"]]
    extra: list[tuple[str, str]] = []
    if missing:
        for sub_url in await asyncio.to_thread(_subpage_urls, pages[0], final_url, missing, MAX_SUBPAGES):
            try:
                status, sub_final, text = await fetch_html(client, sub_url, timeout_s)
            except httpx.HTTPError:
                continue
            if status < 400 and text:
                extra.append((sub_final, text))
                pages.append(await asyncio.to_thread(Page, text))
        if len(pages) > 1:
            checks = await asyncio.to_thread(run_checks, needs, pages)

    if not result.has_ai_chatbot:  # a chat widget can sit on an inner page only
        for sub_url, text in extra:
            sub = await asyncio.to_thread(analyze, text, sub_url)
            if sub.has_ai_chatbot:
                result.has_ai_chatbot, result.chatbot_vendor = True, sub.chatbot_vendor
                break
    result.checks = checks + [chatbot_check(result.chatbot_vendor)]
    if "ordering" not in needs:  # online ordering only means something for food businesses
        result.has_online_ordering = None
        result.ordering_provider = None
    else:
        ordering = next(c for c in checks if c["key"] == "ordering")
        result.has_online_ordering = ordering["present"]
        result.ordering_provider = ordering["provider"]

    try:
        result.contact_email = await find_contact_email(html, final_url, client, timeout_s, extra)
    except Exception as exc:  # noqa: BLE001 - an email miss must never fail the audit
        log.info("Email scan failed for %s: %s", url, exc)
    return result


async def _audit_page(
    url: str, client: httpx.AsyncClient, browser: BrowserPool, timeout_s: float, deep: bool
) -> tuple[AuditResult, str, str]:
    result, html, final_url, _resources = await _audit_page_full(url, client, browser, timeout_s, deep)
    return result, html, final_url


async def _audit_page_full(
    url: str, client: httpx.AsyncClient, browser: BrowserPool, timeout_s: float, deep: bool
) -> tuple[AuditResult, str, str, list[str]]:
    url = normalize_url(url)
    cert_invalid = False
    status_code = 0
    html = ""
    final_url = url
    fetched = False

    # --- fast path: httpx ---
    try:
        status_code, final_url, html, cert_invalid = await _fetch_any_cert(client, url, timeout_s)
        fetched = True
    except httpx.HTTPError:
        pass

    use_browser = (not fetched) or await asyncio.to_thread(needs_browser, status_code, html)
    resource_urls: list[str] = []

    if not use_browser:
        if status_code >= 400:
            raise RuntimeError(f"HTTP {status_code}")
        fast = await asyncio.to_thread(analyze, html, final_url)
        if cert_invalid:
            fast.has_ssl = False
        if not deep or (fast.has_ai_chatbot and fast.has_online_ordering):
            return fast, html, final_url, resource_urls
        try:
            d_url, d_html, d_urls = await browser.render(
                final_url, timeout_s=timeout_s * 2, ignore_https_errors=cert_invalid
            )
        except Exception as exc:  # noqa: BLE001
            log.info("Deep check failed for %s, keeping fast result: %s", url, exc)
            return fast, html, final_url, resource_urls
        d_html = d_html[:MAX_HTML_CHARS]
        # scan the rendered page too: some sites inject the footer (and its email) with JavaScript
        deep_result = await asyncio.to_thread(analyze, d_html, d_url, d_urls)
        return _merge(fast, deep_result), html + "\n" + d_html, final_url, d_urls

    if use_browser:
        try:
            final_url, html, resource_urls = await browser.render(
                url, timeout_s=timeout_s * 2, ignore_https_errors=cert_invalid
            )
            html = html[:MAX_HTML_CHARS]
        except Exception as exc:  # noqa: BLE001
            if not fetched:
                raise RuntimeError(f"Site unreachable: {exc}") from exc
            log.info("Browser fallback failed for %s, using httpx result: %s", url, exc)

    if not fetched and not html:
        raise RuntimeError("Site unreachable")
    if fetched and status_code >= 400 and not resource_urls:
        raise RuntimeError(f"HTTP {status_code}")

    result = await asyncio.to_thread(analyze, html, final_url, resource_urls)
    if cert_invalid:
        result.has_ssl = False
    return result, html, final_url, resource_urls


# Neon's free plan pauses the database after 5 idle minutes and allows 100 compute-hours a month.
# So the idle worker must not touch the database every few minutes: new work arrives via wake()
# (pull / import), and the slow re-check backlogs only run in work hours, when the keepalive
# already holds the database awake.
IDLE_CHECK_SECONDS = 6 * 3600
WORK_START_HOUR, WORK_END_HOUR = 8, 20  # Mon–Fri, US Eastern (matches keepalive/)
try:
    _EASTERN = ZoneInfo("America/New_York")
except ZoneInfoNotFoundError:  # slim images may ship without tz data
    _EASTERN = timezone(timedelta(hours=-5))


def in_work_hours(now: datetime | None = None) -> bool:
    t = (now or datetime.now(timezone.utc)).astimezone(_EASTERN)
    return t.weekday() < 5 and WORK_START_HOUR <= t.hour < WORK_END_HOUR


def idle_timeout_seconds(now: datetime | None = None) -> float:
    """How long the idle worker sleeps: until work hours start (backlogs resume), at most IDLE_CHECK_SECONDS."""
    t = (now or datetime.now(timezone.utc)).astimezone(_EASTERN)
    if in_work_hours(t):
        return IDLE_CHECK_SECONDS
    nxt = t.replace(hour=WORK_START_HOUR, minute=0, second=0, microsecond=0)
    if t.hour >= WORK_START_HOUR:
        nxt += timedelta(days=1)
    while nxt.weekday() >= 5:
        nxt += timedelta(days=1)
    return max(60.0, min(IDLE_CHECK_SECONDS, (nxt - t).total_seconds()))


class AuditWorker:
    def __init__(self, settings: Settings, client: httpx.AsyncClient):
        self.settings = settings
        self.client = client
        self.browser = BrowserPool(settings.playwright_concurrency)
        self._wake = asyncio.Event()
        self._task: asyncio.Task | None = None

    def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="audit-worker")

    def wake(self) -> None:
        self._wake.set()

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        await self.browser.close()

    async def _run(self) -> None:
        log.info("Audit worker started")
        try:
            await flag_large_businesses()
        except Exception:  # noqa: BLE001 - never keep audits from running
            log.exception("Large-business check failed")
        while True:
            try:
                self._wake.clear()
                pool = get_pool()
                # Give up on sites that were picked up repeatedly but never finished:
                # the process died mid-audit (typically out of memory) each time.
                await pool.execute(
                    """
                    UPDATE businesses
                    SET audit_status = 'failed',
                        audit_error = 'Audit crashed the server repeatedly (likely out of memory); skipped',
                        audit_attempts = 0, last_audited_at = now()
                    WHERE audit_status = 'pending' AND audit_attempts >= $1
                    """,
                    MAX_AUDIT_ATTEMPTS,
                )
                rows = await pool.fetch(
                    f"""
                    SELECT {AUDIT_ROW_COLUMNS} FROM businesses b
                    WHERE b.audit_status = 'pending' AND b.website_url IS NOT NULL
                      AND b.is_large_business IS NOT TRUE
                    ORDER BY b.created_at
                    LIMIT $1
                    """,
                    max(1, self.settings.audit_concurrency),
                )
                if not rows:
                    if in_work_hours():
                        if await self._reaudit_backlog():
                            continue
                        if await self._scan_emails_backlog():
                            continue
                    try:
                        await asyncio.wait_for(self._wake.wait(), timeout=idle_timeout_seconds())
                    except asyncio.TimeoutError:
                        pass
                    continue
                # Record the attempt before starting, so it counts even if we crash.
                await pool.execute(
                    "UPDATE businesses SET audit_attempts = audit_attempts + 1 WHERE place_id = ANY($1::text[])",
                    [r["place_id"] for r in rows],
                )
                await asyncio.gather(*(self._audit_one(r) for r in rows))
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("Audit worker loop error; retrying in 10s")
                await asyncio.sleep(10)

    async def _reaudit_backlog(self) -> bool:
        """Give leads audited before industry checks existed their industry-specific audit. Returns True if it did any."""
        rows = await get_pool().fetch(
            f"""
            SELECT {AUDIT_ROW_COLUMNS} FROM businesses b
            WHERE b.audit_status = 'completed' AND b.audit_checks IS NULL AND b.website_url IS NOT NULL
              AND b.is_large_business IS NOT TRUE
            ORDER BY b.created_at DESC
            LIMIT $1
            """,
            max(1, self.settings.audit_concurrency),
        )
        await asyncio.gather(*(self._audit_one(r, backlog=True) for r in rows))
        return bool(rows)

    async def _scan_emails_backlog(self) -> bool:
        """Look for contact emails on sites audited before email scanning existed. Returns True if it did any."""
        pool = get_pool()
        rows = await pool.fetch(
            """
            SELECT place_id, website_url FROM businesses
            WHERE email_scanned_at IS NULL AND audit_status = 'completed' AND website_url IS NOT NULL
              AND is_large_business IS NOT TRUE
            ORDER BY created_at
            LIMIT $1
            """,
            max(1, self.settings.audit_concurrency),
        )
        await asyncio.gather(*(self._scan_email_one(r["place_id"], r["website_url"]) for r in rows))
        return bool(rows)

    async def _scan_email_one(self, place_id: str, website_url: str) -> None:
        timeout_s = self.settings.audit_http_timeout_seconds
        email = None
        try:
            status, final_url, text, _bad_cert = await _fetch_any_cert(self.client, normalize_url(website_url), timeout_s)
            if status < 400:
                email = await asyncio.wait_for(
                    find_contact_email(text, final_url, self.client, timeout_s),
                    timeout=SITE_TIMEOUT_SECONDS,
                )
        except Exception as exc:  # noqa: BLE001
            log.info("Email scan failed for %s (%s): %s", place_id, website_url, exc)
        await get_pool().execute(
            "UPDATE businesses SET contact_email = COALESCE(contact_email, $2), email_scanned_at = now() WHERE place_id = $1",
            place_id,
            email,
        )

    async def _audit_one(self, row, backlog: bool = False) -> None:
        """Audit one lead. backlog=True re-checks an already-completed lead: a failure then keeps its old results."""
        pool = get_pool()
        place_id, website_url = row["place_id"], row["website_url"]
        category = classify_industry(row["google_type"], row["industry"], row["industry_category"])
        needs = needs_for(category, row["google_type"], row["industry"])
        try:
            result = await asyncio.wait_for(
                audit_site(
                    website_url,
                    self.client,
                    self.browser,
                    self.settings.audit_http_timeout_seconds,
                    deep=self.settings.deep_audit,
                    needs=needs,
                ),
                timeout=SITE_TIMEOUT_SECONDS,
            )
        except Exception as exc:  # noqa: BLE001
            message = str(exc) or exc.__class__.__name__
            log.info("Audit failed for %s (%s): %s", place_id, website_url, message)
            if backlog:
                # keep the earlier audit; an empty list stops it being retried forever
                await pool.execute(
                    "UPDATE businesses SET audit_industry = $2, audit_checks = '[]'::jsonb WHERE place_id = $1",
                    place_id,
                    category,
                )
                return
            await pool.execute(
                """
                UPDATE businesses
                SET audit_status = 'failed', audit_error = $2, audit_attempts = 0, last_audited_at = now(),
                    audit_industry = $3
                WHERE place_id = $1 AND audit_status = 'pending'
                """,
                place_id,
                message[:500],
                category,
            )
            return

        await pool.execute(
            """
            UPDATE businesses
            SET has_ssl = $2, is_mobile_friendly = $3,
                has_ai_chatbot = $4, chatbot_vendor = $5,
                has_online_ordering = $6, ordering_provider = $7,
                contact_email = COALESCE(contact_email, $8), email_scanned_at = now(),
                audit_industry = $9, audit_checks = $10::jsonb,
                audit_status = 'completed', audit_error = NULL, audit_attempts = 0, last_audited_at = now()
            WHERE place_id = $1 AND audit_status = ANY($11::text[])
            """,
            place_id,
            result.has_ssl,
            result.is_mobile_friendly,
            result.has_ai_chatbot,
            result.chatbot_vendor,
            result.has_online_ordering,
            result.ordering_provider,
            result.contact_email,
            category,
            result.checks or [],
            ["completed"] if backlog else ["pending"],
        )


AUDIT_ROW_COLUMNS = "b.place_id, b.website_url, b.google_type, b.industry, b.industry_category"


async def flag_large_businesses() -> int:
    """Mark saved leads that are chains or big organizations (once per lead), so they drop out of the
    lead list and the audit queue. Returns how many were flagged."""
    pool = get_pool()
    rows = await pool.fetch(
        "SELECT place_id, website_url, google_primary_type, review_count, is_large_business FROM businesses"
    )
    unchecked = [r for r in rows if r["is_large_business"] is None]
    if not unchecked:
        return 0
    counts = domain_counts(r["website_url"] for r in rows)
    updates = []
    for r in unchecked:
        reason = large_business_reason(
            website_url=r["website_url"],
            primary_type=r["google_primary_type"],
            review_count=r["review_count"],
            counts=counts,
        )
        updates.append((r["place_id"], reason is not None, reason))
    await pool.executemany(
        "UPDATE businesses SET is_large_business = $2, large_business_reason = $3 WHERE place_id = $1",
        updates,
    )
    flagged = sum(1 for u in updates if u[1])
    log.info("Checked %d leads for chains/big businesses: %d flagged", len(updates), flagged)
    return flagged
