"""Website feature detection: SSL, mobile viewport, chat widgets, online ordering."""

import re
from dataclasses import dataclass
from urllib.parse import urlparse

from selectolax.parser import HTMLParser

# (vendor, substrings matched against lowercased HTML + loaded resource URLs)
CHATBOT_SIGNATURES: list[tuple[str, list[str]]] = [
    ("Intercom", ["widget.intercom.io", "js.intercomcdn.com", "intercomsettings"]),
    ("Tidio", ["code.tidio.co", "tidiochatcode", "tidio-chat"]),
    ("Crisp", ["client.crisp.chat", "crisp_website_id"]),
    ("Drift", ["js.driftt.com", "drift.load(", "driftt.com"]),
    ("Zendesk", ["static.zdassets.com", "ze-snippet", "zopim.com", "zendesk.com/embeddable"]),
    ("HubSpot Chat", ["js.usemessages.com", "hubspot-messages-iframe", "hs-chat"]),
    ("Voiceflow", ["cdn.voiceflow.com", "voiceflow.chat", "general-runtime.voiceflow.com"]),
    ("Botpress", ["cdn.botpress.cloud", "mediafiles.botpress.cloud", "botpresswebchat"]),
    ("ManyChat", ["widget.manychat.com", "mccdn.me"]),
    ("LiveChat", ["cdn.livechatinc.com", "__lc.license"]),
    ("Tawk.to", ["embed.tawk.to"]),
    ("Olark", ["static.olark.com", "olark.identify"]),
    ("Freshchat", ["wchat.freshchat.com", "fcwidget"]),
    ("Chatbase", ["chatbase.co/embed", "www.chatbase.co/chatbot"]),
    ("Podium", ["connect.podium.com", "podium-website-widget"]),
    ("Gorgias", ["config.gorgias.chat", "gorgias-chat"]),
    ("Landbot", ["cdn.landbot.io", "landbot.io/"]),
    ("Facebook Messenger", ["fb-customerchat", "customerchat.js"]),
    ("Birdeye", ["birdeye.com/embed/chat", "birdeye-webchat"]),
]

ORDERING_SIGNATURES: list[tuple[str, list[str]]] = [
    ("Toast", ["toasttab.com"]),
    ("Square Online", ["square.site", "squareup.com/store", "squareup.com/online", "order.online.square"]),
    ("Clover", ["clover.com/online-ordering", "order.clover.com", "clover.com/order"]),
    ("ChowNow", ["chownow.com"]),
    ("BentoBox", ["getbento.com", "bentobox"]),
    ("DoorDash", ["doordash.com/store", "doordash.com/business", "order.online/"]),
    ("Uber Eats", ["ubereats.com/store", "ubereats.com/"]),
    ("Grubhub", ["grubhub.com/restaurant"]),
    ("Slice", ["slicelife.com"]),
    ("Menufy", ["menufy.com"]),
    ("Popmenu", ["popmenu.com/order", "order.popmenu"]),
    ("GloriaFood", ["fbgcdn.com", "gloriafood"]),
    ("Olo", [".olo.com/", "//olo.com/", "olocdn"]),
    ("Owner.com", ["owner.com/order"]),
    ("SpotOn", ["order.spoton.com", "spotonorder"]),
]

_GENERIC_CHAT_ATTR = re.compile(
    r"chat[-_]?(widget|bot|button|launcher|bubble|frame|window)|chatbot|live[-_]?chat|webchat"
)
_GENERIC_CHAT_SRC = re.compile(r"(?:^|[/._-])(chat|chatbot|webchat|livechat)(?:[/._-]|$)")
_ORDER_CTA = re.compile(
    r"\border\s+(online|now|here|pickup|delivery|ahead|food|takeout|to\s+go)\b"
    r"|\b(start|place)\s+(an?\s+|your\s+)?order\b"
    r"|\bonline\s+order(ing)?\b"
)


@dataclass
class AuditResult:
    has_ssl: bool
    is_mobile_friendly: bool
    has_ai_chatbot: bool
    chatbot_vendor: str | None
    has_online_ordering: bool | None  # None: not relevant to this industry
    ordering_provider: str | None
    contact_email: str | None = None
    checks: list[dict] | None = None  # industry-specific checks (industry.run_checks + chatbot)


def _match_signatures(haystack: str, signatures: list[tuple[str, list[str]]]) -> str | None:
    for vendor, needles in signatures:
        if any(n in haystack for n in needles):
            return vendor
    return None


def _has_viewport(tree: HTMLParser) -> bool:
    for meta in tree.css("meta"):
        if (meta.attributes.get("name") or "").strip().lower() == "viewport":
            content = (meta.attributes.get("content") or "").lower()
            if "width" in content:
                return True
    return False


def _generic_chat(tree: HTMLParser) -> bool:
    for iframe in tree.css("iframe"):
        attrs = " ".join(
            (iframe.attributes.get(k) or "") for k in ("src", "id", "title", "name", "class")
        ).lower()
        if "chat" in attrs or "messag" in attrs:
            return True
    for script in tree.css("script[src]"):
        if _GENERIC_CHAT_SRC.search((script.attributes.get("src") or "").lower()):
            return True
    for node in tree.css("div[id], div[class], button[id], button[class], aside[id], aside[class]"):
        attrs = f"{node.attributes.get('id') or ''} {node.attributes.get('class') or ''}".lower()
        if _GENERIC_CHAT_ATTR.search(attrs):
            return True
    return False


def _order_cta(tree: HTMLParser) -> bool:
    for node in tree.css("a, button"):
        text = " ".join(node.text(separator=" ", strip=True).lower().split())
        if text and len(text) < 60 and _ORDER_CTA.search(text):
            return True
    return False


