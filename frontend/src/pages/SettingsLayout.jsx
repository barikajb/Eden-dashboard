import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import PageHeader from "../components/PageHeader.jsx";

const SECTIONS = [
  { to: "booking", label: "Booking link" },
  { to: "email", label: "Email" },
  { to: "team", label: "Team", admin: true },
];

/** Settings: the one-time setup pages, kept out of the daily tabs. */
export default function SettingsLayout() {
  const { isAdmin } = useAuth();
  return (
    <>
      <PageHeader title="Settings" description="Booking link, outreach email and your team." />
      <nav className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-line bg-ink-900/70 p-1 sm:w-fit" aria-label="Settings">
        {SECTIONS.filter((s) => !s.admin || isAdmin).map((s) => (
          <NavLink
            key={s.to}
            to={s.to}
            className={({ isActive }) =>
              `shrink-0 rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
                isActive ? "bg-accent/20 text-accent-2 ring-1 ring-accent/40" : "text-slate-400 hover:text-white"
              }`
            }
          >
            {s.label}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </>
  );
}
