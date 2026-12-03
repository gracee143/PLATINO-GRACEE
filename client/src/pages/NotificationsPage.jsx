import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useFetch } from '../hooks.js';
import { PageHeader, Pagination, Loading, ErrorAlert, EmptyState } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { fmtDateTime } from '../lib/format.js';

const ICON = { SUCCESS: 'check-circle-fill text-success', DANGER: 'exclamation-octagon-fill text-danger', WARNING: 'exclamation-triangle-fill text-warning', INFO: 'info-circle-fill text-info' };

export default function NotificationsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [f, setF] = useState({ unreadOnly: '', page: 1 });
  const { data, loading, error, reload } = useFetch(`/notifications${qs({ ...f, pageSize: 15 })}`);
  const changed = () => {
    reload(true);
    window.dispatchEvent(new Event('sirms:notifications'));
  };
  const open = async (n) => {
    if (!n.readAt) await api.post(`/notifications/${n.id}/read`).catch(() => {});
    changed();
    if (n.link) navigate(n.link);
  };
  return (
    <>
      <PageHeader
        title="Notifications"
        icon="bell"
        subtitle={data ? `${data.unread} unread` : ''}
        actions={
          <>
            <div className="form-check form-switch align-self-center me-2">
              <input className="form-check-input" type="checkbox" id="unread" checked={f.unreadOnly === '1'} onChange={(e) => setF({ unreadOnly: e.target.checked ? '1' : '', page: 1 })} />
              <label className="form-check-label" htmlFor="unread">
                Unread only
              </label>
            </div>
            <button
              type="button"
              className="btn btn-outline-primary"
              disabled={!data?.unread}
              onClick={() => api.post('/notifications/read-all').then(changed).catch((e) => toast.error(e.message || 'Could not update notifications.'))}
            >
              <i className="bi bi-check2-all me-1" />
              Mark all as read
            </button>
          </>
        }
      />
      <ErrorAlert error={error} onRetry={reload} />
      <div className="card">
        {loading && !data && <Loading />}
        {data?.items.length === 0 && <EmptyState icon="bell-slash" title="No notifications" />}
        <div className="list-group list-group-flush">
          {data?.items.map((n) => (
            <button type="button" key={n.id} className={`list-group-item list-group-item-action ${n.readAt ? '' : 'bg-chmsu-subtle'}`} onClick={() => open(n)}>
              <div className="d-flex gap-3">
                <i className={`bi bi-${ICON[n.type] || ICON.INFO} fs-5`} />
                <div className="flex-grow-1 min-w-0">
                  <div className="d-flex justify-content-between gap-2">
                    <span className={n.readAt ? '' : 'fw-bold'}>{n.title}</span>
                    <span className="small text-muted text-nowrap">{fmtDateTime(n.createdAt)}</span>
                  </div>
                  <div className="small text-muted" style={{ whiteSpace: 'pre-line' }}>
                    {n.message}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
        {data && data.pages > 1 && (
          <div className="card-footer bg-white">
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={(p) => setF({ ...f, page: p })} />
          </div>
        )}
      </div>
    </>
  );
}
