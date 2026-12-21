import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { auth, tokens } from "../services/api";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      if (tokens.access || tokens.refresh) {
        try { setUser(await auth.me()); } catch { tokens.clear(); }
      }
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    const onLogout = () => setUser(null);
    window.addEventListener("auth:logout", onLogout);
    return () => window.removeEventListener("auth:logout", onLogout);
  }, []);

  const login = useCallback(async (username, password) => {
    const d = await auth.login(username, password);
    tokens.set(d.access, d.refresh);
    setUser(d.user);
    return d.user;
  }, []);

  const register = useCallback(async (payload) => {
    const d = await auth.register(payload);
    tokens.set(d.access, d.refresh);
    setUser(d.user);
    return d.user;
  }, []);

  const logout = useCallback(async () => {
    try { await auth.logout(); } catch { /* token may already be invalid */ }
    tokens.clear();
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, ready, login, register, logout }), [user, ready, login, register, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
