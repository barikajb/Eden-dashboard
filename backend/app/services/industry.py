"""Industry-specific website audit: which features this kind of business needs, and whether the site has them.

A pizza shop needs online ordering; a dentist needs online booking and patient forms; a roofer needs a
quote request form. The industry comes from the AI audit when it has run, otherwise from Google's
business type and the search the lead came from (no LLM call, so every lead gets it for free).

Every check is a dict: {"key", "label", "missing_label", "present", "provider"}.
"""

import re

from selectolax.parser import HTMLParser

from .detectors import ORDERING_SIGNATURES, _match_signatures, _order_cta

# Same names as the AI audit's categories (analyzer.INDUSTRY_CATEGORIES)
RESTAURANT = "Restaurant/Hospitality"
HEALTH = "Healthcare/Dental"
HOME = "Home Services"
FITNESS = "Fitness/Beauty"
RETAIL = "Retail"
PRO = "Professional Services"
REAL_ESTATE = "Real Estate"
AUTO = "Automotive"
EDUCATION = "Education"
OTHER = "Other"

_RULES: list[tuple[str, str]] = [
    (RESTAURANT, r"restaurant|pizz|cafe|café|coffee|bakery|bakeries|\bbar\b|\bbars\b|pub\b|grill|diner|food|deli\b|bistro|"
                 r"brewer|winery|catering|caterer|ice cream|dessert|donut|doughnut|sandwich|taco|sushi|steak|bbq|"
                 r"barbecue|buffet|tea house|juice|smoothie|burger|wings|seafood|ramen|noodle|brunch|breakfast|"
                 r"hotel|motel|\binn\b|bed (and|&) breakfast|lodging|resort|night ?club|lounge|tavern|eatery"),
    (AUTO, r"\bcar\b|\bcars\b|auto|\btires?\b|mechanic|oil change|body shop|collision|transmission|dealer|motorcycle|"
           r"towing|car wash|detailing|vehicle|truck|smog|brake|muffler|windshield"),
    # before HEALTH, so a massage therapist or a skin-care clinic is a beauty business
    (FITNESS, r"\bgym\b|fitness|yoga|pilates|martial art|karate|jiu|taekwondo|boxing|crossfit|personal train|"
              r"salon|barber|beauty|\bspa\b|med ?spa|nail|lash|brow|wax|massage|tattoo|piercing|"
              r"esthetic|aesthetic|tanning|make ?up|skin ?care|hair|stylist|groom"),
    (HEALTH, r"dentist|dental|orthodont|endodont|periodont|oral surg|doctor|physician|clinic|medical|chiropract|"
             r"physical therap|occupational therap|speech therap|counsel|psychiatr|psycholog|mental health|"
             r"optometr|eye care|ophthalm|pediatric|dermatolog|urgent care|veterinar|animal hospital|\bvet\b|"
             r"podiatr|audiolog|hearing|acupunct|nursing|home health|laboratory|health ?care|primary care|"
             r"family practice|internal medicine|obgyn|gynecolog|urolog|cardiolog|orthoped|sports medicine|"
             r"wellness center|rehab|therapist"),
    (HOME, r"plumb|electrician|electric\b|electrical contractor|hvac|heating|air condition|\bac\b|roof|contractor|construction|landscap|lawn|"
           r"tree service|arborist|pest|exterminat|clean|maid|janitorial|\bpool|paint|handyman|carpet|floor|"
           r"remodel|garage door|locksmith|moving|mover|junk|pressure wash|power wash|gutter|fence|window|"
           r"solar|appliance|home inspect|interior design|cabinet|countertop|concrete|paving|septic|"
           r"water damage|restoration|irrigation|drywall|insulation|siding|deck|patio|masonry|welding|"
           r"pressure cleaning|mold|foundation|waterproof|home builder|builder|kitchen remodel|bath remodel"),
    (REAL_ESTATE, r"real estate|realtor|realty|property manag|apartment|condo|home sale"),
    (PRO, r"lawyer|attorney|law firm|legal|accountant|accounting|\bcpa\b|\btax\b|bookkeep|insurance|financial|"
          r"consult|marketing|advertising|agency|architect|engineer|notary|mortgage|photograph|printing|"
          r"staffing|\bit\b|computer|web design|software|wedding planner|event planner|funeral|travel agen|"
          r"surveyor|appraiser|investigat|translation|courier|security"),
    (EDUCATION, r"school|tutor|academy|learning|education|preschool|day ?care|child ?care|driving school|"
                r"music lesson|lessons|college|training center|kindergarten|montessori|camp\b|swim school"),
    (RETAIL, r"store|shop|boutique|florist|flower|jewel|furniture|clothing|apparel|gift|pet supply|hardware|"
             r"\bbike|bicycle|book|liquor|wine shop|vape|smoke|thrift|consign|mattress|outlet|market|"
             r"grocery|nursery|garden center|optical|eyewear|cell phone|electronics|toy|antique|"
             r"sporting goods|music store|art supply|craft"),
]
_COMPILED = [(cat, re.compile(rx, re.I)) for cat, rx in _RULES]

