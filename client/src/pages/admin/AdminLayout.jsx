import { Link, NavLink, Outlet } from 'react-router-dom';

const TABS = [
  { to: '/admin/users', label: 'Users & roles' },
  { to: '/admin/audit', label: 'Audit trail' },
  { to: '/admin/settings', label: 'Settings' },
  { to: '/admin/backup', label: 'Backup & restore' },
];

// The four administration screens share one "Access & audit" area with tabs.
// The area's breadcrumb sits above the tabs; each tab page then shows its title.
export default function AdminLayout() {
  return (
    <div className="admin-area">
      <nav className="crumb" aria-label="Breadcrumb">
        <Link to="/dashboard">Workspace</Link>
        <span className="crumb-sep" aria-hidden="true">
          /
        </span>
        <span aria-current="page">Access &amp; audit</span>
      </nav>
      <ul className="nav nav-tabs mb-4 flex-nowrap overflow-auto">
        {TABS.map((t) => (
          <li className="nav-item" key={t.to}>
            <NavLink to={t.to} className={({ isActive }) => `nav-link text-nowrap ${isActive ? 'active' : ''}`}>
              {t.label}
            </NavLink>
          </li>
        ))}
      </ul>
      <Outlet />
    </div>
  );
}
