import { useOutletContext, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import LeadExplorer from "../components/LeadExplorer.jsx";
import PageHeader from "../components/PageHeader.jsx";
import PullTab from "../components/PullTab.jsx";
import { EMPTY_FILTERS } from "../lib/filters.js";

export default function LeadFinderPage() {
  const { filters, setFilters } = useOutletContext();
  const { isAdmin } = useAuth();
  // ?tab=pull opens "Pull new businesses" directly (Today's quick action links here)
  const [params, setParams] = useSearchParams();
  const tab = isAdmin && params.get("tab") === "pull" ? "pull" : "explore";
  const setTab = (id) => setParams(id === "pull" ? { tab: "pull" } : {}, { replace: true });

  function openBatch(batchId) {
    setFilters({ ...EMPTY_FILTERS, batchId });
    setTab("explore");
  }

  const tabs = [
    { id: "explore", label: "Saved leads" },
    ...(isAdmin ? [{ id: "pull", label: "Pull new businesses" }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Find Leads"
        description="Small local businesses missing a website or the tools their industry needs — ready to call."
        actions={
          tabs.length > 1 && (
            <div className="flex gap-1 rounded-xl border border-line bg-ink-900/70 p-1" role="tablist">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    tab === t.id ? "bg-accent/20 text-accent-2 ring-1 ring-accent/40" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )
        }
      />
      {tab === "explore" ? (
        <LeadExplorer filters={filters} setFilters={setFilters} />
      ) : (
        <PullTab onOpenBatch={openBatch} />
      )}
    </>
  );
}
