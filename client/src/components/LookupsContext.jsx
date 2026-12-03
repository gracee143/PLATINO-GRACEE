import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthContext.jsx';

const LookupsContext = createContext({ lookups: null, reload: () => {} });

export function LookupsProvider({ children }) {
  const { user } = useAuth();
  const [lookups, setLookups] = useState(null);
  const reload = useCallback(async () => {
    try {
      setLookups(await api.get('/lookups'));
    } catch {
      /* handled globally */
    }
  }, []);
  const ready = user && !user.mustChangePassword && (user.role !== 'STUDENT' || user.privacyAcceptedAt);
  useEffect(() => {
    if (ready) reload();
    else setLookups(null);
  }, [ready, reload]);
  return <LookupsContext.Provider value={{ lookups, reload }}>{children}</LookupsContext.Provider>;
}

export const useLookups = () => useContext(LookupsContext);
