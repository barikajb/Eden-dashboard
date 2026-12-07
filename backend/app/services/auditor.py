"""Background website auditor.

The queue lives in Postgres (audit_status = 'pending'), so audits interrupted by a
Render spin-down are picked up again on the next startup.

Per site: fetch with httpx (fast path); fall back to headless Chromium only when the
response looks blocked or JS-rendered, or the fast fetch could not connect.
"""

import asyncio
import logging

import httpx

from ..config import Settings
from ..db import get_pool
from .detectors import AuditResult, analyze, contact_page_urls, extract_emails, needs_browser, pick_business_email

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
MAX_HTML_CHARS = 3_000_000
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


async def find_contact_email(html: str, page_url: str, client: httpx.AsyncClient, timeout_s: float) -> str | None:
    """First business email on the homepage, else on its linked contact page (plain HTTP fetch, no browser)."""
    emails = extract_emails(html) if html else []
    if not emails:
        for contact_url in contact_page_urls(html, page_url):
            try:
                resp = await client.get(contact_url, headers=BROWSER_HEADERS, timeout=timeout_s, follow_redirects=True)
            except httpx.HTTPError:
                continue
            if resp.status_code < 400:
                emails = extract_emails(resp.text[:MAX_HTML_CHARS])
                if emails:
                    break
    return pick_business_email(emails, page_url)


async def audit_site(
    url: str, client: httpx.AsyncClient, browser: BrowserPool, timeout_s: float, deep: bool = False
) -> AuditResult:
    """Check the site's features, then look for a contact email in the same page (and its contact page)."""
    result, html, final_url = await _audit_page(url, client, browser, timeout_s, deep)
    try:
        result.contact_email = await find_contact_email(html, final_url, client, timeout_s)
    except Exception as exc:  # noqa: BLE001 - an email miss must never fail the audit
        log.info("Email scan failed for %s: %s", url, exc)
    return result


