import { formatDate } from "../lib/format.js";

export default function SavedSearches({ batches, selected, onSelect }) {
  const list = batches.data ?? [];

  const item = (active) =>
    `w-full text-left rounded-lg px-3 py-2 text-sm ${
      active ? "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200" : "hover:bg-slate-100"
    }`;

  return (
    <aside className="bg-white rounded-xl border border-slate-200 p-3 h-fit lg:sticky lg:top-4">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 px-1 mb-2">Saved Searches</h2>

      {/* Compact dropdown on small screens */}
      <select
        className="lg:hidden w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
        value={selected}
        onChange={(e) => onSelect(e.target.value)}
      >
        <option value="">All Saved Businesses</option>
        {list.map((b) => (
          <option key={b.id} value={b.id}>
            {b.industry} · {b.location_query} ({b.business_count})
          </option>
        ))}
      </select>

      <div className="hidden lg:block space-y-1 max-h-[calc(100vh-140px)] overflow-y-auto">
        <button className={item(!selected)} onClick={() => onSelect("")}>
          <span className="font-medium">All Saved Businesses</span>
        </button>
        {batches.isLoading && <p className="text-sm text-slate-400 px-3 py-2">Loading…</p>}
        {batches.error && <p className="text-sm text-red-600 px-3 py-2">{batches.error.message}</p>}
        {!batches.isLoading && list.length === 0 && (
          <p className="text-sm text-slate-400 px-3 py-2">No searches yet. Pull some businesses to start.</p>
        )}
        {list.map((b) => (
          <button key={b.id} className={item(selected === b.id)} onClick={() => onSelect(b.id)}>
            <div className="font-medium capitalize truncate">{b.industry}</div>
            <div className="text-xs text-slate-500 truncate">
              {b.location_query} · {b.business_count} · {formatDate(b.created_at)}
            </div>
          </button>
        ))}
      </div>
    </aside>
  );
}
