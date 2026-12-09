export const CALL_STATUSES = [
  { value: "not_called", label: "Not called" },
  { value: "no_answer", label: "No answer" },
  { value: "booked_demo", label: "Booked demo" },
  { value: "not_interested", label: "Not interested" },
];

export const callStatusLabel = (v) => CALL_STATUSES.find((s) => s.value === v)?.label ?? v;

/** US numbers -> +1XXXXXXXXXX; anything else -> "" */
export function toE164(phone) {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return "";
}

export function telHref(phone) {
  const e164 = toE164(phone);
  return e164 ? `tel:${e164}` : `tel:${(phone || "").replace(/[^\d+]/g, "")}`;
}

export function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Leads audited before industry checks existed: only show "No online ordering" where ordering matters.
const FOOD_RE = /restaurant|pizz|caf[eé]|coffee|bakery|\bbar\b|pub\b|grill|diner|food|deli\b|bistro|catering|taco|sushi|burger|wings|bbq|barbecue|dessert|ice cream|donut|juice|smoothie/i;
const isFoodBusiness = (b) =>
  (b.audit_industry || b.industry_category)
    ? (b.audit_industry || b.industry_category) === "Restaurant/Hospitality"
    : FOOD_RE.test(`${b.google_type ?? ""} ${b.industry ?? ""}`);

/** The industry-specific checks from the website audit, or null for leads audited before they existed. */
export function auditChecks(b) {
  return Array.isArray(b.audit_checks) && b.audit_checks.length ? b.audit_checks : null;
}

/** Pitch hooks: the services this business is missing, picked for its industry. */
export function pitchHooks(b) {
  if (!b.has_website) return [{ key: "no_site", label: "No website", tone: "red" }];
  if (b.audit_status === "pending") return [{ key: "pending", label: "Auditing…", tone: "gray" }];
  if (b.audit_status === "failed") return [{ key: "down", label: "Site unreachable", tone: "red" }];

  const hooks = [];
  const checks = auditChecks(b);
  if (checks) {
    for (const c of checks) if (!c.present) hooks.push({ key: c.key, label: c.missing_label, tone: "amber" });
  } else {
    if (b.has_ai_chatbot === false) hooks.push({ key: "chat", label: "No chatbot", tone: "amber" });
    if (b.has_online_ordering === false && isFoodBusiness(b)) hooks.push({ key: "order", label: "No online ordering", tone: "amber" });
  }
  if (b.has_ssl === false) hooks.push({ key: "ssl", label: "No SSL", tone: "red" });
  if (b.is_mobile_friendly === false) hooks.push({ key: "mobile", label: "Not mobile-friendly", tone: "red" });
  return hooks;
}

// generic detections ("Booking button") aren't worth a "Uses …" badge; named vendors (Zocdoc, Toast) are
const GENERIC_PROVIDERS = new Set([
  "Order Online button", "Booking button", "Reservations link", "Book Now button", "Patient forms page", "Quote form",
  "Quote button", "Schedule button", "Contact form", "Shopping cart", "Listings search", "Inventory pages",
  "Enroll button", "Chat widget",
]);

/** Named tools the business already uses (pitch context), e.g. ["Zocdoc", "Podium"]. */
export function toolsInUse(b) {
  const checks = auditChecks(b);
  const names = checks
    ? checks.filter((c) => c.present && c.provider).map((c) => c.provider)
    : [b.chatbot_vendor, b.ordering_provider].filter(Boolean);
  return [...new Set(names.filter((n) => !GENERIC_PROVIDERS.has(n)))];
}

/** Features to search for when they're missing ("missing" filter): [check key, label]. */
export const MISSING_FEATURES = [
  ["booking", "Online booking"],
  ["ordering", "Online ordering (food)"],
  ["reservations", "Online reservations"],
  ["patient_forms", "Online patient forms"],
  ["quote_form", "Quote request form"],
  ["scheduling", "Online scheduling"],
  ["contact_form", "Contact form"],
  ["online_store", "Online store"],
  ["property_search", "Property search"],
  ["lead_capture", "Lead capture form"],
  ["inventory", "Online inventory"],
  ["enrollment", "Online enrollment"],
  ["room_booking", "Direct room booking"],
  ["chatbot", "Chatbot"],
];

// ---------------------------------------------------------------------------
// CRM
// ---------------------------------------------------------------------------
export const STAGES = ["Cold", "Demo Sent", "Meeting Booked", "Closed Won", "Lost"];

/** Tailwind classes per pipeline stage: pill, column accent dot */
export const STAGE_STYLES = {
  Cold: { pill: "bg-slate-500/15 text-slate-300 ring-slate-400/30", dot: "bg-slate-400" },
  "Demo Sent": { pill: "bg-sky-500/15 text-sky-300 ring-sky-400/30", dot: "bg-sky-400" },
  "Meeting Booked": { pill: "bg-violet-500/15 text-violet-300 ring-violet-400/30", dot: "bg-violet-400" },
  "Closed Won": { pill: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/30", dot: "bg-emerald-400" },
  Lost: { pill: "bg-rose-500/15 text-rose-300 ring-rose-400/30", dot: "bg-rose-400" },
};

export const OUTCOMES = [
  { value: "No Answer", tone: "bg-slate-500/15 text-slate-300 ring-slate-400/30" },
  { value: "Gatekeeper", tone: "bg-amber-500/15 text-amber-300 ring-amber-400/30" },
  { value: "Demo Sent", tone: "bg-sky-500/15 text-sky-300 ring-sky-400/30" },
  { value: "Meeting Booked", tone: "bg-violet-500/15 text-violet-300 ring-violet-400/30" },
  { value: "Not Interested", tone: "bg-rose-500/15 text-rose-300 ring-rose-400/30" },
];
export const outcomeTone = (v) => OUTCOMES.find((o) => o.value === v)?.tone ?? OUTCOMES[0].tone;

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const money = (n) => usd.format(Number(n) || 0);
export const moneyShort = (n) => usd0.format(Number(n) || 0);

/** Same split the database stores: 25% rep / 45% engineering / remainder (30%) business. */
export function splitOf(collected) {
  const c = Math.round((Number(collected) || 0) * 100);
  const rep = Math.round(c * 0.25);
  const eng = Math.round(c * 0.45);
  return { rep: rep / 100, engineering: eng / 100, business: (c - rep - eng) / 100 };
}

export function formatDateTime(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function timeAgo(iso) {
  if (!iso) return "";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return formatDate(iso);
}

/** "https://www.brioitalian.com/locations/x?y=1" -> "brioitalian.com" (for display; link to the full URL). */
export function displayDomain(url) {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\/(www\.)?/, "").split(/[/?#]/)[0];
  }
}
