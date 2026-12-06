import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import PageHeader from "../components/PageHeader.jsx";
import { useToast } from "../components/ui/Toast.jsx";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hour = (h) => `${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`;

export default function BookingLinkPage() {
  const toast = useToast();
  const status = useQuery({ queryKey: ["calendarStatus"], queryFn: api.calendarStatus });
  const url = `${window.location.origin}/book`;
  const s = status.data;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Booking link copied");
    } catch {
      toast.error("Couldn't copy — select the link and copy it manually.");
    }
  }

  return (
    <>
      <PageHeader title="Public Booking Link" description="Send prospects this link so they can book a 15-minute walkthrough themselves." />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="card glow-card space-y-4 p-6">
          <p className="label">Your link</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input readOnly value={url} onFocus={(e) => e.target.select()} className="input font-mono text-accent-2" aria-label="Booking link" />
            <button onClick={copy} className="btn-primary shrink-0">Copy link</button>
            <a href="/book" target="_blank" rel="noopener" className="btn-ghost shrink-0">Open ↗</a>
          </div>
          <p className="text-sm text-slate-400">
            Tip: paste it into follow-up texts and emails right after a call — “Grab any open time here: {url}”.
          </p>
        </div>

        <div className="card space-y-3 p-6 text-sm">
          <p className="label">Calendar connection</p>
          {status.isLoading && <p className="text-slate-500">Checking…</p>}
          {s && s.configured && (
            <>
              <p className="flex items-center gap-2 font-medium text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" /> Google Calendar connected
              </p>
              <p className="text-slate-400">
                {s.weekdays.map((d) => DAY_NAMES[d]).join(", ")} · {hour(s.day_start_hour)}–{hour(s.day_end_hour)} ·{" "}
                {s.slot_minutes}-minute slots · {s.timezone.replace("_", " ")}
              </p>
            </>
          )}
          {s && !s.configured && (
            <>
              <p className="flex items-center gap-2 font-medium text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> Not connected yet
              </p>
              <p className="text-slate-400">
                Add <code className="text-slate-200">GOOGLE_OAUTH_CLIENT_ID</code>, <code className="text-slate-200">_SECRET</code> and{" "}
                <code className="text-slate-200">_REFRESH_TOKEN</code> to the backend environment (see the README). Until then the booking
                page shows a “booking isn't set up yet” message.
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
}