def needs_browser(status_code: int, html: str) -> bool:
    """True if the fast httpx fetch looks blocked or JS-rendered."""
    if status_code in (401, 403, 406, 429, 503):
        return True
    head = html[:20000].lower()
    if any(m in head for m in ("cf-chl-", "just a moment...", "attention required!", "captcha-delivery",
                               "please enable javascript", "you need to enable javascript")):
        return True
    tree = HTMLParser(html)
    body = tree.body
    visible = body.text(separator=" ", strip=True) if body else ""
    scripts = len(tree.css("script"))
    return len(visible) < 300 and scripts >= 2


def analyze(html: str, final_url: str, resource_urls: list[str] | None = None) -> AuditResult:
    tree = HTMLParser(html)
    haystack = html.lower() + "\n" + "\n".join(resource_urls or []).lower()

    vendor = _match_signatures(haystack, CHATBOT_SIGNATURES)
    if vendor is None and _generic_chat(tree):
        vendor = "Chat widget"

    provider = _match_signatures(haystack, ORDERING_SIGNATURES)
    if provider is None and _order_cta(tree):
        provider = "Order Online button"

    return AuditResult(
        has_ssl=urlparse(final_url).scheme == "https",
        is_mobile_friendly=_has_viewport(tree),
        has_ai_chatbot=vendor is not None,
        chatbot_vendor=vendor,
        has_online_ordering=provider is not None,
        ordering_provider=provider,
    )


# ---------------------------------------------------------------------------
# contact email extraction (outreach)
# ---------------------------------------------------------------------------
_EMAIL_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}")
_ASSET_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".avif", ".css", ".js")
# placeholder / platform addresses that show up in page source but are never the business
_JUNK_DOMAINS = {
    "example.com", "example.org", "domain.com", "yourdomain.com", "email.com", "mysite.com", "website.com",
    "sentry.io", "sentry.wixpress.com", "sentry-next.wixpress.com", "wixpress.com", "wix.com",
    "squarespace.com", "godaddy.com", "shopify.com", "wordpress.com", "weebly.com", "latofonts.com",
    "schema.org", "w3.org", "googlemail.com",
}
_JUNK_LOCALS = ("noreply", "no-reply", "donotreply", "do-not-reply", "user", "name", "your", "email", "johndoe", "john.doe")


def _decode_cfemail(hex_str: str) -> str | None:
    """Cloudflare 'email protection' hides addresses as XOR-encoded hex."""
    try:
        data = bytes.fromhex(hex_str)
        key = data[0]
        return bytes(b ^ key for b in data[1:]).decode("utf-8")
    except (ValueError, IndexError, UnicodeDecodeError):
        return None


def _clean_email(raw: str) -> str | None:
    email = raw.strip().strip(".,;:'\"<>()[]").lower()
    if email.startswith("mailto:"):
        email = email[7:]
    email = email.split("?", 1)[0]
    m = _EMAIL_RE.fullmatch(email)
    if not m or email.endswith(_ASSET_SUFFIXES):
        return None
    local, _, domain = email.partition("@")
    if domain in _JUNK_DOMAINS or any(domain.endswith("." + d) for d in _JUNK_DOMAINS):
        return None
    if local in _JUNK_LOCALS or local.startswith("u00") or "%" in local:
        return None
    return email


def extract_emails(html: str) -> list[str]:
    """Business emails on a page, best first: mailto links, Cloudflare-protected addresses, then visible text."""
    tree = HTMLParser(html)
    found: list[str] = []

    def add(raw: str | None) -> None:
        email = _clean_email(raw) if raw else None
        if email and email not in found:
            found.append(email)

    for a in tree.css("a[href]"):
        href = (a.attributes.get("href") or "").strip()
        if href.lower().startswith("mailto:"):
            add(href[7:])
        elif "/cdn-cgi/l/email-protection#" in href:
            add(_decode_cfemail(href.split("#", 1)[1]))
    for node in tree.css("[data-cfemail]"):
        add(_decode_cfemail(node.attributes.get("data-cfemail") or ""))
    body = tree.body
    if body is not None:
        for m in _EMAIL_RE.finditer(body.text(separator=" ", strip=True)):
            add(m.group(0))
    return found


def contact_page_urls(html: str, page_url: str, limit: int = 2) -> list[str]:
    """Same-site links that look like a contact page ('/contact', 'Contact us', ...)."""
    from urllib.parse import urljoin

    host = urlparse(page_url).netloc.lower().removeprefix("www.")
    urls: list[str] = []
    for a in HTMLParser(html).css("a[href]"):
        href = (a.attributes.get("href") or "").strip()
        label = a.text(strip=True).lower()
        if not href or href.startswith(("mailto:", "tel:", "#", "javascript:")):
            continue
        if "contact" not in href.lower() and "contact" not in label:
            continue
        url = urljoin(page_url, href).split("#", 1)[0]
        if urlparse(url).netloc.lower().removeprefix("www.") != host or url in urls or url.rstrip("/") == page_url.rstrip("/"):
            continue
        urls.append(url)
        if len(urls) >= limit:
            break
    return urls


def pick_business_email(emails: list[str], site_url: str) -> str | None:
    """Prefer an address on the business's own domain, else the first plausible one."""
    if not emails:
        return None
    host = urlparse(site_url).netloc.lower().removeprefix("www.")
    for email in emails:
        domain = email.split("@", 1)[1]
        if host and (domain == host or host.endswith("." + domain) or domain.endswith("." + host)):
            return email
    return emails[0]
