import { useEffect, useState } from "react";
import { api, ApiError, getAccessKey, setAccessKey, UNAUTHORIZED_EVENT } from "../api/client.js";

/** Asks for the shared access key once, verifies it, and keeps it in this browser. */
export default function AccessKeyGate({ children }) {
  const [status, setStatus] = useState(getAccessKey() ? "checking" : "locked");
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [slow, setSlow] = useState(false);

  async function verify(key) {
    setError("");
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 3000);
    try {
      await api.checkKey(key);
      setAccessKey(key);
      setStatus("ok");
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setAccessKey("");
        setError("That access key is not correct.");
      } else {
        setError(e.message);
      }
      setStatus("locked");
    } finally {
      clearTimeout(timer);
      setSlow(false);
    }
  }

  useEffect(() => {
    const stored = getAccessKey();
    if (stored) verify(stored);
    const onUnauthorized = () => {
      setStatus("locked");
      setError("Your access key was rejected. Please enter it again.");
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  if (status === "ok") return children;

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <form
        className="w-full max-w-sm bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim()) {
            setStatus("checking");
            verify(input.trim());
          }
        }}
      >
        <div>
          <h1 className="text-xl font-semibold">Eden Dashboard</h1>
          <p className="text-sm text-slate-500 mt-1">Enter your access key to continue.</p>
        </div>
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          placeholder="Access key"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={status === "checking"}
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        {slow && (
          <p className="text-sm text-slate-500">Waking up the server — this can take up to a minute…</p>
        )}
        <button
          type="submit"
          disabled={status === "checking"}
          className="w-full rounded-lg bg-emerald-600 text-white py-2 font-medium hover:bg-emerald-700 disabled:opacity-60"
        >
          {status === "checking" ? "Checking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
