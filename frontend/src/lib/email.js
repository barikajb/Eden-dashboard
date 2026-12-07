/** Email template helpers. Placeholders: {{business_name}}, {{city}}, {{demo_link}}. */

const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Fill a template's placeholders. `html` escapes the values for the email body. */
export function fillTemplate(text, { businessName, city, demoLink }, { html = false } = {}) {
  const values = { business_name: businessName, city: city || "your area", demo_link: demoLink };
  return String(text ?? "").replace(/\{\{\s*(business_name|city|demo_link)\s*\}\}/g, (_, key) =>
    html ? escapeHtml(values[key]) : values[key] ?? "",
  );
}

export const EMAIL_STATUSES = [
  { value: "not_emailed", label: "Not emailed" },
  { value: "emailed", label: "Emailed (no reply)" },
  { value: "replied", label: "Replied" },
];

export const EMAIL_LOG_TONES = {
  queued: "bg-slate-500/15 text-slate-300 ring-slate-400/30",
  sent: "bg-sky-500/15 text-sky-300 ring-sky-400/30",
  replied: "bg-emerald-500/15 text-emerald-300 ring-emerald-400/30",
  bounced: "bg-rose-500/15 text-rose-300 ring-rose-400/30",
};
