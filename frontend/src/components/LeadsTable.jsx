import { useEffect, useState } from "react";
import { useCreateDeal, useUpdateBusiness } from "../hooks/queries.js";
import { CALL_STATUSES, displayDomain, pitchHooks, telHref, toolsInUse } from "../lib/format.js";
import { DEFAULT_TONE, INDUSTRY_TONES } from "./AiAudit.jsx";
import { Pill, StagePill } from "./ui/Pill.jsx";
import { useToast } from "./ui/Toast.jsx";

const TONES = {
  red: "bg-rose-500/15 text-rose-300 ring-rose-400/30",
  amber: "bg-amber-500/15 text-amber-300 ring-amber-400/30",
  gray: "bg-slate-500/15 text-slate-300 ring-slate-400/30",
};

const STATUS_TONES = {
  not_called: "",
  no_answer: "border-amber-400/40 text-amber-200",
  booked_demo: "border-emerald-400/50 text-emerald-200",
  not_interested: "border-slate-500/40 text-slate-400",
};

function Badges({ b }) {
  const hooks = pitchHooks(b);
  const using = toolsInUse(b);
  return (
    <div className="flex flex-wrap gap-1">
      {hooks.map((h) => (
        <Pill key={h.key} title={h.key === "down" ? b.audit_error || undefined : undefined} className={TONES[h.tone]}>
          {h.label}
        </Pill>
      ))}
      {using.map((u) => (
        <Pill key={u} className="text-slate-400 ring-line">
          Uses {u}
        </Pill>
      ))}
      {hooks.length === 0 && using.length === 0 && <span className="text-xs text-slate-600">—</span>}
    </div>
  );
}

/** AI-detected industry + scraped contact email (shown once a lead has them). */
function LeadMeta({ b }) {
  // AI audit's answer, else the website audit's ("Other" says nothing, so it's left off)
  const industry = b.industry_category || (b.audit_industry !== "Other" ? b.audit_industry : null);
  if (!industry && !b.contact_email) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
      {industry && (
        <Pill className={INDUSTRY_TONES[industry] ?? DEFAULT_TONE} title={b.ai_audit_summary || undefined}>
          {industry}
        </Pill>
      )}
      {b.contact_email && (
        <a href={`mailto:${b.contact_email}`} className="max-w-[220px] truncate text-slate-400 hover:text-accent-2" title={b.contact_email}>
          ✉ {b.contact_email}
        </a>
      )}
    </div>
  );
}

function CallStatusSelect({ b, className = "w-auto py-1" }) {
  const update = useUpdateBusiness();
  return (
    <select
      value={b.call_status}
      onChange={(e) => update.mutate({ placeId: b.place_id, patch: { call_status: e.target.value } })}
      className={`input ${className} ${STATUS_TONES[b.call_status] ?? ""}`}
      aria-label={`Call status for ${b.name}`}
    >
      {CALL_STATUSES.map((s) => (
        <option key={s.value} value={s.value}>{s.label}</option>
      ))}
    </select>
  );
}

function NotesEditor({ b }) {
  const update = useUpdateBusiness();
  const [value, setValue] = useState(b.caller_notes ?? "");
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setValue(b.caller_notes ?? "");
  }, [b.caller_notes, focused]);

  function save() {
    setFocused(false);
    if (value !== (b.caller_notes ?? "")) {
      update.mutate({ placeId: b.place_id, patch: { caller_notes: value } });
    }
  }

  return (
    <div>
      <textarea
        rows={2}
        value={value}
        placeholder="Add notes…"
        onFocus={() => setFocused(true)}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        className="input min-w-0 resize-y py-1 md:min-w-[180px]"
        aria-label={`Notes for ${b.name}`}
      />
      {update.isPending && <span className="text-xs text-slate-500">Saving…</span>}
      {update.isError && <span className="text-xs text-rose-300">Not saved: {update.error.message}</span>}
    </div>
  );
}

function PipelineButton({ b, className = "btn-primary whitespace-nowrap px-2.5 py-1 text-xs" }) {
  const create = useCreateDeal();
  const toast = useToast();
  if (b.open_deal_stage) return <StagePill stage={b.open_deal_stage} />;
  return (
    <button
      className={className}
      disabled={create.isPending}
      onClick={() =>
        create.mutate(
          { business_id: b.place_id },
          {
            onSuccess: () => toast.success(`${b.name} sent to Pipeline`),
            onError: (e) => toast.error(e.message),
          },
        )
      }
    >
      {create.isPending ? "Sending…" : "＋ Send to Pipeline"}
    </button>
  );
}

