import { useState } from "react";
import { useFacets } from "../hooks/queries.js";
import { CALL_STATUSES, MISSING_FEATURES } from "../lib/format.js";
import { EMAIL_STATUSES } from "../lib/email.js";
import { EMPTY_FILTERS } from "../lib/filters.js";

const TOGGLES = [
  ["hasPhone", "Has Phone"],
  ["noWebsite", "No Website"],
  ["noChatbot", "No AI Chatbot"],
  ["noSsl", "No SSL"],
  ["notMobile", "Not Mobile-Friendly"],
];

const input = "input w-full py-2 md:w-auto md:py-1.5";

export default function FilterBar({ filters, setFilters }) {
  const facets = useFacets();
  const set = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const active = Object.keys(EMPTY_FILTERS).filter((k) => k !== "batchId" && filters[k] !== EMPTY_FILTERS[k]).length;
  const isDirty = active > 0;
  const [open, setOpen] = useState(false); // phones only: filters fold away
  const clear = () => setFilters((f) => ({ ...EMPTY_FILTERS, batchId: f.batchId }));

  return (
    <div className="card space-y-3 p-3 md:p-4">
      <div className="flex items-center gap-3 md:hidden">
        <button className="btn-ghost flex-1 justify-between" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span>Filters{active ? ` (${active})` : ""}</span>
          <span className="text-slate-500">{open ? "▲" : "▼"}</span>
        </button>
        {isDirty && (
          <button className="text-sm text-slate-400 underline" onClick={clear}>
            Clear
          </button>
        )}
      </div>
      <div className={`${open ? "space-y-3" : "hidden"} md:block md:space-y-3`}>
      <div className="grid grid-cols-2 items-center gap-2 md:flex md:flex-wrap">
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

        <select
          className={input}
          value={filters.missing}
          onChange={(e) => set("missing", e.target.value)}
          aria-label="Missing feature"
          title="Leads whose website audit found this feature missing (checked only where their industry needs it)"
        >
          <option value="">Missing feature: any</option>
          {MISSING_FEATURES.map(([key, label]) => (
            <option key={key} value={key}>No {label.charAt(0).toLowerCase() + label.slice(1)}</option>
          ))}
        </select>

        <div className="col-span-2 flex items-center gap-1">
          <input
            type="number"
            inputMode="numeric"
            min="0"
            placeholder="Min reviews"
            className={`${input} min-w-0 flex-1 md:w-28 md:flex-none`}
            value={filters.minReviews}
            onChange={(e) => set("minReviews", e.target.value)}
          />
          <span className="text-slate-600">–</span>
          <input
            type="number"
            min="0"
            inputMode="numeric"
            placeholder="Max reviews"
            className={`${input} min-w-0 flex-1 md:w-28 md:flex-none`}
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
          <option value="">Any email status</option>
          {EMAIL_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>

        {isDirty && (
          <button className="hidden text-sm text-slate-400 underline hover:text-white md:inline" onClick={clear}>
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
            className={`rounded-full border px-3 py-1.5 text-sm transition md:py-1 ${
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
    </div>
  );
}