# restaurants where reservations matter (not counter-service / takeout spots)
_NO_RESERVATIONS = re.compile(
    r"pizz|fast food|sandwich|deli\b|takeout|take out|cafe|café|coffee|bakery|donut|doughnut|ice cream|"
    r"dessert|juice|smoothie|food truck|burger|wings|taco|bagel|catering|caterer|meal", re.I
)
_LODGING = re.compile(r"hotel|motel|\binn\b|bed (and|&) breakfast|lodging|resort|vacation rental", re.I)
_DEALER = re.compile(r"dealer|car sales|used car", re.I)


def classify_industry(google_type: str | None, search_industry: str | None, ai_category: str | None = None) -> str:
    """Industry category for a lead: the AI audit's answer if any, else keyword rules on Google's type,
    then on the search term the lead was pulled with."""
    if ai_category:
        return ai_category
    for text in (google_type, search_industry):
        if not text:
            continue
        for cat, rx in _COMPILED:
            if rx.search(text):
                return cat
    return OTHER


# ---------------------------------------------------------------------------
# detection
# ---------------------------------------------------------------------------
BOOKING_VENDORS: list[tuple[str, list[str]]] = [
    ("Calendly", ["calendly.com"]),
    ("Acuity", ["acuityscheduling.com", ".as.me/", "//as.me/"]),
    ("Square Appointments", ["squareup.com/appointments", "square.site/book", "book.squareup.com", "app.squareup.com/appointments"]),
    ("Vagaro", ["vagaro.com"]),
    ("Mindbody", ["mindbodyonline.com", "mindbody.io", "healcode.com"]),
    ("Booksy", ["booksy.com"]),
    ("Fresha", ["fresha.com"]),
    ("GlossGenius", ["glossgenius.com"]),
    ("StyleSeat", ["styleseat.com"]),
    ("Schedulicity", ["schedulicity.com"]),
    ("Boulevard", ["joinblvd.com", "blvd.co"]),
    ("Zenoti", ["zenoti.com"]),
    ("Meevo", ["meevo.com"]),
    ("Zocdoc", ["zocdoc.com"]),
    ("NexHealth", ["nexhealth.com"]),
    ("LocalMed", ["localmed.com"]),
    ("Solutionreach", ["solutionreach.com"]),
    ("Lighthouse 360", ["lh360.com", "lighthouse360.com"]),
    ("Weave", ["getweave.com", "weavehelp.com", "book.getweave"]),
    ("Doctible", ["doctible.com"]),
    ("Dentrix Ascend", ["dentrixascend.com"]),
    ("Tebra", ["tebra.com", "kareo.com", "patientpop.com"]),
    ("Phreesia", ["phreesia.com"]),
    ("SimplePractice", ["simplepractice.com"]),
    ("TherapyNotes", ["therapynotes.com", "therapyportal.com"]),
    ("Jane", ["janeapp.com"]),
    ("ChiroTouch", ["chirotouch.com"]),
    ("Housecall Pro", ["housecallpro.com"]),
    ("Jobber", ["getjobber.com"]),
    ("ServiceTitan", ["servicetitan.com", "scheduler.servicetitan"]),
    ("Workiz", ["workiz.com"]),
    ("Xtime", ["xtime.com"]),
    ("myKaarma", ["mykaarma.com"]),
    ("Tekmetric", ["tekmetric.com"]),
    ("Shopmonkey", ["shopmonkey.io"]),
    ("Setmore", ["setmore.com"]),
    ("SimplyBook", ["simplybook.me"]),
    ("Cal.com", ["cal.com/"]),
    ("Appointy", ["appointy.com"]),
    ("Square", ["square.site/appointments"]),
    ("ClassPass", ["classpass.com"]),
    ("Wodify", ["wodify.com"]),
    ("PushPress", ["pushpress.com"]),
    ("Zen Planner", ["zenplanner.com"]),
    ("Glofox", ["glofox.com"]),
    ("Walla", ["hellowalla.com"]),
    ("TeamUp", ["goteamup.com"]),
    ("HubSpot Meetings", ["meetings.hubspot.com"]),
    ("Google Calendar booking", ["calendar.app.google", "calendar.google.com/calendar/appointments"]),
    ("Microsoft Bookings", ["outlook.office365.com/owa/calendar", "bookings.office.com"]),
]
RESERVATION_VENDORS: list[tuple[str, list[str]]] = [
    ("OpenTable", ["opentable.com"]),
    ("Resy", ["resy.com"]),
    ("Tock", ["exploretock.com"]),
    ("SevenRooms", ["sevenrooms.com"]),
    ("Yelp Reservations", ["yelp.com/reservations", "yelpreservations"]),
    ("Toast Tables", ["tables.toasttab.com", "toasttab.com/reservations"]),
    ("Eat App", ["eat-app.co", "eatapp.co"]),
    ("Tablein", ["tablein.com"]),
]
HOTEL_BOOKING_VENDORS: list[tuple[str, list[str]]] = [
    ("Cloudbeds", ["cloudbeds.com"]),
    ("SynXis", ["synxis.com"]),
    ("Little Hotelier", ["littlehotelier.com"]),
    ("ThinkReservations", ["thinkreservations.com"]),
    ("ResNexus", ["resnexus.com"]),
    ("WebRezPro", ["webrezpro.com"]),
    ("Lodgify", ["lodgify.com"]),
    ("innRoad", ["innroad.com"]),
    ("Mews", ["mews.com", "mews.li"]),
    ("Booking engine", ["/booking-engine", "bookingengine", "reservations.travelclick", "secure.webrez"]),
]
FORM_VENDORS: list[tuple[str, list[str]]] = [
    ("IntakeQ", ["intakeq.com"]),
    ("Jotform", ["jotform.com", "jotfor.ms"]),
    ("Formstack", ["formstack.com"]),
    ("Typeform", ["typeform.com"]),
    ("Cognito Forms", ["cognitoforms.com"]),
    ("Wufoo", ["wufoo.com"]),
    ("HubSpot Forms", ["hsforms.net", "hsforms.com", "hbspt.forms"]),
    ("Google Forms", ["docs.google.com/forms", "forms.gle"]),
    ("Gravity Forms", ["gform_wrapper", "gravityforms"]),
    ("WPForms", ["wpforms"]),
    ("Contact Form 7", ["wpcf7"]),
    ("Ninja Forms", ["ninja-forms", "nf-form"]),
    ("Elementor Form", ["elementor-form"]),
    ("Formidable", ["frm_forms", "formidable"]),
    ("Wix Forms", ["wixforms", "wix-forms"]),
    ("Squarespace Form", ["sqs-block-form", "form-block"]),
    ("Weebly Form", ["wsite-form"]),
    ("GoDaddy Form", ["data-aid=\"contact_form", "contact-form-section"]),
    ("Paperform", ["paperform.co"]),
    ("LeadConnector", ["leadconnectorhq.com", "msgsndr.com"]),
]
PATIENT_FORM_VENDORS: list[tuple[str, list[str]]] = [
    ("IntakeQ", ["intakeq.com"]),
    ("Phreesia", ["phreesia.com"]),
    ("Yosi", ["yosicare.com"]),
    ("NexHealth Forms", ["nexhealth.com/forms", "app.nexhealth.com"]),
    ("Weave Forms", ["getweave.com/forms", "weave forms"]),
    ("Formstack", ["formstack.com"]),
    ("Jotform", ["jotform.com"]),
    ("SimplePractice", ["simplepractice.com"]),
    ("Kareo/Tebra", ["kareo.com", "tebra.com"]),
    ("Dental Intel", ["dentalintel.com"]),
    ("Modento", ["modento.io"]),
    ("Curve", ["curvedental.com"]),
]
IDX_VENDORS: list[tuple[str, list[str]]] = [
    ("IDX Broker", ["idxbroker.com", "idx.broker", "idxhome"]),
    ("Showcase IDX", ["showcaseidx.com"]),
    ("iHomefinder", ["ihomefinder.com"]),
    ("Realtyna", ["realtyna.com", "wpl_"]),
    ("kvCORE", ["kvcore.com", "insiderealestate.com"]),
    ("Lofty", ["lofty.com", "chime.me"]),
    ("Real Geeks", ["realgeeks.com"]),
    ("Sierra Interactive", ["sierrainteractive.com"]),
    ("BoomTown", ["boomtownroi.com"]),
    ("Buying Buddy", ["buyingbuddy.com"]),
    ("Diverse Solutions", ["diversesolutions.com", "dsidxpress"]),
    ("Placester", ["placester.com"]),
    ("AppFolio", ["appfolio.com/listings", ".appfolio.com"]),
    ("Buildium", ["managebuilding.com", "buildium.com"]),
    ("RentCafe", ["rentcafe.com"]),
    ("Rent Manager", ["rentmanager.com"]),
]
ECOM_VENDORS: list[tuple[str, list[str]]] = [
    ("Shopify", ["cdn.shopify.com", "myshopify.com", "shopify.theme"]),
    ("WooCommerce", ["woocommerce"]),
    ("BigCommerce", ["bigcommerce.com", "cdn11.bigcommerce"]),
    ("Square Online", ["square.site", "squareup.com/store", "editmysite.com"]),
    ("Ecwid", ["ecwid.com", "ecwid"]),
    ("Wix Stores", ["wixstores", "wix-ecommerce"]),
    ("Squarespace Commerce", ["sqs-add-to-cart", "squarespace-commerce"]),
    ("Snipcart", ["snipcart"]),
    ("Lightspeed", ["lightspeedhq", "shoplightspeed"]),
    ("Etsy shop", ["etsy.com/shop"]),
]
ENROLL_VENDORS: list[tuple[str, list[str]]] = [
    ("Jackrabbit", ["jackrabbitclass.com", "jackrabbittech.com"]),
    ("Brightwheel", ["mybrightwheel.com"]),
    ("Procare", ["procareconnect.com", "procaresoftware.com"]),
    ("Sawyer", ["hisawyer.com"]),
    ("ClassReach", ["classreach.com"]),
    ("Teachworks", ["teachworks.com"]),
    ("Amilia", ["amilia.com"]),
    ("Active Network", ["activecommunities.com", "active.com/"]),
    ("CampMinder", ["campminder.com"]),
    ("UltraCamp", ["ultracamp.com"]),
    ("iClassPro", ["iclasspro.com"]),
    ("DanceStudio-Pro", ["dancestudio-pro.com"]),
    ("Pike13", ["pike13.com"]),
    ("My Music Staff", ["mymusicstaff.com"]),
    ("TutorBird", ["tutorbird.com"]),
    ("Kangarootime", ["kangarootime.com"]),
]

