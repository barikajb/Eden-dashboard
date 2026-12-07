import { useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import BusinessDrawer from "../components/BusinessDrawer.jsx";
import PageHeader from "../components/PageHeader.jsx";
import { useCommissions, useDeals } from "../hooks/queries.js";
import { formatDate, money } from "../lib/format.js";

function StatCard({ label, value, hint, highlight }) {
  return (
    <div className={`card relative overflow-hidden p-4 sm:p-5 ${highlight ? "glow-card col-span-2 sm:col-span-1" : ""}`}>
      {highlight && <div className="glow-bar absolute inset-x-0 top-0 h-px" />}
      <p className="label">{label}</p>
      <p className="mt-2 text-xl font-semibold tracking-tight text-white sm:text-3xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export default function CommissionsPage() {
  const { isAdmin } = useAuth();
  const summary = useCommissions();
  const closed = useDeals({ stage: "Closed Won" });
  const [openId, setOpenId] = useState(null);
  const t = summary.data?.totals;
  const openDeal = (closed.data ?? []).find((d) => d.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="Commissions"
        description={
          isAdmin
            ? "Every dollar collected splits 25% rep / 45% engineering / 30% business."
            : "Your collected revenue and the 25% you've earned."
        }
      />

      {summary.error && <p className="mb-4 text-sm text-rose-300">{summary.error.message}</p>}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard
          highlight
          label="Total collected revenue"
          value={t ? money(t.total_collected) : "…"}
          hint={t ? `${money(t.total_closed_value)} closed across ${t.closed_deals} won deal${t.closed_deals === 1 ? "" : "s"}` : ""}
        />
        <StatCard label="Rep payouts · 25%" value={t ? money(t.commission_earned) : "…"} />
        <StatCard label="Engineering budget · 45%" value={t ? money(t.engineering_split) : "…"} />
        <StatCard label="Business reserve · 30%" value={t ? money(t.business_split) : "…"} />
      </div>

      {isAdmin && (summary.data?.reps?.length ?? 0) > 0 && (
        <section className="mt-8">
          <h2 className="label mb-3">By rep</h2>
          <ul className="space-y-2 md:hidden">
            {summary.data.reps.map((r) => (
              <li key={r.rep_id ?? "none"} className="card flex items-center justify-between gap-3 p-4 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-white">{r.rep_name}</p>
                  <p className="text-xs text-slate-500">
                    {r.closed_deals} won · {money(r.total_collected)} collected
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-accent-2">{money(r.commission_earned)}</p>
                  <p className="text-[11px] text-slate-500">commission</p>
                </div>
              </li>
            ))}
          </ul>
          <div className="card hidden overflow-x-auto md:block">
            <table className="min-w-full text-sm">
              <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3 text-right">Won deals</th>
                  <th className="px-4 py-3 text-right">Closed value</th>
                  <th className="px-4 py-3 text-right">Collected</th>
                  <th className="px-4 py-3 text-right">Commission (25%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {summary.data.reps.map((r) => (
                  <tr key={r.rep_id ?? "none"}>
                    <td className="px-4 py-3 font-medium text-white">{r.rep_name}</td>
                    <td className="px-4 py-3 text-right text-slate-300">{r.closed_deals}</td>
                    <td className="px-4 py-3 text-right text-slate-300">{money(r.total_closed_value)}</td>
                    <td className="px-4 py-3 text-right text-slate-300">{money(r.total_collected)}</td>
                    <td className="px-4 py-3 text-right font-semibold text-accent-2">{money(r.commission_earned)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="mt-8">
        <h2 className="label mb-3">Closed-won deals</h2>
        {!closed.isLoading && (closed.data ?? []).length > 0 && (
          <ul className="space-y-2 md:hidden">
            {closed.data.map((d) => {
              const unpaid = d.amount_collected < d.deal_value;
              return (
                <li key={d.id}>
                  <button onClick={() => setOpenId(d.id)} className="card w-full p-4 text-left text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-white">{d.business_name}</p>
                        <p className="text-xs text-slate-500">
                          {[d.package_name, d.assigned_rep_name ?? "Unassigned", formatDate(d.updated_at)].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <p className="shrink-0 font-semibold text-white">{money(d.deal_value)}</p>
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg border border-line bg-ink-900/60 p-2 text-center">
                      {[
                        ["Collected", d.amount_collected, unpaid ? "text-amber-300" : "text-emerald-300"],
                        ["Rep", d.rep_commission, "text-accent-2"],
                        ["Eng", d.engineering_split, "text-slate-200"],
                        ["Biz", d.business_split, "text-slate-200"],
                      ].map(([label, v, tone]) => (
                        <div key={label} className="min-w-0">
                          <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
                          <p className={`truncate text-xs font-semibold ${tone}`}>{money(v)}</p>
                        </div>
                      ))}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className={`card overflow-x-auto ${!closed.isLoading && (closed.data ?? []).length > 0 ? "hidden md:block" : ""}`}>
          {closed.isLoading ? (
            <p className="p-6 text-sm text-slate-500">Loading…</p>
          ) : (closed.data ?? []).length === 0 ? (
            <p className="p-10 text-center text-sm text-slate-500">
              No closed deals yet. Move a card to <span className="text-emerald-300">Closed Won</span> on the Pipeline.
            </p>
          ) : (
            <table className="min-w-full text-sm">
              <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3">Package</th>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3 text-right">Deal value</th>
                  <th className="px-4 py-3 text-right">Collected</th>
                  <th className="px-4 py-3 text-right">Rep 25%</th>
                  <th className="px-4 py-3 text-right">Eng 45%</th>
                  <th className="px-4 py-3 text-right">Business 30%</th>
                  <th className="px-4 py-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {closed.data.map((d) => {
                  const unpaid = d.amount_collected < d.deal_value;
                  return (
                    <tr key={d.id} onClick={() => setOpenId(d.id)} className="cursor-pointer transition hover:bg-accent/[0.04]">
                      <td className="px-4 py-3 font-medium text-white">{d.business_name}</td>
                      <td className="px-4 py-3 text-slate-400">{d.package_name || "—"}</td>
                      <td className="px-4 py-3 text-slate-400">{d.assigned_rep_name ?? "Unassigned"}</td>
                      <td className="px-4 py-3 text-right text-slate-300">{money(d.deal_value)}</td>
                      <td className={`px-4 py-3 text-right ${unpaid ? "text-amber-300" : "text-emerald-300"}`} title={unpaid ? "Not fully collected yet" : "Paid in full"}>
                        {money(d.amount_collected)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-accent-2">{money(d.rep_commission)}</td>
                      <td className="px-4 py-3 text-right text-slate-300">{money(d.engineering_split)}</td>
                      <td className="px-4 py-3 text-right text-slate-300">{money(d.business_split)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatDate(d.updated_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <p className="mt-2 text-xs text-slate-500">Tap a deal to update the amount collected — the splits recalculate automatically.</p>
      </section>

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
