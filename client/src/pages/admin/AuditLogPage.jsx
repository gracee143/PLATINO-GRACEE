import { Fragment, useState } from 'react';
import { download, qs } from '../../api.js';
import { useFetch, useDebounced, useAction } from '../../hooks.js';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, Pagination, Loading, ErrorAlert, EmptyState, Spinner } from '../../components/ui.jsx';
import { fmtDateTime } from '../../lib/format.js';

const variant = (a) => (/FAILED|LOCKED|BLOCKED|DELETE|ARCHIVE|DEACTIVATED|REJECTED/.test(a) ? 'danger' : /LOGIN|LOGOUT|PRIVACY|PASSWORD/.test(a) ? 'info' : /RULE|REQUIREMENT_|SETTINGS|PROGRAM|CAMPUS|BACKUP/.test(a) ? 'warning' : 'secondary');

export default function AuditLogPage() {
  const toast = useToast();
  const [f, setF] = useState({ action: '', entityType: '', search: '', from: '', to: '', page: 1 });
  const search = useDebounced(f.search);
  const { data, loading, error, reload } = useFetch(`/admin/audit${qs({ ...f, search })}`);
  const actions = useFetch('/admin/audit/actions');
  const [busy, run] = useAction(toast);
  const [openId, setOpenId] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, page: 1 }));
  const exportCsv = () => run(() => download(`/admin/audit/export${qs({ ...f, search, page: '' })}`), 'Audit log exported to CSV.').catch(() => {});

  return (
    <>
      <PageHeader
        title="Audit Log"
        icon="journal-text"
        subtitle="Sign-in attempts, record changes, status changes, rule changes, document views and exports."
        actions={
          <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={exportCsv}>
            {busy ? <Spinner /> : <i className="bi bi-filetype-csv me-1" />}
            Export CSV
          </button>
        }
      />
      <div className="card mb-3">
        <div className="card-body filter-bar">
          <div className="row g-2">
            <div className="col-md-3">
              <input className="form-control" placeholder="Search description" value={f.search} onChange={set('search')} />
            </div>
            <div className="col-md-3">
              <select className="form-select" value={f.action} onChange={set('action')} aria-label="Action">
                <option value="">All actions</option>
                {actions.data?.map((a) => (
                  <option key={a.action} value={a.action}>
                    {a.action} ({a.count})
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              <select className="form-select" value={f.entityType} onChange={set('entityType')} aria-label="Entity">
                <option value="">All entities</option>
                {['Student', 'User', 'ValidationRule', 'Requirement', 'ValidationRun', 'Setting', 'Program', 'Campus', 'Report', 'AuditLog'].map((e) => (
                  <option key={e}>{e}</option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              <input type="date" className="form-control" value={f.from} onChange={set('from')} aria-label="From date" />
            </div>
            <div className="col-md-2">
              <input type="date" className="form-control" value={f.to} onChange={set('to')} aria-label="To date" />
            </div>
          </div>
        </div>
      </div>
      <ErrorAlert error={error} onRetry={reload} />
      <div className="card">
        <div className="table-responsive">
          <table className="table table-sm align-middle mb-0">
            <thead>
              <tr>
                <th>When</th>
                <th>User</th>
                <th>Action</th>
                <th>Description</th>
                <th>IP</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {loading && !data && (
                <tr>
                  <td colSpan={6}>
                    <Loading />
                  </td>
                </tr>
              )}
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState title="No audit entries match these filters" />
                  </td>
                </tr>
              )}
              {data?.items.map((l) => (
                <Fragment key={l.id}>
                  <tr>
                    <td className="text-nowrap small">{fmtDateTime(l.createdAt)}</td>
                    <td className="small">
                      {l.user}
                      {l.role && <div className="text-muted">{l.role}</div>}
                    </td>
                    <td>
                      <span className={`badge text-bg-${variant(l.action)}`}>{l.action}</span>
                    </td>
                    <td className="small">{l.summary}</td>
                    <td className="small text-muted">{l.ip}</td>
                    <td>
                      {l.details && (
                        <button type="button" className="btn btn-sm btn-link p-0" onClick={() => setOpenId(openId === l.id ? null : l.id)}>
                          {openId === l.id ? 'Hide' : 'Details'}
                        </button>
                      )}
                    </td>
                  </tr>
                  {openId === l.id && (
                    <tr>
                      <td colSpan={6} className="bg-light">
                        {l.details.changes?.length ? (
                          <ul className="small mb-0">
                            {l.details.changes.map((c) => (
                              <li key={c.field}>
                                <strong>{c.label}:</strong> {String(c.from ?? 'Unknown')} <i className="bi bi-arrow-right" /> {String(c.to ?? 'Unknown')}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <pre className="small mb-0" style={{ whiteSpace: 'pre-wrap' }}>
                            {JSON.stringify(l.details, null, 2)}
                          </pre>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {data && (
          <div className="card-footer bg-white">
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={(p) => setF({ ...f, page: p })} />
          </div>
        )}
      </div>
    </>
  );
}
