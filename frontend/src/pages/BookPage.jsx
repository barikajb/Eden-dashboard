import { useEffect, useState } from "react";
import Cal, { getCalApi } from "@calcom/embed-react";
import Logo from "../components/ui/Logo.jsx";
import { CAL_LINK } from "../lib/booking.js";

const NAMESPACE = "walkthrough";

// Links from outreach emails / the eden-xi.com demo page carry ?biz=<business name>. Cal.com pre-fills
// booking questions whose identifier matches, and the webhook matches bookings to leads by that name.
const BIZ = (new URLSearchParams(window.location.search).get("biz") || "").trim().slice(0, 120);
const PREFILL = BIZ ? { business_name: BIZ, company: BIZ } : {};

/** Public page for prospects: Eden.xi branding around the Cal.com scheduler (cal.com/<CAL_LINK>). */
export default function BookPage() {
  const [booked, setBooked] = useState(false);

  useEffect(() => {
    document.title = "Book a walkthrough · Eden.xi";
  }, []);

  useEffect(() => {
    if (!CAL_LINK) return;
    let cancelled = false;
    (async () => {
      const cal = await getCalApi({ namespace: NAMESPACE });
      if (cancelled) return;
      cal("ui", {
        theme: "dark",
        hideEventTypeDetails: false,
        layout: "month_view",
        // map Cal.com's dark theme onto the Eden.xi palette
        cssVarsPerTheme: {
          dark: {
            "cal-brand": "#0EA5E9",
            "cal-brand-emphasis": "#38BDF8",
            "cal-brand-text": "#FFFFFF",
            "cal-bg": "#0A1324",
            "cal-bg-muted": "#0F1B33",
            "cal-bg-subtle": "#16264A",
            "cal-bg-emphasis": "#1E3260",
            "cal-border": "rgba(56, 189, 248, 0.15)",
            "cal-border-subtle": "rgba(56, 189, 248, 0.12)",
            "cal-border-booker": "rgba(56, 189, 248, 0.15)",
          },
        },
      });
      cal("on", { action: "bookingSuccessful", callback: () => setBooked(true) });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col items-center px-3 py-8 sm:px-4 sm:py-12">
      <a href="https://eden-xi.com" aria-label="Eden.xi home" className="mb-7">
        <Logo size={40} />
      </a>

      <div className="mb-6 max-w-xl text-center">
        <h1 className="glow-text text-3xl font-semibold tracking-tight sm:text-4xl">
          {booked ? "You're booked!" : "Book a 15-minute walkthrough"}
        </h1>
        <p className="mt-2 text-slate-400">
          {booked
            ? "A calendar invite with your Google Meet link is on its way to your inbox. See you then!"
            : "See how a modern website, AI chat assistant and online ordering could work for your business."}
        </p>
      </div>

      <div className="card glow-card relative w-full max-w-5xl overflow-hidden p-1 sm:p-2">
        <div className="glow-bar absolute inset-x-0 top-0 h-px" />
        {CAL_LINK ? (
          <Cal
            namespace={NAMESPACE}
            calLink={CAL_LINK}
            config={{ layout: "month_view", theme: "dark", ...PREFILL }}
            style={{ width: "100%", minHeight: 620, overflow: "auto" }}
          />
        ) : (
          <p className="m-4 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-100">
            Online booking isn't available right now. Please email{" "}
            <a className="underline" href="mailto:contact.eden.xi@gmail.com">contact.eden.xi@gmail.com</a> and we'll find a
            time.
          </p>
        )}
      </div>

      <p className="mt-10 text-xs text-slate-600">© {new Date().getFullYear()} Eden.xi</p>
    </div>
  );
}
