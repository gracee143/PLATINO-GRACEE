import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth, homeFor } from '../auth/AuthContext.jsx';
import { useFetch } from '../hooks.js';
import { Loading, ErrorAlert, Spinner } from '../components/ui.jsx';

export default function PrivacyNoticePage() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const { data, loading, error } = useFetch('/auth/privacy-notice');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(null);

  if (user?.mustChangePassword) return <Navigate to="/change-password" replace />;

  const accept = async () => {
    setSubmitError(null);
    setBusy(true);
    try {
      await api.post('/auth/accept-privacy');
      const u = await refresh();
      navigate(homeFor(u), { replace: true });
    } catch (err) {
      setSubmitError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3" style={{ background: '#f3f6f4' }}>
      <div className="card shadow-sm" style={{ maxWidth: 760, width: '100%' }}>
        <div className="card-body p-4">
          <div className="d-flex align-items-center gap-3 mb-3">
            <img src="/chmsu-logo.png" alt="CHMSU seal" className="brand-logo" />
            <div>
              <h1 className="h4 mb-0">Data Privacy Notice</h1>
              <div className="text-muted small">Republic Act No. 10173 - Data Privacy Act of 2012</div>
            </div>
          </div>
          <p>
            Welcome, <strong>{user?.firstName}</strong>. Before using the Student Portal, please read how the university handles your personal information.
          </p>
          {loading && <Loading />}
          <ErrorAlert error={error || submitError} />
          {data && <div className="privacy-text mb-3">{data.text}</div>}
          <div className="form-check mb-3">
            <input className="form-check-input" type="checkbox" id="ack" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <label className="form-check-label" htmlFor="ack">
              I have read and understood the Data Privacy Notice.
            </label>
          </div>
          <div className="d-flex gap-2">
            <button type="button" className="btn btn-primary" disabled={!checked || busy} onClick={accept}>
              {busy && <Spinner />}I Acknowledge
            </button>
            <button type="button" className="btn btn-outline-secondary" onClick={logout}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
