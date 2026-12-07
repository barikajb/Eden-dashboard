import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuditStatus, useStartBulkAudit } from "../hooks/queries.js";
import { useToast } from "./ui/Toast.jsx";

/** Batch header control: run the AI audit on every un-audited lead in the batch, with live progress. */
export default function BulkAudit({ batchId }) {
  const toast = useToast();
  const qc = useQueryClient();
  const status = useAuditStatus(batchId);
  const start = useStartBulkAudit();
  const s = status.data;
  const running = s?.status === "running";

  // When a job finishes, refresh the leads so the new badges, emails and summaries show up.
  const prev = useRef(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = s ? `${s.job_id}:${s.status}` : null;
    if (!s || !before || before !== `${s.job_id}:running` || s.status === "running") return;
    qc.invalidateQueries({ queryKey: ["businesses"] });
    qc.invalidateQueries({ queryKey: ["business"] });
    if (s.status === "completed") {
      const failed = s.failed_count ? ` · ${s.failed_count} couldn't be analyzed` : "";
      toast.success(`${s.completed_count} businesses audited${failed}`);
    } else {
      toast.error("The bulk audit stopped early (server restart). Click Analyze again to finish the rest.");
    }
  }, [s?.job_id, s?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // While running, refresh the list every few results so finished leads update in place.
  const done = (s?.completed_count ?? 0) + (s?.failed_count ?? 0);
  useEffect(() => {
    if (running && done > 0 && done % 5 === 0) qc.invalidateQueries({ queryKey: ["businesses"] });
  }, [running, done, qc]);

  function run(force = false) {
    if (force && !window.confirm("Re-run the AI audit on every lead in this batch? This replaces the existing audits.")) return;
    start.mutate(
      { batchId, force },
      {
        onSuccess: (res) => {
          if (!res.job_id) toast.success(res.message ?? "Nothing to audit");
          else if (res.already_running) toast.success("An audit is already running for this batch");
        },
        onError: (e) => toast.error(e.message),
      },
    );
  }

  if (!s) return null;

  if (running) {
    const pct = s.total_count ? Math.round((done / s.total_count) * 100) : 0;
    return (
      <div className="flex min-w-[220px] flex-1 items-center gap-3 rounded-lg border border-accent/30 bg-accent/[0.07] px-3 py-2 sm:flex-none" role="status">
        <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-accent-2 border-t-transparent" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-slate-200">
            Auditing {done} / {s.total_count} businesses…
          </p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ink-700">
            <div className="glow-bar h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(pct, 3)}%` }} />
          </div>
        </div>
      </div>
    );
  }

  if (s.unaudited_count > 0) {
    return (
      <button className="btn-primary" onClick={() => run(false)} disabled={start.isPending} title="Run the AI website audit on every lead in this batch that doesn't have one yet">
        {start.isPending ? "Starting…" : `✨ Analyze ${s.unaudited_count} Lead${s.unaudited_count === 1 ? "" : "s"}`}
      </button>
    );
  }

  return (
    <span className="flex items-center gap-2 text-xs text-slate-400">
      <span className="text-emerald-300">✓ All leads audited</span>
      <button className="underline-offset-2 hover:text-white hover:underline" onClick={() => run(true)} disabled={start.isPending}>
        Re-audit all
      </button>
    </span>
  );
}
