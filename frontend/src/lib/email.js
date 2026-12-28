/**
 * Email template helpers. Placeholders: {{business_name}}, {{city}}, {{demo_link}}, {{demo_video_link}},
 * {{ai_audit_summary}} and {{recommended_solutions}} (from the AI website audit).
 * {{demo_link}} is the lead's own generated demo site once one exists; {{demo_video_link}} its video page
 * (or the demo link if there's no video yet).
 * The fallbacks match FALLBACK_* in backend/app/routers/emails.py.
 */

export const FALLBACK_SUMMARY = "We noticed a few opportunities to capture more local leads online.";
export const FALLBACK_SOLUTIONS = [
  { solution: "A fast, mobile-friendly website", reason: "so customers can find you, see your services and call in one tap" },
  { solution: "An AI assistant on your site", reason: "answers questions and captures leads around the clock" },
  { solution: "Online booking or ordering", reason: "commission-free, right on your own website" },
];

const escapeHtml = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const usableSolutions = (list) => {
  const items = (Array.isArray(list) ? list : []).filter((s) => s && s.solution);
  return items.length ? items : FALLBACK_SOLUTIONS;
};

/** The audit's recommendations as an HTML bullet list (or a plain comma list for subjects). */
export function solutionsHtml(list) {
  const lis = usableSolutions(list)
    .map((s) => `<li><strong>${escapeHtml(s.solution)}</strong> — ${escapeHtml(s.reason ?? "")}</li>`)
    .join("");
  return `<ul>${lis}</ul>`;
}

/** Fill a template's placeholders. `html` escapes the values for the email body. */
export function fillTemplate(text, { businessName, city, demoLink, demoVideoLink, aiSummary, solutions }, { html = false } = {}) {
  const values = {
    business_name: businessName,
    city: city || "your area",
    demo_link: demoLink,
    demo_video_link: demoVideoLink || demoLink,
    ai_audit_summary: aiSummary || FALLBACK_SUMMARY,
  };
  return String(text ?? "").replace(
    /\{\{\s*(business_name|city|demo_link|demo_video_link|ai_audit_summary|recommended_solutions)\s*\}\}/g,
    (_, key) => {
      if (key === "recommended_solutions") {
        return html ? solutionsHtml(solutions) : usableSolutions(solutions).map((s) => s.solution).join(", ");
      }
      return html ? escapeHtml(values[key]) : values[key] ?? "";
    },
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

/** Run Sync Replies and toast the result (header button and Settings → Email share this). */
export function syncReplies(sync, toast) {
  sync.mutate(undefined, {
    onSuccess: ({ checked, replied, bounced }) => {
      if (replied || bounced) {
        toast.success(
          [replied && `${replied} new ${replied === 1 ? "reply" : "replies"}`, bounced && `${bounced} bounced`].filter(Boolean).join(" · "),
        );
      } else toast.success(checked ? `No new replies (checked ${checked} emails)` : "No sent emails to check yet");
    },
    onError: (e) => toast.error(e.message),
  });
}
