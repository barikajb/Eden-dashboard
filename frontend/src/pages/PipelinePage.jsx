import { useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import BusinessDrawer from "../components/BusinessDrawer.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { useDeals, useUpdateDeal, useUsers } from "../hooks/queries.js";
import { formatDateTime, moneyShort, STAGES, STAGE_STYLES, telHref, timeAgo } from "../lib/format.js";
import { useToast } from "../components/ui/Toast.jsx";

function DealCard({ deal, onOpen, onMove, dragging, setDragging }) {
  const i = STAGES.indexOf(deal.stage);
  const overdue = deal.next_follow_up && new Date(deal.next_follow_up) < new Date();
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
      <button onClick={() => onOpen(deal.id)} className="block w-full text-left">
        <h3 className="font-medium leading-snug text-white group-hover:text-accent-2">{deal.business_name}</h3>
        {deal.package_name && <p className="mt-0.5 truncate text-xs text-slate-400">{deal.package_name}</p>}
      </button>

      <div className="mt-2.5 flex items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-white">{moneyShort(deal.deal_value)}</span>
        {deal.phone_number && (
          <a href={telHref(deal.phone_number)} className="truncate text-xs font-medium text-accent-2 hover:underline">
            {deal.phone_number}
          </a>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1">
          <span className="grid h-4 w-4 place-items-center rounded-full bg-ink-600 text-[9px] font-semibold text-slate-200">
            {(deal.assigned_rep_name ?? "?").slice(0, 1)}
          </span>
          {deal.assigned_rep_name ?? "Unassigned"}
        </span>
        {deal.last_call_at && <span>· called {timeAgo(deal.last_call_at)}</span>}
      </div>
      {deal.next_meeting_at && (
        <p className="mt-1.5 flex items-center gap-2 text-[11px] text-violet-300">
          <span className="whitespace-nowrap">📅 {formatDateTime(deal.next_meeting_at)}</span>
          {deal.next_meeting_url && (
            <a href={deal.next_meeting_url} target="_blank" rel="noopener noreferrer" className="ml-auto font-medium text-accent-2 hover:underline">
              Join
            </a>
          )}
        </p>
      )}
      {deal.next_follow_up && (
        <p className={`mt-1 text-[11px] ${overdue ? "text-amber-300" : "text-accent-2"}`}>
          {overdue ? "Follow-up overdue · " : "Follow up "}
          {formatDateTime(deal.next_follow_up)}
        </p>
      )}

      <div className="mt-3 flex items-center gap-1.5 border-t border-line pt-2.5">
        <button
          className="btn-ghost px-2 py-1 text-xs"
          disabled={i === 0}
          onClick={() => onMove(deal, STAGES[i - 1])}
          aria-label={`Move ${deal.business_name} back to ${STAGES[i - 1] ?? ""}`}
          title={i > 0 ? `Back to ${STAGES[i - 1]}` : undefined}
        >
          ←
        </button>
        <button
          className="btn-ghost px-2 py-1 text-xs"
          disabled={i === STAGES.length - 1}
          onClick={() => onMove(deal, STAGES[i + 1])}
          aria-label={`Move ${deal.business_name} to ${STAGES[i + 1] ?? ""}`}
          title={i < STAGES.length - 1 ? `Move to ${STAGES[i + 1]}` : undefined}
        >
          →
        </button>
        <button className="btn-primary ml-auto px-2.5 py-1 text-xs" onClick={() => onOpen(deal.id)}>
          Log call
        </button>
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
        description="Drag cards between stages, or use the arrows. Open a card to log a call."
        actions={
          <>
            <input
              className="input w-48"
              placeholder="Search deals…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search deals"
            />
            {isAdmin && (
              <select className="input w-44" value={repFilter} onChange={(e) => setRepFilter(e.target.value)} aria-label="Filter by rep">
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

      <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0">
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
              className={`flex w-[82vw] max-w-[320px] shrink-0 snap-start flex-col rounded-2xl border bg-ink-800/60 p-3 transition sm:w-72 lg:w-auto lg:max-w-none ${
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
                  <DealCard key={d.id} deal={d} onOpen={setOpenId} onMove={move} dragging={dragging} setDragging={setDragging} />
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