_BOOK_TEXT = re.compile(
    r"\b(book|schedule|request|make|reserve)\s+(an?\s+|your\s+)?(appointment|appt|visit|consult(ation)?|session|exam|"
    r"cleaning|service|class|lesson|tour|online|now|today|massage|treatment)\b"
    r"|\bbook(ing)?\s+(online|now)\b|\bonline\s+(booking|scheduling|appointments?)\b|\bschedule\s+(online|now)\b"
    r"|\bappointment\s+request\b|\brequest\s+appointment\b"
)
_RESERVE_TEXT = re.compile(r"\b(reserve|book)\s+(a|your)\s+table\b|\breservations?\b|\bmake\s+a\s+reservation\b")
_HOTEL_BOOK_TEXT = re.compile(r"\b(book|reserve)\s+(now|online|your\s+stay|a\s+room|direct)\b|\bcheck\s+availability\b|\bbook\s+your\s+stay\b")
_QUOTE_TEXT = re.compile(
    r"\b(free|get\s+an?|request\s+an?|instant|online|fast)\s+(quote|estimate|consultation|inspection)\b"
    r"|\bget\s+(my|your)\s+(free\s+)?(quote|estimate)\b|\bquote\s+request\b|\brequest\s+(a\s+)?(quote|estimate|service)\b"
)
_PATIENT_FORM_TEXT = re.compile(
    r"\b(new\s+)?(patient|client)\s+(forms?|paperwork|intake|registration|portal)\b|\bintake\s+forms?\b"
    r"|\bmedical\s+history\s+form\b|\bonline\s+forms\b|\bdownload\s+(our\s+)?forms\b"
)
_ECOM_TEXT = re.compile(r"\b(add\s+to\s+(cart|bag)|view\s+cart|shopping\s+cart|checkout|shop\s+(now|online|all))\b")
_IDX_TEXT = re.compile(
    r"\b(search\s+(homes|properties|listings|the\s+mls|all\s+homes)|property\s+search|home\s+search|"
    r"featured\s+(listings|properties)|available\s+(rentals|properties|units)|view\s+(listings|rentals)|"
    r"what'?s\s+my\s+home\s+worth|home\s+valuation|free\s+home\s+value)\b"
)
_ENROLL_TEXT = re.compile(
    r"\b(enroll|register|sign\s+up|apply)\s+(now|today|online|for)\b|\bonline\s+(registration|enrollment)\b"
    r"|\b(schedule|book)\s+a\s+(tour|trial|free\s+(class|lesson|trial|session))\b|\bfree\s+trial\s+(class|lesson)\b"
)
_SERVICE_SCHED_TEXT = re.compile(
    r"\b(schedule|book|request)\s+(an?\s+|your\s+)?(service|appointment|repair|maintenance|oil\s+change)\b"
    r"|\bservice\s+appointment\b|\bonline\s+scheduling\b"
)
_INVENTORY_TEXT = re.compile(r"\b(view|browse|search|shop)\s+(our\s+)?(inventory|vehicles|cars|trucks)\b|\bpre-?owned\b")


