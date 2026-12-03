import { useEffect, useState } from 'react';
import { api, qs } from '../../api.js';
import { useFetch, useAction, useDebounced } from '../../hooks.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useLookups } from '../../components/LookupsContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, Pagination, Loading, ErrorAlert, EmptyState, Modal, Field, Spinner } from '../../components/ui.jsx';
import { fmtDateTime, fmtDate } from '../../lib/format.js';

const BLANK = { email: '', firstName: '', lastName: '', role: 'REGISTRAR', studentId: '', assignments: [] };
const ROLE_VARIANT = { ADMIN: 'dark', REGISTRAR: 'primary', FACULTY: 'info', STUDENT: 'secondary' };

export default function UsersPage() {
  const { user: me } = useAuth();
  const { lookups } = useLookups();
  const toast = useToast();
  const [f, setF] = useState({ role: '', status: '', search: '', page: 1 });
  const search = useDebounced(f.search);
  const { data, loading, error, reload } = useFetch(`/admin/users${qs({ ...f, search })}`);
  const [busy, run] = useAction(toast);
  const [edit, setEdit] = useState(null);
  const [errors, setErrors] = useState({});
  const [temp, setTemp] = useState(null);
  const [studentSearch, setStudentSearch] = useState('');
  const sSearch = useDebounced(studentSearch);
  const [unlinked, setUnlinked] = useState([]);

  useEffect(() => {
    if (edit?.role !== 'STUDENT') return;
    api
      .get(`/admin/users/unlinked-students${qs({ search: sSearch })}`)
      .then(setUnlinked)
      .catch(() => {});
  }, [edit?.role, sSearch]);

  const set = (k, v) => setEdit((e) => ({ ...e, [k]: v }));
  const open = (u) => {
    setErrors({});
    setStudentSearch('');
    setEdit(u ? { id: u.id, email: u.email, firstName: u.firstName, lastName: u.lastName, role: u.role, studentId: u.student?.id || '', linked: u.student, assignments: u.assignments.map((a) => ({ programId: a.programId, section: a.section || '' })) } : { ...BLANK });
  };

  const save = () => {
    setErrors({});
    const body = {
      email: edit.email,
      firstName: edit.firstName,
      lastName: edit.lastName,
      role: edit.role,
      studentId: edit.role === 'STUDENT' && edit.studentId ? Number(edit.studentId) : null,
      assignments: edit.role === 'FACULTY' ? edit.assignments.filter((a) => a.programId).map((a) => ({ programId: Number(a.programId), section: a.section || null })) : [],
    };
    run(() => (edit.id ? api.put(`/admin/users/${edit.id}`, body) : api.post('/admin/users', body)), 'Account saved.')
      .then((r) => {
        setEdit(null);
        reload(true);
        if (r.tempPassword) setTemp({ email: r.user.email, password: r.tempPassword });
      })
      .catch((err) => setErrors(err.fields || {}));
  };
  const act = (fn, msg) => run(fn, msg).then((r) => (reload(true), r)).catch(() => {});

  return (
    <>
      <PageHeader
        title="User Accounts"
        icon="person-gear"
        subtitle="Create accounts for all roles, assign faculty to programs, link students to their records, and control access."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => open(null)}>
            <i className="bi bi-person-plus me-1" />
            New account
          </button>
        }
      />
      <div className="card mb-3">
        <div className="card-body filter-bar">
          <div className="row g-2">
            <div className="col-md-5">
              <input className="form-control" placeholder="Search name or email" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value, page: 1 })} />
            </div>
            <div className="col-md-3">
              <select className="form-select" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, page: 1 })} aria-label="Role">
                <option value="">All roles</option>
                {lookups && Object.entries(lookups.roles).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="col-md-3">
              <select className="form-select" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })} aria-label="Status">
                <option value="">Active and inactive</option>
                <option value="active">Active only</option>
                <option value="inactive">Deactivated only</option>
              </select>
            </div>
          </div>
        </div>
      </div>
      <ErrorAlert error={error} onRetry={reload} />
      <div className="card">
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Linked to</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {loading && !data && (
                <tr>
                  <td colSpan={6}>
                    <Loading />
                  </td>
                </tr>
              )}
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <EmptyState title="No accounts found" />
                  </td>
                </tr>
              )}
              {data?.items.map((u) => (
                <tr key={u.id} className={u.active ? '' : 'opacity-50'}>
                  <td>
                    <div className="fw-semibold">
                      {u.firstName} {u.lastName} {u.id === me.id && <span className="badge text-bg-light border">you</span>}
                    </div>
                    <div className="small text-muted">{u.email}</div>
                  </td>
                  <td>
                    <span className={`badge text-bg-${ROLE_VARIANT[u.role]}`}>{lookups?.roles[u.role] || u.role}</span>
                  </td>
                  <td className="small">
                    {u.student && <span>{u.student.studentNumber}</span>}
                    {u.assignments.length > 0 && u.assignments.map((a) => `${a.program}${a.section ? ` (${a.section})` : ''}`).join(', ')}
                    {u.role === 'STUDENT' && <div className="text-muted">Privacy notice: {u.privacyAcceptedAt ? fmtDate(u.privacyAcceptedAt) : 'not acknowledged'}</div>}
                  </td>
                  <td>
                    {u.locked ? <span className="badge text-bg-danger">Locked</span> : u.active ? <span className="badge text-bg-success">Active</span> : <span className="badge text-bg-secondary">Deactivated</span>}
                    {u.mustChangePassword && <div className="small text-muted">temporary password</div>}
                  </td>
                  <td className="small">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'}</td>
                  <td className="text-end text-nowrap">
                    <div className="btn-group btn-group-sm">
                      <button type="button" className="btn btn-outline-primary" title="Edit" onClick={() => open(u)}>
                        <i className="bi bi-pencil" />
                      </button>
                      {u.id !== me.id && (
                        <button
                          type="button"
                          className="btn btn-outline-secondary"
                          title="Reset password"
                          disabled={busy}
                          onClick={() => window.confirm(`Reset the password of ${u.email}?`) && act(() => api.post(`/admin/users/${u.id}/reset-password`)).then((r) => r && setTemp({ email: u.email, password: r.tempPassword }))}
                        >
                          <i className="bi bi-key" />
                        </button>
                      )}
                      {u.locked && (
                        <button type="button" className="btn btn-outline-warning" title="Unlock" disabled={busy} onClick={() => act(() => api.post(`/admin/users/${u.id}/unlock`), 'Account unlocked.')}>
                          <i className="bi bi-unlock" />
                        </button>
                      )}
                      {u.id !== me.id && (
                        <button
                          type="button"
                          className={`btn btn-outline-${u.active ? 'danger' : 'success'}`}
                          title={u.active ? 'Deactivate' : 'Activate'}
                          disabled={busy}
                          onClick={() => act(() => api.patch(`/admin/users/${u.id}/active`, { active: !u.active }), `Account ${u.active ? 'deactivated' : 'activated'}.`)}
                        >
                          <i className={`bi bi-${u.active ? 'person-slash' : 'person-check'}`} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && (
          <div className="card-footer bg-white">
            <Pagination page={data.page} pages={data.pages} total={data.total} onPage={(p) => setF({ ...f, page: p })} />
          </div>
        )}
      </div>

      <Modal
        show={!!edit}
        static
        title={edit?.id ? 'Edit account' : 'New account'}
        onClose={() => setEdit(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setEdit(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>
              {busy && <Spinner />}
              Save
            </button>
          </>
        }
      >
        {edit && lookups && (
          <>
            <Field label="Role" required error={errors.role}>
              <select className="form-select" value={edit.role} disabled={edit.id === me.id} onChange={(e) => set('role', e.target.value)}>
                {Object.entries(lookups.roles).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </Field>
            <div className="row">
              <div className="col-6">
                <Field label="First name" required error={errors.firstName}>
                  <input className="form-control" value={edit.firstName} onChange={(e) => set('firstName', e.target.value)} />
                </Field>
              </div>
              <div className="col-6">
                <Field label="Last name" required error={errors.lastName}>
                  <input className="form-control" value={edit.lastName} onChange={(e) => set('lastName', e.target.value)} />
                </Field>
              </div>
            </div>
            <Field label="Email (used to sign in)" required error={errors.email}>
              <input type="email" className="form-control" value={edit.email} onChange={(e) => set('email', e.target.value)} />
            </Field>
            {edit.role === 'STUDENT' && (
              <Field label="Linked student record" required help="Only records without a portal account are listed.">
                <input className="form-control mb-2" placeholder="Search student number or name" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
                <select className="form-select" size={5} value={edit.studentId} onChange={(e) => set('studentId', e.target.value)}>
                  {edit.linked && (
                    <option value={edit.linked.id}>
                      {edit.linked.studentNumber} - {edit.linked.firstName} {edit.linked.lastName} (current)
                    </option>
                  )}
                  {unlinked.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.studentNumber} - {s.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {edit.role === 'FACULTY' && (
              <Field label="Program assignments" help="Faculty can view students of these programs. Leave the section blank for all sections.">
                {edit.assignments.map((a, i) => (
                  <div className="input-group mb-2" key={i}>
                    <select className="form-select" value={a.programId} onChange={(e) => set('assignments', edit.assignments.map((x, j) => (j === i ? { ...x, programId: e.target.value } : x)))}>
                      <option value="">Program…</option>
                      {lookups.programs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code}
                        </option>
                      ))}
                    </select>
                    <input className="form-control" placeholder="Section (optional)" value={a.section} onChange={(e) => set('assignments', edit.assignments.map((x, j) => (j === i ? { ...x, section: e.target.value } : x)))} />
                    <button type="button" className="btn btn-outline-danger" onClick={() => set('assignments', edit.assignments.filter((_, j) => j !== i))}>
                      <i className="bi bi-x-lg" />
                    </button>
                  </div>
                ))}
                <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => set('assignments', [...edit.assignments, { programId: '', section: '' }])}>
                  <i className="bi bi-plus-lg me-1" />
                  Add program
                </button>
              </Field>
            )}
            {!edit.id && <div className="alert alert-info small mb-0">A temporary password will be generated and shown once. The user must change it at first sign-in.</div>}
          </>
        )}
      </Modal>

      <Modal
        show={!!temp}
        title="Temporary password"
        onClose={() => setTemp(null)}
        footer={
          <button type="button" className="btn btn-primary" onClick={() => setTemp(null)}>
            Done
          </button>
        }
      >
        <p>
          Give this temporary password to <strong>{temp?.email}</strong> through a secure channel. It is shown only once and must be changed at first sign-in.
        </p>
        <div className="fs-4 fw-bold font-monospace text-center p-3 bg-light rounded user-select-all">{temp?.password}</div>
      </Modal>
    </>
  );
}
