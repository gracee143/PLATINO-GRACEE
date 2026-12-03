import { useState } from 'react';
import { api } from '../api.js';
import { useToast } from './Toast.jsx';
import { Field, Spinner } from './ui.jsx';

export default function ChangePasswordForm({ onDone }) {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const checks = [
    [form.newPassword.length >= 8, 'At least 8 characters'],
    [/[A-Z]/.test(form.newPassword) && /[a-z]/.test(form.newPassword), 'Upper- and lower-case letters'],
    [/\d/.test(form.newPassword), 'At least one number'],
    [form.newPassword && form.newPassword === form.confirm, 'Passwords match'],
  ];

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!checks.every(([ok]) => ok)) {
      setError('Please meet all password requirements.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/auth/change-password', { currentPassword: form.currentPassword, newPassword: form.newPassword });
      toast.success('Your password has been changed.');
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      {error && <div className="alert alert-danger py-2 small">{error}</div>}
      <Field label="Current password" required>
        <input type="password" className="form-control" autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} />
      </Field>
      <Field label="New password" required>
        <input type="password" className="form-control" autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} />
      </Field>
      <Field label="Confirm new password" required>
        <input type="password" className="form-control" autoComplete="new-password" value={form.confirm} onChange={set('confirm')} />
      </Field>
      <ul className="list-unstyled small mb-3">
        {checks.map(([ok, label]) => (
          <li key={label} className={ok ? 'text-success' : 'text-muted'}>
            <i className={`bi bi-${ok ? 'check-circle-fill' : 'circle'} me-1`} />
            {label}
          </li>
        ))}
      </ul>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy && <Spinner />}
        Change password
      </button>
    </form>
  );
}
