import { useEffect, useState } from "react";
import { useCreateDeal, useUpdateBusiness } from "../hooks/queries.js";
import { CALL_STATUSES, displayDomain, pitchHooks, telHref } from "../lib/format.js";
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
  const using = [b.chatbot_vendor, b.ordering_provider].filter(Boolean);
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

function CallStatusSelect({ b }) {
  const update = useUpdateBusiness();
  return (
    <select
      value={b.call_status}
      onChange={(e) => update.mutate({ placeId: b.place_id, patch: { call_status: e.target.value } })}
      className={`input w-auto py-1 ${STATUS_TONES[b.call_status] ?? ""}`}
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
        className="input min-w-[180px] resize-y py-1"
        aria-label={`Notes for ${b.name}`}
      />
      {update.isPending && <span className="text-xs text-slate-500">Saving…</span>}
      {update.isError && <span className="text-xs text-rose-300">Not saved: {update.error.message}</span>}
    </div>
  );
}

function PipelineButton({ b }) {
  const create = useCreateDeal();
  const toast = useToast();
  if (b.open_deal_stage) return <StagePill stage={b.open_deal_stage} />;
  return (
    <button
      className="btn-primary whitespace-nowrap px-2.5 py-1 text-xs"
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

export default function LeadsTable({ rows, loading, onOpen }) {
  if (!loading && rows.length === 0) {
    return <div className="card p-10 text-center text-sm text-slate-400">No businesses match these filters.</div>;
  }

  return (
    <div className="card overflow-x-auto">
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
  );
}
