import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth, homeFor } from '../auth/AuthContext.jsx';
import { Spinner } from '../components/ui.jsx';

const DEFAULT_BRANDING = {
  institutionName: 'Carlos Hilado Memorial State University',
  institutionShortName: 'CHMSU',
  institutionAddress: 'Talisay City, Negros Occidental',
  registrarOffice: 'Office of the University Registrar',
  campuses: ['Talisay', 'Alijis', 'Fortune Towne', 'Binalbagan'],
  loginMaxAttempts: 5,
  loginLockMinutes: 15,
};

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [branding, setBranding] = useState(DEFAULT_BRANDING);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const notice = location.state?.message;

  useEffect(() => {
    api
      .get('/auth/branding')
      .then((b) => b && setBranding((cur) => ({ ...cur, ...b })))
      .catch(() => {});
  }, []);

  if (!loading && user) return <Navigate to={homeFor(user)} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const u = await login(email.trim(), password);
      if (!u) throw new Error('Sign-in failed. Please try again.');
      const from = location.state?.from;
      navigate(from && from !== '/login' ? from : homeFor(u), { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="d-flex align-items-center gap-3">
          <img src="/chmsu-logo.png" alt={`${branding.institutionShortName} seal`} className="login-logo" />
          <div>
            <div className="fw-semibold">{branding.institutionName}</div>
            <div className="small opacity-75">{branding.registrarOffice}</div>
          </div>
        </div>
        <div>
          <h1>Student Information and Records Management with Requirements Validation System</h1>
          <div className="rule" />
          <p className="lede">One workspace for student information, requirements review, and informed academic decisions.</p>
          <ul className="login-points">
            <li>
              <i className="bi bi-shield-check" aria-hidden="true" />
              <span>Checks every record against admission and enrollment requirements</span>
            </li>
            <li>
              <i className="bi bi-file-earmark-check" aria-hidden="true" />
              <span>Tracks each document from upload to registrar verification</span>
            </li>
            <li>
              <i className="bi bi-bar-chart-line" aria-hidden="true" />
              <span>Reports record completeness by program, campus and year level</span>
            </li>
          </ul>
        </div>
        <div className="foot">
          <div>{branding.institutionAddress}</div>
          {branding.campuses?.length > 0 && <div>Campuses: {branding.campuses.join(' · ')}</div>}
        </div>
      </section>

      <section className="login-form-wrap">
        <form className="login-card" onSubmit={submit} noValidate>
          <h2 className="fw-bold mb-2">Sign in</h2>
          <p className="text-muted mb-4">Use your institution-issued CHMSU account to open the records workspace.</p>
          {notice && !error && (
            <div className="alert alert-info d-flex gap-2">
              <i className="bi bi-info-circle" />
              <div>{notice}</div>
            </div>
          )}
          {error && (
            <div className="alert alert-danger d-flex gap-2" role="alert">
              <i className="bi bi-exclamation-circle" />
              <div>
                <strong>We couldn’t sign you in.</strong>
                <div>{error}</div>
              </div>
            </div>
          )}
          <div className="mb-3">
            <label className="form-label" htmlFor="email">
              Institutional email
            </label>
            <input id="email" type="email" className="form-control py-2" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@chmsu.edu.ph" required autoFocus />
          </div>
          <div className="mb-4">
            <label className="form-label" htmlFor="password">
              Password
            </label>
            <div className="input-group">
              <input id="password" type={show ? 'text' : 'password'} className="form-control py-2 border-end-0" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button type="button" className="input-group-text" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                <i className={`bi bi-eye${show ? '-slash' : ''}`} />
              </button>
            </div>
          </div>
          <button type="submit" className="btn btn-primary w-100" disabled={busy || !email || !password}>
            {busy && <Spinner />}
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <div className="login-note">
            <i className="bi bi-lock" aria-hidden="true" />
            <div>
              <strong className="d-block mb-1">For authorized university staff and students only</strong>
              Use a private device when reviewing personal records. Forgot your password? Ask the Registrar’s Office or the system administrator to reset it. Accounts lock for {branding.loginLockMinutes} minutes after {branding.loginMaxAttempts} failed attempts.
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
