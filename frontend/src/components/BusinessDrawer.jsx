import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext.jsx";
import {
  useBookings,
  useBusiness,
  useBusinessEmails,
  useCallLogs,
  useCreateCallLog,
  useCreateDeal,
  useDeals,
  useUpdateDeal,
  useUsers,
} from "../hooks/queries.js";
import { displayDomain, money, OUTCOMES, outcomeTone, pitchHooks, splitOf, STAGES, STAGE_STYLES, telHref, timeAgo, toolsInUse, formatDateTime } from "../lib/format.js";
import AiAudit, { WebsiteChecks } from "./AiAudit.jsx";
import DemoVideo from "./DemoVideo.jsx";
import EmailPanel, { EmailHistory } from "./EmailPanel.jsx";
import Drawer from "./ui/Drawer.jsx";
import { Pill, StagePill } from "./ui/Pill.jsx";
import { useToast } from "./ui/Toast.jsx";

const TABS = [
  ["overview", "Overview"],
  ["pitch", "Pitch"],
  ["activity", "Activity"],
  ["deal", "Deal"],
];

/**
 * Slide-over for one business, split into the steps of a sale:
 * Overview (call + log it), Pitch (audit, demo, email), Activity (everything that happened), Deal.
 * `business` needs at least { place_id, name }; pass `deal` when you already have it (Pipeline board).
 */
export default function BusinessDrawer({ business, deal: dealProp, onClose }) {
  const open = Boolean(business);
  const placeId = business?.place_id;
  const lookup = useDeals({ business_id: placeId }, { enabled: open && !dealProp });
  const deal =
    dealProp ?? (lookup.data ?? []).find((d) => ["Cold", "Demo Sent", "Meeting Booked"].includes(d.stage)) ?? (lookup.data ?? [])[0];

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={business?.name ?? ""}
      subtitle={
        business && (
          <span className="flex flex-wrap items-center gap-2">
            {business.industry && <span className="capitalize">{business.industry}</span>}
            {deal && <StagePill stage={deal.stage} />}
          </span>
        )
      }
    >
      {open && <DrawerTabs key={placeId} business={business} deal={deal} dealLoading={!dealProp && lookup.isLoading} />}
    </Drawer>
  );
}

