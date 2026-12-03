import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const ToastContext = createContext(null);
let nextId = 1;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const remove = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (variant, message, timeout = 5000) => {
      const id = nextId++;
      setToasts((t) => [...t, { id, variant, message }]);
      if (timeout) setTimeout(() => remove(id), timeout);
    },
    [remove],
  );
  const api = useMemo(
    () => ({
      success: (m) => push('success', m),
      error: (m) => push('danger', m, 8000),
      info: (m) => push('info', m),
      warning: (m) => push('warning', m, 7000),
    }),
    [push],
  );
  const icon = { success: 'check-circle-fill', danger: 'exclamation-octagon-fill', info: 'info-circle-fill', warning: 'exclamation-triangle-fill' };
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`alert alert-${t.variant} shadow d-flex align-items-start gap-2 mb-2`} role="status">
            <i className={`bi bi-${icon[t.variant]} mt-1`} />
            <div className="flex-grow-1" style={{ whiteSpace: 'pre-line' }}>
              {t.message}
            </div>
            <button type="button" className="btn-close" aria-label="Close" onClick={() => remove(t.id)} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
