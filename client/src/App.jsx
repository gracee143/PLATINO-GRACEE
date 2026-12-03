import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth, homeFor } from './auth/AuthContext.jsx';
import { LookupsProvider } from './components/LookupsContext.jsx';
import Layout from './components/Layout.jsx';
import { Loading } from './components/ui.jsx';
import LoginPage from './pages/LoginPage.jsx';

const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage.jsx'));
const PrivacyNoticePage = lazy(() => import('./pages/PrivacyNoticePage.jsx'));
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const StudentsPage = lazy(() => import('./pages/students/StudentsPage.jsx'));
const StudentFormPage = lazy(() => import('./pages/students/StudentFormPage.jsx'));
const StudentDetailPage = lazy(() => import('./pages/students/StudentDetailPage.jsx'));
const ImportPage = lazy(() => import('./pages/students/ImportPage.jsx'));
const ValidationPage = lazy(() => import('./pages/ValidationPage.jsx'));
const DuplicatesPage = lazy(() => import('./pages/DuplicatesPage.jsx'));
const VerificationPage = lazy(() => import('./pages/VerificationPage.jsx'));
const ReportsPage = lazy(() => import('./pages/ReportsPage.jsx'));
const RulesPage = lazy(() => import('./pages/RulesPage.jsx'));
const RequirementsPage = lazy(() => import('./pages/RequirementsPage.jsx'));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout.jsx'));
const UsersPage = lazy(() => import('./pages/admin/UsersPage.jsx'));
const AuditLogPage = lazy(() => import('./pages/admin/AuditLogPage.jsx'));
const SettingsPage = lazy(() => import('./pages/admin/SettingsPage.jsx'));
const BackupPage = lazy(() => import('./pages/admin/BackupPage.jsx'));
const FacultyStudentsPage = lazy(() => import('./pages/faculty/FacultyStudentsPage.jsx'));
const FacultyStudentDetail = lazy(() => import('./pages/faculty/FacultyStudentDetail.jsx'));
const PortalDashboard = lazy(() => import('./pages/portal/PortalDashboard.jsx'));
const PortalProfile = lazy(() => import('./pages/portal/PortalProfile.jsx'));
const SubmitRequirementPage = lazy(() => import('./pages/portal/SubmitRequirementPage.jsx'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage.jsx'));
const ProfilePage = lazy(() => import('./pages/ProfilePage.jsx'));

const STAFF = ['ADMIN', 'REGISTRAR'];

function RequireAuth({ roles, children, skipOnboarding }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading text="Loading your session…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!skipOnboarding) {
    if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
    if (user.role === 'STUDENT' && !user.privacyAcceptedAt) return <Navigate to="/privacy" replace />;
  }
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  return children;
}

function Home() {
  const { user } = useAuth();
  return <Navigate to={homeFor(user)} replace />;
}

function NotFound() {
  return (
    <div className="text-center py-5">
      <div className="display-5 fw-bold text-chmsu">404</div>
      <p className="text-muted">The page you are looking for does not exist.</p>
    </div>
  );
}

export default function App() {
  const staff = (el) => <RequireAuth roles={STAFF}>{el}</RequireAuth>;
  const admin = (el) => <RequireAuth roles={['ADMIN']}>{el}</RequireAuth>;
  return (
    <LookupsProvider>
      <Suspense fallback={<Loading text="Loading…" />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/change-password"
            element={
              <RequireAuth skipOnboarding>
                <ChangePasswordPage />
              </RequireAuth>
            }
          />
          <Route
            path="/privacy"
            element={
              <RequireAuth skipOnboarding>
                <PrivacyNoticePage />
              </RequireAuth>
            }
          />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route index element={<Home />} />
            <Route path="dashboard" element={staff(<DashboardPage />)} />
            <Route path="students" element={staff(<StudentsPage />)} />
            <Route path="students/new" element={staff(<StudentFormPage />)} />
            <Route path="students/import" element={staff(<ImportPage />)} />
            <Route path="students/:id" element={staff(<StudentDetailPage />)} />
            <Route path="students/:id/edit" element={staff(<StudentFormPage />)} />
            <Route path="validation" element={staff(<ValidationPage />)} />
            <Route path="duplicates" element={staff(<DuplicatesPage />)} />
            <Route path="verification" element={staff(<VerificationPage />)} />
            <Route path="reports" element={staff(<ReportsPage />)} />
            <Route path="rules" element={staff(<RulesPage />)} />
            <Route path="requirements" element={staff(<RequirementsPage />)} />
            <Route path="admin" element={admin(<AdminLayout />)}>
              <Route index element={<Navigate to="users" replace />} />
              <Route path="users" element={<UsersPage />} />
              <Route path="audit" element={<AuditLogPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="backup" element={<BackupPage />} />
            </Route>
            <Route path="faculty" element={<RequireAuth roles={['FACULTY']}><FacultyStudentsPage /></RequireAuth>} />
            <Route path="faculty/students/:id" element={<RequireAuth roles={['FACULTY']}><FacultyStudentDetail /></RequireAuth>} />
            <Route path="portal" element={<RequireAuth roles={['STUDENT']}><PortalDashboard /></RequireAuth>} />
            <Route path="portal/requirements/:id/submit" element={<RequireAuth roles={['STUDENT']}><SubmitRequirementPage /></RequireAuth>} />
            <Route path="portal/profile" element={<RequireAuth roles={['STUDENT']}><PortalProfile /></RequireAuth>} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </Suspense>
    </LookupsProvider>
  );
}
