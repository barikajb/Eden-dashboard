import { useDeferredValue, useMemo } from "react";
import { useBatches, useBusinesses } from "../hooks/queries.js";
import { downloadCsv } from "../lib/csv.js";
import FilterBar from "./FilterBar.jsx";
import LeadsTable from "./LeadsTable.jsx";
import SavedSearches from "./SavedSearches.jsx";
import { toParams } from "../lib/filters.js";

export default function LeadExplorer({ filters, setFilters }) {
  const deferred = useDeferredValue(filters);
  const params = useMemo(() => toParams(deferred), [deferred]);
  const batches = useBatches();
  const businesses = useBusinesses(params);
  const rows = businesses.data ?? [];

  const activeBatch = batches.data?.find((b) => b.id === filters.batchId);

  function exportCsv() {
    const date = new Date().toISOString().slice(0, 10);
    const scope = activeBatch
      ? `${activeBatch.industry}-${activeBatch.location_query}`.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      : "all";
    downloadCsv(rows, `eden-leads-${scope}-${date}.csv`);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <SavedSearches
        batches={batches}
        selected={filters.batchId}
        onSelect={(batchId) => setFilters((f) => ({ ...f, batchId }))}
      />

      <section className="space-y-3 min-w-0">
        <FilterBar filters={filters} setFilters={setFilters} />

        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-600">
            {businesses.isLoading ? "Loading…" : `${rows.length.toLocaleString()} businesses`}
            {activeBatch && (
              <span className="text-slate-400">
                {" "}· {activeBatch.industry} in {activeBatch.location_query}
              </span>
            )}
          </p>
          {businesses.isFetching && !businesses.isLoading && (
            <span className="text-xs text-slate-400">Updating…</span>
          )}
          <button
            onClick={exportCsv}
            disabled={rows.length === 0}
            className="ml-auto rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-sm font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            Export CSV
          </button>
        </div>

        {businesses.error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {businesses.error.message}
          </div>
        ) : (
          <LeadsTable rows={rows} loading={businesses.isLoading} />
        )}
      </section>
    </div>
  );
}
