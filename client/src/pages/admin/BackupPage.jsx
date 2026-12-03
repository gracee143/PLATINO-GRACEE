import { useRef, useState } from 'react';
import { api, download } from '../../api.js';
import { useAction, useFetch } from '../../hooks.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useLookups } from '../../components/LookupsContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, Spinner } from '../../components/ui.jsx';
import { bytes, fmtDateTime } from '../../lib/format.js';

export default function BackupPage() {
  const toast = useToast();
  const { refresh } = useAuth();
  const { reload: reloadLookups } = useLookups();
  const [busy, run] = useAction(toast);
  const status = useFetch('/admin/system-status');
  const [file, setFile] = useState(null);
  const [confirm, setConfirm] = useState('');
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);

  const backup = (format) =>
    run(() => download(`/admin/backup?format=${format}`), 'Backup downloaded. Store it in a protected location.')
      .then(() => status.reload(true))
      .catch(() => {});
  const restore = () =>
    run(() => api.upload('/admin/restore', file, { confirm }), 'Database restored from backup.')
      .then((r) => {
        setResult(r.counts);
        setFile(null);
        setConfirm('');
        if (fileRef.current) fileRef.current.value = '';
        status.reload(true);
        refresh();
        reloadLookups();
      })
      .catch(() => {});

  const st = status.data;

  return (
    <>
      <PageHeader title="Backup & Restore" icon="database-down" subtitle="Download a full copy of the database and restore it when needed." />
      {st && (
        <div className="card mb-3">
          <div className="card-header d-flex flex-wrap align-items-center justify-content-between gap-2">
            <span>System &amp; backup status</span>
            <span className="status-text pill tone-green">
              <i className="bi bi-check-lg" />
              Database healthy
            </span>
          </div>
          <div className="card-body">
            <div className="summary-tiles mb-3">
              <div className="summary-tile">
                <div className="small text-muted">Active records</div>
                <div className="big-figure mt-1">{st.counts.students}</div>
                <div className="small text-muted">{st.counts.archivedStudents} archived</div>
              </div>
              <div className="summary-tile">
                <div className="small text-muted">Uploaded files</div>
                <div className="big-figure mt-1">{st.uploads.files}</div>
                <div className="small text-muted">{bytes(st.uploads.totalBytes)} on disk</div>
              </div>
              <div className="summary-tile">
                <div className="small text-muted">Active rules / users</div>
                <div className="big-figure mt-1">
                  {st.counts.enabledRules} / {st.counts.users}
                </div>
                <div className="small text-muted">{st.counts.openFlags} open issue(s)</div>
              </div>
              <div className="summary-tile">
                <div className="small text-muted">Email delivery</div>
                <div className="big-figure mt-1" style={{ fontSize: '1.25rem' }}>
                  {st.emailMode === 'smtp' ? 'SMTP live' : 'Log fallback'}
                </div>
                <div className="small text-muted">
                  Timeout {st.sessionTimeoutMinutes} min · max upload {st.maxUploadMb} MB
                </div>
              </div>
            </div>
            <div className="small text-muted d-flex flex-wrap gap-3">
              <span>
                <strong>Last backup:</strong> {st.lastBackup ? `${fmtDateTime(st.lastBackup.at)} (${st.lastBackup.by})` : 'None recorded yet'}
              </span>
              {st.lastRestore && (
                <span>
                  <strong>Last restore:</strong> {fmtDateTime(st.lastRestore.at)} ({st.lastRestore.by})
                </span>
              )}
            </div>
          </div>
        </div>
      )}
      <div className="row g-3">
        <div className="col-lg-6">
          <div className="card h-100">
            <div className="card-header">
              <i className="bi bi-download me-2" />
              One-click backup
            </div>
            <div className="card-body">
              <p>Download all records, rules, accounts, flags and logs.</p>
              <div className="d-flex flex-wrap gap-2 mb-3">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => backup('json')}>
                  {busy ? <Spinner /> : <i className="bi bi-filetype-json me-1" />}
                  Download backup (JSON)
                </button>
                <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={() => backup('sql')}>
                  <i className="bi bi-filetype-sql me-1" />
                  Download SQL dump
                </button>
              </div>
              <ul className="small text-muted mb-0">
                <li>
                  <strong>JSON</strong> is the format used by the Restore function on this page and by <code>npm run restore</code>.
                </li>
                <li>
                  <strong>SQL dump</strong> contains the schema and INSERT statements, for loading into an empty PostgreSQL database with <code>psql &quot;$DATABASE_URL&quot; -f file.sql</code>.
                </li>
                <li>
                  Uploaded document files are stored in <code>server/uploads</code> and are not inside the database backup. Copy that folder together with the backup.
                </li>
                <li>Backups contain personal information. Keep them encrypted or in a restricted location (RA 10173).</li>
              </ul>
            </div>
          </div>
        </div>
        <div className="col-lg-6">
          <div className="card h-100 border-danger-subtle">
            <div className="card-header text-danger">
              <i className="bi bi-arrow-counterclockwise me-2" />
              Restore from backup
            </div>
            <div className="card-body">
              <div className="alert alert-danger small">
                Restoring <strong>replaces all current data</strong> with the contents of the backup file. Download a fresh backup first. If the restore fails, no changes are made.
              </div>
              <div className="mb-3">
                <label className="form-label">Backup file (.json)</label>
                <input ref={fileRef} type="file" accept=".json" className="form-control" onChange={(e) => setFile(e.target.files[0] || null)} />
              </div>
              <div className="mb-3">
                <label className="form-label">
                  Type <code>RESTORE</code> to confirm
                </label>
                <input className="form-control" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
              </div>
              <button type="button" className="btn btn-danger" disabled={busy || !file || confirm !== 'RESTORE'} onClick={restore}>
                {busy && <Spinner />}
                Restore database
              </button>
              {result && (
                <div className="alert alert-success small mt-3 mb-0">
                  Restore complete: {result.student} students, {result.user} accounts, {result.validationRule} rules, {result.validationFlag} flags, {result.auditLog} audit entries.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
