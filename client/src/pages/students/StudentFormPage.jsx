import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { useLookups } from '../../components/LookupsContext.jsx';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, Field, Loading, ErrorAlert, Spinner } from '../../components/ui.jsx';

const EMPTY = {
  studentNumber: '',
  lastName: '',
  firstName: '',
  middleName: '',
  suffix: '',
  birthdate: '',
  sex: '',
  civilStatus: '',
  contactNumber: '',
  email: '',
  province: 'Negros Occidental',
  city: '',
  barangay: '',
  streetAddress: '',
  guardianName: '',
  guardianContact: '',
  guardianRelationship: '',
  previousSchool: '',
  programId: '',
  yearLevel: '',
  section: '',
  campusId: '',
  academicYear: '',
  semester: '',
  enrollmentType: 'NEW',
  enrollmentStatus: 'PENDING',
};

// Soft, non-blocking hints. The validation engine is the source of truth after saving.
function hints(f) {
  const h = {};
  if (f.contactNumber && !/^09\d{9}$/.test(f.contactNumber)) h.contactNumber = 'Expected 11 digits starting with 09 (e.g. 09171234567). The record will be flagged if saved like this.';
  if (f.email && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(f.email)) h.email = 'This does not look like a valid email address.';
  if (f.academicYear && !/^\d{4}-\d{4}$/.test(f.academicYear)) h.academicYear = 'Use the format YYYY-YYYY, e.g. 2026-2027.';
  if (f.enrollmentType === 'NEW' && f.yearLevel && Number(f.yearLevel) !== 1) h.yearLevel = 'New students are normally in 1st year.';
  return h;
}

