import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { useBatchProgress } from "../hooks/queries.js";
import { formatDate } from "../lib/format.js";

const input =
  "w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500";

function AuditProgress({ batchId, onOpen }) {
  const { data, error } = useBatchProgress(batchId);
  if (error) return <p className="text-sm text-red-600">{error.message}</p>;
  if (!data) return <p className="text-sm text-slate-500">Loading progress…</p>;

  const auditable = data.total - data.skipped_no_site;
  const finished = data.completed + data.failed;
  const pct = auditable === 0 ? 100 : Math.round((finished / auditable) * 100);

  return (
    <div className="space-y-3">
      <div className="flex justify-between text-sm">
        <span className="font-medium">{data.done ? "All audits finished" : "Auditing websites…"}</span>
        <span className="text-slate-500">
          {finished} / {auditable} sites
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
        <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        {[
          ["Found", data.total],
          ["No website", data.skipped_no_site],
          ["Audited", data.completed],
          ["Unreachable", data.failed],
        ].map(([label, n]) => (
          <div key={label} className="rounded-lg bg-slate-50 py-2">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="text-lg font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      <button
        onClick={() => onOpen(batchId)}
        className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-700"
      >
        View leads{data.done ? "" : " (audits continue in the background)"}
      </button>
    </div>
  );
}

export default function PullTab({ onOpenBatch }) {
  const qc = useQueryClient();
  const [location, setLocation] = useState("");
  const [industry, setIndustry] = useState("");
  const [cached, setCached] = useState(null); // cached batch awaiting the user's choice
  const [result, setResult] = useState(null); // fresh pull result

  const pull = useMutation({
    mutationFn: (force_refresh) => api.pull({ location, industry, force_refresh }),
    onSuccess: (data) => {
      if (data.cached) {
        setCached(data.batch);
        return;
      }
      setCached(null);
      setResult(data);
      qc.invalidateQueries({ queryKey: ["batches"] });
      qc.invalidateQueries({ queryKey: ["facets"] });
      qc.invalidateQueries({ queryKey: ["businesses"] });
    },
  });

  function submit(e) {
    e.preventDefault();
    setResult(null);
    setCached(null);
    pull.mutate(false);
  }

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      <form onSubmit={submit} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Pull New Businesses</h2>
          <p className="text-sm text-slate-500">
            Searches Google Places, keeps only operational businesses, and audits their websites.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-sm font-medium">Location or Zip Code</span>
            <input
              className={input}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="78701 or Austin, TX"
              required
              minLength={2}
            />
          </label>
          <label className="space-y-1">
            <span className="text-sm font-medium">Industry</span>
            <input
              className={input}
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="pizza restaurants"
              required
              minLength={2}
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={pull.isPending}
          className="rounded-lg bg-emerald-600 text-white px-4 py-2 font-medium hover:bg-emerald-700 disabled:opacity-60"
        >
          {pull.isPending ? "Searching… (the first request may take a minute if the server is asleep)" : "Search"}
        </button>
        {pull.error && <p className="text-sm text-red-600">{pull.error.message}</p>}
      </form>

      {cached && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3">
          <p className="text-sm">
            You already pulled <strong>{cached.industry}</strong> in <strong>{cached.location_query}</strong> on{" "}
            {formatDate(cached.created_at)} ({cached.total_operational_found} operational businesses).
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onOpenBatch(cached.id)}
              className="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm font-medium hover:bg-emerald-700"
            >
              Load Saved List (0 API credits)
            </button>
            <button
              onClick={() => pull.mutate(true)}
              disabled={pull.isPending}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-60"
            >
              Force Refresh (uses API credits)
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <p className="text-sm text-slate-600">
            Found <strong>{result.batch.total_operational_found}</strong> operational businesses using{" "}
            {result.api_calls} API {result.api_calls === 1 ? "call" : "calls"}.
          </p>
          <AuditProgress batchId={result.batch_id} onOpen={onOpenBatch} />
        </div>
      )}
    </div>
  );
}
