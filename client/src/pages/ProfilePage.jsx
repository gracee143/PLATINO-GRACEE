import { useAuth } from '../auth/AuthContext.jsx';
import ChangePasswordForm from '../components/ChangePasswordForm.jsx';
import { PageHeader } from '../components/ui.jsx';
import { fmtDateTime } from '../lib/format.js';

const ROLE_LABEL = { ADMIN: 'System Administrator', REGISTRAR: 'Registrar Staff', FACULTY: 'Faculty', STUDENT: 'Student' };

export default function ProfilePage() {
  const { user, student, sessionTimeoutMinutes } = useAuth();
  return (
    <>
      <PageHeader title="My Account" icon="person-circle" />
      <div className="row g-3">
        <div className="col-lg-5">
          <div className="card">
            <div className="card-header">Account details</div>
            <div className="card-body">
              <dl className="kv mb-0">
                <dt>Name</dt>
                <dd>
                  {user.firstName} {user.lastName}
                </dd>
                <dt>Email (sign-in)</dt>
                <dd>{user.email}</dd>
                <dt>Role</dt>
                <dd>{ROLE_LABEL[user.role]}</dd>
                {student && (
                  <>
                    <dt>Student number</dt>
                    <dd>{student.studentNumber}</dd>
                  </>
                )}
                <dt>Last sign-in</dt>
                <dd>{user.lastLoginAt ? fmtDateTime(user.lastLoginAt) : 'First session'}</dd>
              </dl>
              <div className="small text-muted">
                <i className="bi bi-shield-lock me-1" />
                For your security you are signed out after {sessionTimeoutMinutes} minutes of inactivity.
              </div>
            </div>
          </div>
        </div>
        <div className="col-lg-7">
          <div className="card">
            <div className="card-header">Change password</div>
            <div className="card-body">
              <ChangePasswordForm />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
