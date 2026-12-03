import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/** Loads JSON from the API whenever `url` changes. Pass null to skip. */
export function useFetch(url) {
  const [state, setState] = useState({ data: null, loading: !!url, error: null });
  const seq = useRef(0);
  const load = useCallback(
    async (quiet = false) => {
      if (!url) {
        setState({ data: null, loading: false, error: null });
        return;
      }
      const my = ++seq.current;
      if (!quiet) setState((s) => ({ ...s, loading: true, error: null }));
      try {
        const data = await api.get(url);
        if (my === seq.current) setState({ data, loading: false, error: null });
      } catch (error) {
        if (my === seq.current) setState({ data: null, loading: false, error });
      }
    },
    [url],
  );
  useEffect(() => {
    load();
  }, [load]);
  const setData = useCallback((updater) => setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater })), []);
  return { ...state, reload: load, setData };
}

export function useDebounced(value, delay = 350) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}

/** Wraps an async action with a busy flag and error toast. */
export function useAction(toast) {
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (fn, successMessage) => {
      setBusy(true);
      try {
        const r = await fn();
        if (successMessage) toast.success(typeof successMessage === 'function' ? successMessage(r) : successMessage);
        return r;
      } catch (err) {
        toast.error(err.message || 'Something went wrong.');
        throw err;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return [busy, run];
}
