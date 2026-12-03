import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { timeAgo } from '../lib/format.js';

const ICON = { SUCCESS: 'check-circle-fill text-success', DANGER: 'exclamation-octagon-fill text-danger', WARNING: 'exclamation-triangle-fill text-warning', INFO: 'info-circle-fill text-info' };

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState({ unread: 0, latest: [] });
  const ref = useRef(null);
  const navigate = useNavigate();

  const load = useCallback(async () => {
    try {
      setData(await api.get('/notifications/unread-count', { background: true }));
    } catch {
      /* ignore: session handling is global */
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    window.addEventListener('sirms:notifications', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('sirms:notifications', onFocus);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const openItem = async (n) => {
    setOpen(false);
    if (!n.readAt) {
      await api.post(`/notifications/${n.id}/read`).catch(() => {});
      load();
    }
    if (n.link) navigate(n.link);
  };

  const readAll = async () => {
    await api.post('/notifications/read-all').catch(() => {});
    load();
  };

  return (
    <div className="position-relative" ref={ref}>
      <button type="button" className="btn bell-btn" aria-label={`Notifications (${data.unread} unread)`} onClick={() => setOpen((o) => !o)}>
        <i className="bi bi-bell" />
        {data.unread > 0 && <span className="count badge-count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="dropdown-menu dropdown-menu-end show shadow notif-menu p-0">
          <div className="d-flex align-items-center justify-content-between px-3 py-2 border-bottom">
            <strong>Notifications</strong>
            {data.unread > 0 && (
              <button type="button" className="btn btn-link btn-sm p-0" onClick={readAll}>
                Mark all as read
              </button>
            )}
          </div>
          <div className="notif-list">
            {data.latest.length === 0 && <div className="text-muted small p-3">No notifications yet.</div>}
            {data.latest.map((n) => (
              <button type="button" key={n.id} className={`dropdown-item notif-item ${n.readAt ? '' : 'unread'}`} onClick={() => openItem(n)}>
                <div className="d-flex gap-2">
                  <i className={`bi bi-${ICON[n.type] || ICON.INFO} mt-1`} />
                  <div className="min-w-0">
                    <div className="fw-semibold text-wrap">{n.title}</div>
                    <div className="small text-muted text-wrap notif-msg">{n.message}</div>
                    <div className="small text-muted">{timeAgo(n.createdAt)}</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
          <div className="border-top text-center py-2">
            <Link to="/notifications" className="small" onClick={() => setOpen(false)}>
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
