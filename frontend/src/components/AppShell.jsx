import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/client.js";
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
  { to: "/", label: "Lead Finder", short: "Leads", end: true, icon: "M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z" },
  { to: "/pipeline", label: "Pipeline", icon: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v6h-4z" },
  { to: "/commissions", label: "Commissions", icon: "M12 2v20M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 2.7 5 3.5 5 1.6 5 3.5-2.2 3-5 3-5-1.1-5-3" },
  { to: "/booking-link", label: "Booking Link", short: "Booking", icon: "M8 2v4M16 2v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" },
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

/** Phones/tablets: app-style tab bar pinned to the bottom, within thumb reach. */
function BottomTabs() {
  const { isAdmin } = useAuth();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      aria-label="Main"
    >
      <div className="mx-auto flex max-w-xl">
        {NAV.filter((n) => !n.admin || isAdmin).map((n) => (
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

const MAIL_ICON = "M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM3.5 7l8.5 6 8.5-6";
const SYNC_ICON = "M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4M4 13a8 8 0 0 0 14.9 3.5M20 20v-4h-4";

/** Header controls for the shared Eden outreach mailbox: connection status / connect button, and Sync Replies. */
function EmailControls() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const status = useGmailStatus();
  const sync = useSyncReplies();
  const [connecting, setConnecting] = useState(false);
  const s = status.data;
  if (!s) return null;

  async function connect() {
    setConnecting(true);
    try {
      const { url } = await api.gmailLoginUrl();
      window.location.assign(url);
    } catch (e) {
      toast.error(e.message);
      setConnecting(false);
    }
  }

  function syncReplies() {
    sync.mutate(undefined, {
      onSuccess: ({ checked, replied, bounced }) => {
        if (replied || bounced) {
          toast.success(
            [replied && `${replied} new ${replied === 1 ? "reply" : "replies"}`, bounced && `${bounced} bounced`].filter(Boolean).join(" · "),
          );
        } else toast.success(checked ? `No new replies (checked ${checked} emails)` : "No sent emails to check yet");
      },
      onError: (e) => toast.error(e.message),
    });
  }

  if (!s.connected) {
    if (!isAdmin) {
      return (
        <span className="hidden items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-slate-500 sm:inline-flex" title="Ask an admin to connect the Eden email">
          <span className="h-2 w-2 rounded-full bg-slate-600" />
          Email not connected
        </span>
      );
    }
    return (
      <button
        className="btn-ghost px-2.5 py-1.5 text-xs"
        onClick={connect}
        disabled={connecting || !s.configured}
        title={s.configured ? "Sign in with the Eden Gmail account to send emails from the dashboard" : "Google OAuth settings are missing on the server"}
      >
        <Icon d={MAIL_ICON} />
        <span className="hidden xl:inline">{connecting ? "Opening Google…" : s.configured ? "Connect Eden Email" : "Email not set up"}</span>
      </button>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <span
        className="inline-flex items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-200"
        title={`Emails send from ${s.email}`}
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgb(52_211_153/0.8)]" />
        <span className="hidden max-w-[14rem] truncate 2xl:inline">{s.email}</span>
        <span className="2xl:hidden">Email</span>
      </span>
      <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={syncReplies} disabled={sync.isPending} title="Check Gmail for replies to sent emails">
        <span className={sync.isPending ? "animate-spin" : ""}>
          <Icon d={SYNC_ICON} />
        </span>
        <span className="hidden xl:inline">{sync.isPending ? "Syncing…" : "Sync Replies"}</span>
      </button>
      {isAdmin && (
        <button className="hidden text-[11px] text-slate-500 hover:text-white 2xl:inline" onClick={connect} disabled={connecting} title="Connect a different Gmail account">
          Switch
        </button>
      )}
    </div>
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
