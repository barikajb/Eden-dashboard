import { useState } from "react";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { useToast } from "../components/ui/Toast.jsx";
import { useGmailStatus, useSyncReplies } from "../hooks/queries.js";
import { syncReplies } from "../lib/email.js";

/** Settings → Email: connect / switch the shared Eden Gmail account and check for replies. */
export default function EmailSettingsPage() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const status = useGmailStatus();
  const sync = useSyncReplies();
  const [connecting, setConnecting] = useState(false);
  const s = status.data;

  async function connect() {
    setConnecting(true);
    try {
      const { url } = await api.gmailLoginUrl();
      window.location.assign(url);
    } catch (e) {
      toast.error(e.message);
      setConnecting(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="card glow-card space-y-4 p-6">
        <p className="label">Outreach mailbox</p>
        {status.isLoading && <p className="text-sm text-slate-500">Checking…</p>}
        {status.error && <p className="text-sm text-rose-300">{status.error.message}</p>}
        {s?.connected && (
          <>
            <p className="flex items-center gap-2 font-medium text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" /> Connected
            </p>
            <p className="text-sm text-slate-400">
              Emails send from <span className="text-white">{s.email}</span>.
            </p>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" onClick={() => syncReplies(sync, toast)} disabled={sync.isPending}>
                {sync.isPending ? "Syncing…" : "Sync replies now"}
              </button>
              {isAdmin && (
                <button className="btn-ghost" onClick={connect} disabled={connecting}>
                  {connecting ? "Opening Google…" : "Switch account"}
                </button>
              )}
            </div>
          </>
        )}
        {s && !s.connected && (
          <>
            <p className="flex items-center gap-2 font-medium text-amber-300">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> Not connected
            </p>
            <p className="text-sm text-slate-400">
              {s.configured
                ? "Sign in with the Eden Gmail account so everyone can send pitch emails from a lead."
                : "Google sign-in isn't set up on the server yet (GOOGLE_CLIENT_ID / SECRET)."}
            </p>
            {isAdmin ? (
              <button className="btn-primary" onClick={connect} disabled={connecting || !s.configured}>
                {connecting ? "Opening Google…" : "Connect Eden Email"}
              </button>
            ) : (
              <p className="text-sm text-slate-500">Ask an admin to connect it.</p>
            )}
          </>
        )}
      </div>

      <div className="card space-y-2 p-6 text-sm text-slate-400">
        <p className="label">Good to know</p>
        <p>While the Google app is in testing mode, the connection expires every 7 days. Reconnect here when sending stops.</p>
        <p>Every email gets the mailing address and an unsubscribe link added automatically.</p>
      </div>
    </div>
  );
}
