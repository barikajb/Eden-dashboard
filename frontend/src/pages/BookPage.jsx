import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "../api/client.js";
import Logo from "../components/ui/Logo.jsx";

const BUSINESS_TZ = "America/New_York";
const DAYS_SHOWN = 21;

/** Today's date (YYYY-MM-DD) in the business time zone. */
function todayInTz() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: BUSINESS_TZ, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Upcoming weekdays as { iso, weekday, day, month } (calendar dates, no time-zone math). */
function upcomingWeekdays() {
  const [y, m, d] = todayInTz().split("-").map(Number);
  const out = [];
  for (let i = 0; out.length < DAYS_SHOWN && i < DAYS_SHOWN * 2; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    out.push({
      iso: dt.toISOString().slice(0, 10),
      weekday: dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }),
      day: dt.getUTCDate(),
      month: dt.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
      long: dt.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }),
    });
  }
  return out;
}

function useSlowFlag(active, ms = 3000) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return setSlow(false);
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [active, ms]);
  return slow;
}

function Shell({ children }) {
  return (
    <div className="flex min-h-screen flex-col items-center px-4 py-8 sm:py-14">
      <div className="mb-8">
        <a href="https://eden-xi.com" aria-label="Eden.xi home">
          <Logo size={40} />
        </a>
      </div>
      <div className="w-full max-w-xl">{children}</div>
      <p className="mt-10 text-xs text-slate-600">© {new Date().getFullYear()} Eden.xi</p>
    </div>
  );
}

function Confirmation({ booking, day, slotLabel }) {
  const local = new Date(booking.start).toLocaleString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return (
    <div className="card glow-card animate-fade-in space-y-5 p-7 text-center">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-500/15 text-2xl text-emerald-300 ring-1 ring-emerald-400/40">
        ✓
      </div>
      <div>
        <h1 className="glow-text text-2xl font-semibold">You're booked!</h1>
        <p className="mt-2 text-slate-300">
          {day?.long} at {slotLabel} ET
        </p>
        {Intl.DateTimeFormat().resolvedOptions().timeZone !== BUSINESS_TZ && (
          <p className="text-sm text-slate-500">({local} your time)</p>
        )}
      </div>
      {booking.meet_link && (
        <a href={booking.meet_link} target="_blank" rel="noopener noreferrer" className="btn-primary w-full py-3 text-base">
          Join Google Meet
        </a>
      )}
      <p className="text-sm text-slate-400">
        A calendar invite with the Meet link is on its way to your inbox. See you then!
      </p>
    </div>
  );
}

