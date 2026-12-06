import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, getToken, setToken, takeLegacyAccessKey, UNAUTHORIZED_EVENT } from "../api/client.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [user, setUser] = useState(null);
  // "checking" while we restore a saved session, then "ready"
  const [status, setStatus] = useState(getToken() ? "checking" : "ready");
  const [notice, setNotice] = useState("");

  const signIn = useCallback(async (payload) => {
    const { token, user } = await api.login(payload);
    setToken(token);
    setUser(user);
    setNotice("");
    return user;
  }, []);

  const signOut = useCallback(() => {
    setToken("");
    setUser(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (getToken()) {
          const me = await api.me();
          if (!cancelled) setUser(me);
        } else {
          // one-time upgrade for browsers that saved the old shared access key
          const legacy = takeLegacyAccessKey();
          if (legacy) await signIn({ access_key: legacy });
        }
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401) && !cancelled) setNotice(e.message);
      } finally {
        if (!cancelled) setStatus("ready");
      }
    })();

    const onUnauthorized = () => {
      setUser(null);
      setNotice("Your session ended. Please sign in again.");
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => {
      cancelled = true;
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    };
  }, [signIn]);

  const value = useMemo(
    () => ({ user, status, notice, signIn, signOut, isAdmin: user?.role === "admin" }),
    [user, status, notice, signIn, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
