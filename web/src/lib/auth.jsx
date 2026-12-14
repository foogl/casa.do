import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { get, post } from './api.js';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, household: null, domain: null, needsSetup: false });

  const refresh = useCallback(async () => {
    try {
      const [me, setup] = await Promise.all([get('/api/auth/me'), get('/api/setup/status')]);
      setState({ loading: false, user: me.user, household: me.household, domain: me.domain, needsSetup: setup.needsSetup });
    } catch {
      setState((s) => ({ ...s, loading: false }));
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const logout = useCallback(async () => {
    await post('/api/auth/logout');
    await refresh();
  }, [refresh]);

  return <AuthCtx.Provider value={{ ...state, refresh, logout, setUser: (user) => setState((s) => ({ ...s, user })) }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);