def _clickable_text(tree: HTMLParser) -> str:
    """Text of links, buttons and headings (where calls to action live), one per line, lowercased."""
    out: list[str] = []
    for node in tree.css("a, button, h1, h2, h3, h4, label, [role=button], input[type=submit]"):
        text = node.text(separator=" ", strip=True)
        if not text and node.tag == "input":
            text = node.attributes.get("value") or ""
        if not text:
            text = node.attributes.get("aria-label") or node.attributes.get("title") or ""
        text = " ".join(text.lower().split())
        if text and len(text) < 80:
            out.append(text)
        href = (node.attributes.get("href") or "").lower()
        if href:
            out.append(href.replace("-", " ").replace("_", " ").replace("/", " "))
    return "\n".join(out)


def _has_lead_form(tree: HTMLParser, haystack: str) -> str | None:
    """A form a visitor can send a message or request through (not just search or newsletter)."""
    vendor = _match_signatures(haystack, FORM_VENDORS)
    if vendor:
        return vendor
    for form in tree.css("form"):
        if form.css_first("textarea"):
            return "Contact form"
        fields = form.css("input")
        kinds = {(f.attributes.get("type") or "text").lower() for f in fields}
        names = " ".join(
            f"{f.attributes.get('name') or ''} {f.attributes.get('placeholder') or ''}".lower() for f in fields
        )
        visible = [f for f in fields if (f.attributes.get("type") or "text").lower() not in ("hidden", "submit", "button")]
        if len(visible) >= 3 and ("tel" in kinds or "phone" in names) and ("email" in kinds or "email" in names):
            return "Contact form"
    return None


