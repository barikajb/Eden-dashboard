import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/client.js";
import { syncReplies } from "../lib/email.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { useGmailStatus, useSyncReplies } from "../hooks/queries.js";
import BusinessLookup from "./BusinessLookup.jsx";
import { useToast } from "./ui/Toast.jsx";
import { EMPTY_FILTERS } from "../lib/filters.js";
import Logo from "./ui/Logo.jsx";

const Icon = ({ d, className = "h-4 w-4" }) => (
  <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

const NAV = [
  { to: "/", label: "Today", end: true, icon: "M3 12h2M19 12h2M12 3v2M12 19v2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" },
  { to: "/leads", label: "Find Leads", short: "Leads", icon: "M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z" },
  { to: "/pipeline", label: "Pipeline", icon: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z" },
  { to: "/results", label: "Results", icon: "M12 2v20M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.7 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3" },
  { to: "/settings", label: "Settings", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" },
];

function Tabs({ className = "" }) {
  return (
    <nav className={className} aria-label="Main">
      {NAV.map((n) => (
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

/** Phones/tablets: app-style tab bar pinned to the bottom, within thumb reach. */
function BottomTabs() {
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      aria-label="Main"
    >
      <div className="mx-auto flex max-w-xl">
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              `flex min-w-0 flex-1 flex-col items-center gap-1 px-1 pb-2 pt-2.5 text-[11px] font-medium transition ${
                isActive ? "text-accent-2" : "text-slate-400 active:text-white"
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={`grid h-7 w-12 place-items-center rounded-full transition ${isActive ? "bg-accent/15" : ""}`}>
                  <Icon d={n.icon} className="h-5 w-5" />
                </span>
                <span className="w-full truncate text-center">{n.short ?? n.label}</span>
              </>
            )}
          </NavLink>
        ))}
      </div>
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

const SYNC_ICON = "M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4";

/** Header: Sync Replies when the Eden mailbox is connected; otherwise a nudge to Settings → Email. */
function EmailControls() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const status = useGmailStatus();
  const sync = useSyncReplies();
  const s = status.data;
  if (!s) return null;

  if (!s.connected) {
    return isAdmin ? (
      <Link to="/settings/email" className="btn-ghost px-2.5 py-1.5 text-xs" title="Connect the Eden Gmail account to send emails">
        <span className="h-2 w-2 rounded-full bg-amber-400" />
        <span className="hidden xl:inline">Connect email</span>
      </Link>
    ) : (
      <span className="hidden items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-500 sm:inline-flex" title="Ask an admin to connect the Eden email">
        <span className="h-2 w-2 rounded-full bg-slate-600" />
        Email off
      </span>
    );
  }

  return (
    <button
      className="btn-ghost px-2.5 py-1.5 text-xs"
      onClick={() => syncReplies(sync, toast)}
      disabled={sync.isPending}
      title={`Check ${s.email} for replies to sent emails`}
    >
      <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgb(52_211_153/0.8)]" />
      <span className={sync.isPending ? "animate-spin" : ""}>
        <Icon d={SYNC_ICON} />
      </span>
      <span className="hidden xl:inline">{sync.isPending ? "Syncing…" : "Sync Replies"}</span>
    </button>
  );
}

/** After the Google consent screen the API sends the browser back with ?gmail=connected|error. */
function useGmailReturn() {
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const result = params.get("gmail");
    if (!result) return;
    if (result === "connected") toast.success("Eden email connected. You can send emails from any lead now.");
    else toast.error(params.get("message") || "Could not connect the Eden email.");
    qc.invalidateQueries({ queryKey: ["gmailStatus"] });
    params.delete("gmail");
    params.delete("message");
    navigate({ pathname: location.pathname, search: params.toString() }, { replace: true });
  }, [location.search]); // eslint-disable-line react-hooks/exhaustive-deps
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
  useGmailReturn();
  // Lead Finder filters live here so they survive moving between pages
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  // braces matter: newer browsers make scrollTo return a Promise, and React would call it as a cleanup
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-ink-900/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-4 px-4 sm:px-6 lg:h-16 lg:gap-6 lg:px-8">
          <Logo size={28} sub="Sales CRM" />
          <Tabs className="hidden flex-1 items-center gap-1 lg:flex" />
          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            <BusinessLookup />
            <EmailControls />
            <UserMenu />
          </div>
        </div>
      </header>
      <BottomTabs />

      {/* bottom padding keeps content clear of the phone tab bar */}
      <main className="mx-auto max-w-[1600px] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 lg:px-8 lg:py-6">
        <Outlet context={{ filters, setFilters }} />
      </main>
    </div>
  );
}
