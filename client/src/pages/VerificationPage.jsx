import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, openDocument, qs } from '../api.js';
import { useFetch, useAction, useDebounced } from '../hooks.js';
import { useLookups } from '../components/LookupsContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Loading, ErrorAlert, EmptyState, RequirementBadge, RecordStatusBadge, Spinner } from '../components/ui.jsx';
import { fmtDateTime, bytes } from '../lib/format.js';

const CHECKS = ['Correct student and requirement', 'Legible and complete file', 'Details match source record'];

export default function VerificationPage() {
  const toast = useToast();
  const { lookups } = useLookups();
  const [order, setOrder] = useState('oldest');
  const [programId, setProgramId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search);
  const { data, loading, error, reload } = useFetch(
    `/student-requirements/queue${qs({ order, programId, campusId, search: debouncedSearch })}`,
  );
  const [selectedId, setSelectedId] = useState(null);
  const [note, setNote] = useState('');
  const [checks, setChecks] = useState({});
  const [busy, run] = useAction(toast);

  const items = data || [];
  const current = items.find((i) => i.id === selectedId) || items[0] || null;
  const hasFilters = !!(programId || campusId || search.trim());

  useEffect(() => {
    setNote('');
    setChecks({});
  }, [current?.id]);

  const next = () => {
    const idx = items.findIndex((i) => i.id === current?.id);
    if (items.length > 1) setSelectedId(items[(idx + 1) % items.length].id);
  };
  const decide = (kind) => {
    const id = current.id;
    const idx = items.findIndex((i) => i.id === id);
    const following = items[idx + 1]?.id || items[idx - 1]?.id || null;
    const call =
      kind === 'verify'
        ? () => api.post(`/student-requirements/${id}/verify`, { remarks: note || null })
        : () => api.post(`/student-requirements/${id}/reject`, { reason: note });
    run(call, kind === 'verify' ? `${current.requirement.name} verified. The student has been notified.` : `${current.requirement.name} rejected. The student has been notified.`)
      .then(() => {
        setSelectedId(following);
        reload(true);
        window.dispatchEvent(new Event('sirms:notifications'));
      })
      .catch(() => {});
  };

  return (
    <>
      <PageHeader
        title="Document verification"
        crumb={current ? `Document verification / ${current.student.studentNumber}` : 'Document verification'}
        subtitle="A submitted file is not a verified requirement. Review clarity, identity, and document type."
        actions={
          <button type="button" className="btn btn-outline-secondary" onClick={next} disabled={items.length < 2}>
            <i className="bi bi-arrow-right me-2" />
            Next submission
          </button>
        }
      />
      <ErrorAlert error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && data.length === 0 && !hasFilters && (
        <div className="card">
          <EmptyState icon="patch-check" title="No documents are waiting for verification">
            New student uploads appear here automatically.
          </EmptyState>
        </div>
      )}
      {data && (data.length > 0 || hasFilters) && (
        <div className="row g-3">
          <div className="col-lg-3">
            <div className="card">
              <div className="card-header">
                Review queue
                <div className="small text-muted fw-normal">{items.length} document(s) For Verification</div>
              </div>
              <div className="card-body">
                <select className="form-select mb-2" value={order} onChange={(e) => setOrder(e.target.value)} aria-label="Sort order">
                  <option value="oldest">Oldest first</option>
                  <option value="newest">Newest first</option>
                </select>
                {lookups && (
                  <div className="row g-2 mb-2">
                    <div className="col-12 col-sm-6 col-lg-12">
                      <select className="form-select form-select-sm" value={programId} onChange={(e) => setProgramId(e.target.value)} aria-label="Program">
                        <option value="">All programs</option>
                        {lookups.programs.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-12 col-sm-6 col-lg-12">
                      <select className="form-select form-select-sm" value={campusId} onChange={(e) => setCampusId(e.target.value)} aria-label="Campus">
                        <option value="">All campuses</option>
                        {lookups.campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                <input className="form-control mb-3" placeholder="Search student or requirement" value={search} onChange={(e) => setSearch(e.target.value)} />
                <div style={{ maxHeight: 600, overflowY: 'auto' }}>
                  {items.length === 0 && (
                    <div className="small text-muted">
                      No submissions match.{' '}
                      {hasFilters && (
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0"
                          onClick={() => {
                            setProgramId('');
                            setCampusId('');
                            setSearch('');
                          }}
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  )}
                  {items.map((i) => (
                    <button type="button" key={i.id} className={`queue-item ${current?.id === i.id ? 'active' : ''}`} onClick={() => setSelectedId(i.id)}>
                      <div className="fw-semibold">{i.student.name}</div>
                      <div className="my-1">{i.requirement.name}</div>
                      <div className="text-muted mb-2" style={{ fontSize: '.7rem' }}>
                        {fmtDateTime(i.submittedAt)}
                      </div>
                      <RequirementBadge status="SUBMITTED" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {current && (
            <>
              <div className="col-lg-5">
                <div className="card">
                  <div className="card-header">
                    {current.requirement.name}
                    <div className="small text-muted fw-normal">
                      {current.student.name} · {current.student.studentNumber}
                    </div>
                  </div>
                  <div className="card-body">
                    {current.document ? (
                      <>
                        <div className="d-flex justify-content-between align-items-center small text-muted mb-2 gap-2">
                          <span className="text-truncate">{current.document.originalName}</span>
                          <button type="button" className="btn btn-link btn-sm touch-link text-nowrap" onClick={() => openDocument(current.document.id)}>
                            Open in new tab <i className="bi bi-box-arrow-up-right" />
                          </button>
                        </div>
                        {current.document.mimeType?.startsWith('image/') ? (
                          <div className="doc-image-wrap">
                            <img key={current.document.id} className="doc-image" alt={current.document.originalName} src={`/api/documents/${current.document.id}/file`} />
                          </div>
                        ) : (
                          <iframe key={current.document.id} className="doc-frame" title="Submitted document" src={`/api/documents/${current.document.id}/file`} />
                        )}
                        <div className="small text-muted mt-2">Every document view is recorded in the audit trail.</div>
                      </>
                    ) : (
                      <EmptyState icon="file-earmark-x" title="No file is attached to this submission" />
                    )}
                  </div>
                </div>
              </div>

              <div className="col-lg-4">
                <div className="card mb-3">
                  <div className="card-header">Submission details</div>
                  <div className="card-body">
                    <div className="mb-3">
                      <span className="status-text pill tone-blue">
                        <i className="bi bi-record-circle-fill" />
                        For Verification
                      </span>
                    </div>
                    <dl className="kv mb-0">
                      <dt>Requirement / applicability</dt>
                      <dd>
                        {current.requirement.name} · {current.requirement.isRequired ? 'Required' : 'Optional'}
                      </dd>
                      <dt>File</dt>
                      <dd>{current.document ? `${current.document.mimeType === 'application/pdf' ? 'PDF' : 'Image'} · ${bytes(current.document.size)}` : 'None'}</dd>
                      <dt>Source student</dt>
                      <dd>
                        <Link to={`/students/${current.student.id}?tab=requirements`}>{current.student.name}</Link> · {current.student.program || 'No program'}
                        {current.student.yearLevel ? ` · Year ${current.student.yearLevel}` : ''}
                        <div className="mt-1">
                          <RecordStatusBadge status={current.student.recordStatus} />
                        </div>
                      </dd>
                      <dt>Received</dt>
                      <dd>
                        {fmtDateTime(current.submittedAt)}
                        {current.document?.uploadedBy ? ` · uploaded by ${current.document.uploadedBy}` : ''}
                      </dd>
                    </dl>
                    <div className="border-top pt-3">
                      <div className="fw-semibold small mb-2">Review checklist</div>
                      {CHECKS.map((c) => (
                        <div className="form-check review-check mb-1" key={c}>
                          <input className="form-check-input" type="checkbox" id={`chk-${c}`} checked={!!checks[c]} onChange={(e) => setChecks({ ...checks, [c]: e.target.checked })} />
                          <label className="form-check-label" htmlFor={`chk-${c}`}>
                            {c}
                          </label>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="card">
                  <div className="card-header">Registrar decision</div>
                  <div className="card-body">
                    <label className="form-label" htmlFor="review-note">
                      Reason / reviewer note
                    </label>
                    <textarea id="review-note" className="form-control mb-2" rows={3} placeholder="Add a specific review note" value={note} onChange={(e) => setNote(e.target.value)} />
                    <div className="form-text mb-3">A reason of at least 5 characters is required to reject. The student sees it.</div>
                    <div className="d-flex gap-2">
                      <button type="button" className="btn btn-primary flex-grow-1" disabled={busy || !CHECKS.every((c) => checks[c])} onClick={() => decide('verify')} title="Tick the review checklist first">
                        {busy ? <Spinner /> : <i className="bi bi-check-lg me-1" />}
                        Mark verified
                      </button>
                      <button type="button" className="btn btn-outline-danger" disabled={busy || note.trim().length < 5} onClick={() => decide('reject')}>
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
