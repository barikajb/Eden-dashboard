import { useMemo, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import { useAuth } from "../auth/AuthContext.jsx";
import BusinessDrawer from "../components/BusinessDrawer.jsx";
import { Pill, StagePill } from "../components/ui/Pill.jsx";
import { useToast } from "../components/ui/Toast.jsx";
import { useBusinesses, useDeals } from "../hooks/queries.js";
import { EMPTY_FILTERS } from "../lib/filters.js";
import { formatDateTime, moneyShort, pitchHooks, telHref, timeAgo } from "../lib/format.js";

const OPEN_STAGES = ["Cold", "Demo Sent", "Meeting Booked"];
const LIST_MAX = 6;

const HOOK_TONES = {
  red: "bg-rose-500/15 text-rose-300 ring-rose-400/30",
  amber: "bg-amber-500/15 text-amber-300 ring-amber-400/30",
  gray: "bg-slate-500/15 text-slate-300 ring-slate-400/30",
};

function greeting(d) {
  const h = d.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** Sort and bucket the rep's deals into today's to-dos. */
function plan(deals, now) {
  const today = startOfDay(now);
  const tomorrow = new Date(today.getTime() + 86_400_000);
  const weekEnd = new Date(today.getTime() + 7 * 86_400_000);
  const open = deals.filter((d) => OPEN_STAGES.includes(d.stage));
  const by = (key) => (a, b) => new Date(a[key]) - new Date(b[key]);

  const overdue = open.filter((d) => d.next_follow_up && new Date(d.next_follow_up) < today).sort(by("next_follow_up"));
  const dueToday = open
    .filter((d) => d.next_follow_up && new Date(d.next_follow_up) >= today && new Date(d.next_follow_up) < tomorrow)
    .sort(by("next_follow_up"));
  const meetings = open
    .filter((d) => d.next_meeting_at && new Date(d.next_meeting_at) < weekEnd)
    .sort(by("next_meeting_at"));
  const notCalled = open.filter((d) => d.stage === "Cold" && !d.last_call_at);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const wonThisMonth = deals.filter((d) => d.stage === "Closed Won" && new Date(d.updated_at) >= monthStart);
  const calledToday = deals.filter((d) => d.last_call_at && new Date(d.last_call_at) >= today).length;

  return {
    overdue,
    dueToday,
    meetings,
    notCalled,
    calledToday,
    openValue: open.reduce((s, d) => s + (Number(d.deal_value) || 0), 0),
    openCount: open.length,
    wonCount: wonThisMonth.length,
    wonValue: wonThisMonth.reduce((s, d) => s + (Number(d.amount_collected) || Number(d.deal_value) || 0), 0),
  };
}

function Stat({ label, value, hint, tone = "text-white" }) {
  return (
    <div className="card p-4">
      <p className="label">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${tone}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function Panel({ title, count, tone = "bg-ink-900 text-slate-400", action, empty, children }) {
  return (
    <section className="card p-4">
      <header className="mb-3 flex items-center gap-2">
        <h2 className="text-sm font-semibold text-white">{title}</h2>
        {count != null && <span className={`rounded-full px-2 text-xs ${tone}`}>{count}</span>}
        {action && <span className="ml-auto">{action}</span>}
      </header>
      {children ?? <p className="rounded-xl border border-dashed border-line px-3 py-5 text-center text-sm text-slate-500">{empty}</p>}
    </section>
  );
}

/** One row of a to-do list: name + context on the left, Call / Open on the right. */
function Row({ title, meta, badge, phone, onOpen, extra }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-line bg-ink-900/60 p-3">
      <button onClick={onOpen} className="min-w-0 flex-1 text-left" title="Open details">
        <span className="block truncate font-medium text-white hover:text-accent-2">{title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
          {badge}
          {meta && <span className="truncate">{meta}</span>}
        </span>
      </button>
      {extra}
      {phone ? (
        <a href={telHref(phone)} onClick={onOpen} className="btn-primary shrink-0 px-3 py-2 text-xs" title={`Call ${phone}, then log how it went`}>
          📞 Call
        </a>
      ) : (
        <button onClick={onOpen} className="btn-ghost shrink-0 px-3 py-2 text-xs">Open</button>
      )}
    </li>
  );
}

function List({ items, render }) {
  return <ul className="space-y-2">{items.slice(0, LIST_MAX).map(render)}</ul>;
}

function More({ total, to, onClick }) {
  if (total <= LIST_MAX) return null;
  const label = `See all ${total} →`;
  return to ? (
    <Link to={to} className="text-xs font-medium text-accent-2 hover:underline">{label}</Link>
  ) : (
    <button onClick={onClick} className="text-xs font-medium text-accent-2 hover:underline">{label}</button>
  );
}

export default function TodayPage() {
  const { user, isAdmin } = useAuth();
  const { setFilters } = useOutletContext();
  const navigate = useNavigate();
  const toast = useToast();
  const deals = useDeals({});
  const replies = useBusinesses({ email_status: "replied" });
  const fresh = useBusinesses({ call_status: "not_called", has_phone: true });
  const [open, setOpen] = useState(null); // { business, deal? }

  const now = new Date();
  const p = useMemo(() => plan(deals.data ?? [], new Date()), [deals.data]);
  const freshLeads = useMemo(() => (fresh.data ?? []).filter((b) => !b.open_deal_id), [fresh.data]);
  const replyList = replies.data ?? [];
  const followUps = [...p.overdue, ...p.dueToday];

  const openDeal = (d) =>
    setOpen({
      deal: d,
      business: {
        place_id: d.business_id,
        name: d.business_name,
        phone_number: d.phone_number,
        website_url: d.website_url,
        address: d.address,
        industry: d.industry,
      },
    });
  const openBusiness = (b) => setOpen({ business: b });
  // keep the drawer's deal fresh after edits (the list refetches)
  const liveDeal = open?.deal ? (deals.data ?? []).find((d) => d.id === open.deal.id) ?? open.deal : undefined;

  function showLeads(filters) {
    setFilters({ ...EMPTY_FILTERS, ...filters });
    navigate("/leads");
  }

  async function copyBookingLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/book`);
      toast.success("Booking link copied");
    } catch {
      toast.error("Couldn't copy. Find the link in Settings → Booking link.");
    }
  }

  const firstName = (user?.name ?? "").split(" ")[0];

  return (
    <>
      <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <h1 className="glow-text text-2xl font-semibold tracking-tight sm:text-3xl">
            {greeting(now)}{firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
            {deals.data && (
              <>
                {" · "}
                {followUps.length + p.meetings.length === 0
                  ? "Nothing scheduled. A good day to call new leads."
                  : `${followUps.length} follow-up${followUps.length === 1 ? "" : "s"} and ${p.meetings.length} meeting${p.meetings.length === 1 ? "" : "s"} on your plate.`}
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 [&>*]:flex-1 sm:[&>*]:flex-none">
          {isAdmin && (
            <Link to="/leads?tab=pull" className="btn-ghost">＋ Find new businesses</Link>
          )}
          <button onClick={copyBookingLink} className="btn-ghost">Copy booking link</button>
        </div>
      </div>

      {deals.error && (
        <div className="mb-4 rounded-xl border border-rose-400/30 bg-rose-500/10 p-4 text-sm text-rose-200">{deals.error.message}</div>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Follow-ups due"
          value={deals.isLoading ? "…" : followUps.length}
          hint={p.overdue.length ? `${p.overdue.length} overdue` : "None overdue"}
          tone={p.overdue.length ? "text-amber-300" : "text-white"}
        />
        <Stat label="Meetings · 7 days" value={deals.isLoading ? "…" : p.meetings.length} hint={`${p.calledToday} called today`} />
        <Stat label="Open pipeline" value={deals.isLoading ? "…" : moneyShort(p.openValue)} hint={`${p.openCount} open deals`} />
        <Stat
          label="Won this month"
          value={deals.isLoading ? "…" : moneyShort(p.wonValue)}
          hint={`${p.wonCount} deal${p.wonCount === 1 ? "" : "s"} closed`}
          tone={p.wonCount ? "text-emerald-300" : "text-white"}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          <Panel
            title="Follow-ups"
            count={followUps.length}
            tone={p.overdue.length ? "bg-amber-500/15 text-amber-300" : undefined}
            action={<More total={followUps.length} to="/pipeline" />}
            empty={deals.isLoading ? "Loading…" : "No follow-ups due. Set one when you log a call."}
          >
            {followUps.length > 0 && (
              <List
                items={followUps}
                render={(d) => {
                  const late = new Date(d.next_follow_up) < startOfDay(now);
                  return (
                    <Row
                      key={d.id}
                      title={d.business_name}
                      phone={d.phone_number}
                      onOpen={() => openDeal(d)}
                      badge={
                        <Pill className={late ? "bg-amber-500/15 text-amber-300 ring-amber-400/30" : "bg-sky-500/15 text-sky-300 ring-sky-400/30"}>
                          {late ? "Overdue" : "Today"} · {formatDateTime(d.next_follow_up)}
                        </Pill>
                      }
                      meta={d.last_call_outcome && `Last: ${d.last_call_outcome}`}
                    />
                  );
                }}
              />
            )}
          </Panel>

          <Panel
            title="Upcoming meetings"
            count={p.meetings.length}
            empty={deals.isLoading ? "Loading…" : "No meetings this week. Share your booking link after calls."}
          >
            {p.meetings.length > 0 && (
              <List
                items={p.meetings}
                render={(d) => (
                  <Row
                    key={d.id}
                    title={d.business_name}
                    phone={d.phone_number}
                    onOpen={() => openDeal(d)}
                    badge={<Pill className="bg-violet-500/15 text-violet-300 ring-violet-400/30">{formatDateTime(d.next_meeting_at)}</Pill>}
                    extra={
                      d.next_meeting_url && (
                        <a href={d.next_meeting_url} target="_blank" rel="noopener noreferrer" className="btn-ghost shrink-0 px-3 py-2 text-xs">
                          Join
                        </a>
                      )
                    }
                  />
                )}
              />
            )}
          </Panel>

          <Panel
            title="In your pipeline, not called yet"
            count={p.notCalled.length}
            action={<More total={p.notCalled.length} to="/pipeline" />}
            empty={deals.isLoading ? "Loading…" : "Every pipeline lead has been called."}
          >
            {p.notCalled.length > 0 && (
              <List
                items={p.notCalled}
                render={(d) => (
                  <Row
                    key={d.id}
                    title={d.business_name}
                    phone={d.phone_number}
                    onOpen={() => openDeal(d)}
                    badge={<StagePill stage={d.stage} />}
                    meta={`Added ${timeAgo(d.created_at)}`}
                  />
                )}
              />
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel
            title="Replied to your email"
            count={replyList.length}
            tone={replyList.length ? "bg-emerald-500/15 text-emerald-300" : undefined}
            action={<More total={replyList.length} onClick={() => showLeads({ emailStatus: "replied" })} />}
            empty={replies.isLoading ? "Loading…" : "No replies yet. Press Sync Replies at the top to check Gmail."}
          >
            {replyList.length > 0 && (
              <List
                items={replyList}
                render={(b) => (
                  <Row
                    key={b.place_id}
                    title={b.name}
                    phone={b.phone_number}
                    onOpen={() => openBusiness(b)}
                    badge={b.open_deal_stage ? <StagePill stage={b.open_deal_stage} /> : <Pill className="bg-emerald-500/15 text-emerald-300 ring-emerald-400/30">Replied</Pill>}
                    meta={b.industry}
                  />
                )}
              />
            )}
          </Panel>

          <Panel
            title="Fresh leads to call"
            count={freshLeads.length}
            action={<More total={freshLeads.length} onClick={() => showLeads({ callStatus: "not_called", hasPhone: true })} />}
            empty={fresh.isLoading ? "Loading…" : isAdmin ? "No uncalled leads left. Pull new businesses to refill." : "No uncalled leads left. Ask an admin to pull more."}
          >
            {freshLeads.length > 0 && (
              <List
                items={freshLeads}
                render={(b) => (
                  <Row
                    key={b.place_id}
                    title={b.name}
                    phone={b.phone_number}
                    onOpen={() => openBusiness(b)}
                    badge={pitchHooks(b)
                      .slice(0, 2)
                      .map((h) => (
                        <Pill key={h.key} className={HOOK_TONES[h.tone]}>{h.label}</Pill>
                      ))}
                    meta={[b.industry, b.review_count ? `${b.review_count} reviews` : null].filter(Boolean).join(" · ")}
                  />
                )}
              />
            )}
          </Panel>
        </div>
      </div>

      <BusinessDrawer business={open?.business ?? null} deal={liveDeal} onClose={() => setOpen(null)} />
    </>
  );
}
