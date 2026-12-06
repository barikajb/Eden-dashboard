import PageHeader from "../components/PageHeader.jsx";
import { useToast } from "../components/ui/Toast.jsx";
import { CAL_LINK, CAL_URL } from "../lib/booking.js";

export default function BookingLinkPage() {
  const toast = useToast();
  const url = `${window.location.origin}/book`;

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
          <p className="label">Scheduler</p>
          {CAL_LINK ? (
            <>
              <p className="flex items-center gap-2 font-medium text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" /> Cal.com connected
              </p>
              <p className="text-slate-400">
                Bookings, hours and Google Meet links are managed in Cal.com:{" "}
                <a href={CAL_URL} target="_blank" rel="noopener noreferrer" className="break-all text-accent-2 hover:underline">
                  {CAL_URL.replace("https://", "")}
                </a>
              </p>
              <a href="https://app.cal.com/bookings/upcoming" target="_blank" rel="noopener noreferrer" className="btn-ghost w-full">
                See upcoming bookings ↗
              </a>
            </>
          ) : (
            <>
              <p className="flex items-center gap-2 font-medium text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" /> Not configured
              </p>
              <p className="text-slate-400">
                Set <code className="text-slate-200">VITE_CAL_LINK</code> (e.g. <code className="text-slate-200">eden-xi/eden.xi-walkthrough</code>)
                in <code className="text-slate-200">frontend/.env.production</code> and rebuild.
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
}