async def _audit_page(
    url: str, client: httpx.AsyncClient, browser: BrowserPool, timeout_s: float, deep: bool
) -> tuple[AuditResult, str, str]:
    url = normalize_url(url)
    cert_invalid = False
    status_code = 0
    html = ""
    final_url = url
    fetched = False

    # --- fast path: httpx ---
    try:
        resp = await client.get(url, headers=BROWSER_HEADERS, timeout=timeout_s, follow_redirects=True)
        fetched = True
    except httpx.ConnectError as exc:
        if "certificate" in str(exc).lower() or "ssl" in str(exc).lower():
            cert_invalid = True
            async with httpx.AsyncClient(verify=False) as insecure:
                try:
                    resp = await insecure.get(url, headers=BROWSER_HEADERS, timeout=timeout_s, follow_redirects=True)
                    fetched = True
                except httpx.HTTPError:
                    pass
    except httpx.HTTPError:
        pass

    if fetched:
        status_code = resp.status_code
        final_url = str(resp.url)
        html = resp.text[:MAX_HTML_CHARS]

    use_browser = (not fetched) or needs_browser(status_code, html)
    resource_urls: list[str] = []

    if not use_browser:
        if status_code >= 400:
            raise RuntimeError(f"HTTP {status_code}")
        fast = analyze(html, final_url)
        if cert_invalid:
            fast.has_ssl = False
        if not deep or (fast.has_ai_chatbot and fast.has_online_ordering):
            return fast, html, final_url
        try:
            d_url, d_html, d_urls = await browser.render(
                final_url, timeout_s=timeout_s * 2, ignore_https_errors=cert_invalid
            )
        except Exception as exc:  # noqa: BLE001
            log.info("Deep check failed for %s, keeping fast result: %s", url, exc)
            return fast, html, final_url
        d_html = d_html[:MAX_HTML_CHARS]
        # scan the rendered page too: some sites inject the footer (and its email) with JavaScript
        return _merge(fast, analyze(d_html, d_url, d_urls)), html + "\n" + d_html, final_url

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

    result = analyze(html, final_url, resource_urls)
    if cert_invalid:
        result.has_ssl = False
    return result, html, final_url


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
                    """
                    SELECT place_id, website_url FROM businesses
                    WHERE audit_status = 'pending' AND website_url IS NOT NULL
                    ORDER BY created_at
                    LIMIT $1
                    """,
                    max(1, self.settings.audit_concurrency),
                )
                if not rows:
                    if await self._scan_emails_backlog():
                        continue
                    try:
                        await asyncio.wait_for(self._wake.wait(), timeout=300)
                    except asyncio.TimeoutError:
                        pass
                    continue
                # Record the attempt before starting, so it counts even if we crash.
                await pool.execute(
                    "UPDATE businesses SET audit_attempts = audit_attempts + 1 WHERE place_id = ANY($1::text[])",
                    [r["place_id"] for r in rows],
                )
                await asyncio.gather(*(self._audit_one(r["place_id"], r["website_url"]) for r in rows))
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                log.exception("Audit worker loop error; retrying in 10s")
                await asyncio.sleep(10)

    async def _scan_emails_backlog(self) -> bool:
        """Look for contact emails on sites audited before email scanning existed. Returns True if it did any."""
        pool = get_pool()
        rows = await pool.fetch(
            """
            SELECT place_id, website_url FROM businesses
            WHERE email_scanned_at IS NULL AND audit_status = 'completed' AND website_url IS NOT NULL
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
            url = normalize_url(website_url)
            try:
                resp = await self.client.get(url, headers=BROWSER_HEADERS, timeout=timeout_s, follow_redirects=True)
            except httpx.ConnectError:
                async with httpx.AsyncClient(verify=False) as insecure:  # expired certificates are common here
                    resp = await insecure.get(url, headers=BROWSER_HEADERS, timeout=timeout_s, follow_redirects=True)
            if resp.status_code < 400:
                email = await asyncio.wait_for(
                    find_contact_email(resp.text[:MAX_HTML_CHARS], str(resp.url), self.client, timeout_s),
                    timeout=SITE_TIMEOUT_SECONDS,
                )
        except Exception as exc:  # noqa: BLE001
            log.info("Email scan failed for %s (%s): %s", place_id, website_url, exc)
        await get_pool().execute(
            "UPDATE businesses SET contact_email = COALESCE(contact_email, $2), email_scanned_at = now() WHERE place_id = $1",
            place_id,
            email,
        )

    async def _audit_one(self, place_id: str, website_url: str) -> None:
        pool = get_pool()
        try:
            result = await asyncio.wait_for(
                audit_site(
                    website_url,
                    self.client,
                    self.browser,
                    self.settings.audit_http_timeout_seconds,
                    deep=self.settings.deep_audit,
                ),
                timeout=SITE_TIMEOUT_SECONDS,
            )
        except Exception as exc:  # noqa: BLE001
            message = str(exc) or exc.__class__.__name__
            log.info("Audit failed for %s (%s): %s", place_id, website_url, message)
            await pool.execute(
                """
                UPDATE businesses
                SET audit_status = 'failed', audit_error = $2, audit_attempts = 0, last_audited_at = now()
                WHERE place_id = $1 AND audit_status = 'pending'
                """,
                place_id,
                message[:500],
            )
            return

        await pool.execute(
            """
            UPDATE businesses
            SET has_ssl = $2, is_mobile_friendly = $3,
                has_ai_chatbot = $4, chatbot_vendor = $5,
                has_online_ordering = $6, ordering_provider = $7,
                contact_email = COALESCE(contact_email, $8), email_scanned_at = now(),
                audit_status = 'completed', audit_error = NULL, audit_attempts = 0, last_audited_at = now()
            WHERE place_id = $1 AND audit_status = 'pending'
            """,
            place_id,
            result.has_ssl,
            result.is_mobile_friendly,
            result.has_ai_chatbot,
            result.chatbot_vendor,
            result.has_online_ordering,
            result.ordering_provider,
            result.contact_email,
        )
