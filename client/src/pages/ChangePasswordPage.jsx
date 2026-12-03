import { useNavigate } from 'react-router-dom';
import { useAuth, homeFor } from '../auth/AuthContext.jsx';
import ChangePasswordForm from '../components/ChangePasswordForm.jsx';

export default function ChangePasswordPage() {
  const { user, refresh, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="min-vh-100 d-flex align-items-center justify-content-center p-3" style={{ background: '#f3f6f4' }}>
      <div className="card shadow-sm" style={{ maxWidth: 460, width: '100%' }}>
        <div className="card-body p-4">
          <h1 className="h4 mb-1">
            <i className="bi bi-key text-chmsu me-2" />
            Set a new password
          </h1>
          <p className="text-muted">
            {user?.mustChangePassword
              ? 'Your account uses a temporary password. Choose a new password to continue.'
              : 'Change your account password.'}
          </p>
          <ChangePasswordForm
            onDone={async () => {
              const u = await refresh();
              navigate(homeFor(u), { replace: true });
            }}
          />
          <button type="button" className="btn btn-link px-0 mt-2" onClick={logout}>
            Sign out instead
          </button>
        </div>
      </div>
    </div>
  );
}
