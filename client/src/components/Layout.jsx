import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import NotificationBell from './NotificationBell.jsx';

const ROLE_LABEL = { ADMIN: 'Administrator', REGISTRAR: 'Registrar', FACULTY: 'Faculty', STUDENT: 'Student' };
const AREA = { ADMIN: 'Administration', REGISTRAR: 'Registrar’s Office', FACULTY: 'Faculty view', STUDENT: 'Student portal' };

const NAV = {
  staff: [
    { section: 'Academic operations' },
    { to: '/dashboard', icon: 'grid', label: 'Overview', tab: 'Overview' },
    { to: '/students', icon: 'people', label: 'Student records', tab: 'Records' },
    { to: '/validation', icon: 'list-check', label: 'Validation', tab: 'Validation' },
    { to: '/duplicates', icon: 'intersect', label: 'Duplicate review' },
    { to: '/verification', icon: 'files', label: 'Document verification', tab: 'Documents' },
    { to: '/requirements', icon: 'card-checklist', label: 'Requirements checklist' },
    { to: '/rules', icon: 'book', label: 'Rule catalogue' },
    { to: '/reports', icon: 'bar-chart-line', label: 'Reports' },
  ],
  admin: [
    { section: 'Administration' },
    { to: '/admin', icon: 'shield-lock', label: 'Access & audit' },
  ],
  faculty: [
    { section: 'Faculty' },
    { to: '/faculty', icon: 'people', label: 'My students', end: true, tab: 'Students' },
  ],
  student: [
    { section: 'Student portal' },
    { to: '/portal/profile', icon: 'person', label: 'Personal profile', tab: 'Profile' },
    { to: '/portal', icon: 'files', label: 'My requirements', end: true, tab: 'Requirements' },
  ],
  common: [
    { to: '/notifications', icon: 'bell', label: 'Notifications' },
    { to: '/profile', icon: 'person-circle', label: 'My account' },
  ],
};

function navFor(role) {
  if (role === 'ADMIN') return [...NAV.staff, ...NAV.admin, { section: 'Account' }, ...NAV.common];
  if (role === 'REGISTRAR') return [...NAV.staff, { section: 'Account' }, ...NAV.common];
  if (role === 'FACULTY') return [...NAV.faculty, ...NAV.common];
  return [...NAV.student, ...NAV.common];
}

// Phone layout: the main destinations sit in a bottom tab bar; "More" opens the full menu.
function tabsFor(role) {
  const primary = navFor(role).filter((i) => i.tab);
  if (role === 'ADMIN' || role === 'REGISTRAR') return primary;
  return [...primary, { to: '/notifications', icon: 'bell', tab: 'Alerts' }];
}

const initials = (u) => `${u?.firstName?.[0] || ''}${u?.lastName?.[0] || ''}`.toUpperCase();

const COLLAPSE_KEY = 'sirms:sidebar-collapsed';
function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

export default function Layout() {
  const { user, settings, student, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* preference just won't be remembered */
      }
      return !c;
    });
  const menuRef = useRef(null);
  const location = useLocation();

  useEffect(() => setSidebarOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (e) => menuRef.current && !menuRef.current.contains(e.target) && setMenuOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  return (
    <div className={`app-shell ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Main navigation">
        <Link to="/" className="brand">
          <div className="brand-head">
            <img src="/chmsu-logo.png" alt={`${settings?.institutionShortName || 'CHMSU'} seal`} className="brand-logo" />
            <div className="brand-meta">
              <div className="brand-short">{settings?.institutionShortName || 'CHMSU'}</div>
              <div className="brand-name">{settings?.registrarOffice || 'Office of the University Registrar'}</div>
            </div>
          </div>
          <div className="brand-sub">Student records workspace</div>
        </Link>
        <nav>
          {navFor(user.role).map((item, i) =>
            item.section ? (
              <div key={`s${i}`} className="nav-section">
                {item.section}
              </div>
            ) : (
              <NavLink key={item.to} to={item.to} end={item.end} title={item.label} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <i className={`bi bi-${item.icon}`} />
                <span>{item.label}</span>
              </NavLink>
            ),
          )}
        </nav>
        <div className="sidebar-footer">
          <i className="bi bi-shield-lock me-1" />
          Personal data is protected under RA 10173
        </div>
      </aside>
      {sidebarOpen && <div className="sidebar-backdrop d-lg-none" onClick={() => setSidebarOpen(false)} />}

      <div className="main">
        <header className="topbar">
          <button type="button" className="btn btn-outline-secondary icon-btn d-lg-none" aria-label="Open menu" onClick={() => setSidebarOpen(true)}>
            <i className="bi bi-list" />
          </button>
          <button
            type="button"
            className="btn btn-outline-secondary icon-btn d-none d-lg-inline-grid collapse-btn"
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
            aria-pressed={collapsed}
            title={collapsed ? 'Expand menu' : 'Collapse menu'}
            onClick={toggleCollapsed}
          >
            <i className={`bi bi-layout-sidebar${collapsed ? '-inset' : ''}`} />
          </button>
          <div className="topbar-title">
            <span className="topbar-area">{AREA[user.role]}</span>
            {settings?.activeAcademicYear && (
              <span className="term-chip d-none d-sm-inline-flex" title="Active academic term">
                <i className="bi bi-calendar3" aria-hidden="true" />
                A.Y. {settings.activeAcademicYear} · {settings.activeSemester}
              </span>
            )}
          </div>
          <div className="ms-auto d-flex align-items-center gap-2">
            <NotificationBell />
            <div className="position-relative" ref={menuRef}>
              <button
                type="button"
                className="btn d-flex align-items-center gap-2 user-btn"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Account menu"
                onClick={() => setMenuOpen((o) => !o)}
              >
                <span className="avatar" aria-hidden="true">
                  {initials(user) || <i className="bi bi-person" />}
                </span>
                <span className="d-none d-sm-block text-start lh-sm">
                  <span className="d-block fw-semibold" style={{ fontSize: '.85rem' }}>
                    {user.firstName} {user.lastName}
                  </span>
                  <span className="d-block text-muted" style={{ fontSize: '.75rem' }}>
                    {ROLE_LABEL[user.role]}
                    {student ? ` · ${student.studentNumber}` : ''}
                  </span>
                </span>
                <i className="bi bi-chevron-down small ms-2 d-none d-sm-inline" />
              </button>
              {menuOpen && (
                <div className="dropdown-menu dropdown-menu-end show p-2" role="menu" style={{ right: 0, left: 'auto', top: 'calc(100% + 10px)', minWidth: 240 }}>
                  <div className="px-2 pt-1 fw-semibold">
                    {user.firstName} {user.lastName}
                  </div>
                  <div className="px-2 pb-2 small text-muted">{user.email}</div>
                  <div className="dropdown-divider" />
                  <Link className="dropdown-item rounded" to="/profile" onClick={() => setMenuOpen(false)}>
                    My account
                  </Link>
                  <Link className="dropdown-item rounded" to="/notifications" onClick={() => setMenuOpen(false)}>
                    Notifications
                  </Link>
                  <div className="dropdown-divider" />
                  <button type="button" className="dropdown-item rounded text-danger" onClick={logout}>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="content">
          <Outlet />
        </main>
        <nav className="bottom-tabs d-lg-none no-print" aria-label="Quick navigation">
          {tabsFor(user.role).map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `bottom-tab ${isActive ? 'active' : ''}`}>
              <i className={`bi bi-${item.icon}`} />
              <span>{item.tab}</span>
            </NavLink>
          ))}
          <button type="button" className={`bottom-tab ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(true)}>
            <i className="bi bi-three-dots" />
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
