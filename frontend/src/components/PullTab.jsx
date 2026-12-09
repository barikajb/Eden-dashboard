import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { useBatchProgress } from "../hooks/queries.js";
import { formatDate } from "../lib/format.js";

const input = "input";

function AuditProgress({ batchId, onOpen }) {
  const { data, error } = useBatchProgress(batchId);
  if (error) return <p className="text-sm text-rose-300">{error.message}</p>;
  if (!data) return <p className="text-sm text-slate-500">Loading progress…</p>;

  const auditable = data.total - data.skipped_no_site;
  const finished = data.completed + data.failed;
  const pct = auditable === 0 ? 100 : Math.round((finished / auditable) * 100);

  return (
    <div className="space-y-3">
      <div className="flex justify-between text-sm">
        <span className="font-medium">{data.done ? "All audits finished" : "Auditing websites…"}</span>
        <span className="text-slate-400">
          {finished} / {auditable} sites
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-ink-900">
        <div className="h-full bg-gradient-to-r from-accent to-accent-2 transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        {[
          ["Found", data.total],
          ["No website", data.skipped_no_site],
          ["Audited", data.completed],
          ["Unreachable", data.failed],
        ].map(([label, n]) => (
          <div key={label} className="rounded-lg border border-line bg-ink-900/70 py-2">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="text-lg font-semibold text-white">{n}</dd>
          </div>
        ))}
      </dl>
      <button
        onClick={() => onOpen(batchId)}
        className="btn-primary"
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
      <form onSubmit={submit} className="card space-y-4 p-5">
        <div>
          <h2 className="text-lg font-semibold text-white">Pull New Businesses</h2>
          <p className="text-sm text-slate-500">
            Searches Google Places, keeps only operational businesses, and audits their websites.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="label">Location or Zip Code</span>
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
            <span className="label">Industry</span>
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
          className="btn-primary"
        >
          {pull.isPending ? "Searching… (the first request may take a minute if the server is asleep)" : "Search"}
        </button>
        {pull.error && <p className="text-sm text-rose-300">{pull.error.message}</p>}
      </form>

      {cached && (
        <div className="space-y-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5 text-amber-50">
          <p className="text-sm">
            You already pulled <strong>{cached.industry}</strong> in <strong>{cached.location_query}</strong> on{" "}
            {formatDate(cached.created_at)} ({cached.total_operational_found} operational businesses).
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onOpenBatch(cached.id)}
              className="btn-primary"
            >
              Load Saved List (0 API credits)
            </button>
            <button
              onClick={() => pull.mutate(true)}
              disabled={pull.isPending}
              className="btn-ghost"
            >
              Force Refresh (uses API credits)
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="card space-y-3 p-5">
          <p className="text-sm text-slate-300">
            Found <strong>{result.batch.total_operational_found}</strong> small businesses using{" "}
            {result.api_calls} API {result.api_calls === 1 ? "call" : "calls"}.
            {result.skipped_large > 0 && (
              <span className="text-slate-500">
                {" "}Skipped {result.skipped_large} {result.skipped_large === 1 ? "chain or big business" : "chains and big businesses"}.
              </span>
            )}
          </p>
          <AuditProgress batchId={result.batch_id} onOpen={onOpenBatch} />
        </div>
      )}
    </div>
  );
}
