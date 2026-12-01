import { useFacets } from "../hooks/queries.js";
import { CALL_STATUSES } from "../lib/format.js";
import { EMPTY_FILTERS } from "../lib/filters.js";

const TOGGLES = [
  ["hasPhone", "Has Phone"],
  ["noWebsite", "No Website"],
  ["noChatbot", "No AI Chatbot"],
  ["noOrdering", "No Online Ordering"],
  ["noSsl", "No SSL"],
  ["notMobile", "Not Mobile-Friendly"],
];

const input = "rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm bg-white";

export default function FilterBar({ filters, setFilters }) {
  const facets = useFacets();
  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const isDirty = Object.keys(EMPTY_FILTERS).some((k) => k !== "batchId" && filters[k] !== EMPTY_FILTERS[k]);

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-3">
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
          <span className="text-slate-400">–</span>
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

        {isDirty && (
          <button
            className="text-sm text-slate-500 hover:text-slate-800 underline"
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
            className={`rounded-full px-3 py-1 text-sm border ${
              filters[key]
                ? "bg-emerald-600 border-emerald-600 text-white"
                : "bg-white border-slate-300 text-slate-700 hover:border-slate-400"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
