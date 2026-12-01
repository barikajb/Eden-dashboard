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

/** Pitch hooks: the services this business is missing. */
export function pitchHooks(b) {
  if (!b.has_website) return [{ key: "no_site", label: "No website", tone: "red" }];
  if (b.audit_status === "pending") return [{ key: "pending", label: "Auditing…", tone: "gray" }];
  if (b.audit_status === "failed") return [{ key: "down", label: "Site unreachable", tone: "red" }];

  const hooks = [];
  if (b.has_ai_chatbot === false) hooks.push({ key: "chat", label: "No chatbot", tone: "amber" });
  if (b.has_online_ordering === false) hooks.push({ key: "order", label: "No online ordering", tone: "amber" });
  if (b.has_ssl === false) hooks.push({ key: "ssl", label: "No SSL", tone: "red" });
  if (b.is_mobile_friendly === false) hooks.push({ key: "mobile", label: "Not mobile-friendly", tone: "red" });
  return hooks;
}
