import { useAnalyzeBusiness, useBusiness } from "../hooks/queries.js";
import { auditChecks, timeAgo } from "../lib/format.js";
import { Pill } from "./ui/Pill.jsx";
import { useToast } from "./ui/Toast.jsx";

export const INDUSTRY_TONES = {
  "Home Services": "bg-orange-500/15 text-orange-300 ring-orange-400/30",
  "Healthcare/Dental": "bg-teal-500/15 text-teal-300 ring-teal-400/30",
  "Professional Services": "bg-indigo-500/15 text-indigo-300 ring-indigo-400/30",
  Retail: "bg-pink-500/15 text-pink-300 ring-pink-400/30",
  "Restaurant/Hospitality": "bg-amber-500/15 text-amber-300 ring-amber-400/30",
  "Fitness/Beauty": "bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-400/30",
  Automotive: "bg-red-500/15 text-red-300 ring-red-400/30",
  "Real Estate": "bg-lime-500/15 text-lime-300 ring-lime-400/30",
  Education: "bg-sky-500/15 text-sky-300 ring-sky-400/30",
};
export const DEFAULT_TONE = "bg-slate-500/15 text-slate-300 ring-slate-400/30";

/** Drawer section: the website audit's checklist for this business's industry (free, runs for every lead). */
export function WebsiteChecks({ placeId }) {
  const b = useBusiness(placeId).data;
  if (!b || !b.website_url || b.audit_status !== "completed") return null;
  const checks = auditChecks(b);
  const rows = [
    ...(checks ?? []).map((c) => ({ key: c.key, label: c.label, ok: c.present, detail: c.provider })),
    { key: "ssl", label: "Secure (HTTPS)", ok: b.has_ssl },
    { key: "mobile", label: "Mobile-friendly", ok: b.is_mobile_friendly },
  ].filter((r) => r.ok !== null && r.ok !== undefined);
  const industry = b.industry_category || b.audit_industry;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="label">Website check</h3>
        {industry && industry !== "Other" && (
          <Pill className={INDUSTRY_TONES[industry] ?? DEFAULT_TONE}>{industry}</Pill>
        )}
      </div>
      <ul className="card divide-y divide-line/60 p-0">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
            <span className="flex items-center gap-2">
              <span aria-hidden className={r.ok ? "text-emerald-400" : "text-rose-400"}>{r.ok ? "✓" : "✕"}</span>
              <span className={r.ok ? "text-slate-300" : "text-white"}>{r.label}</span>
            </span>
            <span className="truncate text-xs text-slate-500">{r.ok ? r.detail || "" : "Missing: pitch it"}</span>
          </li>
        ))}
      </ul>
      {b.audit_checks == null && (
        <p className="text-[11px] text-slate-500">Industry-specific checks are being added to older leads; this updates on its own.</p>
      )}
    </section>
  );
}

/** Drawer section: what to pitch this business, from the AI website audit. */
export default function AiAudit({ placeId }) {
  const toast = useToast();
  const business = useBusiness(placeId);
  const analyze = useAnalyzeBusiness();
  const b = business.data;
  const solutions = b?.recommended_solutions ?? [];
  const analyzed = Boolean(b?.audit_updated_at);

  function run() {
    analyze.mutate(placeId, {
      onSuccess: () => toast.success("AI audit ready"),
      onError: (e) => toast.error(e.message),
    });
  }

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="label">AI tech audit</h3>
        {analyzed && !analyze.isPending && (
          <button className="text-xs text-slate-400 underline-offset-2 hover:text-white hover:underline" onClick={run}>
            Re-analyze · {timeAgo(b.audit_updated_at)}
          </button>
        )}
      </div>

      {analyze.isPending ? (
        <div className="card flex items-center gap-3 p-4 text-sm text-slate-300">
          <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-accent-2 border-t-transparent" />
          Reading their website and working out what to pitch… this takes 10–30 seconds.
        </div>
      ) : !analyzed ? (
        <div className="card space-y-3 p-4">
          <p className="text-sm text-slate-400">
            {b && !b.website_url
              ? "No website on file. The AI will suggest what to pitch a business without one."
              : "Let the AI read their website and suggest what to pitch, tailored to their industry."}
          </p>
          <button className="btn-primary w-full py-2.5" onClick={run} disabled={!b}>
            ✨ Analyze Website
          </button>
        </div>
      ) : (
        <div className="card space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Pill className={INDUSTRY_TONES[b.industry_category] ?? DEFAULT_TONE}>{b.industry_category}</Pill>
            {b.google_type && <span className="text-xs text-slate-500">Google: {b.google_type}</span>}
          </div>
          <p className="text-sm leading-relaxed text-slate-200">{b.ai_audit_summary}</p>
          <ol className="space-y-2">
            {solutions.map((s, i) => (
              <li key={i} className="rounded-xl border border-accent/25 bg-accent/[0.06] p-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-medium text-white">
                    <span className="mr-1.5 text-accent-2">{i + 1}.</span>
                    {s.solution}
                  </p>
                  <span className="shrink-0 rounded-md bg-ink-900 px-2 py-0.5 text-xs font-semibold text-emerald-300">{s.estimated_value}</span>
                </div>
                <p className="mt-1 text-sm text-slate-400">{s.reason}</p>
              </li>
            ))}
          </ol>
          <p className="text-[11px] text-slate-500">AI-generated from their website. Double-check before quoting.</p>
        </div>
      )}
    </section>
  );
}
