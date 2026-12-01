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
    has_online_ordering: bool
    ordering_provider: str | None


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
