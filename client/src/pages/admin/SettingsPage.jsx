import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useFetch, useAction } from '../../hooks.js';
import { useAuth } from '../../auth/AuthContext.jsx';
import { useLookups } from '../../components/LookupsContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, Loading, ErrorAlert, Modal, Field, Spinner } from '../../components/ui.jsx';

export default function SettingsPage() {
  const toast = useToast();
  const { refresh } = useAuth();
  const { lookups, reload: reloadLookups } = useLookups();
  const settings = useFetch('/admin/settings');
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, run] = useAction(toast);
  const [campus, setCampus] = useState(null);
  const [program, setProgram] = useState(null);

  useEffect(() => {
    if (settings.data) setForm(settings.data);
  }, [settings.data]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = (e) => {
    e.preventDefault();
    setErrors({});
    run(() => api.put('/admin/settings', form), 'Settings saved.')
      .then(() => {
        refresh();
        reloadLookups();
      })
      .catch((err) => setErrors(err.fields || {}));
  };
  const saveCampus = () => {
    setErrors({});
    return run(() => (campus.id ? api.put(`/admin/campuses/${campus.id}`, campus) : api.post('/admin/campuses', campus)), 'Campus saved.')
      .then(() => {
        setCampus(null);
        reloadLookups();
      })
      .catch((err) => setErrors(err.fields || {}));
  };
  const saveProgram = () => {
    setErrors({});
    return run(() => (program.id ? api.put(`/admin/programs/${program.id}`, program) : api.post('/admin/programs', program)), 'Program saved. All records were re-validated.')
      .then(() => {
        setProgram(null);
        reloadLookups();
      })
      .catch((err) => setErrors(err.fields || {}));
  };

  if (settings.error) return <ErrorAlert error={settings.error} onRetry={settings.reload} />;
  if (!form || !lookups) return <Loading />;

  return (
    <>
      <PageHeader title="System Settings" icon="gear" subtitle="Institution details, active term, campuses, programs and the student privacy notice." />
      <form className="card mb-3" onSubmit={save}>
        <div className="card-header">Institution and active term</div>
        <div className="card-body">
          <div className="row">
            <div className="col-md-6">
              <Field label="Institution name" required error={errors.institutionName}>
                <input className="form-control" value={form.institutionName} onChange={set('institutionName')} />
              </Field>
            </div>
            <div className="col-md-2">
              <Field label="Short name" required error={errors.institutionShortName}>
                <input className="form-control" value={form.institutionShortName} onChange={set('institutionShortName')} />
              </Field>
            </div>
            <div className="col-md-4">
              <Field label="Office (report header)" required error={errors.registrarOffice}>
                <input className="form-control" value={form.registrarOffice} onChange={set('registrarOffice')} />
              </Field>
            </div>
            <div className="col-md-6">
              <Field label="Address (report header)" required error={errors.institutionAddress}>
                <input className="form-control" value={form.institutionAddress} onChange={set('institutionAddress')} />
              </Field>
            </div>
            <div className="col-md-3">
              <Field label="Active academic year" required error={errors.activeAcademicYear} help="Format YYYY-YYYY. Also sets the year in new student numbers.">
                <input className="form-control" value={form.activeAcademicYear} onChange={set('activeAcademicYear')} />
              </Field>
            </div>
            <div className="col-md-3">
              <Field label="Active semester" required error={errors.activeSemester}>
                <select className="form-select" value={form.activeSemester} onChange={set('activeSemester')}>
                  {lookups.semesters.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="col-12">
              <Field label="Data Privacy Notice (shown to students at first sign-in)" required error={errors.privacyNotice}>
                <textarea className="form-control" rows={9} value={form.privacyNotice} onChange={set('privacyNotice')} />
              </Field>
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner />}
            Save settings
          </button>
        </div>
      </form>

      <div className="row g-3">
        <div className="col-lg-5">
          <div className="card">
            <div className="card-header d-flex justify-content-between align-items-center">
              Campuses
              <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => (setErrors({}), setCampus({ code: '', name: '', location: '', active: true }))}>
                <i className="bi bi-plus-lg" /> Add
              </button>
            </div>
            <table className="table align-middle mb-0">
              <tbody>
                {lookups.campuses.map((c) => (
                  <tr key={c.id} className={c.active ? '' : 'opacity-50'}>
                    <td>
                      <div className="fw-semibold">
                        {c.name} <span className="text-muted fw-normal">({c.code})</span>
                      </div>
                      <div className="small text-muted">{c.location}</div>
                    </td>
                    <td className="text-end">
                      <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => (setErrors({}), setCampus({ ...c, location: c.location || '' }))}>
                        <i className="bi bi-pencil" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="col-lg-7">
          <div className="card">
            <div className="card-header d-flex justify-content-between align-items-center">
              Programs and campus offerings
              <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => (setErrors({}), setProgram({ code: '', name: '', college: '', durationYears: 4, active: true, campusIds: [] }))}>
                <i className="bi bi-plus-lg" /> Add
              </button>
            </div>
            <div className="table-responsive">
              <table className="table align-middle mb-0">
                <thead>
                  <tr>
                    <th>Program</th>
                    <th>Years</th>
                    <th>Offered at</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lookups.programs.map((p) => (
                    <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
                      <td>
                        <div className="fw-semibold">
                          {p.code} {!p.active && <span className="badge text-bg-secondary">Phased out</span>}
                        </div>
                        <div className="small text-muted">{p.name}</div>
                      </td>
                      <td>{p.durationYears}</td>
                      <td className="small">
                        {p.campusIds.map((id) => lookups.campuses.find((c) => c.id === id)?.name).filter(Boolean).join(', ') || <span className="text-muted">None</span>}
                      </td>
                      <td className="text-end">
                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => (setErrors({}), setProgram({ ...p, college: p.college || '' }))}>
                          <i className="bi bi-pencil" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <Modal
        show={!!campus}
        title={campus?.id ? 'Edit campus' : 'Add campus'}
        onClose={() => {
          setErrors({});
          setCampus(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => {
                setErrors({});
                setCampus(null);
              }}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveCampus}>
              {busy && <Spinner />}
              Save
            </button>
          </>
        }
      >
        {campus && (
          <>
            <div className="row">
              <div className="col-4">
                <Field label="Code" required error={errors.code}>
                  <input className="form-control" value={campus.code} onChange={(e) => setCampus({ ...campus, code: e.target.value.toUpperCase() })} />
                </Field>
              </div>
              <div className="col-8">
                <Field label="Name" required error={errors.name}>
                  <input className="form-control" value={campus.name} onChange={(e) => setCampus({ ...campus, name: e.target.value })} />
                </Field>
              </div>
            </div>
            <Field label="Location" error={errors.location}>
              <input className="form-control" value={campus.location} onChange={(e) => setCampus({ ...campus, location: e.target.value })} />
            </Field>
            <div className="form-check form-switch">
              <input className="form-check-input" type="checkbox" id="campus-active" checked={campus.active} onChange={(e) => setCampus({ ...campus, active: e.target.checked })} />
              <label className="form-check-label" htmlFor="campus-active">
                Active
              </label>
            </div>
          </>
        )}
      </Modal>

      <Modal
        show={!!program}
        title={program?.id ? `Edit ${program.code}` : 'Add program'}
        onClose={() => {
          setErrors({});
          setProgram(null);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-outline-secondary"
              onClick={() => {
                setErrors({});
                setProgram(null);
              }}
            >
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveProgram}>
              {busy && <Spinner />}
              Save
            </button>
          </>
        }
      >
        {program && (
          <>
            <div className="row">
              <div className="col-4">
                <Field label="Code" required error={errors.code}>
                  <input className="form-control" value={program.code} onChange={(e) => setProgram({ ...program, code: e.target.value.toUpperCase() })} />
                </Field>
              </div>
              <div className="col-8">
                <Field label="Program name" required error={errors.name}>
                  <input className="form-control" value={program.name} onChange={(e) => setProgram({ ...program, name: e.target.value })} />
                </Field>
              </div>
              <div className="col-8">
                <Field label="College" error={errors.college}>
                  <input className="form-control" value={program.college} onChange={(e) => setProgram({ ...program, college: e.target.value })} />
                </Field>
              </div>
              <div className="col-4">
                <Field label="Duration (years)" required error={errors.durationYears}>
                  <input type="number" min={1} max={8} className="form-control" value={program.durationYears} onChange={(e) => setProgram({ ...program, durationYears: e.target.value })} />
                </Field>
              </div>
            </div>
            <Field label="Offered at these campuses" help="Used by the “Campus offers the program” rule.">
              <div className="d-flex flex-wrap gap-3">
                {lookups.campuses.map((c) => (
                  <div className="form-check" key={c.id}>
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id={`po-${c.id}`}
                      checked={program.campusIds.includes(c.id)}
                      onChange={(e) => setProgram({ ...program, campusIds: e.target.checked ? [...program.campusIds, c.id] : program.campusIds.filter((x) => x !== c.id) })}
                    />
                    <label className="form-check-label" htmlFor={`po-${c.id}`}>
                      {c.name}
                    </label>
                  </div>
                ))}
              </div>
            </Field>
            <div className="form-check form-switch">
              <input className="form-check-input" type="checkbox" id="prog-active" checked={program.active} onChange={(e) => setProgram({ ...program, active: e.target.checked })} />
              <label className="form-check-label" htmlFor="prog-active">
                Currently offered (uncheck when phased out)
              </label>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
