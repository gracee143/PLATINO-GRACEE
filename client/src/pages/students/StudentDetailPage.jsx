import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, openDocument } from '../../api.js';
import { useFetch, useAction } from '../../hooks.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useLookups } from '../../components/LookupsContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import {
  PageHeader,
  RecordStatusBadge,
  RequirementBadge,
  SeverityBadge,
  OutcomeBadge,
  EffectBadge,
  Loading,
  ErrorAlert,
  EmptyState,
  Modal,
  Field,
  Val,
  ProgressBar,
  Spinner,
} from '../../components/ui.jsx';
import { fmtDate, fmtDateTime, yearLabel, bytes } from '../../lib/format.js';

const TABS = [
  ['profile', 'Profile', 'person-vcard'],
  ['requirements', 'Requirements & Documents', 'list-check'],
  ['validation', 'Validation', 'shield-check'],
  ['history', 'History', 'clock-history'],
];

function KV({ label, children }) {
  return (
    <div className="col-sm-6 col-lg-4">
      <dt>{label}</dt>
      <dd>
        <Val>{children}</Val>
      </dd>
    </div>
  );
}

export function IssueCard({ flag, actions }) {
  return (
    <div className={`issue-card effect-${flag.statusEffect}`}>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
        <span className="badge text-bg-dark">Rule {flag.ruleCode}</span>
        {flag.ruleName && <span className="fw-semibold">{flag.ruleName}</span>}
        {flag.severity && <SeverityBadge severity={flag.severity} />}
        {flag.statusEffect && <EffectBadge effect={flag.statusEffect} />}
        {flag.createdAt && <span className="small text-muted ms-auto">since {fmtDate(flag.createdAt)}</span>}
      </div>
      <div>{flag.message}</div>
      {flag.guidance && (
        <div className="fix">
          <i className="bi bi-wrench-adjustable me-1 text-chmsu" />
          <strong>How to fix:</strong> {flag.guidance}
        </div>
      )}
      {actions && <div className="mt-2 d-flex gap-2">{actions}</div>}
    </div>
  );
}