export default function BookPage() {
  const days = useMemo(upcomingWeekdays, []);
  const [date, setDate] = useState(days[0]?.iso);
  const [slot, setSlot] = useState(null);
  const [form, setForm] = useState({ business_name: "", contact_name: "", contact_email: "", notes: "", website: "" });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [booking, setBooking] = useState(null);

  useEffect(() => {
    document.title = "Book a walkthrough · Eden.xi";
  }, []);

  const availability = useQuery({
    queryKey: ["availability", date],
    queryFn: () => api.availability(date),
    enabled: Boolean(date),
    // retry network errors / cold starts, but not "not set up" (503) or bad input (4xx)
    retry: (count, err) => count < 2 && !(err instanceof ApiError && err.status >= 400 && err.status !== 502),
    staleTime: 30_000,
  });
  const slowLoad = useSlowFlag(availability.isLoading);
  const slowBook = useSlowFlag(submitting);
  const day = days.find((d) => d.iso === date);
  const slots = availability.data?.slots ?? [];
  const notConfigured = availability.error instanceof ApiError && availability.error.status === 503;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (!slot) return;
    setError("");
    setSubmitting(true);
    try {
      const result = await api.book({
        ...form,
        notes: form.notes.trim() || null,
        website: form.website || null,
        start_time: slot.start,
      });
      setBooking({ ...result, label: slot.label });
    } catch (err) {
      setError(err.message);
      if (err instanceof ApiError && err.status === 409) {
        setSlot(null);
        availability.refetch();
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (booking) {
    return (
      <Shell>
        <Confirmation booking={booking} day={day} slotLabel={booking.label} />
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="mb-6 text-center">
        <h1 className="glow-text text-3xl font-semibold tracking-tight sm:text-4xl">Book a 15-minute walkthrough</h1>
        <p className="mt-2 text-slate-400">
          See how a modern website, AI chat assistant and online ordering could work for your business.
        </p>
      </div>

      <div className="card space-y-6 p-5 sm:p-7">
        {/* 1. date */}
        <section className="space-y-3">
          <h2 className="label">1 · Pick a day</h2>
          <div className="-mx-2 flex snap-x gap-2 overflow-x-auto px-2 py-2">
            {days.map((d) => (
              <button
                key={d.iso}
                type="button"
                onClick={() => {
                  setDate(d.iso);
                  setSlot(null);
                  setError("");
                }}
                aria-pressed={date === d.iso}
                className={`flex w-16 shrink-0 snap-start flex-col items-center rounded-xl border py-2.5 transition ${
                  date === d.iso
                    ? "glow-card border-accent/60 bg-accent/15 text-white"
                    : "border-line bg-ink-900/60 text-slate-400 hover:border-line-strong hover:text-white"
                }`}
              >
                <span className="text-[11px] uppercase tracking-wide">{d.weekday}</span>
                <span className="text-lg font-semibold">{d.day}</span>
                <span className="text-[11px]">{d.month}</span>
              </button>
            ))}
          </div>
        </section>

        {/* 2. time */}
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="label">2 · Pick a time</h2>
            <span className="text-xs text-slate-500">Eastern Time (ET)</span>
          </div>
          {availability.isLoading && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-10 animate-pulse rounded-lg bg-ink-900/70" />
                ))}
              </div>
              {slowLoad && <p className="text-sm text-slate-500">Waking up the scheduler — this can take up to a minute…</p>}
            </div>
          )}
          {notConfigured && (
            <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-100">
              Online booking isn't available right now. Please email{" "}
              <a className="underline" href="mailto:contact.eden.xi@gmail.com">contact.eden.xi@gmail.com</a> and we'll find a time.
            </p>
          )}
          {availability.error && !notConfigured && (
            <p className="text-sm text-rose-300">
              {availability.error.message}{" "}
              <button className="underline" onClick={() => availability.refetch()}>Try again</button>
            </p>
          )}
          {availability.isSuccess && slots.length === 0 && (
            <p className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-slate-500">
              No open times on {day?.long}. Try another day.
            </p>
          )}
          {slots.length > 0 && (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {slots.map((s) => (
                <button
                  key={s.start}
                  type="button"
                  onClick={() => {
                    setSlot(s);
                    setError("");
                  }}
                  aria-pressed={slot?.start === s.start}
                  className={`rounded-lg border py-2.5 text-sm font-medium transition ${
                    slot?.start === s.start
                      ? "border-accent bg-accent text-white shadow-[0_0_20px_-4px_rgb(14_165_233/0.9)]"
                      : "border-line bg-ink-900/60 text-slate-200 hover:border-accent/60 hover:text-white"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 3. details */}
        {slot && (
          <form onSubmit={submit} className="animate-fade-in space-y-3 border-t border-line pt-6">
            <h2 className="label">3 · Your details</h2>
            <p className="text-sm text-accent-2">
              {day?.long} at {slot.label} ET · 15 minutes · Google Meet
            </p>
            <input className="input py-2.5" placeholder="Business name" value={form.business_name} onChange={set("business_name")} required maxLength={200} autoComplete="organization" />
            <div className="grid gap-3 sm:grid-cols-2">
              <input className="input py-2.5" placeholder="Your name" value={form.contact_name} onChange={set("contact_name")} required maxLength={120} autoComplete="name" />
              <input className="input py-2.5" type="email" placeholder="Email" value={form.contact_email} onChange={set("contact_email")} required maxLength={320} autoComplete="email" />
            </div>
            <textarea className="input min-h-[80px] resize-y" placeholder="Anything we should know? (optional)" value={form.notes} onChange={set("notes")} maxLength={2000} />
            {/* honeypot: hidden from people, bots fill it in */}
            <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
              <label>
                Website
                <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} />
              </label>
            </div>
            {error && <p className="text-sm text-rose-300">{error}</p>}
            {slowBook && <p className="text-sm text-slate-500">Still working — creating your meeting…</p>}
            <button type="submit" disabled={submitting} className="btn-primary w-full py-3 text-base">
              {submitting ? "Booking…" : "Confirm booking"}
            </button>
          </form>
        )}
        {!slot && error && <p className="text-sm text-rose-300">{error}</p>}
      </div>
    </Shell>
  );
}