class Page:
    """One fetched page, parsed once and shared by every check."""

    def __init__(self, html: str, resource_urls: list[str] | None = None):
        self.tree = HTMLParser(html)
        self.haystack = html.lower() + "\n" + "\n".join(resource_urls or []).lower()
        self.clicks = _clickable_text(self.tree)


def _vendor_or_text(page: Page, vendors, text_rx: re.Pattern, generic: str) -> str | None:
    vendor = _match_signatures(page.haystack, vendors)
    if vendor:
        return vendor
    if text_rx.search(page.clicks):
        return generic
    return None


def _check(key: str, label: str, missing: str, provider: str | None) -> dict:
    return {"key": key, "label": label, "missing_label": missing, "present": provider is not None, "provider": provider}


def _ordering(page: Page) -> str | None:
    provider = _match_signatures(page.haystack, ORDERING_SIGNATURES)
    if provider is None and _order_cta(page.tree):
        provider = "Order Online button"
    return provider


def _booking(page: Page) -> str | None:
    return _vendor_or_text(page, BOOKING_VENDORS, _BOOK_TEXT, "Booking button")


def _forms(page: Page) -> str | None:
    return _has_lead_form(page.tree, page.haystack)


# (key, label, missing label, detector) per need
_NEEDS = {
    "ordering": ("Online ordering", "No online ordering", _ordering),
    "reservations": ("Online reservations", "No online reservations",
                     lambda p: _vendor_or_text(p, RESERVATION_VENDORS, _RESERVE_TEXT, "Reservations link")),
    "room_booking": ("Direct room booking", "No direct booking",
                     lambda p: _vendor_or_text(p, HOTEL_BOOKING_VENDORS, _HOTEL_BOOK_TEXT, "Book Now button")),
    "booking": ("Online booking", "No online booking", _booking),
    "patient_forms": ("Online patient forms", "No online patient forms",
                      lambda p: _vendor_or_text(p, PATIENT_FORM_VENDORS, _PATIENT_FORM_TEXT, "Patient forms page")),
    "quote_form": ("Quote request form", "No online quote form",
                   lambda p: _match_signatures(p.haystack, [("Quote form", ["quote-form", "estimate-form", "request-a-quote", "free-estimate"])])
                   or ("Quote button" if _QUOTE_TEXT.search(p.clicks) else None)),
    "scheduling": ("Online scheduling", "No online scheduling",
                   lambda p: _match_signatures(p.haystack, BOOKING_VENDORS)
                   or ("Schedule button" if _SERVICE_SCHED_TEXT.search(p.clicks) or _BOOK_TEXT.search(p.clicks) else None)),
    "contact_form": ("Contact form", "No contact form", _forms),
    "online_store": ("Online store", "No online store",
                     lambda p: _vendor_or_text(p, ECOM_VENDORS, _ECOM_TEXT, "Shopping cart")),
    "property_search": ("Property search", "No property search",
                        lambda p: _vendor_or_text(p, IDX_VENDORS, _IDX_TEXT, "Listings search")),
    "lead_capture": ("Lead capture form", "No lead capture form", _forms),
    "inventory": ("Online inventory", "No online inventory",
                  lambda p: "Inventory pages" if _INVENTORY_TEXT.search(p.clicks) else None),
    "enrollment": ("Online enrollment", "No online enrollment",
                   lambda p: _vendor_or_text(p, ENROLL_VENDORS + BOOKING_VENDORS, _ENROLL_TEXT, "Enroll button")),
}


