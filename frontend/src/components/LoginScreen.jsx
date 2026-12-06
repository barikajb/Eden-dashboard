import { useState } from "react";
import { ApiError } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import Logo from "./ui/Logo.jsx";

const MODES = [
  { id: "password", label: "Email" },
  { id: "key", label: "Access key" },
];

export default function LoginScreen() {
  const { signIn, notice } = useAuth();
  const [mode, setMode] = useState("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const timer = setTimeout(() => setSlow(true), 3000);
    try {
      await signIn(mode === "key" ? { access_key: key.trim() } : { email: email.trim(), password });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Sign-in failed.");
    } finally {
      clearTimeout(timer);
      setSlow(false);
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={submit} className="card glow-card w-full max-w-sm space-y-5 p-7">
        <div className="space-y-3">
          <Logo size={40} sub="Sales CRM" />
          <p className="text-sm text-slate-400">Sign in to find leads, work your pipeline and track commissions.</p>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-ink-900 p-1" role="tablist">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => {
                setMode(m.id);
                setError("");
              }}
              className={`rounded-md py-1.5 text-sm font-medium transition ${
                mode === m.id ? "bg-accent/20 text-accent-2 ring-1 ring-accent/40" : "text-slate-400 hover:text-white"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {mode === "password" ? (
          <div className="space-y-3">
            <input
              type="email"
              autoFocus
              autoComplete="username"
              className="input"
              placeholder="you@eden-xi.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
              required
            />
            <input
              type="password"
              autoComplete="current-password"
              className="input"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              required
            />
          </div>
        ) : (
          <input
            type="password"
            autoFocus
            autoComplete="current-password"
            className="input"
            placeholder="Shared access key"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            disabled={busy}
            required
          />
        )}

        {(error || notice) && <p className="text-sm text-rose-300">{error || notice}</p>}
        {slow && <p className="text-sm text-slate-400">Waking up the server — this can take up to a minute…</p>}

        <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
