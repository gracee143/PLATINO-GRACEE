import { Fragment, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth, homeFor } from '../auth/AuthContext.jsx';

// ------------------------------------------------------------------ status labels (mockup style)

function StatusText({ tone, icon, label, pill, large, className = '' }) {
  return (
    <span className={`status-text tone-${tone} ${pill ? 'pill' : ''} ${large ? 'lg pill' : ''} ${className}`}>
      <i className={`bi bi-${icon}`} />
      {label}
    </span>
  );
}

const RECORD = {
  COMPLETE: ['green', 'check-lg', 'Complete'],
  INCOMPLETE: ['amber', 'clock', 'Incomplete'],
  FOR_VERIFICATION: ['blue', 'record-circle-fill', 'For Verification'],
  FLAGGED: ['red', 'exclamation-lg', 'Flagged'],
};
// Record and requirement statuses always use the same tinted pill, so they read
// as one family wherever they appear.
export function RecordStatusBadge({ status, large }) {
  const [tone, icon, label] = RECORD[status] || ['grey', 'question-circle', status || 'Unknown'];
  return <StatusText tone={tone} icon={icon} label={label} large={large} pill className="status-badge" />;
}

const REQ = {
  PENDING: ['amber', 'clock', 'Pending'],
  SUBMITTED: ['blue', 'record-circle-fill', 'Submitted'],
  VERIFIED: ['green', 'check-lg', 'Verified'],
  REJECTED: ['red', 'exclamation-lg', 'Rejected'],
};
export function RequirementBadge({ status }) {
  const [tone, icon, label] = REQ[status] || ['grey', 'question', status];
  return <StatusText tone={tone} icon={icon} label={label} pill />;
}

export function SeverityBadge({ severity }) {
  const map = { HIGH: ['red', 'exclamation-lg', 'High'], MEDIUM: ['amber', 'clock', 'Medium'], LOW: ['grey', 'dash', 'Low'] };
  const [tone, icon, label] = map[severity] || ['grey', 'dash', severity];
  return <StatusText tone={tone} icon={icon} label={label} />;
}

const OUTCOME = {
  PASS: ['green', 'check-lg', 'Pass'],
  FAIL: ['red', 'exclamation-lg', 'Fail'],
  UNKNOWN: ['amber', 'question-lg', 'Unknown'],
  NA: ['grey', 'dash', 'N/A'],
  ERROR: ['red', 'bug', 'Error'],
};
export function OutcomeBadge({ outcome }) {
  const [tone, icon, label] = OUTCOME[outcome] || ['grey', 'question', outcome];
  return <StatusText tone={tone} icon={icon} label={label} />;
}

export function EffectBadge({ effect }) {
  const map = {
    FLAGGED: ['red', 'Flags record'],
    INCOMPLETE: ['amber', 'Incomplete'],
    FOR_VERIFICATION: ['blue', 'For verification'],
    ADVISORY: ['grey', 'Advisory'],
  };
  const [tone, label] = map[effect] || ['grey', effect];
  return <span className={`status-text pill tone-${tone}`}>{label}</span>;
}

/** Shows a value or an explicit "Unknown" marker for missing data. */
export function Val({ children, unknownText = 'Unknown' }) {
  if (children === null || children === undefined || children === '') {
    return (
      <span className="text-unknown">
        <i className="bi bi-question-diamond me-1" />
        {unknownText}
      </span>
    );
  }
  return <>{children}</>;
}

// ------------------------------------------------------------------ layout helpers

