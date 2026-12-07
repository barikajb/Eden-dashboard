import { useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import BusinessDrawer from "../components/BusinessDrawer.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { useDeals, useUpdateDeal, useUsers } from "../hooks/queries.js";
import { formatDateTime, moneyShort, STAGES, STAGE_STYLES, telHref, timeAgo } from "../lib/format.js";
import { useToast } from "../components/ui/Toast.jsx";

/** The one thing a rep most needs to know about this deal right now. */
function nextStep(deal) {
  const now = new Date();
  if (deal.next_follow_up && new Date(deal.next_follow_up) < now)
    return { tone: "bg-amber-500/15 text-amber-300 ring-amber-400/30", text: `Follow-up overdue · ${formatDateTime(deal.next_follow_up)}` };
  if (deal.next_meeting_at && new Date(deal.next_meeting_at) >= now)
    return { tone: "bg-violet-500/15 text-violet-300 ring-violet-400/30", text: `Meeting ${formatDateTime(deal.next_meeting_at)}`, url: deal.next_meeting_url };
  if (deal.next_follow_up)
    return { tone: "bg-sky-500/15 text-sky-300 ring-sky-400/30", text: `Follow up ${formatDateTime(deal.next_follow_up)}` };
  if (deal.last_call_at) return { tone: "bg-slate-500/10 text-slate-400 ring-slate-400/20", text: `Called ${timeAgo(deal.last_call_at)}` };
  return { tone: "bg-slate-500/10 text-slate-400 ring-slate-400/20", text: "Not called yet" };
}

function DealCard({ deal, showRep, onOpen, onMove, dragging, setDragging }) {
  const step = nextStep(deal);
  return (
    <article
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", deal.id);
        e.dataTransfer.effectAllowed = "move";
        setDragging(deal.id);
      }}
      onDragEnd={() => setDragging(null)}
      className={`group cursor-grab rounded-xl border border-line bg-ink-900/90 p-3.5 transition hover:border-line-strong hover:shadow-[0_0_24px_-10px_rgb(14_165_233/0.9)] active:cursor-grabbing ${
        dragging === deal.id ? "opacity-40" : ""
      }`}
    >
      <button onClick={() => onOpen(deal.id)} className="flex w-full items-start gap-2 text-left" title="Open details">
        <div className="min-w-0 flex-1">
          <h3 className="font-medium leading-snug text-white group-hover:text-accent-2">{deal.business_name}</h3>
          {deal.package_name && <p className="mt-0.5 truncate text-xs text-slate-400">{deal.package_name}</p>}
        </div>
        <span className="shrink-0 text-sm font-semibold text-white">{moneyShort(deal.deal_value)}</span>
      </button>

      <div className="mt-2.5 flex items-center gap-2">
        <span className={`inline-flex min-w-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${step.tone}`}>
          <span className="truncate">{step.text}</span>
        </span>
        {step.url && (
          <a href={step.url} target="_blank" rel="noopener noreferrer" className="shrink-0 text-[11px] font-medium text-accent-2 hover:underline">
            Join
          </a>
        )}
        {showRep && (
          <span
            className="ml-auto grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink-600 text-[10px] font-semibold text-slate-200"
            title={deal.assigned_rep_name ?? "Unassigned"}
          >
            {(deal.assigned_rep_name ?? "?").slice(0, 1)}
          </span>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2">
        {deal.phone_number ? (
          <a
            href={telHref(deal.phone_number)}
            onClick={() => onOpen(deal.id)}
            className="btn-primary flex-1 py-2.5 text-sm lg:py-1.5 lg:text-xs"
            title={`Call ${deal.phone_number}, then log how it went`}
          >
            📞 Call
          </a>
        ) : (
          <button className="btn-primary flex-1 py-2.5 text-sm lg:py-1.5 lg:text-xs" onClick={() => onOpen(deal.id)}>
            Open
          </button>
        )}
        <select
          className="input w-auto py-2.5 pl-2 pr-7 text-sm lg:py-1.5 lg:text-xs"
          value={deal.stage}
          onChange={(e) => onMove(deal, e.target.value)}
          aria-label={`Stage for ${deal.business_name}`}
        >
          {STAGES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>
    </article>
  );
}

export default function PipelinePage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const users = useUsers();
  const [repFilter, setRepFilter] = useState("");
  const [search, setSearch] = useState("");
  const deals = useDeals(repFilter ? { assigned_rep_id: repFilter } : {});
  const update = useUpdateDeal();
  const [openId, setOpenId] = useState(null);
  const [dragging, setDragging] = useState(null);
  const [overStage, setOverStage] = useState(null);
  const [phoneStage, setPhoneStage] = useState("Cold"); // phones show one stage at a time

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (deals.data ?? []).filter(
      (d) => !q || d.business_name.toLowerCase().includes(q) || (d.phone_number ?? "").includes(q),
    );
  }, [deals.data, search]);

  const byStage = useMemo(() => {
    const m = Object.fromEntries(STAGES.map((s) => [s, []]));
    for (const d of visible) m[d.stage]?.push(d);
    return m;
  }, [visible]);

  const openDeal = (deals.data ?? []).find((d) => d.id === openId) ?? null;

  function move(deal, stage) {
    if (!stage || stage === deal.stage) return;
    update.mutate(
      { id: deal.id, patch: { stage } },
      {
        onSuccess: () => toast.success(`${deal.business_name} → ${stage}`),
        onError: (e) => toast.error(e.message),
      },
    );
  }

  return (
    <>
      <PageHeader
        title="Pipeline"
        description="Tap Call to dial, then log how it went. Change a card's stage with its menu (or drag on desktop)."
        actions={
          <>
            <input
              type="search"
              className="input sm:w-48"
              placeholder="Search deals…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search deals"
            />
            {isAdmin && (
              <select className="input sm:w-44" value={repFilter} onChange={(e) => setRepFilter(e.target.value)} aria-label="Filter by rep">
                <option value="">All reps</option>
                {(users.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            )}
          </>
        }
      />

      {deals.error && (
        <div className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-200">{deals.error.message}</div>
      )}

      {/* phones: stage tabs (sticky under the header) instead of five side-by-side columns */}
      <div className="sticky top-14 z-20 -mx-4 mb-3 flex gap-2 overflow-x-auto border-b border-line bg-ink-950/90 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 lg:hidden" role="tablist" aria-label="Stage">
        {STAGES.map((stage) => (
          <button
            key={stage}
            role="tab"
            aria-selected={phoneStage === stage}
            onClick={() => setPhoneStage(stage)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium ring-1 ring-inset transition ${
              phoneStage === stage ? "bg-accent/15 text-white ring-accent/50" : "text-slate-400 ring-line"
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${STAGE_STYLES[stage].dot}`} />
            {stage}
            <span className="rounded-full bg-ink-800 px-1.5 text-xs text-slate-400">{byStage[stage].length}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-4 pb-4 lg:grid-cols-5">
        {STAGES.map((stage) => {
          const list = byStage[stage];
          const total = list.reduce((sum, d) => sum + (Number(d.deal_value) || 0), 0);
          const isOver = overStage === stage && dragging;
          return (
            <section
              key={stage}
              aria-label={stage}
              onDragOver={(e) => {
                e.preventDefault();
                setOverStage(stage);
              }}
              onDragLeave={() => setOverStage((s) => (s === stage ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setOverStage(null);
                const deal = (deals.data ?? []).find((d) => d.id === e.dataTransfer.getData("text/plain"));
                if (deal) move(deal, stage);
              }}
              className={`${stage === phoneStage ? "flex" : "hidden"} min-w-0 flex-col rounded-2xl border bg-ink-800/60 p-3 transition lg:flex ${
                isOver ? "glow-card border-accent/50" : "border-line"
              }`}
            >
              <header className="mb-3 flex items-center gap-2 px-1">
                <span className={`h-2 w-2 rounded-full ${STAGE_STYLES[stage].dot}`} />
                <h2 className="truncate text-sm font-semibold text-white">{stage}</h2>
                <span className="shrink-0 rounded-full bg-ink-900 px-2 text-xs text-slate-400">{list.length}</span>
                <span className="ml-auto shrink-0 text-xs text-slate-500">{moneyShort(total)}</span>
              </header>
              <div className="flex min-h-[120px] flex-1 flex-col gap-2.5">
                {deals.isLoading && <div className="h-24 animate-pulse rounded-xl bg-ink-900/60" />}
                {list.map((d) => (
                  <DealCard key={d.id} deal={d} showRep={isAdmin} onOpen={setOpenId} onMove={move} dragging={dragging} setDragging={setDragging} />
                ))}
                {!deals.isLoading && list.length === 0 && (
                  <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-xs text-slate-600">
                    {stage === "Cold" ? "Send leads here from Lead Finder" : "Drop a card here"}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <BusinessDrawer
        business={
          openDeal && {
            place_id: openDeal.business_id,
            name: openDeal.business_name,
            phone_number: openDeal.phone_number,
            website_url: openDeal.website_url,
            address: openDeal.address,
            industry: openDeal.industry,
          }
        }
        deal={openDeal}
        onClose={() => setOpenId(null)}
      />
    </>
  );
}
