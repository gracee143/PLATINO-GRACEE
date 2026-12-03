import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ensureCsrf, setApiHandlers } from '../api.js';

const AuthContext = createContext(null);

export const homeFor = (user) => {
  if (!user) return '/login';
  if (user.role === 'FACULTY') return '/faculty';
  if (user.role === 'STUDENT') return '/portal';
  return '/dashboard';
};

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, user: null, student: null, settings: null, sessionTimeoutMinutes: 30 });
  const lastActivity = useRef(Date.now());
  const userRef = useRef(null);
  userRef.current = state.user;

  const refresh = useCallback(async () => {
    try {
      const me = await api.get('/auth/me');
      setState({ loading: false, ...me });
      return me.user;
    } catch {
      setState((s) => ({ ...s, loading: false, user: null, student: null }));
      return null;
    }
  }, []);

  const clientLogout = useCallback(
    (message) => {
      setState((s) => ({ ...s, user: null, student: null }));
      navigate('/login', { replace: true, state: message ? { message } : undefined });
    },
    [navigate],
  );

  useEffect(() => {
    setApiHandlers({
      unauthorized: (err) => {
        const wasSignedIn = !!userRef.current;
        setState((s) => ({ ...s, user: null, student: null }));
        if (wasSignedIn) navigate('/login', { replace: true, state: { message: err.message } });
      },
      onboarding: (code) => {
        refresh().then(() => navigate(code === 'PASSWORD_CHANGE_REQUIRED' ? '/change-password' : '/privacy', { replace: true }));
      },
    });
    ensureCsrf().then(refresh);
  }, [navigate, refresh]);

  // Client-side inactivity timeout (the server enforces the same limit on the session cookie).
  useEffect(() => {
    if (!state.user) return undefined;
    const mark = () => {
      lastActivity.current = Date.now();
    };
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const timer = setInterval(() => {
      const idleMs = Date.now() - lastActivity.current;
      if (idleMs > state.sessionTimeoutMinutes * 60000) {
        api.post('/auth/logout').catch(() => {});
        clientLogout(`You were signed out after ${state.sessionTimeoutMinutes} minutes of inactivity.`);
      }
    }, 30000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, mark));
      clearInterval(timer);
    };
  }, [state.user, state.sessionTimeoutMinutes, clientLogout]);

  const login = useCallback(
    async (email, password) => {
      await api.post('/auth/login', { email, password });
      lastActivity.current = Date.now();
      return refresh();
    },
    [refresh],
  );

  const logout = useCallback(async () => {
    await api.post('/auth/logout').catch(() => {});
    clientLogout('You have been signed out.');
  }, [clientLogout]);

  const value = useMemo(() => ({ ...state, login, logout, refresh }), [state, login, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
