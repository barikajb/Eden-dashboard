import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { EMPTY_FILTERS } from "../lib/filters.js";
import Logo from "./ui/Logo.jsx";

const Icon = ({ d, className = "h-4 w-4" }) => (
  <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const NAV = [
  { to: "/", label: "Lead Finder", end: true, icon: "M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z" },
  { to: "/pipeline", label: "Pipeline", icon: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z" },
  { to: "/commissions", label: "Commissions", icon: "M12 2v20M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.7 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3" },
  { to: "/booking-link", label: "Booking Link", icon: "M8 2v4M16 2v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" },
  { to: "/team", label: "Team", admin: true, icon: "M17 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 20v-1a4 4 0 0 0-3-3.9M15 3.1a4 4 0 0 1 0 7.8" },
];

function Tabs({ className = "" }) {
  const { isAdmin } = useAuth();
  return (
    <nav className={className} aria-label="Main">
      {NAV.filter((n) => !n.admin || isAdmin).map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          end={n.end}
          className={({ isActive }) =>
            `relative inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition ${
              isActive ? "bg-accent/15 text-white ring-1 ring-inset ring-accent/40" : "text-slate-400 hover:bg-ink-700/60 hover:text-white"
            }`
          }
        >
          {({ isActive }) => (
            <>
              <span className={isActive ? "text-accent-2" : "text-slate-500"}>
                <Icon d={n.icon} />
              </span>
              {n.label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  );
}

function UserMenu() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const close = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition hover:bg-ink-700/60"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-accent-2 to-accent-3 text-sm font-semibold text-white">
          {(user?.name ?? "?").slice(0, 1).toUpperCase()}
        </span>
        <span className="hidden text-left leading-tight sm:block">
          <span className="block max-w-[10rem] truncate text-sm font-medium text-white">{user?.name}</span>
          <span className="block text-xs capitalize text-slate-500">{user?.role}</span>
        </span>
        <Icon d="M6 9l6 6 6-6" className="h-4 w-4 text-slate-500" />
      </button>
      {open && (
        <div role="menu" className="animate-fade-in absolute right-0 mt-2 w-48 rounded-xl border border-line bg-ink-900 p-1.5 shadow-xl">
          <div className="px-3 py-2 sm:hidden">
            <div className="truncate text-sm font-medium text-white">{user?.name}</div>
            <div className="text-xs capitalize text-slate-500">{user?.role}</div>
          </div>
          <button role="menuitem" onClick={signOut} className="w-full rounded-lg px-3 py-2 text-left text-sm text-slate-300 hover:bg-ink-700 hover:text-white">
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Load the other tabs' data in the background right after sign-in, so opening them is instant. */
function usePrefetchTabs() {
  const qc = useQueryClient();
  const { isAdmin } = useAuth();
  useEffect(() => {
    qc.prefetchQuery({ queryKey: ["deals", {}], queryFn: () => api.listDeals({}) });
    qc.prefetchQuery({ queryKey: ["commissions"], queryFn: api.commissions });
    if (isAdmin) qc.prefetchQuery({ queryKey: ["users"], queryFn: api.listUsers });
  }, [qc, isAdmin]);
}

export default function AppShell() {
  const location = useLocation();
  usePrefetchTabs();
  // Lead Finder filters live here so they survive moving between pages
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  // braces matter: newer browsers make scrollTo return a Promise, and React would call it as a cleanup
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-ink-900/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center gap-6 px-4 sm:px-6 lg:px-8">
          <Logo size={30} sub="Sales CRM" />
          <Tabs className="hidden flex-1 items-center gap-1 lg:flex" />
          <div className="ml-auto lg:ml-0">
            <UserMenu />
          </div>
        </div>
        {/* phones/tablets: tabs scroll sideways under the logo row */}
        <Tabs className="flex gap-1 overflow-x-auto border-t border-line px-4 py-2 sm:px-6 lg:hidden" />
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
        <Outlet context={{ filters, setFilters }} />
      </main>
    </div>
  );
}
