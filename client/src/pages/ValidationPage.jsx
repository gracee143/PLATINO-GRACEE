import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { useFetch, useAction, useDebounced } from '../hooks.js';
import { useLookups } from '../components/LookupsContext.jsx';
import { useToast } from '../components/Toast.jsx';
import { PageHeader, SeverityBadge, RecordStatusBadge, Pagination, Loading, ErrorAlert, EmptyState, Modal, Field, Spinner, ProgressBar } from '../components/ui.jsx';
import { fmtDate, fmtDateTime } from '../lib/format.js';

export default function ValidationPage() {
  const { lookups } = useLookups();
  const toast = useToast();
  const [f, setF] = useState({ status: 'OPEN', ruleCode: '', category: '', severity: '', programId: '', campusId: '', search: '', page: 1 });
  const [scope, setScope] = useState({ programId: '', campusId: '', recordStatus: '' });
  const search = useDebounced(f.search);
  const flags = useFetch(`/validation/flags${qs({ ...f, search })}`);
  const runs = useFetch('/validation/runs');
  const [busy, run] = useAction(toast);
  const [job, setJob] = useState(null);
  const [lastRun, setLastRun] = useState(null);
  const [dismiss, setDismiss] = useState(null);
  const [reason, setReason] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value, page: 1 }));

  // Resume progress if a background batch run is already in progress.
  useEffect(() => {
    api.get('/validation/jobs/active', { background: true }).then((j) => j && setJob(j)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!job || job.status !== 'RUNNING') return undefined;
    let alive = true;
    const poll = async () => {
      try {
        const next = await api.get(`/validation/jobs/${job.id}`, { background: true });
        if (!alive) return;
        setJob(next);
        if (next.status === 'COMPLETED' && next.result) {
          const r = next.result;
          setLastRun(r);
          toast.success(`Validated ${r.checked} record(s): ${r.flagsCreated} new issue(s), ${r.flagsResolved} resolved, ${r.statusChanges} status change(s).`);
          flags.reload(true);
          runs.reload(true);
        } else if (next.status === 'FAILED') {
          toast.error(next.error || 'Batch validation failed.');
        }
      } catch {
        /* ignore transient polling errors */
      }
    };
    const t = setInterval(poll, 600);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id, job?.status]);

  const running = busy || job?.status === 'RUNNING';
  const runBatch = () => {
    setLastRun(null);
    run(() => api.post('/validation/run', { ...scope, async: true }))
      .then((started) => {
        setJob(started);
        if (started.status === 'COMPLETED' && started.result) {
          setLastRun(started.result);
          flags.reload(true);
          runs.reload(true);
        }
      })
      .catch(() => {});
  };

  const doDismiss = () =>
    run(() => api.post(`/validation/flags/${dismiss.id}/dismiss`, { reason }), 'Flag dismissed.')
      .then(() => {
        setDismiss(null);
        setReason('');
        flags.reload(true);
      })
      .catch(() => {});

  return (
    <>
      <PageHeader title="Validation & Flags" icon="shield-check" subtitle="Run the validation rules over all or selected records and review every issue with its explanation." />

      <div className="card mb-3">
        <div className="card-header">Batch validation</div>
        <div className="card-body">
          <div className="row g-2 align-items-end">
            <div className="col-md-3">
              <label className="form-label small">Program</label>
              <select className="form-select" value={scope.programId} onChange={(e) => setScope({ ...scope, programId: e.target.value })}>
                <option value="">All programs</option>
                {lookups?.programs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-3">
              <label className="form-label small">Campus</label>
              <select className="form-select" value={scope.campusId} onChange={(e) => setScope({ ...scope, campusId: e.target.value })}>
                <option value="">All campuses</option>
                {lookups?.campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-3">
              <label className="form-label small">Current record status</label>
              <select className="form-select" value={scope.recordStatus} onChange={(e) => setScope({ ...scope, recordStatus: e.target.value })}>
                <option value="">Any status</option>
                {lookups?.recordStatuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-3">
              <button type="button" className="btn btn-primary w-100" onClick={runBatch} disabled={running}>
                {running ? <Spinner /> : <i className="bi bi-play-fill me-1" />}
                {job?.status === 'RUNNING' ? `Validating (${job.percent}%)` : 'Run validation'}
              </button>
            </div>
          </div>
          {job?.status === 'RUNNING' && (
            <div className="mt-3">
              <ProgressBar value={job.checked} total={job.total || 1} label="Validating records in background…" />
            </div>
          )}
          {lastRun && (
            <div className="alert alert-success mt-3 mb-0">
              <strong>Results summary:</strong> {lastRun.checked} record(s) checked in {(lastRun.durationMs / 1000).toFixed(1)}s · {lastRun.flagsCreated} new issue(s) · {lastRun.flagsResolved} resolved ·{' '}
              {lastRun.statusChanges} status change(s).
              <div className="mt-1 d-flex flex-wrap gap-2">
                {Object.entries(lastRun.statusCounts).map(([k, v]) => (
                  <span key={k}>
                    <RecordStatusBadge status={k} /> {v}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="card mb-3">
        <div className="card-header d-flex flex-wrap gap-2 align-items-center">
          <span className="me-auto">Issues</span>
          <div className="btn-group btn-group-sm">
            {[
              ['OPEN', 'Open'],
              ['DISMISSED', 'Dismissed'],
              ['RESOLVED', 'Resolved'],
            ].map(([v, l]) => (
              <button type="button" key={v} className={`btn btn-${f.status === v ? 'primary' : 'outline-primary'}`} onClick={() => setF({ ...f, status: v, page: 1 })}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="card-body filter-bar border-bottom">
          <div className="row g-2">
            <div className="col-md-3">
              <input className="form-control" placeholder="Search student" value={f.search} onChange={set('search')} />
            </div>
            <div className="col-md-3">
              <select className="form-select" value={f.ruleCode} onChange={set('ruleCode')} aria-label="Rule">
                <option value="">All rules</option>
                {lookups?.rules.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.code} {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-md-2">
              <select className="form-select" value={f.category} onChange={set('category')} aria-label="Category">
                <option value="">All categories</option>
                {lookups && Object.entries(lookups.ruleCategories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="col-md-2">
              <select className="form-select" value={f.severity} onChange={set('severity')} aria-label="Severity">
                <option value="">All severities</option>
                <option>HIGH</option>
                <option>MEDIUM</option>
                <option>LOW</option>
              </select>
            </div>
            <div className="col-md-2">
              <select className="form-select" value={f.campusId} onChange={set('campusId')} aria-label="Campus">
                <option value="">All campuses</option>
                {lookups?.campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <ErrorAlert error={flags.error} onRetry={flags.reload} />
        <div className="table-responsive">
          <table className="table align-middle mb-0">
            <thead>
              <tr>
                <th>Student</th>
                <th>Rule</th>
                <th>Explanation and how to fix</th>
                <th>{f.status === 'OPEN' ? 'Flagged' : 'Closed'}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {flags.loading && !flags.data && (
                <tr>
                  <td colSpan={5}>
                    <Loading />
                  </td>
                </tr>
              )}
              {flags.data?.items.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <EmptyState icon="patch-check" title="No issues match these filters" />
                  </td>
                </tr>
              )}
              {flags.data?.items.map((x) => (
                <tr key={x.id}>
                  <td className="text-nowrap">
                    <Link to={`/students/${x.student.id}?tab=validation`} className="fw-semibold text-decoration-none">
                      {x.student.name}
                    </Link>
                    <div className="small text-muted">
                      {x.student.studentNumber} · {x.student.program || 'No program'} · {x.student.campus || 'No campus'}
                    </div>
                  </td>
                  <td className="text-nowrap">
                    <span className="badge text-bg-dark">{x.ruleCode}</span> <SeverityBadge severity={x.severity} />
                    <div className="small text-muted text-wrap" style={{ maxWidth: 200 }}>
                      {x.ruleName}
                    </div>
                  </td>
                  <td className="small">
                    <div>{x.message}</div>
                    <div className="text-muted">
                      <i className="bi bi-wrench-adjustable me-1" />
                      {x.guidance}
                    </div>
                    {x.resolutionNote && <div className="fst-italic mt-1">{x.resolutionNote}</div>}
                  </td>
                  <td className="small text-nowrap">
                    {fmtDate(f.status === 'OPEN' ? x.createdAt : x.resolvedAt)}
                    {x.resolvedBy && <div className="text-muted">{x.resolvedBy}</div>}
                  </td>
                  <td className="text-end">
                    {x.status === 'OPEN' && (
                      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => setDismiss(x)}>
                        Dismiss…
                      </button>
                    )}
                    {x.status === 'DISMISSED' && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary"
                        disabled={busy}
                        onClick={() =>
                          run(() => api.post(`/validation/flags/${x.id}/reopen`), 'Flag reopened.')
                            .then(() => flags.reload(true))
                            .catch(() => {})
                        }
                      >
                        Reopen
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {flags.data && (
          <div className="card-footer bg-white">
            <Pagination page={flags.data.page} pages={flags.data.pages} total={flags.data.total} onPage={(p) => setF({ ...f, page: p })} />
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">Recent validation runs</div>
        <div className="table-responsive">
          <table className="table table-sm mb-0">
            <thead>
              <tr>
                <th>Date</th>
                <th>Scope</th>
                <th>Records</th>
                <th>New issues</th>
                <th>Resolved</th>
                <th>Triggered by</th>
              </tr>
            </thead>
            <tbody>
              {runs.data?.map((r) => (
                <tr key={r.id}>
                  <td>{fmtDateTime(r.startedAt)}</td>
                  <td>{r.scope}</td>
                  <td>{r.recordsChecked}</td>
                  <td>{r.flagsCreated}</td>
                  <td>{r.flagsResolved}</td>
                  <td>{r.triggeredBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        show={!!dismiss}
        title={`Dismiss flag ${dismiss?.ruleCode || ''}`}
        onClose={() => setDismiss(null)}
        footer={
          <>
            <button type="button" className="btn btn-outline-secondary" onClick={() => setDismiss(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || reason.trim().length < 5} onClick={doDismiss}>
              Dismiss flag
            </button>
          </>
        }
      >
        <p className="small">{dismiss?.message}</p>
        <Field label="Reason" required help="Use only for confirmed false positives. Normally, correct the record instead and the flag resolves automatically.">
          <textarea className="form-control" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </>
  );
}
