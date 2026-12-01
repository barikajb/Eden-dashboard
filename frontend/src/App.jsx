import { useState } from "react";
import AccessKeyGate from "./components/AccessKeyGate.jsx";
import LeadExplorer from "./components/LeadExplorer.jsx";
import { EMPTY_FILTERS } from "./lib/filters.js";
import PullTab from "./components/PullTab.jsx";
import { setAccessKey } from "./api/client.js";

const TABS = [
  { id: "explorer", label: "Lead Explorer" },
  { id: "pull", label: "Pull New Businesses" },
];

export default function App() {
  const [tab, setTab] = useState("explorer");
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  function openBatch(batchId) {
    setFilters({ ...EMPTY_FILTERS, batchId });
    setTab("explorer");
  }

  return (
    <AccessKeyGate>
      <div className="min-h-screen">
        <header className="bg-white border-b border-slate-200">
          <div className="max-w-[1600px] mx-auto px-4 flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
            <h1 className="text-lg font-semibold text-emerald-700">Eden Dashboard</h1>
            <nav className="flex gap-1" role="tablist">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={tab === t.id}
                  onClick={() => setTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                    tab === t.id ? "bg-emerald-50 text-emerald-800" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </nav>
            <button
              className="ml-auto text-sm text-slate-500 hover:text-slate-800"
              onClick={() => {
                setAccessKey("");
                window.location.reload();
              }}
            >
              Lock
            </button>
          </div>
        </header>

        <main className="max-w-[1600px] mx-auto px-4 py-4">
          {tab === "explorer" ? (
            <LeadExplorer filters={filters} setFilters={setFilters} />
          ) : (
            <PullTab onOpenBatch={openBatch} />
          )}
        </main>
      </div>
    </AccessKeyGate>
  );
}
