import { Link } from 'react-router-dom';
import { openDocument } from '../../api.js';
import { useFetch } from '../../hooks.js';
import { PageHeader, RecordStatusBadge, RequirementBadge, Loading, ErrorAlert, ProgressBar } from '../../components/ui.jsx';
import { fmtDate, timeAgo, yearLabel } from '../../lib/format.js';

const STATUS_TEXT = {
  COMPLETE: ['success', 'Your record is complete. All required information and documents have been verified.'],
  INCOMPLETE: ['warning', 'Your record is incomplete. Please act on the items listed below.'],
  FOR_VERIFICATION: ['info', 'Your documents are submitted and waiting for verification by the Registrar’s Office.'],
  FLAGGED: ['danger', 'The Registrar’s Office found something in your record that needs to be corrected. See the details below.'],
};

export default function PortalDashboard() {
  const { data, loading, error, reload } = useFetch('/portal/me');
  const notes = useFetch('/notifications?pageSize=5');

  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const { student: s, checklist, progress, issues, advisories } = data;
  const [variant, text] = STATUS_TEXT[s.recordStatus] || ['secondary', ''];
  const applicable = checklist.filter((i) => i.applicable);
  const todo = applicable.filter((i) => i.isRequired && ['PENDING', 'REJECTED'].includes(i.status));

  return (
    <>
      <PageHeader title={`Welcome, ${s.firstName || 'Student'}`} crumb="My requirements"
        actions={
          todo[0] && (
            <Link to={`/portal/requirements/${todo[0].id}/submit`} className="btn btn-primary">
              <i className="bi bi-upload me-2" />
              Upload document
            </Link>
          )
        } subtitle={`${s.studentNumber} · ${s.program?.code || 'No program'} ${s.yearLevel ? `· ${yearLabel(s.yearLevel)}` : ''} · ${s.campus?.name || ''}`} />

      <div className="row g-3 mb-3">
        <div className="col-lg-7">
          <div className={`card h-100 border-${variant}`}>
            <div className="card-body">
              <div className="d-flex flex-wrap align-items-center gap-3 mb-2">
                <div>
                  <div className="small text-muted">Record status</div>
                  <RecordStatusBadge status={s.recordStatus} large />
                </div>
                <div className="ms-auto text-end small text-muted">
                  {s.enrollmentTypeLabel} student
                  <br />
                  {s.enrollmentStatusLabel}
                </div>
              </div>
              <p className="mb-3">{text}</p>
              <ProgressBar value={progress.requiredVerified} total={progress.requiredTotal} label="Required documents verified" />
              <div className="small text-muted mt-2">
                {progress.requiredSubmitted} awaiting verification · {progress.requiredPending} not yet submitted · {progress.requiredRejected} rejected
              </div>
            </div>
          </div>
        </div>
        <div className="col-lg-5">
          <div className="card h-100">
            <div className="card-header d-flex justify-content-between align-items-center">
              Recent notifications
              <Link to="/notifications" className="small">
                View all
              </Link>
            </div>
            <div className="list-group list-group-flush">
              {notes.data?.items.length === 0 && <div className="list-group-item text-muted small">No notifications yet.</div>}
              {notes.data?.items.slice(0, 4).map((n) => (
                <div key={n.id} className={`list-group-item ${n.readAt ? '' : 'bg-chmsu-subtle'}`}>
                  <div className="fw-semibold small">{n.title}</div>
                  <div className="small text-muted">{timeAgo(n.createdAt)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {issues.length > 0 && (
        <div className="card mb-3">
          <div className="card-header">
            <i className="bi bi-exclamation-diamond text-danger me-2" />
            What needs attention ({issues.length})
          </div>
          <div className="card-body">
            {issues.map((i) => (
              <div key={i.id} className={`issue-card effect-${i.statusEffect}`}>
                <div className="d-flex gap-2 align-items-center mb-1">
                  <span className="badge text-bg-dark">Rule {i.ruleCode}</span>
                  <span className="small text-muted">since {fmtDate(i.createdAt)}</span>
                </div>
                <div>{i.message}</div>
                <div className="fix">
                  <i className="bi bi-lightbulb me-1 text-chmsu" />
                  <strong>What to do:</strong> {i.guidance}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
          <span>
            <i className="bi bi-list-check me-2" />
            My requirements
          </span>
          {todo.length > 0 ? <span className="badge text-bg-warning">{todo.length} to submit</span> : <span className="badge text-bg-success">Nothing to submit</span>}
        </div>
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>Requirement</th>
                <th>Type</th>
                <th>Status</th>
                <th>My file</th>
                <th className="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              {applicable.map((i) => {
                const current = i.documents.find((d) => d.isCurrent);
                return (
                  <tr key={i.id} className={`req-row status-${i.status}`}>
                    <td>
                      <div className="fw-semibold">{i.name}</div>
                      {i.description && <div className="small text-muted">{i.description}</div>}
                      {i.status === 'REJECTED' && (
                        <div className="small text-danger mt-1">
                          <i className="bi bi-x-octagon me-1" />
                          Rejected: {i.rejectionReason || 'Please resubmit.'}
                        </div>
                      )}
                    </td>
                    <td>{i.isRequired ? <span className="badge text-bg-dark">Required</span> : <span className="badge text-bg-light border">Optional</span>}</td>
                    <td>
                      <RequirementBadge status={i.status} />
                      {i.verifiedAt && <div className="small text-muted">{fmtDate(i.verifiedAt)}</div>}
                    </td>
                    <td>
                      {current ? (
                        <button type="button" className="btn btn-link btn-sm p-0 text-start file-link" title={current.originalName} onClick={() => openDocument(current.id)}>
                          <i className="bi bi-file-earmark-text me-1" />
                          <span>{current.originalName}</span>
                        </button>
                      ) : (
                        <span className="small text-muted">None</span>
                      )}
                    </td>
                    <td className="text-end text-nowrap">
                      {i.status === 'VERIFIED' ? (
                        <span className="text-success small">
                          <i className="bi bi-check2-all me-1" />
                          Done
                        </span>
                      ) : (
                        <Link to={`/portal/requirements/${i.id}/submit`} className={`btn btn-sm btn-${i.status === 'SUBMITTED' ? 'outline-secondary' : 'primary'}`}>
                          <i className="bi bi-upload me-1" />
                          {i.status === 'SUBMITTED' ? 'Replace file' : i.status === 'REJECTED' ? 'Upload again' : 'Upload'}
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="card-footer bg-white small text-muted">
          Accepted files: PDF, JPG or PNG, up to 5 MB each. You may also submit original documents at the Registrar’s Office.
          {advisories.length > 0 && <span> Optional documents do not affect your record status.</span>}
        </div>
      </div>
    </>
  );
}
