import { useState } from 'react';
import { api } from '../api.js';
import { useFetch, useAction } from '../hooks.js';
import { useLookups } from '../components/LookupsContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, Loading, ErrorAlert, Modal, Field, Spinner } from '../components/ui.jsx';

const BLANK = { code: '', name: '', description: '', isRequired: true, enrollmentTypes: [], programIds: [], active: true, sortOrder: 99 };

export default function RequirementsPage() {
  const { lookups } = useLookups();
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/requirements');
  const [busy, run] = useAction(toast);
  const [edit, setEdit] = useState(null);
  const [errors, setErrors] = useState({});
  const set = (k, v) => setEdit((e) => ({ ...e, [k]: v }));
  const toggleIn = (k, v) => set(k, edit[k].includes(v) ? edit[k].filter((x) => x !== v) : [...edit[k], v]);

  const save = () => {
    setErrors({});
    const body = { ...edit, sortOrder: Number(edit.sortOrder) || 0 };
    run(() => (edit.id ? api.put(`/requirements/${edit.id}`, body) : api.post('/requirements', body)), (r) => `Requirement saved. Checklists updated and ${r.revalidated} record(s) re-validated.`)
      .then(() => {
        setEdit(null);
        reload(true);
      })
      .catch((err) => setErrors(err.fields || {}));
  };
  const toggle = (r) =>
    run(() => api.patch(`/requirements/${r.id}/toggle`, { active: !r.active }), `${r.code} ${r.active ? 'deactivated' : 'activated'}.`)
      .then(() => reload(true))
      .catch(() => {});

  const typeLabel = (v) => lookups?.enrollmentTypes.find((t) => t.value === v)?.label || v;
  const programCode = (id) => lookups?.programs.find((p) => p.id === id)?.code || id;

  return (
    <>
      <PageHeader
        title="Requirements Checklist"
        icon="list-check"
        subtitle="The catalogue of admission and enrollment documents. Each student’s checklist is generated from it by enrollment type and program."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setErrors({});
              setEdit({ ...BLANK });
            }}
          >
            <i className="bi bi-plus-lg me-1" />
            New requirement
          </button>
        }
      />
      <ErrorAlert error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      {data && (
        <div className="card">
          <div className="table-responsive">
            <table className="table align-middle mb-0">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Requirement</th>
                  <th>Type</th>
                  <th>Applies to</th>
                  <th className="text-center">Verified</th>
                  <th className="text-center">Submitted</th>
                  <th className="text-center">Pending</th>
                  <th className="text-center">Rejected</th>
                  <th>Active</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id} className={r.active ? '' : 'opacity-50'}>
                    <td className="fw-semibold text-nowrap">{r.code}</td>
                    <td>
                      <div>{r.name}</div>
                      <div className="small text-muted">{r.description}</div>
                    </td>
                    <td>{r.isRequired ? <span className="badge text-bg-dark">Required</span> : <span className="badge text-bg-light border">Optional</span>}</td>
                    <td className="small">
                      {r.enrollmentTypes.length ? r.enrollmentTypes.map(typeLabel).join(', ') : 'All enrollment types'}
                      <div className="text-muted">{r.programIds.length ? `Only ${r.programIds.map(programCode).join(', ')}` : 'All programs'}</div>
                    </td>
                    <td className="text-center text-success">{r.counts.VERIFIED}</td>
                    <td className="text-center text-info">{r.counts.SUBMITTED}</td>
                    <td className="text-center">{r.counts.PENDING}</td>
                    <td className="text-center text-danger">{r.counts.REJECTED}</td>
                    <td>
                      <div className="form-check form-switch mb-0">
                        <input className="form-check-input" type="checkbox" checked={r.active} disabled={busy} onChange={() => toggle(r)} aria-label={`Activate ${r.code}`} />
                      </div>
                    </td>
                    <td className="text-end">
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => {
                          setErrors({});
                          setEdit({ ...r, description: r.description || '' });
                        }}
                      >
                        <i className="bi bi-pencil" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        show={!!edit}
        static
        title={edit?.id ? `Edit ${edit.code}` : 'New requirement'}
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
            <div className="row">
              <div className="col-4">
                <Field label="Code" required error={errors.code}>
                  <input className="form-control" value={edit.code} disabled={!!edit.id} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="REQ-15" />
                </Field>
              </div>
              <div className="col-8">
                <Field label="Name" required error={errors.name}>
                  <input className="form-control" value={edit.name} onChange={(e) => set('name', e.target.value)} />
                </Field>
              </div>
            </div>
            <Field label="Description" error={errors.description}>
              <textarea className="form-control" rows={2} value={edit.description} onChange={(e) => set('description', e.target.value)} />
            </Field>
            <Field label="Classification">
              <div className="d-flex gap-3">
                {[
                  [true, 'Required'],
                  [false, 'Optional'],
                ].map(([v, l]) => (
                  <div className="form-check" key={l}>
                    <input className="form-check-input" type="radio" id={`req-${l}`} checked={edit.isRequired === v} onChange={() => set('isRequired', v)} />
                    <label className="form-check-label" htmlFor={`req-${l}`}>
                      {l}
                    </label>
                  </div>
                ))}
              </div>
            </Field>
            <Field label="Enrollment types" help="Leave all unchecked to apply to every enrollment type.">
              <div className="d-flex flex-wrap gap-3">
                {lookups.enrollmentTypes.map((t) => (
                  <div className="form-check" key={t.value}>
                    <input className="form-check-input" type="checkbox" id={`ret-${t.value}`} checked={edit.enrollmentTypes.includes(t.value)} onChange={() => toggleIn('enrollmentTypes', t.value)} />
                    <label className="form-check-label" htmlFor={`ret-${t.value}`}>
                      {t.label}
                    </label>
                  </div>
                ))}
              </div>
            </Field>
            <Field label="Programs" help="Leave all unchecked to apply to every program.">
              <div className="d-flex flex-wrap gap-3">
                {lookups.programs.map((p) => (
                  <div className="form-check" key={p.id}>
                    <input className="form-check-input" type="checkbox" id={`rp-${p.id}`} checked={edit.programIds.includes(p.id)} onChange={() => toggleIn('programIds', p.id)} />
                    <label className="form-check-label" htmlFor={`rp-${p.id}`}>
                      {p.code}
                    </label>
                  </div>
                ))}
              </div>
            </Field>
            <div className="row">
              <div className="col-4">
                <Field label="Display order">
                  <input type="number" className="form-control" value={edit.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} />
                </Field>
              </div>
              <div className="col-4">
                <Field label="Active">
                  <div className="form-check form-switch mt-1">
                    <input className="form-check-input" type="checkbox" checked={edit.active} onChange={(e) => set('active', e.target.checked)} />
                  </div>
                </Field>
              </div>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
