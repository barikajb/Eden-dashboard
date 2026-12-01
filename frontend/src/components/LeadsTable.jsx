import { useEffect, useState } from "react";
import { useUpdateBusiness } from "../hooks/queries.js";
import { CALL_STATUSES, pitchHooks, telHref } from "../lib/format.js";

const TONES = {
  red: "bg-red-50 text-red-700 ring-red-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  gray: "bg-slate-100 text-slate-600 ring-slate-200",
};

const STATUS_TONES = {
  not_called: "border-slate-300",
  no_answer: "border-amber-300 bg-amber-50",
  booked_demo: "border-emerald-400 bg-emerald-50",
  not_interested: "border-slate-300 bg-slate-100 text-slate-500",
};

function Badges({ b }) {
  const hooks = pitchHooks(b);
  const using = [b.chatbot_vendor, b.ordering_provider].filter(Boolean);
  return (
    <div className="flex flex-wrap gap-1">
      {hooks.map((h) => (
        <span
          key={h.key}
          title={h.key === "down" ? b.audit_error || undefined : undefined}
          className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap ${TONES[h.tone]}`}
        >
          {h.label}
        </span>
      ))}
      {using.map((u) => (
        <span key={u} className="rounded-full px-2 py-0.5 text-xs text-slate-500 ring-1 ring-inset ring-slate-200">
          Uses {u}
        </span>
      ))}
      {hooks.length === 0 && using.length === 0 && <span className="text-xs text-slate-400">—</span>}
    </div>
  );
}

function CallStatusSelect({ b }) {
  const update = useUpdateBusiness();
  return (
    <select
      value={b.call_status}
      onChange={(e) => update.mutate({ placeId: b.place_id, patch: { call_status: e.target.value } })}
      className={`rounded-lg border px-2 py-1 text-sm ${STATUS_TONES[b.call_status] ?? ""}`}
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
        className="w-full min-w-[160px] rounded-lg border border-slate-200 px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-y"
        aria-label={`Notes for ${b.name}`}
      />
      {update.isPending && <span className="text-xs text-slate-400">Saving…</span>}
      {update.isError && <span className="text-xs text-red-600">Not saved: {update.error.message}</span>}
    </div>
  );
}

export default function LeadsTable({ rows, loading }) {
  if (!loading && rows.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
        No businesses match these filters.
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2 font-semibold">Business</th>
            <th className="px-3 py-2 font-semibold">Phone</th>
            <th className="px-3 py-2 font-semibold">Address</th>
            <th className="px-3 py-2 font-semibold">Rating</th>
            <th className="px-3 py-2 font-semibold">Pitch Hooks</th>
            <th className="px-3 py-2 font-semibold">Call Status</th>
            <th className="px-3 py-2 font-semibold">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((b) => (
            <tr key={b.place_id} className="align-top hover:bg-slate-50/60">
              <td className="px-3 py-2 min-w-[180px]">
                <div className="font-medium">{b.name}</div>
                {b.website_url && (
                  <a
                    href={b.website_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-emerald-700 hover:underline break-all"
                  >
                    {b.website_url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                  </a>
                )}
              </td>
              <td className="px-3 py-2 whitespace-nowrap">
                {b.phone_number ? (
                  <a href={telHref(b.phone_number)} className="text-emerald-700 font-medium hover:underline">
                    {b.phone_number}
                  </a>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </td>
              <td className="px-3 py-2 min-w-[160px] text-slate-600">{b.address}</td>
              <td className="px-3 py-2 whitespace-nowrap">
                {b.rating != null ? (
                  <>
                    <span className="font-medium">★ {b.rating.toFixed(1)}</span>
                    <span className="text-slate-500"> ({b.review_count.toLocaleString()})</span>
                  </>
                ) : (
                  <span className="text-slate-400">No reviews</span>
                )}
              </td>
              <td className="px-3 py-2 min-w-[150px]">
                <Badges b={b} />
              </td>
              <td className="px-3 py-2">
                <CallStatusSelect b={b} />
              </td>
              <td className="px-3 py-2 min-w-[220px]">
                <NotesEditor b={b} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
