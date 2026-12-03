import { useFetch } from '../../hooks.js';
import { PageHeader, RecordStatusBadge, Loading, ErrorAlert, Val } from '../../components/ui.jsx';
import { fmtDate, fmtDateTime, yearLabel } from '../../lib/format.js';

function KV({ label, children }) {
  return (
    <div className="col-sm-6 col-lg-4">
      <dt>{label}</dt>
      <dd>
        <Val unknownText="Not on record">{children}</Val>
      </dd>
    </div>
  );
}

export default function PortalProfile() {
  const { data, loading, error, reload } = useFetch('/portal/me');
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (loading || !data) return <Loading />;
  const { student: s, statusHistory } = data;
  return (
    <>
      <PageHeader title="My Record" icon="person-vcard" subtitle="The information the Registrar’s Office has on file for you.">
        <div className="mt-2">
          <RecordStatusBadge status={s.recordStatus} large />
        </div>
      </PageHeader>
      <div className="alert alert-light border small">
        <i className="bi bi-info-circle me-1" />
        Items marked <span className="text-unknown">Not on record</span> are missing. If anything is missing or wrong, contact the Office of the University Registrar to have it corrected - you have the right to access and correct your personal data (RA 10173).
      </div>
      <div className="card mb-3">
        <div className="card-header">Personal information</div>
        <div className="card-body">
          <dl className="row kv mb-0">
            <KV label="Student number">{s.studentNumber}</KV>
            <KV label="Last name">{s.lastName}</KV>
            <KV label="First name">{s.firstName}</KV>
            <KV label="Middle name">{s.middleName}</KV>
            <KV label="Birthdate">{s.birthdate ? fmtDate(s.birthdate) : null}</KV>
            <KV label="Sex">{s.sex}</KV>
            <KV label="Civil status">{s.civilStatus}</KV>
            <KV label="Mobile number">{s.contactNumber}</KV>
            <KV label="Email address">{s.email}</KV>
            <KV label="Address">{[s.streetAddress, s.barangay, s.city, s.province].filter(Boolean).join(', ')}</KV>
            <KV label="Parent / Guardian">{s.guardianName ? `${s.guardianName}${s.guardianRelationship ? ` (${s.guardianRelationship})` : ''}` : null}</KV>
            <KV label="Guardian mobile">{s.guardianContact}</KV>
          </dl>
        </div>
      </div>
      <div className="row g-3">
        <div className="col-lg-7">
          <div className="card h-100">
            <div className="card-header">Academic information</div>
            <div className="card-body">
              <dl className="row kv mb-0">
                <KV label="Program">{s.program ? `${s.program.code} - ${s.program.name}` : null}</KV>
                <KV label="Campus">{s.campus?.name}</KV>
                <KV label="Year level / Section">{s.yearLevel ? `${yearLabel(s.yearLevel)}${s.section ? ` · ${s.section}` : ''}` : null}</KV>
                <KV label="Academic year">{s.academicYear}</KV>
                <KV label="Semester">{s.semester}</KV>
                <KV label="Enrollment type">{s.enrollmentTypeLabel}</KV>
                <KV label="Enrollment status">{s.enrollmentStatusLabel}</KV>
                <KV label="Previous school">{s.previousSchool}</KV>
              </dl>
            </div>
          </div>
        </div>
        <div className="col-lg-5">
          <div className="card h-100">
            <div className="card-header">Record status history</div>
            <ul className="list-group list-group-flush">
              {statusHistory.length === 0 && <li className="list-group-item text-muted small">No changes yet.</li>}
              {statusHistory.map((h) => (
                <li key={h.id} className="list-group-item d-flex justify-content-between align-items-center">
                  <RecordStatusBadge status={h.to} />
                  <span className="small text-muted">{fmtDateTime(h.changedAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
