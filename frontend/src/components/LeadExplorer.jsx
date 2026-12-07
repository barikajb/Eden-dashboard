import { useDeferredValue, useMemo, useState } from "react";
import { useBatches, useBusinesses } from "../hooks/queries.js";
import { downloadCsv } from "../lib/csv.js";
import BulkAudit from "./BulkAudit.jsx";
import BusinessDrawer from "./BusinessDrawer.jsx";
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
  const [openId, setOpenId] = useState(null);
  const openBusiness = rows.find((b) => b.place_id === openId) ?? null;

  const activeBatch = batches.data?.find((b) => b.id === filters.batchId);

  function exportCsv() {
    const date = new Date().toISOString().slice(0, 10);
    const scope = activeBatch
      ? `${activeBatch.industry}-${activeBatch.location_query}`.toLowerCase().replace(/[^a-z0-9]+/g, "-")
      : "all";
    downloadCsv(rows, `eden-leads-${scope}-${date}.csv`);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <SavedSearches
        batches={batches}
        selected={filters.batchId}
        onSelect={(batchId) => setFilters((f) => ({ ...f, batchId }))}
      />

      <section className="min-w-0 space-y-4">
        <FilterBar filters={filters} setFilters={setFilters} />

        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-300">
            {businesses.isLoading ? "Loading…" : `${rows.length.toLocaleString()} businesses`}
            {activeBatch && (
              <span className="text-slate-500">
                {" "}· {activeBatch.industry} in {activeBatch.location_query}
              </span>
            )}
          </p>
          {businesses.isFetching && !businesses.isLoading && (
            <span className="text-xs text-slate-500">Updating…</span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
          {activeBatch && <BulkAudit key={activeBatch.id} batchId={activeBatch.id} />}
          <button onClick={exportCsv} disabled={rows.length === 0} className="btn-ghost">
            ⤓ Export CSV
          </button>
          </div>
        </div>

        {businesses.error ? (
          <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            {businesses.error.message}
          </div>
        ) : (
          <LeadsTable rows={rows} loading={businesses.isLoading} onOpen={setOpenId} />
        )}
      </section>

      <BusinessDrawer business={openBusiness} onClose={() => setOpenId(null)} />
    </div>
  );
}