export default function StudentFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const { lookups } = useLookups();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const initKeyRef = useRef(null);

  useEffect(() => {
    const key = editing ? `edit:${id}` : 'new';
    setLoadError(null);
    setErrors({});
    if (!editing) {
      if (!lookups) return;
      if (initKeyRef.current !== key) {
        initKeyRef.current = key;
        setForm({ ...EMPTY, academicYear: lookups.settings.activeAcademicYear, semester: lookups.settings.activeSemester });
      }
      return;
    }
    if (initKeyRef.current === key) return;
    initKeyRef.current = key;
    setForm(null);
    let alive = true;
    api
      .get(`/students/${id}`)
      .then(({ student }) => {
        if (!alive) return;
        if (student.deletedAt) {
          setLoadError(new Error('Archived student records cannot be edited. Restore the record first.'));
          return;
        }
        const f = { ...EMPTY };
        for (const k of Object.keys(EMPTY)) f[k] = student[k] ?? '';
        setForm(f);
      })
      .catch((err) => alive && setLoadError(err));
    return () => {
      alive = false;
    };
  }, [editing, id, lookups]);

  const soft = useMemo(() => (form ? hints(form) : {}), [form]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const offered = useMemo(() => {
    if (!lookups || !form?.programId) return null;
    return lookups.programs.find((p) => String(p.id) === String(form.programId))?.campusIds || [];
  }, [lookups, form?.programId]);

  const submit = async (e) => {
    e.preventDefault();
    setErrors({});
    setBusy(true);
    try {
      const body = { ...form };
      if (!editing && !body.studentNumber) delete body.studentNumber;
      const r = editing ? await api.put(`/students/${id}`, body) : await api.post('/students', body);
      const statusText = { COMPLETE: 'Complete', INCOMPLETE: 'Incomplete', FOR_VERIFICATION: 'For Verification', FLAGGED: 'Flagged' }[r.recordStatus] || r.recordStatus;
      toast.success(
        `${editing ? 'Record updated' : `Record ${r.studentNumber} created`}. Validation result: ${statusText}${r.openIssues ? ` with ${r.openIssues} issue(s) to review` : ''}.`,
      );
      navigate(`/students/${editing ? id : r.id}${r.openIssues ? '?tab=validation' : ''}`);
    } catch (err) {
      setErrors(err.fields || {});
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (loadError) return <ErrorAlert error={loadError} />;
  if (!form || !lookups) return <Loading />;

  const input = (k, props = {}) => (
    <input className={`form-control ${errors[k] ? 'is-invalid' : soft[k] ? 'border-warning' : ''}`} value={form[k]} onChange={set(k)} {...props} />
  );
  const fieldErr = (k) => errors[k];
  const fieldHelp = (k, base) => (soft[k] ? <span className="text-warning-emphasis">{soft[k]}</span> : base);

  return (
    <>
      <PageHeader
        title={editing ? 'Edit Student Record' : 'New Student Record'}
        icon={editing ? 'pencil-square' : 'person-plus'}
        subtitle="Fields left blank are stored as Unknown and will be flagged by the validation rules that need them."
        actions={
          <Link to={editing ? `/students/${id}` : '/students'} className="btn btn-outline-secondary">
            Cancel
          </Link>
        }
      />
      <form onSubmit={submit} noValidate>
        <div className="row g-3">
          <div className="col-xl-6">
            <div className="card h-100">
              <div className="card-header">
                <i className="bi bi-person me-2" />
                Personal information
              </div>
              <div className="card-body">
                <div className="row">
                  <div className="col-md-6">
                    <Field label="Student number" error={fieldErr('studentNumber')} help={editing ? 'Change only to correct a wrong number.' : 'Leave blank to auto-generate (CHMSU-YYYY-NNNNN).'}>
                      {input('studentNumber', { placeholder: editing ? '' : 'Auto-generated' })}
                    </Field>
                  </div>
                  <div className="col-md-6" />
                  <div className="col-md-6">
                    <Field label="Last name" error={fieldErr('lastName')}>
                      {input('lastName', { autoComplete: 'off' })}
                    </Field>
                  </div>
                  <div className="col-md-6">
                    <Field label="First name" error={fieldErr('firstName')}>
                      {input('firstName', { autoComplete: 'off' })}
                    </Field>
                  </div>
                  <div className="col-md-8">
                    <Field label="Middle name" error={fieldErr('middleName')}>
                      {input('middleName')}
                    </Field>
                  </div>
                  <div className="col-md-4">
                    <Field label="Suffix" error={fieldErr('suffix')}>
                      {input('suffix', { placeholder: 'Jr., III' })}
                    </Field>
                  </div>
                  <div className="col-md-4">
                    <Field label="Birthdate" error={fieldErr('birthdate')}>
                      {input('birthdate', { type: 'date' })}
                    </Field>
                  </div>
                  <div className="col-md-4">
                    <Field label="Sex" error={fieldErr('sex')}>
                      <select className="form-select" value={form.sex} onChange={set('sex')}>
                        <option value="">Unknown</option>
                        {lookups.sexValues.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="col-md-4">
                    <Field label="Civil status" error={fieldErr('civilStatus')}>
                      <select className="form-select" value={form.civilStatus} onChange={set('civilStatus')}>
                        <option value="">Unknown</option>
                        {lookups.civilStatusValues.map((v) => (
                          <option key={v}>{v}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-xl-6">
            <div className="card h-100">
              <div className="card-header">
                <i className="bi bi-telephone me-2" />
                Contact and address
              </div>
              <div className="card-body">
                <div className="row">
                  <div className="col-md-6">
                    <Field label="Mobile number" error={fieldErr('contactNumber')} help={fieldHelp('contactNumber', 'Format: 09XXXXXXXXX')}>
                      {input('contactNumber', { inputMode: 'tel', placeholder: '09171234567' })}
                    </Field>
                  </div>
                  <div className="col-md-6">
                    <Field label="Email address" error={fieldErr('email')} help={fieldHelp('email')}>
                      {input('email', { type: 'email' })}
                    </Field>
                  </div>
                  <div className="col-md-6">
                    <Field label="Province" error={fieldErr('province')}>
                      {input('province')}
                    </Field>
                  </div>
                  <div className="col-md-6">
                    <Field label="City / Municipality" error={fieldErr('city')}>
                      {input('city')}
                    </Field>
                  </div>
                  <div className="col-md-6">
                    <Field label="Barangay" error={fieldErr('barangay')}>
                      {input('barangay')}
                    </Field>
                  </div>
                  <div className="col-md-6">
                    <Field label="House no. / Street" error={fieldErr('streetAddress')}>
                      {input('streetAddress')}
                    </Field>
                  </div>
                </div>
                <hr />
                <div className="fw-semibold small text-muted mb-2">PARENT / GUARDIAN (required for students under 18)</div>
                <div className="row">
                  <div className="col-md-6">
                    <Field label="Guardian name" error={fieldErr('guardianName')}>
                      {input('guardianName')}
                    </Field>
                  </div>
                  <div className="col-md-3">
                    <Field label="Relationship" error={fieldErr('guardianRelationship')}>
                      {input('guardianRelationship', { placeholder: 'Mother' })}
                    </Field>
                  </div>
                  <div className="col-md-3">
                    <Field label="Guardian mobile" error={fieldErr('guardianContact')}>
                      {input('guardianContact', { inputMode: 'tel' })}
                    </Field>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="col-12">
            <div className="card">
              <div className="card-header">
                <i className="bi bi-mortarboard me-2" />
                Academic information
              </div>
              <div className="card-body">
                <div className="row">
                  <div className="col-md-4 col-lg-3">
                    <Field label="Enrollment type" required error={fieldErr('enrollmentType')}>
                      <select className="form-select" value={form.enrollmentType} onChange={set('enrollmentType')}>
                        {lookups.enrollmentTypes.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="col-md-4 col-lg-3">
                    <Field label="Enrollment status" error={fieldErr('enrollmentStatus')}>
                      <select className="form-select" value={form.enrollmentStatus} onChange={set('enrollmentStatus')}>
                        {lookups.enrollmentStatuses.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="col-md-4 col-lg-6">
                    {(form.enrollmentType === 'TRANSFEREE' || form.previousSchool) && (
                      <Field label="Previous school" error={fieldErr('previousSchool')} help={form.enrollmentType === 'TRANSFEREE' ? 'Required for transferees.' : 'Optional for non-transferees.'}>
                        {input('previousSchool')}
                      </Field>
                    )}
                  </div>
                  <div className="col-md-6 col-lg-4">
                    <Field label="Program" error={fieldErr('programId')}>
                      <select className="form-select" value={form.programId} onChange={set('programId')}>
                        <option value="">Unknown</option>
                        {lookups.programs.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} - {p.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="col-md-6 col-lg-3">
                    <Field
                      label="Campus"
                      error={fieldErr('campusId')}
                      help={offered && form.campusId && !offered.includes(Number(form.campusId)) ? <span className="text-warning-emphasis">This program is not offered at the selected campus.</span> : null}
                    >
                      <select className="form-select" value={form.campusId} onChange={set('campusId')}>
                        <option value="">Unknown</option>
                        {lookups.campuses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {offered && !offered.includes(c.id) ? ' (program not offered)' : ''}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="col-6 col-md-3 col-lg-2">
                    <Field label="Year level" error={fieldErr('yearLevel')} help={fieldHelp('yearLevel')}>
                      <select className="form-select" value={form.yearLevel} onChange={set('yearLevel')}>
                        <option value="">Unknown</option>
                        {[1, 2, 3, 4, 5, 6].map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div className="col-6 col-md-3 col-lg-3">
                    <Field label="Section" error={fieldErr('section')}>
                      {input('section', { placeholder: '1A' })}
                    </Field>
                  </div>
                  <div className="col-6 col-md-3">
                    <Field label="Academic year" error={fieldErr('academicYear')} help={fieldHelp('academicYear', 'e.g. 2026-2027')}>
                      {input('academicYear')}
                    </Field>
                  </div>
                  <div className="col-6 col-md-3">
                    <Field label="Semester" error={fieldErr('semester')}>
                      <select className="form-select" value={form.semester} onChange={set('semester')}>
                        <option value="">Unknown</option>
                        {lookups.semesters.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="d-flex gap-2 mt-3">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? <Spinner /> : <i className="bi bi-save me-1" />}
            {editing ? 'Save changes and validate' : 'Create record and validate'}
          </button>
          <Link to={editing ? `/students/${id}` : '/students'} className="btn btn-outline-secondary">
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}