export function PageHeader({ title, subtitle, icon, actions, children, crumb }) {
  const { user } = useAuth() || {};
  const root = user?.role === 'STUDENT' ? 'Student portal' : user?.role === 'FACULTY' ? 'Faculty' : 'Workspace';
  const trail = (crumb || (typeof title === 'string' ? title : '')).split(' / ').filter(Boolean);
  return (
    <div className="page-header mb-4">
      <nav className="crumb" aria-label="Breadcrumb">
        <Link to={homeFor(user)}>{root}</Link>
        {trail.map((part, i) => (
          <Fragment key={`${part}-${i}`}>
            <span className="crumb-sep" aria-hidden="true">
              /
            </span>
            <span aria-current={i === trail.length - 1 ? 'page' : undefined}>{part}</span>
          </Fragment>
        ))}
      </nav>
      <div className="d-flex flex-wrap align-items-start justify-content-between gap-3">
        <div className="min-w-0">
          <h1 className="mb-2 d-flex align-items-center gap-2">
            {icon && <i className={`bi bi-${icon}`} />}
            {title}
          </h1>
          {subtitle && <div className="text-muted">{subtitle}</div>}
          {children}
        </div>
        {actions && <div className="d-flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Loading({ text = 'Loading…', inline }) {
  if (inline) return <span className="spinner-border spinner-border-sm text-secondary" role="status" aria-label={text} />;
  return (
    <div className="d-flex align-items-center justify-content-center gap-2 py-5 text-muted">
      <span className="spinner-border spinner-border-sm" role="status" />
      {text}
    </div>
  );
}

export function ErrorAlert({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="alert alert-danger d-flex align-items-center gap-2">
      <i className="bi bi-exclamation-triangle-fill" />
      <div className="flex-grow-1">{error.message || String(error)}</div>
      {onRetry && (
        <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => onRetry()}>
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon = 'inbox', title, children }) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">
        <i className={`bi bi-${icon}`} />
      </div>
      <div className="empty-title">{title}</div>
      {children && <div className="small mt-1">{children}</div>}
    </div>
  );
}

const STAT_TONE = { success: 'green', warning: 'amber', info: 'blue', danger: 'red', chmsu: 'green' };
/**
 * KPI tile. `share` (0–100) draws a thin bar showing this figure's share of the whole.
 * Clickable tiles are reachable and operable from the keyboard.
 */
export function StatCard({ label, value, icon, variant = 'chmsu', hint, share, onClick }) {
  const tone = STAT_TONE[variant] || 'green';
  const onKeyDown = onClick
    ? (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }
    : undefined;
  return (
    <div
      className={`card stat-card h-100 ${onClick ? 'clickable' : ''}`}
      onClick={onClick}
      onKeyDown={onKeyDown}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      <div className="card-body">
        <div className="stat-top">
          <span className="stat-label">{label}</span>
          {icon && (
            <span className={`stat-icon tone-${tone}`} aria-hidden="true">
              <i className={`bi bi-${icon}`} />
            </span>
          )}
        </div>
        <div className="stat-value">{value ?? '—'}</div>
        {share !== undefined && (
          <div className={`stat-meter tone-${tone}`} aria-hidden="true">
            <span style={{ width: `${Math.max(0, Math.min(100, share))}%` }} />
          </div>
        )}
        <div className="stat-hint">{hint}</div>
      </div>
    </div>
  );
}

export function Pagination({ page, pages, total, onPage }) {
  if (!pages || pages <= 1) return total !== undefined ? <div className="small text-muted">{total} record(s)</div> : null;
  const items = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(pages, start + 4);
  for (let i = start; i <= end; i++) items.push(i);
  return (
    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2">
      <div className="small text-muted">
        {total} record(s) · page {page} of {pages}
      </div>
      <nav aria-label="Pagination">
        <ul className="pagination pagination-sm mb-0">
          <li className={`page-item ${page <= 1 ? 'disabled' : ''}`}>
            <button type="button" className="page-link" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous">
              <i className="bi bi-chevron-left" />
            </button>
          </li>
          {items.map((i) => (
            <li key={i} className={`page-item ${i === page ? 'active' : ''}`}>
              <button type="button" className="page-link" onClick={() => onPage(i)}>
                {i}
              </button>
            </li>
          ))}
          <li className={`page-item ${page >= pages ? 'disabled' : ''}`}>
            <button type="button" className="page-link" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next">
              <i className="bi bi-chevron-right" />
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}

// ------------------------------------------------------------------ modal

export function Modal({ show, title, onClose, children, footer, size, static: isStatic }) {
  useEffect(() => {
    if (!show) return undefined;
    const onKey = (e) => e.key === 'Escape' && !isStatic && onClose?.();
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [show, onClose, isStatic]);
  if (!show) return null;
  return (
    <>
      <div className="modal d-block" tabIndex={-1} role="dialog" aria-modal="true" onMouseDown={(e) => e.target === e.currentTarget && !isStatic && onClose?.()}>
        <div className={`modal-dialog modal-dialog-scrollable modal-dialog-centered ${size ? `modal-${size}` : ''}`}>
          <div className="modal-content">
            <div className="modal-header">
              <h5 className="modal-title">{title}</h5>
              <button type="button" className="btn-close" aria-label="Close" onClick={onClose} />
            </div>
            <div className="modal-body">{children}</div>
            {footer && <div className="modal-footer">{footer}</div>}
          </div>
        </div>
      </div>
      <div className="modal-backdrop show" />
    </>
  );
}

// ------------------------------------------------------------------ forms

export function Field({ label, error, help, required, children, className = 'mb-3' }) {
  return (
    <div className={className}>
      {label && (
        <label className="form-label">
          {label}
          {required && <span className="text-danger ms-1">*</span>}
        </label>
      )}
      {children}
      {error && <div className="invalid-feedback d-block">{error}</div>}
      {help && !error && <div className="form-text">{help}</div>}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true" />;
}

export function ProgressBar({ value, total, label }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  const variant = pct === 100 ? 'success' : pct >= 60 ? 'info' : 'warning';
  return (
    <div>
      <div className="d-flex justify-content-between small mb-1">
        <span>{label}</span>
        <span className="fw-semibold">
          {value} of {total} ({pct}%)
        </span>
      </div>
      <div className="progress" style={{ height: 10 }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`progress-bar bg-${variant}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
