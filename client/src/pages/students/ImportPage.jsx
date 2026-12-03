import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, download } from '../../api.js';
import { useAction } from '../../hooks.js';
import { useToast } from '../../components/Toast.jsx';
import { PageHeader, Spinner, StatCard } from '../../components/ui.jsx';

const STATUS = {
  IMPORTED: ['success', 'Imported'],
  IMPORTED_WITH_ISSUES: ['warning', 'Imported with issues'],
  VALID: ['success', 'Ready to import'],
  VALID_WITH_ISSUES: ['warning', 'Will import with issues'],
  REJECTED: ['danger', 'Rejected'],
};

export default function ImportPage() {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, run] = useAction(toast);

  const submit = (dryRun) =>
    run(() => api.upload('/students/import', file, { dryRun: String(dryRun) }), (r) =>
      dryRun ? `Checked ${r.total} row(s): ${r.accepted} can be imported, ${r.rejected} rejected.` : `Imported ${r.accepted} record(s); ${r.rejected} row(s) rejected.`,
    )
      .then(setResult)
      .catch(() => {});

  return (
    <>
      <PageHeader
        title="Import Student Records"
        icon="upload"
        subtitle="Upload a CSV file. Every row is checked and you get feedback per row before and after importing."
        actions={
          <Link to="/students" className="btn btn-outline-secondary">
            Back to records
          </Link>
        }
      />
      <div className="row g-3">
        <div className="col-lg-5">
          <div className="card">
            <div className="card-header">1. Prepare and upload</div>
            <div className="card-body">
              <p className="small text-muted">
                Use the template so the column names match. Leave <code>studentNumber</code> blank to auto-generate numbers. Dates use <code>YYYY-MM-DD</code>. Program uses its code (e.g. BSIS) and campus its name.
              </p>
              <button type="button" className="btn btn-outline-primary btn-sm mb-3" onClick={() => download('/students/import-template').catch((e) => toast.error(e.message))}>
                <i className="bi bi-file-earmark-spreadsheet me-1" />
                Download CSV template
              </button>
              <div className="dropzone mb-3">
                <input
                  type="file"
                  accept=".csv"
                  className="form-control"
                  onChange={(e) => {
                    setFile(e.target.files[0] || null);
                    setResult(null);
                  }}
                />
                <div className="small text-muted mt-2">CSV only · up to 2,000 rows · max 5 MB</div>
              </div>
              <div className="d-flex gap-2">
                <button type="button" className="btn btn-outline-primary" disabled={!file || busy} onClick={() => submit(true)}>
                  {busy ? <Spinner /> : <i className="bi bi-search me-1" />}
                  Check file (no changes)
                </button>
                <button type="button" className="btn btn-primary" disabled={!file || busy || !result?.dryRun || result.accepted === 0} onClick={() => submit(false)} title={!result?.dryRun ? 'Check the file first' : ''}>
                  <i className="bi bi-cloud-arrow-up me-1" />
                  Import valid rows
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="col-lg-7">
          {result ? (
            <div className="row g-3">
              <div className="col-4">
                <StatCard label="Rows read" value={result.total} icon="list-ol" />
              </div>
              <div className="col-4">
                <StatCard label={result.dryRun ? 'Can be imported' : 'Imported'} value={result.accepted} icon="check-circle" variant="success" hint={`${result.withIssues} with issues`} />
              </div>
              <div className="col-4">
                <StatCard label="Rejected" value={result.rejected} icon="x-octagon" variant="danger" />
              </div>
            </div>
          ) : (
            <div className="card h-100">
              <div className="card-body text-muted d-flex align-items-center justify-content-center text-center">
                <div>
                  <i className="bi bi-clipboard-check display-6 d-block mb-2 opacity-50" />
                  Choose a file and click “Check file” to preview the result of every row.
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {result && (
        <div className="card mt-3">
          <div className="card-header">
            2. Per-row feedback {result.dryRun ? '(preview - nothing has been saved yet)' : '(import completed)'}
          </div>
          <div className="table-responsive">
            <table className="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Line</th>
                  <th>Name</th>
                  <th>Student No.</th>
                  <th>Result</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((r) => {
                  const [v, label] = STATUS[r.status] || ['secondary', r.status];
                  return (
                    <tr key={r.line}>
                      <td>{r.line}</td>
                      <td>{r.name}</td>
                      <td className="text-nowrap">{r.studentId ? <Link to={`/students/${r.studentId}`}>{r.studentNumber}</Link> : r.studentNumber || <span className="text-muted">auto</span>}</td>
                      <td>
                        <span className={`badge text-bg-${v}`}>{label}</span>
                      </td>
                      <td className="small">
                        {r.errors.map((e, i) => (
                          <div key={`e${i}`} className="text-danger">
                            <i className="bi bi-x-circle me-1" />
                            {e}
                          </div>
                        ))}
                        {r.issues.map((e, i) => (
                          <div key={`i${i}`}>
                            <span className="badge text-bg-dark me-1">{e.ruleCode}</span>
                            {e.message}
                          </div>
                        ))}
                        {!r.errors.length && !r.issues.length && <span className="text-success">No problems found</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {result.dryRun && <div className="card-footer bg-white small text-muted">Document requirements are checked after import, once each student’s checklist is created.</div>}
        </div>
      )}
    </>
  );
}
