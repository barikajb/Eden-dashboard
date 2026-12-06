import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import { EMPTY_FILTERS } from "../lib/filters.js";
import Logo from "./ui/Logo.jsx";

const Icon = ({ d }) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const NAV = [
  { to: "/", label: "Lead Finder", end: true, icon: "M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z" },
  { to: "/pipeline", label: "Pipeline", icon: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z" },
  { to: "/commissions", label: "Commissions", icon: "M12 2v20M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.7 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3" },
  { to: "/booking-link", label: "Public Booking Link", icon: "M8 2v4M16 2v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" },
  { to: "/team", label: "Team", admin: true, icon: "M17 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 20v-1a4 4 0 0 0-3-3.9M15 3.1a4 4 0 0 1 0 7.8" },
];

function Sidebar({ onNavigate }) {
  const { user, isAdmin, signOut } = useAuth();
  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-6 pt-5">
        <Logo size={34} sub="Sales CRM" />
      </div>
      <nav className="flex-1 space-y-1 px-3" aria-label="Main">
        {NAV.filter((n) => !n.admin || isAdmin).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                isActive
                  ? "bg-accent/15 text-white ring-1 ring-inset ring-accent/40 shadow-[0_0_24px_-10px_rgb(14_165_233/0.9)]"
                  : "text-slate-400 hover:bg-ink-700/60 hover:text-white"
              }`
            }
          >
            {({ isActive }) => (
              <>
                {isActive && <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-accent-2" />}
                <span className={isActive ? "text-accent-2" : "text-slate-500 group-hover:text-accent-2"}>
                  <Icon d={n.icon} />
                </span>
                {n.label}
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="m-3 rounded-xl border border-line bg-ink-900/70 p-3">
        <div className="flex items-center gap-3">
          <div className="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-accent-2 to-accent-3 text-sm font-semibold text-white">
            {(user?.name ?? "?").slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-white">{user?.name}</div>
            <div className="text-xs capitalize text-slate-500">{user?.role}</div>
          </div>
          <button onClick={signOut} className="text-xs text-slate-400 hover:text-white">
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  // Lead Finder filters live here so they survive moving between pages
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen lg:pl-64">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-line bg-ink-900/80 backdrop-blur lg:block">
        <Sidebar />
      </aside>

      {/* mobile top bar + slide-out menu */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-ink-900/90 px-4 py-3 backdrop-blur lg:hidden">
        <Logo size={28} />
        <button
          className="btn-ghost px-2.5 py-1.5"
          onClick={() => setMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={menuOpen}
        >
          <Icon d="M4 6h16M4 12h16M4 18h16" />
        </button>
      </header>
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-ink-950/70 backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
          <aside className="animate-slide-in-left absolute inset-y-0 left-0 w-72 border-r border-line bg-ink-900">
            <Sidebar onNavigate={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
        <Outlet context={{ filters, setFilters }} />
      </main>
    </div>
  );
}
