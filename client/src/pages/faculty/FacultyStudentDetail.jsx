import { Link, useParams } from 'react-router-dom';
import { useFetch } from '../../hooks.js';
import { PageHeader, RecordStatusBadge, RequirementBadge, Loading, ErrorAlert, ProgressBar, Val } from '../../components/ui.jsx';
import { yearLabel } from '../../lib/format.js';

export default function FacultyStudentDetail() {
  const { id } = useParams();
  const { data, loading, error } = useFetch(`/faculty/students/${id}`);
  if (error) return <ErrorAlert error={error} />;
  if (loading || !data) return <Loading />;
  const { student: s, progress, requirements } = data;
  return (
    <>
      <PageHeader
        title={s.fullName}
        icon="person-badge"
        subtitle={`${s.studentNumber} · ${s.program?.code || ''}`}
        actions={
          <Link to="/faculty" className="btn btn-outline-secondary">
            <i className="bi bi-arrow-left me-1" />
            Back to my students
          </Link>
        }
      >
        <div className="mt-2">
          <RecordStatusBadge status={s.recordStatus} large />
        </div>
      </PageHeader>
      <div className="alert alert-light border small">
        <i className="bi bi-shield-lock me-1" />
        Read-only view. Personal details and submitted documents are restricted to the Registrar’s Office under the Data Privacy Act.
      </div>
      <div className="row g-3">
        <div className="col-lg-5">
          <div className="card">
            <div className="card-header">Academic information</div>
            <div className="card-body">
              <dl className="row kv mb-0">
                <dt className="col-5">Program</dt>
                <dd className="col-7">{s.program ? `${s.program.code} - ${s.program.name}` : <Val />}</dd>
                <dt className="col-5">Year level</dt>
                <dd className="col-7">
                  <Val>{s.yearLevel ? yearLabel(s.yearLevel) : null}</Val>
                </dd>
                <dt className="col-5">Section</dt>
                <dd className="col-7">
                  <Val>{s.section}</Val>
                </dd>
                <dt className="col-5">Campus</dt>
                <dd className="col-7">
                  <Val>{s.campus}</Val>
                </dd>
                <dt className="col-5">Enrollment type</dt>
                <dd className="col-7">{s.enrollmentType}</dd>
                <dt className="col-5">Enrollment status</dt>
                <dd className="col-7">{s.enrollmentStatusLabel}</dd>
                <dt className="col-5">Email</dt>
                <dd className="col-7">
                  <Val>{s.email}</Val>
                </dd>
              </dl>
            </div>
          </div>
        </div>
        <div className="col-lg-7">
          <div className="card">
            <div className="card-header">Requirements status</div>
            <div className="card-body">
              <ProgressBar value={progress.requiredVerified} total={progress.requiredTotal} label="Required documents verified" />
            </div>
            <table className="table align-middle mb-0">
              <tbody>
                {requirements.map((r) => (
                  <tr key={r.name}>
                    <td>{r.name}</td>
                    <td>{r.isRequired ? <span className="badge text-bg-dark">Required</span> : <span className="badge text-bg-light border">Optional</span>}</td>
                    <td className="text-end">
                      <RequirementBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
