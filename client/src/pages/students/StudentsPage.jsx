import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, download, qs } from '../../api.js';
import { useFetch, useDebounced, useAction } from '../../hooks.js';
import { useLookups } from '../../components/LookupsContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { fmtDate } from '../../lib/format.js';
import { PageHeader, RecordStatusBadge, Pagination, Loading, ErrorAlert, EmptyState, Val, Modal, Field, Spinner } from '../../components/ui.jsx';

const FILTER_KEYS = ['search', 'programId', 'campusId', 'yearLevel', 'recordStatus', 'enrollmentType', 'enrollmentStatus', 'archived', 'sort', 'order', 'page'];

export default function StudentsPage() {
  const { lookups } = useLookups();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) || ''])), [params]);
  const [search, setSearch] = useState(filters.search);
  const debounced = useDebounced(search);
  const [selected, setSelected] = useState([]);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [notifyForm, setNotifyForm] = useState({ title: '', message: '', email: true });
  const [busy, run] = useAction(toast);

  const update = (patch) => {
    const next = { ...filters, ...patch };
    if (!('page' in patch)) next.page = '';
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    setParams(p, { replace: true });
  };

  useEffect(() => {
    setSearch(filters.search);
  }, [filters.search]);

  useEffect(() => {
    if (debounced !== filters.search) update({ search: debounced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  const { data, loading, error, reload } = useFetch(`/students${qs({ ...filters, pageSize: 20 })}`);
  const isArchivedView = filters.archived === '1';

  useEffect(() => {
    setSelected([]);
  }, [filters.page, filters.archived, filters.recordStatus, filters.programId, filters.campusId, filters.search]);

  const pageIds = useMemo(() => (data?.items || []).map((s) => s.id), [data]);
  const allChecked = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const toggleAll = () => setSelected(allChecked ? [] : pageIds);
  const toggleOne = (id) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const bulkValidate = () =>
    run(
      () => api.post('/validation/run', { studentIds: selected }),
      (r) => `Validated ${r.checked} selected record(s): ${r.flagsCreated} new issue(s), ${r.flagsResolved} resolved.`,
    )
      .then(() => {
        setSelected([]);
        reload(true);
      })
      .catch(() => {});

  const sendBulkNotification = () =>
    run(
      () => api.post('/notifications/send', { studentIds: selected, ...notifyForm }),
      (r) => `Notification sent to ${r.sent} student(s).${r.withoutAccount ? ` ${r.withoutAccount} had no portal account.` : ''}`,
    )
      .then(() => {
        setNotifyOpen(false);
        setNotifyForm({ title: '', message: '', email: true });
        setSelected([]);
      })
      .catch(() => {});

  const sortBy = (key) => update({ sort: key, order: filters.sort === key && filters.order !== 'desc' ? 'desc' : 'asc' });
  const SortIcon = ({ k }) => (filters.sort === k || (!filters.sort && k === 'name') ? <i className={`bi bi-caret-${filters.order === 'desc' ? 'down' : 'up'}-fill ms-1`} /> : null);
  const exportCsv = () => download(`/students/export${qs({ ...filters, page: '', sort: '', order: '' })}`).catch((e) => toast.error(e.message));
  const activeFilters = FILTER_KEYS.filter((k) => !['sort', 'order', 'page', 'search'].includes(k) && filters[k]).length;

  return (
    <>
      <PageHeader
        title="Student records"
        subtitle="Find, review, and maintain student information in one organized directory."
        actions={
          <>
            <Link to="/students/import" className="btn btn-outline-secondary">
              <i className="bi bi-upload me-2" />
              Import
            </Link>
            <button type="button" className="btn btn-outline-secondary" onClick={exportCsv}>
              <i className="bi bi-download me-2" />
              Export
            </button>
            <Link to="/students/new" className="btn btn-primary">
              <i className="bi bi-plus-lg me-2" />
              Add student
            </Link>
          </>
        }
      />

      <div className="chip-row mb-4">
        {[
          ['', 'All records', 'ALL'],
          ['COMPLETE', 'Complete', 'COMPLETE'],
          ['INCOMPLETE', 'Incomplete', 'INCOMPLETE'],
          ['FOR_VERIFICATION', 'For Verification', 'FOR_VERIFICATION'],
          ['FLAGGED', 'Flagged', 'FLAGGED'],
        ].map(([value, label, key]) => (
          <button type="button" key={key} className={`chip ${filters.recordStatus === value ? 'active' : ''}`} onClick={() => update({ recordStatus: value })}>
            {label} <b>{data?.statusCounts?.[key] ?? ''}</b>
          </button>
        ))}
      </div>

      <div className="card mb-3">
        <div className="card-body filter-bar">
          <div className="row g-2 align-items-center mb-2">
            <div className="col-12 col-md">
              <div className="input-group">
                <span className="input-group-text">
                  <i className="bi bi-search" />
                </span>
                <input className="form-control" placeholder="Search name, student no. or email" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
            <div className="col-12 col-md-auto d-flex align-items-center gap-3">
              <div className="form-check form-switch mb-0">
                <input className="form-check-input" type="checkbox" id="archived" checked={filters.archived === '1'} onChange={(e) => update({ archived: e.target.checked ? '1' : '' })} />
                <label className="form-check-label" htmlFor="archived">
                  Archived records
                </label>
              </div>
              {(activeFilters > 0 || filters.search) && (
                <button
                  type="button"
                  className="btn btn-link btn-sm px-0"
                  onClick={() => {
                    setSearch('');
                    setParams(new URLSearchParams(), { replace: true });
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
          <div className="row g-2">
            <div className="col-6 col-md-4 col-xxl">
              <select className="form-select" value={filters.programId} onChange={(e) => update({ programId: e.target.value })} aria-label="Program">
                <option value="">All programs</option>
                {lookups?.programs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code}
                    {p.active ? '' : ' (phased out)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-6 col-md-4 col-xxl">
              <select className="form-select" value={filters.campusId} onChange={(e) => update({ campusId: e.target.value })} aria-label="Campus">
                <option value="">All campuses</option>
                {lookups?.campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-12 col-md-4 col-xxl">
              <select className="form-select" value={filters.yearLevel} onChange={(e) => update({ yearLevel: e.target.value })} aria-label="Year level">
                <option value="">All year levels</option>
                {[1, 2, 3, 4, 5].map((y) => (
                  <option key={y} value={y}>
                    Year {y}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-12 col-md-6 col-xxl">
              <select className="form-select" value={filters.enrollmentType} onChange={(e) => update({ enrollmentType: e.target.value })} aria-label="Enrollment type">
                <option value="">All enrollment types</option>
                {lookups?.enrollmentTypes.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-12 col-md-6 col-xxl">
              <select className="form-select" value={filters.enrollmentStatus} onChange={(e) => update({ enrollmentStatus: e.target.value })} aria-label="Enrollment status">
                <option value="">All enrollment statuses</option>
                {lookups?.enrollmentStatuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      <ErrorAlert error={error} onRetry={reload} />
      {!isArchivedView && selected.length > 0 && (
        <div className="alert alert-info d-flex flex-wrap align-items-center gap-2 mb-3">
          <strong>{selected.length} record(s) selected</strong>
          <div className="ms-auto d-flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm btn-primary" disabled={busy} onClick={() => setNotifyOpen(true)}>
              <i className="bi bi-bell me-1" />
              Send notification
            </button>
            <button type="button" className="btn btn-sm btn-outline-primary" disabled={busy} onClick={bulkValidate}>
              {busy ? <Spinner /> : <i className="bi bi-shield-check me-1" />}
              Validate selected
            </button>
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setSelected([])}>
              Clear selection
            </button>
          </div>
        </div>
      )}
      <div className="card">
        <div className="table-responsive">
          <table className="table table-hover align-middle mb-0">
            <thead>
              <tr>
                {!isArchivedView && (
                  <th style={{ width: 38 }}>
                    <input className="form-check-input" type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Select all on this page" />
                  </th>
                )}
                <th role="button" onClick={() => sortBy('studentNumber')}>
                  Student ID
                  <SortIcon k="studentNumber" />
                </th>
                <th role="button" onClick={() => sortBy('name')}>
                  Student name
                  <SortIcon k="name" />
                </th>
                <th role="button" onClick={() => sortBy('yearLevel')}>
                  Program and campus
                  <SortIcon k="yearLevel" />
                </th>
                <th>Required docs</th>
                <th role="button" onClick={() => sortBy('recordStatus')}>
                  Record status
                  <SortIcon k="recordStatus" />
                </th>
                <th role="button" className="col-optional" onClick={() => sortBy('updatedAt')}>
                  Last update
                  <SortIcon k="updatedAt" />
                </th>
                <th className="text-center">Issues</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data && (
                <tr>
                  <td colSpan={isArchivedView ? 7 : 8}>
                    <Loading />
                  </td>
                </tr>
              )}
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={isArchivedView ? 7 : 8}>
                    <EmptyState icon="search" title="No student records match your filters" />
                  </td>
                </tr>
              )}
              {data?.items.map((s) => (
                <tr key={s.id} className="clickable" onClick={() => navigate(`/students/${s.id}`)}>
                  {!isArchivedView && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input
                        className="form-check-input"
                        type="checkbox"
                        checked={selected.includes(s.id)}
                        onChange={() => toggleOne(s.id)}
                        aria-label={`Select ${s.studentNumber}`}
                      />
                    </td>
                  )}
                  <td className="text-nowrap id-link">{s.studentNumber}</td>
                  <td className="text-nowrap">
                    <div>{s.lastName || s.firstName ? s.fullName : <Val />}</div>
                    <div className="small text-muted">{s.enrollmentTypeLabel}</div>
                  </td>
                  <td className="text-nowrap">
                    <div>
                      <Val>{s.program?.code}</Val>
                      {s.yearLevel ? ` · Year ${s.yearLevel}` : ''}
                      {s.section ? ` · ${s.section}` : ''}
                    </div>
                    <div className="small text-muted">
                      <Val unknownText="No campus">{s.campus?.name}</Val>
                    </div>
                  </td>
                  <td className="text-nowrap">
                    {s.requiredVerified} / {s.requiredTotal} verified
                  </td>
                  <td>{s.deletedAt ? <span className="badge text-bg-secondary">Archived</span> : <RecordStatusBadge status={s.recordStatus} />}</td>
                  <td className="text-nowrap col-optional">{fmtDate(s.updatedAt)}</td>
                  <td className="text-center">{s.openFlags > 0 ? <span className="badge text-bg-danger">{s.openFlags}</span> : <span className="text-muted">0</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && (
          <div className="card-footer bg-white">
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={(p) => update({ page: String(p) })} />
          </div>
        )}
      </div>

      <Modal
        show={notifyOpen}
        title={`Send notification to ${selected.length} student(s)`}
        onClose={() => setNotifyOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setNotifyOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || notifyForm.title.trim().length < 3 || notifyForm.message.trim().length < 5}
              onClick={sendBulkNotification}
            >
              {busy && <Spinner />}
              Send notification
            </button>
          </>
        }
      >
        <Field label="Title" required help="At least 3 characters.">
          <input
            className="form-control"
            value={notifyForm.title}
            onChange={(e) => setNotifyForm({ ...notifyForm, title: e.target.value })}
            placeholder="e.g. Deadline for pending enrollment documents"
            autoFocus
          />
        </Field>
        <Field label="Message" required help="Sent to the portal inbox of selected students who have portal accounts.">
          <textarea
            className="form-control"
            rows={4}
            value={notifyForm.message}
            onChange={(e) => setNotifyForm({ ...notifyForm, message: e.target.value })}
            placeholder="Enter instructions for the selected students…"
          />
        </Field>
        <div className="form-check">
          <input
            className="form-check-input"
            type="checkbox"
            id="bulk-email"
            checked={notifyForm.email}
            onChange={(e) => setNotifyForm({ ...notifyForm, email: e.target.checked })}
          />
          <label className="form-check-label" htmlFor="bulk-email">
            Also send by email
          </label>
        </div>
      </Modal>
    </>
  );
}
