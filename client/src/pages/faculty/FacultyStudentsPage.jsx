import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { download, qs } from '../../api.js';
import { useFetch, useDebounced, useAction } from '../../hooks.js';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, RecordStatusBadge, Pagination, Loading, ErrorAlert, EmptyState, StatCard, Val, Spinner } from '../../components/ui.jsx';

export default function FacultyStudentsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [f, setF] = useState({ search: '', recordStatus: '', yearLevel: '', page: 1 });
  const search = useDebounced(f.search);
  const list = useFetch(`/faculty/students${qs({ ...f, search })}`);
  const summary = useFetch('/faculty/summary');
  const assignments = useFetch('/faculty/assignments');
  const [busy, run] = useAction(toast);
  const filterStatus = (recordStatus) => setF((cur) => ({ ...cur, recordStatus, page: 1 }));
  const exportCsv = () => run(() => download(`/faculty/students/export${qs({ ...f, search, page: '' })}`), 'Class list exported to CSV.').catch(() => {});

  return (
    <>
      <PageHeader
        title="My Students"
        icon="people"
        subtitle={
          assignments.data?.length
            ? `Read-only view of students in: ${assignments.data.map((a) => `${a.program}${a.section ? ` (section ${a.section})` : ''}`).join(', ')}`
            : 'You have no program assignments yet. Ask the administrator to assign you.'
        }
        actions={
          assignments.data?.length > 0 && (
            <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={exportCsv}>
              {busy ? <Spinner /> : <i className="bi bi-filetype-csv me-1" />}
              Export class list
            </button>
          )
        }
      />
      {summary.data && (
        <div className="row g-3 mb-3">
          <div className="col-6 col-lg">
            <StatCard label="Students" value={summary.data.total} icon="people-fill" onClick={() => filterStatus('')} />
          </div>
          <div className="col-6 col-lg">
            <StatCard label="Complete" value={summary.data.counts.COMPLETE} icon="check-circle-fill" variant="success" onClick={() => filterStatus('COMPLETE')} />
          </div>
          <div className="col-6 col-lg">
            <StatCard label="Incomplete" value={summary.data.counts.INCOMPLETE} icon="hourglass-split" variant="warning" onClick={() => filterStatus('INCOMPLETE')} />
          </div>
          <div className="col-6 col-lg">
            <StatCard label="For Verification" value={summary.data.counts.FOR_VERIFICATION} icon="search" variant="info" onClick={() => filterStatus('FOR_VERIFICATION')} />
          </div>
          <div className="col-6 col-lg">
            <StatCard label="Flagged" value={summary.data.counts.FLAGGED} icon="flag-fill" variant="danger" onClick={() => filterStatus('FLAGGED')} />
          </div>
        </div>
      )}
      <div className="card mb-3">
        <div className="card-body filter-bar">
          <div className="row g-2">
            <div className="col-md-6">
              <input className="form-control" placeholder="Search name or student number" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value, page: 1 })} />
            </div>
            <div className="col-md-3">
              <select className="form-select" value={f.recordStatus} onChange={(e) => setF({ ...f, recordStatus: e.target.value, page: 1 })} aria-label="Record status">
                <option value="">All record statuses</option>
                <option value="COMPLETE">Complete</option>
                <option value="INCOMPLETE">Incomplete</option>
                <option value="FOR_VERIFICATION">For Verification</option>
                <option value="FLAGGED">Flagged</option>
              </select>
            </div>
            <div className="col-md-3">
              <select className="form-select" value={f.yearLevel} onChange={(e) => setF({ ...f, yearLevel: e.target.value, page: 1 })} aria-label="Year level">
                <option value="">All year levels</option>
                {[1, 2, 3, 4, 5].map((y) => (
                  <option key={y} value={y}>
                    Year {y}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>
      <ErrorAlert error={list.error} onRetry={list.reload} />
      <div className="card">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead>
              <tr>
                <th>Student No.</th>
                <th>Name</th>
                <th>Program / Year / Section</th>
                <th>Campus</th>
                <th>Enrollment</th>
                <th>Record status</th>
              </tr>
            </thead>
            <tbody>
              {list.loading && !list.data && (
                <tr>
                  <td colSpan={6}>
                    <Loading />
                  </td>
                </tr>
              )}
              {list.data?.items.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState title="No students found" />
                  </td>
                </tr>
              )}
              {list.data?.items.map((s) => (
                <tr key={s.id} className="clickable" onClick={() => navigate(`/faculty/students/${s.id}`)}>
                  <td className="fw-semibold text-nowrap">{s.studentNumber}</td>
                  <td>{s.fullName}</td>
                  <td>
                    {s.program?.code} · Yr <Val>{s.yearLevel}</Val> · <Val>{s.section}</Val>
                  </td>
                  <td>
                    <Val>{s.campus}</Val>
                  </td>
                  <td className="small">{s.enrollmentStatusLabel}</td>
                  <td>
                    <RecordStatusBadge status={s.recordStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data && (
          <div className="card-footer bg-white">
            <Pagination page={list.data.page} pages={list.data.pages} total={list.data.total} onPage={(p) => setF({ ...f, page: p })} />
          </div>
        )}
      </div>
    </>
  );
}
