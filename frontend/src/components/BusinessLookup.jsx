import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../api/client.js";
import { useAnalyzeBusiness, useImportPlace, useQuickSearch } from "../hooks/queries.js";
import { displayDomain } from "../lib/format.js";
import BusinessDrawer from "./BusinessDrawer.jsx";
import { useToast } from "./ui/Toast.jsx";

const SEARCH_ICON = "M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z";

/** "Google a Business": look up any business on Google, add it to the CRM, optionally run the AI audit. */
export default function BusinessLookup() {
  const [open, setOpen] = useState(false);
  const [drawerBiz, setDrawerBiz] = useState(null);

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="btn-ghost px-2.5 py-1.5 text-xs"
        title="Look up any business on Google and add it to the CRM"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d={SEARCH_ICON} />
        </svg>
        <span className="hidden xl:inline">Google a Business</span>
      </button>
      {/* Portaled to <body>: the header's backdrop blur would otherwise trap these fixed overlays inside it */}
      {createPortal(
        <>
          {open && (
            <LookupDialog
              onClose={() => setOpen(false)}
              onOpenBusiness={(b) => {
                setOpen(false);
                setDrawerBiz(b);
              }}
            />
          )}
          <BusinessDrawer business={drawerBiz} onClose={() => setDrawerBiz(null)} />
        </>,
        document.body,
      )}
    </>
  );
}

function LookupDialog({ onClose, onOpenBusiness }) {
  const toast = useToast();
  const search = useQuickSearch();
  const importPlace = useImportPlace();
  const analyze = useAnalyzeBusiness();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState({}); // place_id -> "adding" | "analyzing" | "opening"
  const input = useRef(null);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  function submit(e) {
    e.preventDefault();
    if (query.trim().length < 2) return;
    search.mutate(query.trim(), {
      onSuccess: setResults,
      onError: (err) => toast.error(err.message),
    });
  }

  const setRowBusy = (id, state) => setBusy((b) => ({ ...b, [id]: state }));
  const markSaved = (id) => setResults((rs) => rs?.map((r) => (r.place_id === id ? { ...r, in_crm: true } : r)));

  async function add(place, { thenAnalyze }) {
    setRowBusy(place.place_id, "adding");
    try {
      const { in_crm: _skip, ...payload } = place;
      const row = place.in_crm ? await api.getBusiness(place.place_id) : await importPlace.mutateAsync(payload);
      markSaved(place.place_id);
      if (!thenAnalyze) {
        toast.success(`${row.name} added to the CRM`);
        setRowBusy(place.place_id, null);
        return;
      }
      setRowBusy(place.place_id, "analyzing");
      const analyzed = await analyze.mutateAsync(place.place_id);
      setRowBusy(place.place_id, null);
      onOpenBusiness(analyzed);
    } catch (err) {
      toast.error(err.message);
      setRowBusy(place.place_id, null);
    }
  }

  async function openSaved(place) {
    setRowBusy(place.place_id, "opening");
    try {
      onOpenBusiness(await api.getBusiness(place.place_id));
    } catch (err) {
      toast.error(err.message);
      setRowBusy(place.place_id, null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center sm:p-6 sm:pt-[10vh]" role="dialog" aria-modal="true" aria-label="Google a business">
      <div className="animate-fade-in absolute inset-0 bg-ink-950/75 backdrop-blur-sm" onClick={onClose} />
      <div className="animate-fade-in relative flex h-full w-full flex-col overflow-hidden border-line bg-ink-900 shadow-2xl shadow-black/60 sm:h-auto sm:max-h-[80vh] sm:max-w-2xl sm:rounded-2xl sm:border">
        <div className="glow-bar h-px w-full" />
        <form onSubmit={submit} className="flex items-center gap-2 border-b border-line p-3 sm:p-4">
          <input
            ref={input}
            type="search"
            className="input flex-1"
            placeholder="Business name and city, e.g. “Bay Dental Tampa”"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={200}
            aria-label="Business to look up"
          />
          <button type="submit" className="btn-primary shrink-0" disabled={search.isPending || query.trim().length < 2}>
            {search.isPending ? "Searching…" : "Search"}
          </button>
          <button type="button" onClick={onClose} className="btn-ghost shrink-0 px-2.5" aria-label="Close">
            ✕
          </button>
        </form>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          {results === null && !search.isPending && (
            <p className="px-1 py-6 text-center text-sm text-slate-500">
              Look up any business on Google, then add it to your leads, with or without an AI audit.
            </p>
          )}
          {search.isPending && <p className="px-1 py-6 text-center text-sm text-slate-400">Searching Google…</p>}
          {results?.length === 0 && !search.isPending && (
            <p className="px-1 py-6 text-center text-sm text-slate-500">No open businesses found. Try adding the city.</p>
          )}
          <ul className="space-y-2">
            {(results ?? []).map((r) => {
              const state = busy[r.place_id];
              return (
                <li key={r.place_id} className="rounded-xl border border-line bg-ink-800/60 p-3">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-white">
                        {r.name}
                        {r.in_crm && (
                          <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 align-middle text-[11px] font-medium text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
                            In CRM
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-400">
                        {[r.google_type, r.rating != null ? `★ ${r.rating.toFixed(1)} (${r.review_count})` : null].filter(Boolean).join(" · ")}
                      </p>
                      {r.address && <p className="text-xs text-slate-500">{r.address}</p>}
                      <p className="mt-0.5 text-xs">
                        {r.website_url ? (
                          <a href={r.website_url} target="_blank" rel="noopener noreferrer" className="text-accent-2 hover:underline">
                            {displayDomain(r.website_url)}
                          </a>
                        ) : (
                          <span className="text-rose-300">No website</span>
                        )}
                        {r.phone_number && <span className="text-slate-400"> · {r.phone_number}</span>}
                      </p>
                    </div>
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    {state ? (
                      <p className="flex flex-1 items-center gap-2 text-sm text-slate-300">
                        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-accent-2 border-t-transparent" />
                        {state === "analyzing" ? "Analyzing website… (10–30 s)" : state === "opening" ? "Opening…" : "Adding…"}
                      </p>
                    ) : r.in_crm ? (
                      <>
                        <button className="btn-ghost flex-1 text-sm" onClick={() => openSaved(r)}>Open</button>
                        <button className="btn-primary flex-1 text-sm" onClick={() => add(r, { thenAnalyze: true })}>✨ Analyze</button>
                      </>
                    ) : (
                      <>
                        <button className="btn-ghost flex-1 text-sm" onClick={() => add(r, { thenAnalyze: false })}>＋ Add to CRM</button>
                        <button className="btn-primary flex-1 text-sm" onClick={() => add(r, { thenAnalyze: true })}>✨ Add &amp; Analyze</button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