def needs_for(category: str, google_type: str | None = None, search_industry: str | None = None) -> list[str]:
    """Which features matter for this kind of business, most important first."""
    hint = " ".join(t for t in (google_type, search_industry) if t)
    if category == RESTAURANT:
        if _LODGING.search(hint):
            return ["room_booking"]
        return ["ordering"] if _NO_RESERVATIONS.search(hint) else ["ordering", "reservations"]
    if category == HEALTH:
        return ["booking", "patient_forms"]
    if category == HOME:
        return ["quote_form", "scheduling"]
    if category == FITNESS:
        return ["booking"]
    if category == RETAIL:
        return ["online_store"]
    if category == PRO:
        return ["scheduling", "contact_form"]
    if category == REAL_ESTATE:
        return ["property_search", "lead_capture"]
    if category == AUTO:
        return ["inventory", "scheduling"] if _DEALER.search(hint) else ["scheduling", "quote_form"]
    if category == EDUCATION:
        return ["enrollment", "contact_form"]
    return ["booking", "contact_form"]


# words that point at the page where a missing feature would live (to look one click deeper)
SUBPAGE_HINTS = {
    "ordering": ("order", "menu", "takeout", "pickup", "delivery"),
    "reservations": ("reserv", "book-a-table", "booking"),
    "room_booking": ("book", "reserv", "rooms", "availability"),
    "booking": ("book", "appointment", "schedule", "request"),
    "patient_forms": ("forms", "new-patient", "patient", "paperwork", "intake"),
    "quote_form": ("quote", "estimate", "contact"),
    "scheduling": ("schedule", "appointment", "book", "service"),
    "contact_form": ("contact",),
    "online_store": ("shop", "store", "products"),
    "property_search": ("listings", "search", "properties", "homes", "rentals"),
    "lead_capture": ("contact", "valuation", "home-value"),
    "inventory": ("inventory", "new-vehicles", "used-vehicles", "pre-owned"),
    "enrollment": ("enroll", "register", "registration", "admissions", "programs"),
}


def run_checks(needs: list[str], pages: list[Page]) -> list[dict]:
    """Every need, checked against the homepage and any sub-pages fetched for it."""
    checks = []
    for key in needs:
        label, missing, detect = _NEEDS[key]
        provider = None
        for page in pages:
            provider = detect(page)
            if provider:
                break
        checks.append(_check(key, label, missing, provider))
    return checks


def chatbot_check(vendor: str | None) -> dict:
    return _check("chatbot", "Chatbot", "No chatbot", vendor)