function DrawerTabs({ business, deal, dealLoading }) {
  const placeId = business.place_id;
  const [tab, setTab] = useState("overview");
  const calls = useCallLogs(placeId);
  const emails = useBusinessEmails(placeId);
  const activityCount = (calls.data?.length ?? 0) + (emails.data?.emails?.length ?? 0);

  return (
    <>
      {/* sticky under the drawer header while the tab content scrolls */}
      <div className="sticky -top-5 z-10 -mx-5 -mt-5 border-b border-line bg-ink-900/95 px-5 py-2.5 backdrop-blur">
        <div className="flex rounded-xl border border-line bg-ink-950/60 p-1" role="tablist" aria-label="Lead sections">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-sm font-medium transition ${
                tab === id ? "bg-accent/15 text-white ring-1 ring-inset ring-accent/40" : "text-slate-400 hover:text-white"
              }`}
            >
              {label}
              {id === "activity" && activityCount > 0 && <span className="ml-1 text-xs text-slate-500">{activityCount}</span>}
            </button>
          ))}
        </div>
      </div>

      {tab === "overview" && (
        <>
          <ContactSection b={business} />
          <WhyThem placeId={placeId} onPitch={() => setTab("pitch")} />
          <CallLogForm placeId={placeId} />
          <PipelineStatus placeId={placeId} deal={deal} loading={dealLoading} onOpenDeal={() => setTab("deal")} />
        </>
      )}
      {tab === "pitch" && (
        <>
          <WebsiteChecks placeId={placeId} />
          <AiAudit placeId={placeId} />
          <DemoVideo business={business} />
          <Section title="Email pitch">
            <EmailPanel business={business} />
          </Section>
        </>
      )}
      {tab === "activity" && (
        <>
          <Meetings placeId={placeId} />
          <CallHistory placeId={placeId} />
          <EmailHistory placeId={placeId} />
        </>
      )}
      {tab === "deal" && <DealSection placeId={placeId} deal={deal} loading={dealLoading} />}
    </>
  );
}

const HOOK_TONES = {
  red: "bg-rose-500/15 text-rose-300 ring-rose-400/30",
  amber: "bg-amber-500/15 text-amber-300 ring-amber-400/30",
  gray: "bg-slate-500/15 text-slate-300 ring-slate-400/30",
};

/** The talking points for the call: what they're missing, what they already use, the AI audit's one-liner. */
function WhyThem({ placeId, onPitch }) {
  const full = useBusiness(placeId); // Pipeline/Today pass a partial row; this has the audit fields
  const b = full.data;
  if (!b) return null;
  const hooks = pitchHooks(b);
  const using = toolsInUse(b);
  return (
    <Section
      title="Why they need us"
      action={
        <button className="text-xs font-medium text-accent-2 hover:underline" onClick={onPitch}>
          Full audit & pitch →
        </button>
      }
    >
      <div className="card space-y-2.5 p-4 text-sm">
        {hooks.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {hooks.map((h) => (
              <Pill key={h.key} className={HOOK_TONES[h.tone]}>{h.label}</Pill>
            ))}
          </div>
        ) : (
          <p className="text-slate-400">The website check found no gaps. Lead with the AI audit or a demo.</p>
        )}
        {using.length > 0 && <p className="text-xs text-slate-400">Already uses: {using.join(", ")}</p>}
        {b.ai_audit_summary && <p className="line-clamp-3 text-slate-300">{b.ai_audit_summary}</p>}
      </div>
    </Section>
  );
}

/** One line on the Overview tab: where this lead is in the pipeline, with the obvious next action. */
function PipelineStatus({ placeId, deal, loading, onOpenDeal }) {
  const toast = useToast();
  const create = useCreateDeal();
  if (loading) return null;
  const isOpen = deal && ["Cold", "Demo Sent", "Meeting Booked"].includes(deal.stage);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ink-900/60 px-4 py-3 text-sm">
      {isOpen ? (
        <>
          <span className="flex items-center gap-2 text-slate-400">
            In pipeline: <StagePill stage={deal.stage} />
            {deal.deal_value > 0 && <span className="text-white">{money(deal.deal_value)}</span>}
          </span>
          <button className="btn-ghost px-2.5 py-1 text-xs" onClick={onOpenDeal}>Edit deal</button>
        </>
      ) : (
        <>
          <span className="text-slate-400">{deal ? <>Last deal: <StagePill stage={deal.stage} /></> : "Not in the pipeline yet."}</span>
          <button
            className="btn-primary px-3 py-1.5 text-xs"
            disabled={create.isPending}
            onClick={() =>
              create.mutate(
                { business_id: placeId },
                { onSuccess: () => toast.success("Lead sent to Pipeline"), onError: (e) => toast.error(e.message) },
              )
            }
          >
            {create.isPending ? "Sending…" : "＋ Send to Pipeline"}
          </button>
        </>
      )}
    </div>
  );
}

function Section({ title, children, action }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="label">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function ContactSection({ b }) {
  const phone = b.phone_number;
  return (
    <Section title="Contact">
      <div className="card space-y-2 p-4 text-sm">
        {phone ? (
          <a href={telHref(phone)} className="btn-primary w-full py-2.5 text-base">
            📞 Call {phone}
          </a>
        ) : (
          <p className="text-slate-500">No phone number on file.</p>
        )}
        {b.website_url && (
          <a
            href={b.website_url}
            title={b.website_url}
            target="_blank"
            rel="noopener noreferrer"
            className="block truncate text-accent-2 hover:underline"
          >
            {displayDomain(b.website_url)}
          </a>
        )}
        {b.address && <p className="text-slate-400">{b.address}</p>}
        {b.rating != null && (
          <p className="text-slate-400">
            ★ {Number(b.rating).toFixed(1)} · {Number(b.review_count ?? 0).toLocaleString()} reviews
          </p>
        )}
      </div>
    </Section>
  );
}

function DealSection({ placeId, deal, loading }) {
  const toast = useToast();
  const create = useCreateDeal();

  if (loading) return <Section title="Deal"><p className="text-sm text-slate-500">Loading…</p></Section>;

  if (!deal) {
    return (
      <Section title="Pipeline">
        <div className="card flex items-center justify-between gap-3 p-4">
          <p className="text-sm text-slate-400">Not in the pipeline yet.</p>
          <button
            className="btn-primary"
            disabled={create.isPending}
            onClick={() =>
              create.mutate(
                { business_id: placeId },
                {
                  onSuccess: () => toast.success("Lead sent to Pipeline"),
                  onError: (e) => toast.error(e.message),
                },
              )
            }
          >
            {create.isPending ? "Sending…" : "Send to Pipeline"}
          </button>
        </div>
      </Section>
    );
  }
  const isOpen = ["Cold", "Demo Sent", "Meeting Booked"].includes(deal.stage);
  return (
    <>
      {!isOpen && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ink-900/60 px-4 py-3">
          <p className="text-sm text-slate-400">
            Last deal: <StagePill stage={deal.stage} />
          </p>
          <button
            className="btn-ghost px-2.5 py-1 text-xs"
            disabled={create.isPending}
            onClick={() =>
              create.mutate(
                { business_id: placeId },
                {
                  onSuccess: () => toast.success("Lead sent to Pipeline"),
                  onError: (e) => toast.error(e.message),
                },
              )
            }
          >
            {create.isPending ? "Sending…" : "＋ Send to Pipeline again"}
          </button>
        </div>
      )}
      <DealEditor key={deal.id} deal={deal} />
    </>
  );
}

function DealEditor({ deal }) {
  const toast = useToast();
  const { isAdmin } = useAuth();
  const users = useUsers();
  const update = useUpdateDeal();
  const initial = {
    stage: deal.stage,
    package_name: deal.package_name ?? "",
    deal_value: String(deal.deal_value ?? 0),
    amount_collected: String(deal.amount_collected ?? 0),
    assigned_rep_id: deal.assigned_rep_id ?? "",
  };
  const [form, setForm] = useState(initial);
  useEffect(() => setForm(initial), [deal.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const split = splitOf(form.amount_collected);

  function save(e) {
    e.preventDefault();
    const patch = {};
    if (form.stage !== initial.stage) patch.stage = form.stage;
    if (form.package_name !== initial.package_name) patch.package_name = form.package_name.trim() || null;
    if (Number(form.deal_value) !== Number(initial.deal_value)) patch.deal_value = Number(form.deal_value) || 0;
    if (Number(form.amount_collected) !== Number(initial.amount_collected))
      patch.amount_collected = Number(form.amount_collected) || 0;
    if (isAdmin && form.assigned_rep_id !== initial.assigned_rep_id) patch.assigned_rep_id = form.assigned_rep_id || null;
    if (Object.keys(patch).length === 0) return;
    update.mutate(
      { id: deal.id, patch },
      {
        onSuccess: () => toast.success(patch.stage ? `Moved to ${patch.stage}` : "Deal saved"),
        onError: (err) => toast.error(err.message),
      },
    );
  }

  return (
    <Section title="Deal">
      <form onSubmit={save} className="card space-y-4 p-4">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Stage">
          {STAGES.map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={form.stage === s}
              onClick={() => setForm((f) => ({ ...f, stage: s }))}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${
                form.stage === s ? STAGE_STYLES[s].pill + " ring-2" : "text-slate-400 ring-line hover:text-white"
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">
            <span className="label">Package</span>
            <input className="input" value={form.package_name} onChange={set("package_name")} placeholder="Website + AI chatbot" maxLength={200} />
          </label>
          <label className="space-y-1">
            <span className="label">Deal value ($)</span>
            <input className="input" type="number" min="0" step="0.01" value={form.deal_value} onChange={set("deal_value")} />
          </label>
          <label className="space-y-1">
            <span className="label">Collected ($)</span>
            <input className="input" type="number" min="0" step="0.01" value={form.amount_collected} onChange={set("amount_collected")} />
          </label>
          {isAdmin && (
            <label className="space-y-1 sm:col-span-2">
              <span className="label">Assigned rep</span>
              <select className="input" value={form.assigned_rep_id} onChange={set("assigned_rep_id")}>
                <option value="">Unassigned</option>
                {(users.data ?? [])
                  .filter((u) => u.is_active || u.id === form.assigned_rep_id)
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
              </select>
            </label>
          )}
          {!isAdmin && deal.assigned_rep_name && (
            <p className="text-sm text-slate-400 sm:col-span-2">Assigned to {deal.assigned_rep_name}</p>
          )}
        </div>

        <dl className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-ink-900/70 p-3 text-center">
          {[
            ["Rep 25%", split.rep],
            ["Engineering 45%", split.engineering],
            ["Business 30%", split.business],
          ].map(([label, v]) => (
            <div key={label}>
              <dt className="text-[11px] text-slate-500">{label}</dt>
              <dd className="font-semibold text-white">{money(v)}</dd>
            </div>
          ))}
        </dl>

        <div className="flex justify-end">
          <button type="submit" className="btn-primary" disabled={update.isPending}>
            {update.isPending ? "Saving…" : "Save deal"}
          </button>
        </div>
      </form>
    </Section>
  );
}

function CallLogForm({ placeId }) {
  const toast = useToast();
  const create = useCreateCallLog();
  const [outcome, setOutcome] = useState("");
  const [notes, setNotes] = useState("");
  const [followUp, setFollowUp] = useState("");

  function submit(e) {
    e.preventDefault();
    if (!outcome) return toast.error("Pick a call outcome first.");
    create.mutate(
      {
        business_id: placeId,
        outcome,
        notes: notes.trim() || null,
        next_follow_up: followUp ? new Date(followUp).toISOString() : null,
      },
      {
        onSuccess: ({ deal }) => {
          toast.success(deal ? `Call logged · moved to ${deal.stage}` : "Call logged");
          setOutcome("");
          setNotes("");
          setFollowUp("");
        },
        onError: (err) => toast.error(err.message),
      },
    );
  }

  return (
    <Section title="Log a call">
      <form onSubmit={submit} className="card space-y-3 p-4">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Outcome">
          {OUTCOMES.map((o) => (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={outcome === o.value}
              onClick={() => setOutcome(o.value)}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${
                outcome === o.value ? o.tone + " ring-2" : "text-slate-400 ring-line hover:text-white"
              }`}
            >
              {o.value}
            </button>
          ))}
        </div>
        <textarea
          className="input min-h-[84px] resize-y"
          placeholder="What happened? Who did you talk to?"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={5000}
        />
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-full flex-1 space-y-1 sm:w-auto">
            <span className="label">Next follow-up (optional)</span>
            <input className="input" type="datetime-local" value={followUp} onChange={(e) => setFollowUp(e.target.value)} />
          </label>
          <button type="submit" className="btn-primary w-full py-2.5 sm:w-auto sm:py-2" disabled={create.isPending}>
            {create.isPending ? "Saving…" : "Log call"}
          </button>
        </div>
      </form>
    </Section>
  );
}