/** Phone layout: one card per lead, with a thumb-sized Call button. */
function LeadCard({ b, onOpen }) {
  return (
    <li className="card p-4">
      <div className="flex items-start gap-3">
        <button onClick={() => onOpen(b.place_id)} className="min-w-0 flex-1 text-left">
          <h3 className="font-semibold leading-snug text-white">{b.name}</h3>
          {b.address && <p className="mt-0.5 text-xs text-slate-500">{b.address}</p>}
        </button>
        {b.rating != null && (
          <span className="shrink-0 text-xs text-slate-400">
            <span className="font-medium text-amber-300">★ {b.rating.toFixed(1)}</span> ({b.review_count.toLocaleString()})
          </span>
        )}
      </div>
      {b.website_url && (
        <a href={b.website_url} target="_blank" rel="noopener noreferrer" className="mt-1 block truncate text-xs text-slate-400 underline-offset-2 hover:underline">
          {displayDomain(b.website_url)}
        </a>
      )}
      <LeadMeta b={b} />
      <div className="mt-2.5">
        <Badges b={b} />
      </div>

      <div className="mt-3 flex gap-2">
        {b.phone_number ? (
          // dial, and open the lead so the call can be logged straight after
          <a href={telHref(b.phone_number)} onClick={() => onOpen(b.place_id)} className="btn-primary flex-1 py-3 text-base">
            📞 Call {b.phone_number}
          </a>
        ) : (
          <span className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-line py-3 text-sm text-slate-500">No phone</span>
        )}
        <button onClick={() => onOpen(b.place_id)} className="btn-ghost px-4">
          Details
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 items-center gap-2">
        <CallStatusSelect b={b} className="w-full py-2" />
        <div className="flex justify-center">
          <PipelineButton b={b} className="btn-ghost w-full py-2 text-sm" />
        </div>
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer py-1 text-xs text-slate-400">{b.caller_notes ? "Notes ✎" : "Add notes"}</summary>
        <div className="mt-1.5">
          <NotesEditor b={b} />
        </div>
      </details>
    </li>
  );
}

export default function LeadsTable({ rows, loading, onOpen }) {
  if (!loading && rows.length === 0) {
    return <div className="card p-10 text-center text-sm text-slate-400">No businesses match these filters.</div>;
  }

  return (
    <>
    <ul className="space-y-3 md:hidden">
      {rows.map((b) => (
        <LeadCard key={b.place_id} b={b} onOpen={onOpen} />
      ))}
    </ul>
    <div className="card hidden overflow-x-auto md:block">
      <table className="min-w-full text-sm">
        <thead className="border-b border-line text-left text-[11px] uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-4 py-3 font-semibold">Business</th>
            <th className="px-4 py-3 font-semibold">Phone</th>
            <th className="px-4 py-3 font-semibold">Pipeline</th>
            <th className="px-4 py-3 font-semibold">Rating</th>
            <th className="px-4 py-3 font-semibold">Pitch Hooks</th>
            <th className="px-4 py-3 font-semibold">Call Status</th>
            <th className="px-4 py-3 font-semibold">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((b) => (
            <tr key={b.place_id} className="align-top transition hover:bg-accent/[0.04]">
              <td className="min-w-[220px] px-4 py-3">
                <button onClick={() => onOpen(b.place_id)} className="text-left font-medium text-white hover:text-accent-2">
                  {b.name}
                </button>
                {b.website_url && (
                  <a
                    href={b.website_url}
                    title={b.website_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block max-w-[240px] truncate text-xs text-slate-400 hover:text-accent-2 hover:underline"
                  >
                    {displayDomain(b.website_url)}
                  </a>
                )}
                {b.address && <p className="mt-0.5 max-w-[260px] text-xs text-slate-500">{b.address}</p>}
                <LeadMeta b={b} />
                <button onClick={() => onOpen(b.place_id)} className="mt-1 text-xs text-accent-2 hover:underline">
                  Details & call log →
                </button>
              </td>
              <td className="whitespace-nowrap px-4 py-3">
                {b.phone_number ? (
                  <a href={telHref(b.phone_number)} className="font-medium text-accent-2 hover:underline">
                    {b.phone_number}
                  </a>
                ) : (
                  <span className="text-slate-600">—</span>
                )}
              </td>
              <td className="px-4 py-3">
                <PipelineButton b={b} />
              </td>
              <td className="whitespace-nowrap px-4 py-3">
                {b.rating != null ? (
                  <>
                    <span className="font-medium text-amber-300">★ {b.rating.toFixed(1)}</span>
                    <span className="text-slate-500"> ({b.review_count.toLocaleString()})</span>
                  </>
                ) : (
                  <span className="text-slate-600">No reviews</span>
                )}
              </td>
              <td className="min-w-[150px] px-4 py-3">
                <Badges b={b} />
              </td>
              <td className="px-4 py-3">
                <CallStatusSelect b={b} />
              </td>
              <td className="min-w-[220px] px-4 py-3">
                <NotesEditor b={b} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
}