export default function StudentDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const { lookups } = useLookups();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'profile';
  const { data, loading, error, reload } = useFetch(`/students/${id}`);
  const history = useFetch(tab === 'history' ? `/students/${id}/history` : null);
  const [busy, run] = useAction(toast);
  const [modal, setModal] = useState(null); // { type, item, flag }
  const [text, setText] = useState('');
  const [form, setForm] = useState({});
  const fileRef = useRef(null);
  const uploadTarget = useRef(null);

  const refresh = () => {
    reload(true);
    if (tab === 'history') history.reload(true);
    window.dispatchEvent(new Event('sirms:notifications'));
  };
  const act = (fn, msg) => run(fn, msg).then(refresh).catch(() => {});
  const closeModal = () => {
    setModal(null);
    setText('');
  };

  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const { student: s, checklist, progress, flags, ruleResults, statusHistory } = data;
  const archived = !!s.deletedAt;
  const open = flags.filter((f) => f.status === 'OPEN' && f.statusEffect !== 'ADVISORY');
  const advisories = flags.filter((f) => f.status === 'OPEN' && f.statusEffect === 'ADVISORY');
  const dismissed = flags.filter((f) => f.status === 'DISMISSED');
  const resolved = flags.filter((f) => f.status === 'RESOLVED');

  const pickFile = (item, verify) => {
    uploadTarget.current = { item, verify };
    fileRef.current.value = '';
    fileRef.current.click();
  };
  const onFile = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const { item, verify } = uploadTarget.current;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File is too large. Maximum size is 5 MB.');
      return;
    }
    act(() => api.upload(`/student-requirements/${item.id}/documents`, file, verify ? { verify: 'true' } : {}), `${item.name} uploaded${verify ? ' and verified' : ''}.`);
  };

  const submitModal = () => {
    const m = modal;
    const runAndClose = (fn, msg) =>
      run(fn, msg)
        .then(() => {
          refresh();
          closeModal();
        })
        .catch(() => {});
    if (m.type === 'reject') return runAndClose(() => api.post(`/student-requirements/${m.item.id}/reject`, { reason: text }), `${m.item.name} rejected. The student has been notified.`);
    if (m.type === 'verify') return runAndClose(() => api.post(`/student-requirements/${m.item.id}/verify`, { remarks: text || null }), `${m.item.name} verified.`);
    if (m.type === 'dismiss') return runAndClose(() => api.post(`/validation/flags/${m.flag.id}/dismiss`, { reason: text }), 'Flag dismissed.');
    if (m.type === 'archive') {
      return run(() => api.del(`/students/${id}`, { reason: text }), 'Record archived.')
        .then(() => {
          closeModal();
          navigate('/students');
        })
        .catch(() => {});
    }
    if (m.type === 'remind') return runAndClose(() => api.post(`/students/${id}/remind`, { message: text || undefined }), 'Reminder sent to the student.');
    if (m.type === 'enrollment') return runAndClose(() => api.patch(`/students/${id}/enrollment-status`, { status: form.status, reason: text || null }), 'Enrollment status updated.');
    if (m.type === 'account') {
      return run(() => api.post('/admin/users', { email: form.email, firstName: s.firstName || 'Student', lastName: s.lastName || s.studentNumber, role: 'STUDENT', studentId: s.id }))
        .then((r) => {
          refresh();
          setModal({ type: 'accountDone', temp: r.tempPassword, email: r.user.email });
        })
        .catch(() => {});
    }
    return undefined;
  };

  const modalTitle = {
    reject: `Reject: ${modal?.item?.name}`,
    verify: `Verify: ${modal?.item?.name}`,
    dismiss: `Dismiss flag ${modal?.flag?.ruleCode}`,
    archive: 'Archive this record',
    remind: 'Send reminder to student',
    enrollment: 'Change enrollment status',
    account: 'Create portal account',
    accountDone: 'Portal account created',
  }[modal?.type];

  return (
    <>
      <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png" hidden onChange={onFile} />
      <PageHeader
        title="Student record"
        crumb={`Student records / ${s.studentNumber}`}
        subtitle={`Review ${s.firstName || 'this student'}’s information, required documents, and record history.`}
        actions={
          archived ? (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act(() => api.post(`/students/${id}/restore`), 'Record restored.')}>
              <i className="bi bi-arrow-counterclockwise me-1" />
              Restore record
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act(() => api.post(`/students/${id}/validate`), (r) => `Validation complete: ${r.openIssues} open issue(s).`)}>
                {busy ? <Spinner /> : <i className="bi bi-shield-check me-1" />}
                Validate now
              </button>
              <Link to={`/students/${id}/edit`} className="btn btn-outline-primary">
                <i className="bi bi-pencil me-1" />
                Edit
              </Link>
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => {
                  setForm({ status: s.enrollmentStatus });
                  setModal({ type: 'enrollment' });
                }}
              >
                <i className="bi bi-arrow-left-right me-1" />
                Enrollment status
              </button>
              <button type="button" className="btn btn-outline-secondary" disabled={!s.hasAccount} title={s.hasAccount ? '' : 'Student has no portal account'} onClick={() => setModal({ type: 'remind' })}>
                <i className="bi bi-bell me-1" />
                Remind
              </button>
              <button type="button" className="btn btn-outline-danger" onClick={() => setModal({ type: 'archive' })}>
                <i className="bi bi-archive me-1" />
                Archive
              </button>
            </>
          )
        }
      />

      <div className="card mb-4">
        <div className="card-body record-hero">
          <div className="initials">{`${s.firstName?.[0] || ''}${s.lastName?.[0] || ''}`.toUpperCase() || '?'}</div>
          <div className="flex-grow-1 min-w-0">
            <div className="h4 mb-1">{s.fullName}</div>
            <div className="text-muted">
              {s.studentNumber} · {s.program ? s.program.name : 'No program'} {s.yearLevel ? `· ${yearLabel(s.yearLevel)}` : ''} · {s.campus?.name || 'No campus'}
            </div>
            <div className="small text-muted mt-1">
              AY {s.academicYear || 'Unknown'} · {s.semester || 'Unknown term'} · {s.enrollmentTypeLabel} · {s.enrollmentStatusLabel}
              {s.lastValidatedAt ? ` · Last validated ${fmtDateTime(s.lastValidatedAt)}` : ''}
            </div>
            {s.mergedInto && (
              <div className="small mt-1">
                Merged into <Link to={`/students/${s.mergedInto.id}`}>{s.mergedInto.studentNumber}</Link>
              </div>
            )}
          </div>
          {archived ? <span className="status-text pill lg tone-grey">Archived {fmtDate(s.deletedAt)}</span> : <RecordStatusBadge status={s.recordStatus} large />}
        </div>
      </div>

      {!archived && open.length > 0 && tab !== 'validation' && (
        <div className="alert alert-warning d-flex align-items-center gap-2">
          <i className="bi bi-exclamation-triangle-fill" />
          <div className="flex-grow-1">
            This record has <strong>{open.length}</strong> open issue(s). {open[0].message}
          </div>
          <button type="button" className="btn btn-sm btn-warning" onClick={() => setParams({ tab: 'validation' })}>
            Review issues
          </button>
        </div>
      )}

      <ul className="nav nav-tabs mb-3">
        {TABS.map(([key, label, icon]) => (
          <li className="nav-item" key={key}>
            <button type="button" className={`nav-link ${tab === key ? 'active' : ''}`} onClick={() => setParams({ tab: key })}>
              <i className={`bi bi-${icon} me-1`} />
              {label}
              {key === 'validation' && open.length > 0 && <span className="badge rounded-pill text-bg-danger ms-1">{open.length}</span>}
              {key === 'requirements' && progress.requiredSubmitted > 0 && <span className="badge rounded-pill text-bg-info ms-1">{progress.requiredSubmitted}</span>}
            </button>
          </li>
        ))}
      </ul>

      {tab === 'profile' && (
        <div className="row g-3">
          <div className="col-lg-8">
            <div className="card mb-3">
              <div className="card-header">Personal information</div>
              <div className="card-body">
                <dl className="row kv mb-0">
                  <KV label="Last name">{s.lastName}</KV>
                  <KV label="First name">{s.firstName}</KV>
                  <KV label="Middle name">{s.middleName}</KV>
                  <KV label="Birthdate">{s.birthdate ? fmtDate(s.birthdate) : null}</KV>
                  <KV label="Sex">{s.sex}</KV>
                  <KV label="Civil status">{s.civilStatus}</KV>
                  <KV label="Mobile number">{s.contactNumber}</KV>
                  <KV label="Email address">{s.email}</KV>
                  <KV label="Address">{[s.streetAddress, s.barangay, s.city, s.province].filter(Boolean).join(', ')}</KV>
                  <KV label="Guardian">{s.guardianName ? `${s.guardianName}${s.guardianRelationship ? ` (${s.guardianRelationship})` : ''}` : null}</KV>
                  <KV label="Guardian mobile">{s.guardianContact}</KV>
                  <KV label="Previous school">{s.previousSchool}</KV>
                </dl>
              </div>
            </div>
            <div className="card">
              <div className="card-header">Academic information</div>
              <div className="card-body">
                <dl className="row kv mb-0">
                  <KV label="Program">{s.program ? `${s.program.code} - ${s.program.name}` : null}</KV>
                  <KV label="Campus">{s.campus?.name}</KV>
                  <KV label="Year level / Section">{s.yearLevel ? `${yearLabel(s.yearLevel)}${s.section ? ` · ${s.section}` : ''}` : null}</KV>
                  <KV label="Academic year">{s.academicYear}</KV>
                  <KV label="Semester">{s.semester}</KV>
                  <KV label="Enrollment type">{s.enrollmentTypeLabel}</KV>
                </dl>
              </div>
            </div>
          </div>
          <div className="col-lg-4">
            <div className="card mb-3">
              <div className="card-header">Requirements progress</div>
              <div className="card-body">
                <ProgressBar value={progress.requiredVerified} total={progress.requiredTotal} label="Required documents verified" />
                <div className="small text-muted mt-2">
                  {progress.requiredSubmitted} awaiting verification · {progress.requiredPending} pending · {progress.requiredRejected} rejected
                </div>
              </div>
            </div>
            <div className="card">
              <div className="card-header">Portal account</div>
              <div className="card-body">
                {s.account ? (
                  <>
                    <div>{s.account.email}</div>
                    <div className="small text-muted">
                      {s.account.active ? 'Active' : 'Deactivated'} · last sign-in {s.account.lastLoginAt ? fmtDateTime(s.account.lastLoginAt) : 'never'}
                    </div>
                    <div className="small text-muted">Privacy notice: {s.account.privacyAcceptedAt ? `acknowledged ${fmtDate(s.account.privacyAcceptedAt)}` : 'not yet acknowledged'}</div>
                  </>
                ) : (
                  <>
                    <div className="text-muted mb-2">This student has no portal account yet.</div>
                    {user.role === 'ADMIN' && !archived ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => {
                          setForm({ email: '' });
                          setModal({ type: 'account' });
                        }}
                      >
                        <i className="bi bi-person-plus me-1" />
                        Create portal account
                      </button>
                    ) : (
                      <div className="small text-muted">An administrator can create one in User Accounts.</div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'requirements' && (
        <div className="card">
          <div className="card-header d-flex justify-content-between align-items-center">
            <span>Admission and enrollment requirements ({s.enrollmentTypeLabel})</span>
            <span className="small text-muted">
              {progress.requiredVerified} of {progress.requiredTotal} required verified
            </span>
          </div>
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead>
                <tr>
                  <th>Requirement</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Document</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {checklist.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <EmptyState title="No requirements apply to this record" />
                    </td>
                  </tr>
                )}
                {checklist.map((i) => {
                  const current = i.documents.find((d) => d.isCurrent);
                  const older = i.documents.filter((d) => !d.isCurrent);
                  return (
                    <tr key={i.id} className={`req-row status-${i.status} ${i.applicable ? '' : 'opacity-50'}`}>
                      <td>
                        <div className="fw-semibold">{i.name}</div>
                        <div className="small text-muted">
                          {i.code}
                          {!i.applicable && ' · no longer applies to this record'}
                        </div>
                        {i.status === 'REJECTED' && i.rejectionReason && <div className="small text-danger">Rejected: {i.rejectionReason}</div>}
                        {i.remarks && <div className="small text-muted">Remarks: {i.remarks}</div>}
                      </td>
                      <td>{i.isRequired ? <span className="badge text-bg-dark">Required</span> : <span className="badge text-bg-light border">Optional</span>}</td>
                      <td>
                        <RequirementBadge status={i.status} />
                        {i.verifiedAt && (
                          <div className="small text-muted">
                            {fmtDate(i.verifiedAt)}
                            {i.verifiedBy ? ` by ${i.verifiedBy}` : ''}
                          </div>
                        )}
                      </td>
                      <td>
                        {current ? (
                          <>
                            <button type="button" className="btn btn-link btn-sm p-0 text-start file-link" title={current.originalName} onClick={() => openDocument(current.id)}>
                              <i className={`bi bi-file-earmark-${current.mimeType === 'application/pdf' ? 'pdf' : 'image'} me-1`} />
                              <span>{current.originalName}</span>
                            </button>
                            <div className="small text-muted">
                              {bytes(current.size)} · {fmtDate(current.uploadedAt)}
                              {current.uploadedBy ? ` · ${current.uploadedBy}` : ''}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted small">No file uploaded</span>
                        )}
                        {older.length > 0 && (
                          <div className="small">
                            Previous:{' '}
                            {older.map((d, n) => (
                              <button type="button" key={d.id} className="btn btn-link btn-sm p-0 me-2" onClick={() => openDocument(d.id)}>
                                v{older.length - n}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="text-end text-nowrap">
                        {!archived && (
                          <div className="btn-group btn-group-sm">
                            {i.status !== 'VERIFIED' && (
                              <button
                                type="button"
                                className="btn btn-success"
                                disabled={busy}
                                title="Mark as verified"
                                onClick={() => (current ? act(() => api.post(`/student-requirements/${i.id}/verify`, {}), `${i.name} verified.`) : setModal({ type: 'verify', item: i }))}
                              >
                                <i className="bi bi-check-lg" /> Verify
                              </button>
                            )}
                            {['SUBMITTED', 'VERIFIED'].includes(i.status) && (
                              <button type="button" className="btn btn-outline-danger" disabled={busy} onClick={() => setModal({ type: 'reject', item: i })}>
                                <i className="bi bi-x-lg" /> Reject
                              </button>
                            )}
                            <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={() => pickFile(i, false)} title="Upload on the student's behalf">
                              <i className="bi bi-upload" /> {current ? 'Replace' : 'Upload'}
                            </button>
                            {i.status !== 'VERIFIED' && (
                              <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => pickFile(i, true)} title="Upload and immediately mark verified">
                                <i className="bi bi-file-earmark-check" /> Upload &amp; verify
                              </button>
                            )}
                            {i.status === 'VERIFIED' && (
                              <button type="button" className="btn btn-outline-secondary" disabled={busy} title="Undo verification" onClick={() => act(() => api.post(`/student-requirements/${i.id}/reset`), 'Verification reset.')}>
                                <i className="bi bi-arrow-counterclockwise" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="card-footer bg-white small text-muted">Accepted files: PDF, JPG, PNG up to 5 MB. Documents are stored privately and every view is recorded in the audit log.</div>
        </div>
      )}

      {tab === 'validation' && (
        <div className="row g-3">
          <div className="col-lg-7">
            <div className="card mb-3">
              <div className="card-header">Open issues ({open.length})</div>
              <div className="card-body">
                {open.length === 0 && <EmptyState icon="patch-check" title="No open issues" />}
                {open.map((f) => (
                  <IssueCard
                    key={f.id}
                    flag={f}
                    actions={
                      !archived && (
                        <>
                          {f.detail?.otherStudentId && (
                            <>
                              <Link to="/duplicates" className="btn btn-sm btn-outline-primary">
                                <i className="bi bi-intersect me-1" />
                                Review duplicates
                              </Link>
                              <Link to={`/students/${f.detail.otherStudentId}`} className="btn btn-sm btn-outline-secondary">
                                <i className="bi bi-person-lines-fill me-1" />
                                View other record
                              </Link>
                            </>
                          )}
                          {f.detail?.requirementCode ? (
                            <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => setParams({ tab: 'requirements' })}>
                              Go to requirements
                            </button>
                          ) : (
                            !f.detail?.otherStudentId && (
                              <Link to={`/students/${id}/edit`} className="btn btn-sm btn-outline-primary">
                                <i className="bi bi-pencil me-1" />
                                Correct record
                              </Link>
                            )
                          )}
                          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setModal({ type: 'dismiss', flag: f })}>
                            Dismiss…
                          </button>
                        </>
                      )
                    }
                  />
                ))}
                {advisories.length > 0 && (
                  <>
                    <div className="fw-semibold small text-muted mt-3 mb-2">ADVISORIES (optional items - do not affect status)</div>
                    {advisories.map((f) => (
                      <IssueCard key={f.id} flag={f} />
                    ))}
                  </>
                )}
              </div>
            </div>
            {(dismissed.length > 0 || resolved.length > 0) && (
              <div className="card">
                <div className="card-header">Dismissed and resolved issues</div>
                <div className="table-responsive">
                  <table className="table table-sm align-middle mb-0">
                    <thead>
                      <tr>
                        <th>Rule</th>
                        <th>Issue</th>
                        <th>Outcome</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {[...dismissed, ...resolved].map((f) => (
                        <tr key={f.id}>
                          <td className="text-nowrap">{f.ruleCode}</td>
                          <td className="small">{f.message}</td>
                          <td className="small">
                            <span className={`badge text-bg-${f.status === 'DISMISSED' ? 'secondary' : 'success'}`}>{f.status === 'DISMISSED' ? 'Dismissed' : 'Resolved'}</span>
                            <div className="text-muted">
                              {fmtDate(f.resolvedAt)}
                              {f.resolvedBy ? ` · ${f.resolvedBy}` : ''}
                            </div>
                            {f.resolutionNote && <div className="text-muted">{f.resolutionNote}</div>}
                          </td>
                          <td>
                            {f.status === 'DISMISSED' && !archived && (
                              <button type="button" className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={() => act(() => api.post(`/validation/flags/${f.id}/reopen`), 'Flag reopened.')}>
                                Reopen
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
          <div className="col-lg-5">
            <div className="card">
              <div className="card-header">Rule-by-rule result ({ruleResults.length} active rules)</div>
              <div className="table-responsive" style={{ maxHeight: 640 }}>
                <table className="table table-sm align-middle mb-0">
                  <tbody>
                    {ruleResults.map((r) => (
                      <tr key={r.ruleCode}>
                        <td className="text-nowrap fw-semibold">{r.ruleCode}</td>
                        <td className="small">
                          {r.ruleName}
                          {r.note && r.outcome !== 'PASS' && <div className="text-muted">{r.note}</div>}
                        </td>
                        <td className="text-end">
                          <OutcomeBadge outcome={r.outcome} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="card-footer bg-white small text-muted">
                <strong>Unknown</strong> means the rule could not be checked because information is missing - it is never counted as a pass.
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <div className="row g-3">
          <div className="col-lg-7">
            <div className="card">
              <div className="card-header">Change history (who changed what, and when)</div>
              <div className="card-body">
                {history.loading && <Loading />}
                <ErrorAlert error={history.error} />
                {history.data?.length === 0 && <EmptyState title="No changes recorded yet" />}
                {history.data?.map((h) => (
                  <div key={h.id} className="border-bottom pb-2 mb-2">
                    <div className="d-flex justify-content-between gap-2">
                      <div className="fw-semibold">{h.summary}</div>
                      <div className="small text-muted text-nowrap">{fmtDateTime(h.createdAt)}</div>
                    </div>
                    <div className="small text-muted">
                      {h.user}
                      {h.role ? ` (${lookups?.roles[h.role] || h.role})` : ''} · {h.action}
                    </div>
                    {h.details?.changes?.length > 0 && (
                      <ul className="small mb-0 mt-1">
                        {h.details.changes.map((c) => (
                          <li key={c.field}>
                            <strong>{c.label}:</strong> <span className="text-danger text-decoration-line-through">{String(c.from ?? 'Unknown')}</span> <i className="bi bi-arrow-right" />{' '}
                            <span className="text-success">{String(c.to ?? 'Unknown')}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="col-lg-5">
            <div className="card">
              <div className="card-header">Status changes</div>
              <div className="card-body">
                {statusHistory.length === 0 && <EmptyState title="No status changes yet" />}
                {statusHistory.map((h) => (
                  <div key={h.id} className="border-bottom pb-2 mb-2 small">
                    <div className="d-flex justify-content-between">
                      <span className="badge text-bg-light border">{h.kind === 'RECORD' ? 'Record status' : 'Enrollment'}</span>
                      <span className="text-muted">{fmtDateTime(h.changedAt)}</span>
                    </div>
                    <div className="mt-1">
                      {h.fromLabel || 'New'} <i className="bi bi-arrow-right" /> <strong>{h.toLabel}</strong>
                    </div>
                    <div className="text-muted">
                      {h.changedBy}
                      {h.reason ? ` · ${h.reason}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <Modal
        show={!!modal}
        title={modalTitle}
        onClose={closeModal}
        footer={
          modal?.type === 'accountDone' ? (
            <button type="button" className="btn btn-primary" onClick={closeModal}>
              Done
            </button>
          ) : (
            <>
              <button type="button" className="btn btn-outline-secondary" onClick={closeModal}>
                Cancel
              </button>
              <button
                type="button"
                className={`btn btn-${['reject', 'archive'].includes(modal?.type) ? 'danger' : 'primary'}`}
                disabled={busy || (['reject', 'dismiss'].includes(modal?.type) && text.trim().length < 5) || (modal?.type === 'verify' && !text.trim()) || (modal?.type === 'account' && !form.email)}
                onClick={submitModal}
              >
                {busy && <Spinner />}
                Confirm
              </button>
            </>
          )
        }
      >
        {modal?.type === 'reject' && (
          <Field label="Reason for rejection" required help="The student sees this reason in the portal and by email.">
            <textarea className="form-control" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Blurred scan; please upload a clearer copy" autoFocus />
          </Field>
        )}
        {modal?.type === 'verify' && (
          <Field label="Remarks" required help="No file is uploaded for this requirement. Explain how it was verified.">
            <textarea className="form-control" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Original presented at the Registrar's Office" autoFocus />
          </Field>
        )}
        {modal?.type === 'dismiss' && (
          <>
            <p className="small">{modal.flag.message}</p>
            <Field label="Reason for dismissing" required help="Use only for confirmed false positives. The reason is kept in the audit trail.">
              <textarea className="form-control" rows={3} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
            </Field>
          </>
        )}
        {modal?.type === 'archive' && (
          <>
            <p>The record will be hidden from lists, validation and reports. It can be restored later from “Archived records”.</p>
            <Field label="Reason (optional)">
              <input className="form-control" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </>
        )}
        {modal?.type === 'remind' && (
          <Field label="Message" help="Leave blank to send the list of outstanding requirements automatically.">
            <textarea className="form-control" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        )}
        {modal?.type === 'enrollment' && (
          <>
            <Field label="Enrollment status">
              <select className="form-select" value={form.status} onChange={(e) => setForm({ status: e.target.value })}>
                {lookups?.enrollmentStatuses.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Remarks (optional)">
              <input className="form-control" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </>
        )}
        {modal?.type === 'account' && (
          <Field label="Login email for the student" required help="A temporary password is generated; the student must change it at first sign-in.">
            <input type="email" className="form-control" value={form.email || ''} onChange={(e) => setForm({ email: e.target.value })} placeholder="name@student.chmsu.edu.ph" autoFocus />
          </Field>
        )}
        {modal?.type === 'accountDone' && (
          <div className="alert alert-success mb-0">
            Account <strong>{modal.email}</strong> created. Temporary password:
            <div className="fs-5 fw-bold font-monospace my-2">{modal.temp}</div>
            Give this to the student securely. It is shown only once.
          </div>
        )}
      </Modal>
    </>
  );
}
