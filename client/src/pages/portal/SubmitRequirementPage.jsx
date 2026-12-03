import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { useFetch, useAction } from '../../hooks.js';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, Loading, ErrorAlert, RequirementBadge, Spinner } from '../../components/ui.jsx';
import { bytes, yearLabel } from '../../lib/format.js';

const TYPES = { 'application/pdf': 'PDF', 'image/jpeg': 'JPG', 'image/png': 'PNG' };
const MAX = 5 * 1024 * 1024;

function Step({ n, label, state }) {
  // state: done | current | todo
  return (
    <div className={`wizard-step ${state}`}>
      <span className="dot">{state === 'done' ? <i className="bi bi-check-lg" /> : n}</span>
      <span>{label}</span>
    </div>
  );
}

export default function SubmitRequirementPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, loading, error } = useFetch('/portal/me');
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, run] = useAction(toast);
  const inputRef = useRef(null);

  const item = data?.checklist.find((i) => String(i.id) === String(id));
  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => previewUrl && URL.revokeObjectURL(previewUrl), [previewUrl]);

  const choose = (f) => {
    setFileError('');
    setConfirmed(false);
    if (!f) return;
    if (!TYPES[f.type]) {
      setFile(null);
      setFileError('This file type is not accepted. Choose a PDF, JPG or PNG file.');
      return;
    }
    if (f.size > MAX) {
      setFile(null);
      setFileError(`This file is ${bytes(f.size)}. The maximum size is 5 MB. Reduce the scan resolution and try again.`);
      return;
    }
    setFile(f);
  };

  const submit = () =>
    run(() => api.upload(`/portal/requirements/${id}/upload`, file))
      .then(() => {
        setDone(true);
        window.dispatchEvent(new Event('sirms:notifications'));
      })
      .catch((err) => setFileError(err.message));

  if (error) return <ErrorAlert error={error} />;
  if (loading || !data) return <Loading />;
  const s = data.student;
  if (!item) {
    return (
      <div className="alert alert-warning">
        This requirement is not on your checklist. <Link to="/portal">Back to my requirements</Link>
      </div>
    );
  }
  const locked = item.status === 'VERIFIED';
  const step = done ? 3 : file ? 2 : 1;

  return (
    <>
      <PageHeader
        title={`Submit your ${item.name}`}
        crumb={`My requirements / ${item.name}`}
        subtitle={`${s.fullName} · ${s.studentNumber}${s.yearLevel ? ` · ${yearLabel(s.yearLevel)}` : ''}`}
        actions={
          <Link to="/portal" className="btn btn-outline-secondary">
            <i className="bi bi-arrow-left me-2" />
            Back to requirements
          </Link>
        }
      />

      <div className="card mb-3">
        <div className="card-body d-flex flex-wrap gap-4 py-3">
          <Step n={1} label="Choose document" state={step > 1 ? 'done' : 'current'} />
          <Step n={2} label="Review file" state={step > 2 ? 'done' : step === 2 ? 'current' : 'todo'} />
          <Step n={3} label="Registrar verification" state={step === 3 ? 'current' : 'todo'} />
        </div>
      </div>

      <div className="alert alert-info d-flex gap-2">
        <i className="bi bi-info-circle" />
        <div>
          <strong>Submission does not mean verification</strong>
          <div>A submitted document enters For Verification. Only registrar review can mark it Verified. Your overall record stays Incomplete while other required items are pending.</div>
        </div>
      </div>

      <div className="row g-3">
        <div className="col-lg-8">
          {locked ? (
            <div className="card">
              <div className="card-body">
                <div className="alert alert-success mb-0 d-flex gap-2">
                  <i className="bi bi-check-circle" />
                  <div>
                    <strong>This requirement is already verified.</strong>
                    <div>No upload is needed. Contact the Registrar’s Office if the document must be replaced.</div>
                  </div>
                </div>
              </div>
            </div>
          ) : done ? (
            <div className="card">
              <div className="card-header">Submitted for verification</div>
              <div className="card-body">
                <div className="alert alert-success d-flex gap-2">
                  <i className="bi bi-check-circle" />
                  <div>
                    <strong>{file?.name} was submitted.</strong>
                    <div>The Registrar’s Office has been notified. You will get a notification when it is verified or if a clearer copy is needed.</div>
                  </div>
                </div>
                <div className="d-flex gap-2">
                  <button type="button" className="btn btn-primary" onClick={() => navigate('/portal')}>
                    Back to my requirements
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="card-header">
                Choose a file
                <div className="small text-muted fw-normal">
                  {item.name} · {item.isRequired ? 'Required' : 'Optional'} · {item.code}
                </div>
              </div>
              <div className="card-body">
                <p>{item.description || 'Upload a full, readable copy.'} Do not include unrelated personal documents.</p>
                {item.status === 'REJECTED' && (
                  <div className="alert alert-danger d-flex gap-2">
                    <i className="bi bi-exclamation-circle" />
                    <div>
                      <strong>Your previous copy was not accepted.</strong>
                      <div>{item.rejectionReason || 'Please upload a corrected copy.'}</div>
                    </div>
                  </div>
                )}
                <div
                  className={`dropzone mb-3 ${dragging ? 'dragging' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    choose(e.dataTransfer.files[0]);
                  }}
                >
                  <i className="bi bi-cloud-arrow-up fs-3 text-chmsu d-block mb-2" />
                  <div className="fw-semibold mb-3">Drag a file here or choose from your device</div>
                  <input ref={inputRef} type="file" accept=".pdf,.jpg,.jpeg,.png" hidden onChange={(e) => choose(e.target.files[0])} />
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    onClick={() => {
                      inputRef.current.value = '';
                      inputRef.current.click();
                    }}
                  >
                    <i className="bi bi-folder2-open me-2" />
                    Choose file
                  </button>
                  <div className="small text-muted mt-3">PDF, JPG, PNG · Up to 5 MB per file</div>
                </div>

                {fileError && (
                  <div className="alert alert-danger d-flex gap-2" role="alert">
                    <i className="bi bi-exclamation-circle" />
                    <div>{fileError}</div>
                  </div>
                )}

                {file && (
                  <div className="border rounded p-3 mb-3">
                    <div className="d-flex align-items-center gap-3 mb-3">
                      <div className="initials" style={{ width: 44, height: 44, fontSize: '1.1rem' }}>
                        <i className="bi bi-file-earmark-text" />
                      </div>
                      <div className="flex-grow-1 min-w-0">
                        <div className="fw-semibold text-truncate">{file.name}</div>
                        <div className="small text-muted">
                          {bytes(file.size)} · {TYPES[file.type]} · Selected file
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm"
                        onClick={() => {
                          setFile(null);
                          setConfirmed(false);
                        }}
                      >
                        <i className="bi bi-x-lg me-1" />
                        Remove
                      </button>
                    </div>
                    <div className="d-flex flex-wrap align-items-center gap-2">
                      <a className="btn btn-outline-secondary btn-sm" href={previewUrl} target="_blank" rel="noreferrer">
                        <i className="bi bi-eye me-1" />
                        Preview file
                      </a>
                      <span className="status-text pill tone-green">
                        <i className="bi bi-check-lg" />
                        Ready to submit
                      </span>
                    </div>
                  </div>
                )}

                <div className="form-check mb-4">
                  <input className="form-check-input" type="checkbox" id="confirm-file" checked={confirmed} disabled={!file} onChange={(e) => setConfirmed(e.target.checked)} />
                  <label className="form-check-label" htmlFor="confirm-file">
                    I checked that this file belongs to me and is the correct requirement.
                  </label>
                </div>
                <div className="d-flex justify-content-between">
                  <Link to="/portal" className="btn btn-outline-secondary">
                    Cancel
                  </Link>
                  <button type="button" className="btn btn-primary" disabled={!file || !confirmed || busy} onClick={submit}>
                    {busy ? <Spinner /> : <i className="bi bi-upload me-2" />}
                    Submit document
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="col-lg-4">
          <div className="card mb-3">
            <div className="card-header">Requirement details</div>
            <div className="card-body">
              <div className="mb-3">
                <RequirementBadge status={done ? 'SUBMITTED' : item.status} />
              </div>
              <dl className="kv mb-0">
                <dt>Requirement</dt>
                <dd>
                  {item.name} · {item.isRequired ? 'Required' : 'Optional'}
                </dd>
                <dt>Student</dt>
                <dd>{s.fullName}</dd>
                <dt>Student ID / program</dt>
                <dd>
                  {s.studentNumber} · {s.program?.code || 'No program'}
                </dd>
                <dt>Enrollment type</dt>
                <dd className="mb-0">{s.enrollmentTypeLabel}</dd>
              </dl>
            </div>
          </div>
          <div className="card">
            <div className="card-header">What happens next?</div>
            <div className="card-body">
              <ol className="ps-3 mb-0">
                <li className="mb-2">Your submission is listed as For Verification.</li>
                <li className="mb-2">A registrar checks the file against your record.</li>
                <li className="mb-0">You are notified when it is verified, or if a clearer copy is needed.</li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