function CallHistory({ placeId }) {
  const logs = useCallLogs(placeId);
  const list = logs.data ?? [];
  return (
    <Section title={`Call history${list.length ? ` (${list.length})` : ""}`}>
      {logs.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
      {logs.error && <p className="text-sm text-rose-300">{logs.error.message}</p>}
      {!logs.isLoading && list.length === 0 && <p className="text-sm text-slate-500">No calls logged yet.</p>}
      <ol className="space-y-2">
        {list.map((l) => (
          <li key={l.id} className="rounded-xl border border-line bg-ink-900/60 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Pill className={outcomeTone(l.outcome)}>{l.outcome}</Pill>
              <span className="text-slate-400">{l.rep_name ?? (l.source === "cal.com" ? "Cal.com booking" : "Former user")}</span>
              <span className="ml-auto text-xs text-slate-500" title={new Date(l.created_at).toLocaleString()}>
                {timeAgo(l.created_at)}
              </span>
            </div>
            {l.notes && <p className="mt-2 whitespace-pre-wrap text-slate-200">{l.notes}</p>}
            {l.next_follow_up && (
              <p className="mt-2 text-xs text-accent-2">Follow up {formatDateTime(l.next_follow_up)}</p>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}

const MEETING_STATUS = {
  booked: "bg-violet-500/15 text-violet-300 ring-violet-400/30",
  rescheduled: "bg-slate-500/15 text-slate-400 ring-slate-400/30",
  cancelled: "bg-rose-500/15 text-rose-300 ring-rose-400/30",
};

/** Meetings booked through the public Cal.com page (hidden when there are none). */
function Meetings({ placeId }) {
  const bookings = useBookings(placeId);
  const list = bookings.data ?? [];
  if (list.length === 0) return null;
  return (
    <Section title={`Meetings (${list.length})`}>
      <ol className="space-y-2">
        {list.map((m) => {
          const upcoming = m.status === "booked" && new Date(m.start_time) > new Date(Date.now() - 3600_000);
          return (
            <li key={m.id} className={`rounded-xl border p-3 text-sm ${upcoming ? "glow-card border-accent/40 bg-ink-800" : "border-line bg-ink-900/60"}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-white">{formatDateTime(m.start_time)}</span>
                <Pill className={MEETING_STATUS[m.status]}>{m.status}</Pill>
                {upcoming && m.meet_url && (
                  <a href={m.meet_url} target="_blank" rel="noopener noreferrer" className="btn-primary ml-auto px-2.5 py-1 text-xs">
                    Join Meet
                  </a>
                )}
              </div>
              <p className="mt-1 text-slate-400">
                {m.contact_name}
                {m.contact_email && (
                  <>
                    {" · "}
                    <a href={`mailto:${m.contact_email}`} className="text-accent-2 hover:underline">{m.contact_email}</a>
                  </>
                )}
                {m.contact_phone && (
                  <>
                    {" · "}
                    <a href={telHref(m.contact_phone)} className="text-accent-2 hover:underline">{m.contact_phone}</a>
                  </>
                )}
              </p>
              {m.notes && <p className="mt-1 whitespace-pre-wrap text-slate-300">{m.notes}</p>}
            </li>
          );
        })}
      </ol>
    </Section>
  );
}
