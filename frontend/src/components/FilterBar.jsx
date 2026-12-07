import { useFacets } from "../hooks/queries.js";
import { CALL_STATUSES } from "../lib/format.js";
import { EMAIL_STATUSES } from "../lib/email.js";
import { EMPTY_FILTERS } from "../lib/filters.js";

const TOGGLES = [
  ["hasPhone", "Has Phone"],
  ["noWebsite", "No Website"],
  ["noChatbot", "No AI Chatbot"],
  ["noOrdering", "No Online Ordering"],
  ["noSsl", "No SSL"],
  ["notMobile", "Not Mobile-Friendly"],
];

const input = "input w-auto py-1.5";

export default function FilterBar({ filters, setFilters }) {
  const facets = useFacets();
  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const isDirty = Object.keys(EMPTY_FILTERS).some((k) => k !== "batchId" && filters[k] !== EMPTY_FILTERS[k]);

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap gap-2 items-center">
        <select className={input} value={filters.zip} onChange={(e) => set("zip", e.target.value)} aria-label="Zip code">
          <option value="">Any zip code</option>
          {facets.data?.zip_codes.map((z) => (
            <option key={z} value={z}>{z}</option>
          ))}
        </select>

        <select
          className={input}
          value={filters.industry}
          onChange={(e) => set("industry", e.target.value)}
          aria-label="Industry"
        >
          <option value="">Any industry</option>
          {facets.data?.industries.map((i) => (
            <option key={i} value={i}>{i}</option>
          ))}
        </select>

        <div className="flex items-center gap-1">
          <input
            type="number"
            min="0"
            placeholder="Min reviews"
            className={`${input} w-28`}
            value={filters.minReviews}
            onChange={(e) => set("minReviews", e.target.value)}
          />
          <span className="text-slate-600">–</span>
          <input
            type="number"
            min="0"
            placeholder="Max reviews"
            className={`${input} w-28`}
            value={filters.maxReviews}
            onChange={(e) => set("maxReviews", e.target.value)}
          />
        </div>

        <select
          className={input}
          value={filters.callStatus}
          onChange={(e) => set("callStatus", e.target.value)}
          aria-label="Call status"
        >
          <option value="">Any call status</option>
          {CALL_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>

        <select
          className={input}
          value={filters.emailStatus}
          onChange={(e) => set("emailStatus", e.target.value)}
          aria-label="Email status"
        >
          <option value="">All email statuses</option>
          {EMAIL_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>

        {isDirty && (
          <button
            className="text-sm text-slate-400 underline hover:text-white"
            onClick={() => setFilters((f) => ({ ...EMPTY_FILTERS, batchId: f.batchId }))}
          >
            Clear filters
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {TOGGLES.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={filters[key]}
            onClick={() => set(key, !filters[key])}
            className={`rounded-full border px-3 py-1 text-sm transition ${
              filters[key]
                ? "border-accent bg-accent/20 text-accent-2 shadow-[0_0_16px_-6px_rgb(14_165_233/0.9)]"
                : "border-line bg-ink-900/60 text-slate-300 hover:border-line-strong hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
