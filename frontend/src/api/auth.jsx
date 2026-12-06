import {
  createContext,
  useContext,
  useSyncExternalStore,
  useEffect,
  useState,
} from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, session, restoreSession } from './client';
import { homeFor } from '../utils/policy';
const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [ready, setReady] = useState(() => !!session.get()?.user || !session.hasStoredToken());
  useEffect(() => {
    let mounted = true;
    restoreSession().finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);
  const value = useSyncExternalStore(
      session.subscribe,
      session.get,
      () => null,
    ),
    cache = useQueryClient();
  useEffect(() => {
    if (!value) cache.clear();
  }, [value, cache]);
  const login = async (input) => {
    const data = await api('/auth/login', { method: 'POST', body: input });
    cache.clear();
    session.set(data);
    return data.user;
  };
  // Phone sign-in returns the same session data as email login.
  const startSession = (data) => {
    cache.clear();
    session.set(data);
    return data.user;
  };
  const logout = async () => {
    try {
      await api('/auth/logout', { method: 'POST', body: {} });
    } finally {
      session.clear();
      cache.clear();
    }
  };
  return (
    <AuthContext.Provider
      value={{ user: value?.user, token: value?.accessToken, login, startSession, logout }}
    >
      {ready ? children : <p role="status">Restoring your session…</p>}
    </AuthContext.Provider>
  );
}
export const useAuth = () => useContext(AuthContext);
export function Guard({ roles, children }) {
  const { user } = useAuth(),
    location = useLocation();
  if (!user)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  if (roles && !roles.includes(user.role))
    return <Navigate to={homeFor(user.role)} replace />;
  return children;
}
