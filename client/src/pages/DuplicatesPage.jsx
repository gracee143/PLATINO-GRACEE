import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useFetch, useAction } from '../hooks.js';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Loading, ErrorAlert, EmptyState, Modal, Field, RecordStatusBadge, Spinner, Val } from '../components/ui.jsx';
import { fmtDate } from '../lib/format.js';

const ROWS = [
  ['Student number', (s) => s.studentNumber],
  ['Last name', (s) => s.lastName],
  ['First name', (s) => s.firstName],
  ['Middle name', (s) => s.middleName],
  ['Birthdate', (s) => s.birthdate],
  ['Sex', (s) => s.sex],
  ['Mobile number', (s) => s.contactNumber],
  ['Email', (s) => s.email],
  ['Address', (s) => [s.barangay, s.city, s.province].filter(Boolean).join(', ')],
  ['Guardian', (s) => s.guardianName],
  ['Program', (s) => s.program?.code],
  ['Year / Section', (s) => [s.yearLevel, s.section].filter(Boolean).join(' / ')],
  ['Campus', (s) => s.campus?.name],
  ['Enrollment type', (s) => s.enrollmentTypeLabel],
  ['Enrollment status', (s) => s.enrollmentStatusLabel],
  ['Required docs verified', (s) => `${s.progress.requiredVerified} of ${s.progress.requiredTotal}`],
  ['Portal account', (s) => (s.hasAccount ? 'Yes' : 'No')],
  ['Record created', (s) => fmtDate(s.createdAt)],
];

export default function DuplicatesPage() {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/validation/duplicates');
  const [busy, run] = useAction(toast);
  const [action, setAction] = useState(null); // { type: 'merge' | 'not', pair, primary }
  const [note, setNote] = useState('');

  const close = () => {
    setAction(null);
    setNote('');
  };
  const confirm = () => {
    const { type, pair, primary } = action;
    const p =
      type === 'not'
        ? run(() => api.post('/validation/duplicates/not-duplicate', { aId: pair.a.id, bId: pair.b.id, note }), 'Marked as not duplicates. Both flags were cleared.')
        : run(
            () => api.post('/validation/duplicates/merge', { primaryId: primary.id, secondaryId: primary.id === pair.a.id ? pair.b.id : pair.a.id, note }),
            (r) => `Records merged. ${r.filledFields.length} empty field(s) filled and ${r.movedRequirements.length} requirement(s) carried over.`,
          );
    p.then(() => {
      close();
      reload(true);
    }).catch(() => {});
  };

  return (
    <>
      <PageHeader
        title="Duplicate Review"
        icon="intersect"
        subtitle="Pairs of records the duplicate rules believe may be the same student. Compare side by side, then merge or clear them."
        actions={
          <Link to="/reports?report=duplicates" className="btn btn-outline-primary">
            <i className="bi bi-file-earmark-pdf me-1" />
            Printable report
          </Link>
        }
      />
      <ErrorAlert error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data?.length === 0 && (
        <div className="card">
          <EmptyState icon="patch-check" title="No duplicate candidates to review">
            New candidates appear here automatically when validation detects them.
          </EmptyState>
        </div>
      )}
      {data?.map((pair) => (
        <div className="card mb-3" key={pair.key} id={`pair-${pair.key}`}>
          <div className="card-header d-flex flex-wrap align-items-center gap-2">
            <span className="me-auto min-w-0 text-break">
              {pair.a.fullName} <i className="bi bi-arrow-left-right mx-1 text-muted" /> {pair.b.fullName}
            </span>
            {pair.rules.map((r) => (
              <span key={r.code} className="badge text-bg-danger text-wrap" title={r.name}>
                {r.code} {r.name}
              </span>
            ))}
            <span className="small text-muted">detected {fmtDate(pair.detectedAt)}</span>
          </div>
          <div className="table-responsive">
            <table className="table table-sm compare-table mb-0">
              <thead>
                <tr>
                  <th style={{ width: '22%' }}>Field</th>
                  {[pair.a, pair.b].map((s, i) => (
                    <th key={s.id} style={{ width: '39%' }}>
                      Record {i ? 'B' : 'A'} · <Link to={`/students/${s.id}`}>{s.studentNumber}</Link> <RecordStatusBadge status={s.recordStatus} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([label, get]) => {
                  const va = get(pair.a);
                  const vb = get(pair.b);
                  const diff = String(va ?? '').trim().toLowerCase() !== String(vb ?? '').trim().toLowerCase();
                  return (
                    <tr key={label}>
                      <td className="text-muted">{label}</td>
                      <td className={diff ? 'diff' : ''}>
                        <Val>{va}</Val>
                      </td>
                      <td className={diff ? 'diff' : ''}>
                        <Val>{vb}</Val>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="card-footer bg-white d-flex flex-wrap gap-2 align-items-center">
            <span className="small text-muted me-auto">Highlighted rows differ between the two records.</span>
            <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => setAction({ type: 'merge', pair, primary: pair.a })}>
              <i className="bi bi-union me-1" />
              Merge, keep A
            </button>
            <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => setAction({ type: 'merge', pair, primary: pair.b })}>
              <i className="bi bi-union me-1" />
              Merge, keep B
            </button>
            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setAction({ type: 'not', pair })}>
              <i className="bi bi-slash-circle me-1" />
              Not a duplicate
            </button>
          </div>
        </div>
      ))}

      <Modal
        show={!!action}
        title={action?.type === 'merge' ? 'Merge records' : 'Mark as not a duplicate'}
        onClose={close}
        footer={
          <>
            <button type="button" className="btn btn-outline-secondary" onClick={close}>
              Cancel
            </button>
            <button type="button" className={`btn btn-${action?.type === 'merge' ? 'danger' : 'primary'}`} disabled={busy} onClick={confirm}>
              {busy && <Spinner />}
              {action?.type === 'merge' ? 'Merge records' : 'Confirm'}
            </button>
          </>
        }
      >
        {action?.type === 'merge' && (
          <div className="alert alert-warning small">
            <strong>
              {action.primary.studentNumber} ({action.primary.fullName})
            </strong>{' '}
            will be kept. Its empty fields are filled from the other record, verified documents are carried over, and the other record is archived (it can be restored from Archived records).
          </div>
        )}
        {action?.type === 'not' && <p className="small">Both records stay active and these two will no longer be flagged against each other.</p>}
        <Field label="Note (kept in the audit trail)">
          <textarea className="form-control" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={action?.type === 'not' ? 'e.g. Twins; verified with PSA birth certificates' : 'e.g. Same person registered twice'} />
        </Field>
      </Modal>
    </>
  );
}
